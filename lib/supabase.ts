import { createBrowserClient } from '@supabase/ssr'
import { createClient } from '@supabase/supabase-js'
import type { Database } from "@/types/database"
import { readFromOfflineCache } from '@/lib/pwa/data-cache'
import { routeDataAccess } from '@/lib/pwa/offline-session'

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!

const liveClient = createBrowserClient<Database>(
  supabaseUrl,
  supabaseAnonKey
)

// Offline session mode (lib/pwa/offline-session.ts): same queries, answered from the offline copy only.
const offlineClient = createClient<Database>(supabaseUrl, supabaseAnonKey, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'pw-offline-reads' },
  global: { fetch: readFromOfflineCache },
})

const router = routeDataAccess(liveClient, offlineClient)

export const supabase = router.client
export const setOfflineReads = router.setOfflineReads
