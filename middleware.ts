import { createServerClient, type CookieOptions } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { isGatedNavigation, onboardingGate, onboardingVisitor } from '@/lib/onboarding/onboarding-gate'
import type { OnboardingVisitor } from '@/lib/onboarding/onboarding-gate'
import { readOwnCompletion } from '@/lib/onboarding/onboarding-store'
import type { Database } from '@/types/database'

export async function middleware(request: NextRequest): Promise<NextResponse> {
  let response = NextResponse.next({
    request: {
      headers: request.headers,
    },
  })

  const supabase = createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        get(name: string) {
          return request.cookies.get(name)?.value
        },
        set(name: string, value: string, options: CookieOptions) {
          request.cookies.set({
            name,
            value,
            ...options,
          })
          response = NextResponse.next({
            request: {
              headers: request.headers,
            },
          })
          response.cookies.set({
            name,
            value,
            ...options,
          })
        },
        remove(name: string, options: CookieOptions) {
          request.cookies.set({
            name,
            value: '',
            ...options,
          })
          response = NextResponse.next({
            request: {
              headers: request.headers,
            },
          })
          response.cookies.set({
            name,
            value: '',
            ...options,
          })
        },
      },
    }
  )

  const {
    data: { session },
  } = await supabase.auth.getSession()

  // The onboarding comes before the app (lib/onboarding/onboarding-gate.ts). Only a page
  // navigation with a session waits for it, and for one read of the person's own row. The
  // session's user is never read here: the database checks its token, and its policy gives the
  // person only their row.
  const { method } = request
  const { pathname } = request.nextUrl
  if (!isGatedNavigation(method, pathname)) return response
  const visitor: OnboardingVisitor =
    session === null ? { status: 'signed_out' } : onboardingVisitor(await readOwnCompletion(supabase))
  const decision = onboardingGate(method, pathname, visitor)
  if (decision.type === 'continue') return response

  const redirect = NextResponse.redirect(new URL(decision.to, request.url))
  // A session refreshed above keeps its cookies.
  for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie)
  return redirect
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * Feel free to modify this pattern to include more paths.
     */
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}