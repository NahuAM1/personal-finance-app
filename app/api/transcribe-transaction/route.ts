import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { roleFromAppMetadata } from "@/lib/ai/app-ai";
import { dictate, transcriptionOf } from "@/lib/ai/features/dictation";
import { featureDepsOf } from "@/lib/ai/features/feature-deps";
import { standInNotice } from "@/lib/ai/features/notices";
import { dictationProblemReply, replyTo } from "@/lib/ai/features/replies";
import type { FeatureReply } from "@/lib/ai/features/replies";
import { createSupabaseAdminClient } from "@/lib/supabase-admin";
import { createSupabaseServerClient } from "@/lib/supabase-server";

export const maxDuration = 60;

const NOT_UNDERSTOOD = "No pudimos interpretar la transacción. Probá decirla de nuevo.";

const bodySchema = z.object({ message: z.string() });

function replied({ status, ...body }: FeatureReply): NextResponse {
  return NextResponse.json(body, { status });
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const supabase = createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = bodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return replied(dictationProblemReply({ code: "empty" }));
  const said = transcriptionOf(body.data.message);
  if (!said.ok) return replied(dictationProblemReply(said.error));

  try {
    // Who may use an AI, and which, is the person's AI to say: see lib/ai/person-ai.ts.
    const deps = featureDepsOf(createSupabaseAdminClient(), {
      userId: user.id,
      role: roleFromAppMetadata(user.app_metadata),
    });
    const dictated = await dictate(deps, {
      useId: crypto.randomUUID(),
      said: said.value,
      signal: request.signal,
    });
    if (!dictated.ok) return replied(replyTo(dictated.error, NOT_UNDERSTOOD));

    // The JSON text that the model wrote before: lib/new-movement/voice.ts reads it.
    const notice = standInNotice(dictated.value.ownKeyFailure);
    return NextResponse.json({
      content: JSON.stringify(dictated.value.value),
      ...(notice === null ? {} : { notice }),
    });
  } catch (error) {
    console.error("Error dictating a movement", { name: error instanceof Error ? error.name : null });
    return NextResponse.json({ error: "Error generating response" }, { status: 500 });
  }
}
