import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { roleFromAppMetadata } from "@/lib/ai/app-ai";
import { featureDepsOf } from "@/lib/ai/features/feature-deps";
import { replyTo } from "@/lib/ai/features/replies";
import { recommendShopping } from "@/lib/ai/features/shopping-recommendations";
import type { ShoppingResponse } from "@/lib/ai/features/shopping-recommendations";
import { predictNeeds } from "@/lib/shopping-predictions";
import { aggregateProductStats, buildShoppingSummary, type TicketWithItems } from "@/lib/shopping-stats";
import { createSupabaseAdminClient } from "@/lib/supabase-admin";
import { createSupabaseServerClient } from "@/lib/supabase-server";

export const maxDuration = 60;

/** Only when the model was not called: once it was, the reasons are the app's. */
const NOT_WRITTEN = "No pudimos generar las recomendaciones. Probá de nuevo.";

export async function POST(request: NextRequest): Promise<NextResponse> {
  const supabase = createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const since: Date = new Date();
    since.setDate(since.getDate() - 120);
    const sinceStr: string | undefined = since.toISOString().split("T")[0];
    if (sinceStr === undefined) {
      return NextResponse.json(
        { error: "Invalid date computation" },
        { status: 500 },
      );
    }

    const { data: tickets, error: ticketsError } = await supabase
      .from("tickets")
      .select("*, ticket_items(*)")
      .eq("user_id", user.id)
      .gte("ticket_date", sinceStr)
      .order("ticket_date", { ascending: false });

    if (ticketsError) throw ticketsError;

    const typedTickets: TicketWithItems[] = (tickets ??
      []) as TicketWithItems[];

    if (typedTickets.length === 0) {
      const response: ShoppingResponse = {
        recommendations: [],
        insights: "",
        data_note: "No hay tickets escaneados todavía. Escaneá al menos 3 tickets para empezar a recibir recomendaciones mensuales.",
        message: "No hay tickets escaneados todavía.",
        total_estimated: 0,
      };
      return NextResponse.json(response);
    }

    const summary = buildShoppingSummary(typedTickets);
    const stats = aggregateProductStats(typedTickets);
    const predictions = predictNeeds(stats);

    if (predictions.length === 0) {
      const response: ShoppingResponse = {
        recommendations: [],
        insights: "",
        data_note: summary.note,
        message: summary.note,
        total_estimated: 0,
      };
      return NextResponse.json(response);
    }

    // Who may use an AI, and which, is the person's AI to say: see lib/ai/person-ai.ts.
    const deps = featureDepsOf(createSupabaseAdminClient(), {
      userId: user.id,
      role: roleFromAppMetadata(user.app_metadata),
    });
    const recommended = await recommendShopping(deps, {
      useId: crypto.randomUUID(),
      predictions,
      dataQuality: summary.data_quality,
      dataNote: summary.note,
      signal: request.signal,
    });
    if (!recommended.ok) {
      const { status, ...body } = replyTo(recommended.error, NOT_WRITTEN);
      return NextResponse.json(body, { status });
    }
    return NextResponse.json(recommended.value);
  } catch (error) {
    console.error("Error generating recommendations", { name: error instanceof Error ? error.name : null });
    return NextResponse.json(
      { error: "Error generating recommendations" },
      { status: 500 },
    );
  }
}
