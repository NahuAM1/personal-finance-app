import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { roleFromAppMetadata } from "@/lib/ai/app-ai";
import { featureDepsOf } from "@/lib/ai/features/feature-deps";
import { standInNotice } from "@/lib/ai/features/notices";
import { photoExtensionOf, readReceiptPhoto, scanReceipt } from "@/lib/ai/features/receipt-scan";
import { photoProblemReply, replyTo } from "@/lib/ai/features/replies";
import type { FeatureReply } from "@/lib/ai/features/replies";
import { createSupabaseAdminClient } from "@/lib/supabase-admin";
import { createSupabaseServerClient } from "@/lib/supabase-server";

export const maxDuration = 60;

const NOT_READ = "No pudimos leer el ticket. Probá con una foto más clara.";

function replied({ status, ...body }: FeatureReply): NextResponse {
  return NextResponse.json(body, { status });
}

/** Only what identifies it: the details of a database error can hold the receipt. */
function logFailure(operation: string, code: string | null): void {
  console.error("Receipt scan: the database did not do it", { operation, code });
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const supabase = createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const formData = await request.formData();
    const photo = await readReceiptPhoto(formData.get("image"));
    if (!photo.ok) return replied(photoProblemReply(photo.error));

    // Who may use an AI, and which, is the person's AI to say: see lib/ai/person-ai.ts.
    const ticketId = crypto.randomUUID();
    const deps = featureDepsOf(createSupabaseAdminClient(), {
      userId: user.id,
      role: roleFromAppMetadata(user.app_metadata),
    });
    const scanned = await scanReceipt(deps, {
      useId: ticketId,
      photo: photo.value,
      now: new Date(),
      signal: request.signal,
    });
    if (!scanned.ok) return replied(replyTo(scanned.error, NOT_READ));
    const receipt = scanned.value.value;

    const { bytes, mediaType } = photo.value;
    const storagePath = `${user.id}/${ticketId}.${photoExtensionOf(mediaType)}`;
    const { error: uploadError } = await supabase.storage
      .from("receipts")
      .upload(storagePath, bytes, { contentType: mediaType, upsert: true });

    if (uploadError) {
      logFailure("upload the photo", uploadError.name);
      return NextResponse.json({ error: "Failed to upload image" }, { status: 500 });
    }

    const { data: ticket, error: ticketError } = await supabase
      .from("tickets")
      .insert([
        {
          id: ticketId,
          user_id: user.id,
          store_name: receipt.store_name,
          total_amount: receipt.total,
          ticket_date: receipt.ticket_date,
          image_path: storagePath,
          notes: receipt.summary || null,
        },
      ])
      .select()
      .single();

    if (ticketError) {
      logFailure("create the ticket", ticketError.code);
      await supabase.storage.from("receipts").remove([storagePath]);
      return NextResponse.json({ error: "Error processing receipt" }, { status: 500 });
    }

    const items = receipt.items.map((item) => ({ ticket_id: ticketId, ...item }));
    const { data: ticketItems, error: itemsError } = await supabase
      .from("ticket_items")
      .insert(items)
      .select();

    if (itemsError) logFailure("create the ticket items", itemsError.code);

    const notice = standInNotice(scanned.value.ownKeyFailure);
    return NextResponse.json({
      ticket,
      items: ticketItems || [],
      ...(notice === null ? {} : { notice }),
    });
  } catch (error) {
    console.error("Error scanning receipt", { name: error instanceof Error ? error.name : null });
    return NextResponse.json({ error: "Error processing receipt" }, { status: 500 });
  }
}
