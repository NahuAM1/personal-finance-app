import { randomBytes } from "node:crypto";
import { zodSchema } from "ai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { err, ok } from "@/lib/result";
import type { UserRole } from "@/types/database";
import { MOST_REQUEST_BYTES, requestBytesOf } from "../app-ai-use";
import { PhotoPart } from "../chat-message";
import type { JsonObject } from "../chat-message";
import { encryptApiKey } from "../encryption";
import type { AiProvider } from "../model-registry";
import { APP_AI_CONNECTION, stubAppAiUses } from "../testing/app-ai-uses-stub";
import type { AppAiUsesStub } from "../testing/app-ai-uses-stub";
import { DataApiStub, stubServerClient } from "../testing/data-api-stub";
import { callsTool, scriptedLlm } from "../testing/scripted-llm";
import type { ScriptedLlm } from "../testing/scripted-llm";
import { requestOf } from "./feature-ai";
import { featureDepsOf } from "./feature-deps";
import {
  MAX_RECEIPT_PHOTO_BYTES,
  RECEIPT_TOOL,
  photoExtensionOf,
  readReceiptPhoto,
  receiptCallOf,
  scanReceipt,
} from "./receipt-scan";
import type { ReceiptPhoto } from "./receipt-scan";

const PERSON = "0c0f4f57-27f6-4b4d-9f43-6e1f1bd9d7a1";
const TICKET = "7a1e0c2b-0000-4000-8000-0a6c4a6f0a09";
const API_KEY = ["sk", "their", "own", "key", "0123456789"].join("-");
/** 21:30 of December 7 in Argentina, already December 8 in UTC. */
const NOW = new Date("2026-12-08T00:30:00Z");
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]);
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 4, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
const JPEG_PHOTO: ReceiptPhoto = { bytes: JPEG, mediaType: "image/jpeg" };

const CREDENTIALS = "GET /rest/v1/user_ai_credentials";
const USAGE = "POST /rest/v1/ai_usage";

const DISCOUNT = { product_name: "Desc. 2da unidad", quantity: 1, unit_price: -2250, total_price: -2250, category: "Otros" };
const YERBA_WITHOUT_QUANTITY = { product_name: "Yerba 500g", unit_price: 2500, total_price: 2500, category: "Bebidas" };

const READ = {
  store_name: "Coto",
  ticket_date: "2026-12-06",
  items: [
    { product_name: "Yerba 1kg", quantity: 2, unit_price: 4500, total_price: 9000, category: "Bebidas" },
    { product_name: "Pila AA", quantity: 1, unit_price: 3000.5, total_price: 3000.5, category: "Electrónica" },
  ],
  total: 12000.5,
  summary: "Yerba y pilas",
};
/** With a category of the app. */
const ONE_ITEM = { ...READ, items: [READ.items[0]] };

function credential(provider: AiProvider, model: string): JsonObject {
  return {
    provider,
    model,
    base_url: null,
    key_ciphertext: encryptApiKey(API_KEY, { userId: PERSON, provider }),
    status: "valid",
    validated_at: "2026-12-01T10:00:00+00:00",
  };
}

let api: DataApiStub;

function scan(
  role: UserRole,
  scripted: ScriptedLlm,
  app: AppAiUsesStub = stubAppAiUses(),
  photo = JPEG_PHOTO,
): ReturnType<typeof scanReceipt> {
  const deps = featureDepsOf(stubServerClient(), { userId: PERSON, role }, scripted.llm, () => app.uses);
  return scanReceipt(deps, { useId: TICKET, photo, now: NOW, signal: new AbortController().signal });
}

beforeEach(() => {
  vi.stubEnv("AI_KEY_ENCRYPTION_SECRET", randomBytes(32).toString("base64"));
  api = new DataApiStub();
  api.reply(CREDENTIALS, 200, []);
  api.reply(USAGE, 201);
  api.install();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("scanning a receipt", () => {
  it("reads what the model wrote in its tool, with a category of the app for each item", async () => {
    api.reply(CREDENTIALS, 200, [credential("anthropic", "claude-haiku-5-5")]);
    const scripted = scriptedLlm(callsTool(RECEIPT_TOOL.name, READ));

    const scanned = await scan("free", scripted);
    expect(scanned).toEqual(
      ok({
        value: {
          ...READ,
          items: [READ.items[0], { ...READ.items[1], category: "Otros" }],
        },
        ownKeyFailure: null,
      }),
    );
  });

  it("keeps the category of the app that the model wrote without its accents", async () => {
    api.reply(CREDENTIALS, 200, [credential("anthropic", "claude-haiku-5-5")]);
    const written = { ...READ, items: [{ ...READ.items[0], category: "lacteos" }] };

    const scanned = await scan("free", scriptedLlm(callsTool(RECEIPT_TOOL.name, written)));

    expect(scanned.ok && scanned.value.value.items.map(({ category }) => category)).toEqual(["Lácteos"]);
  });

  it("sends the photo, today's date of Argentina, and the tool", async () => {
    api.reply(CREDENTIALS, 200, [credential("anthropic", "claude-haiku-5-5")]);
    const scripted = scriptedLlm(callsTool(RECEIPT_TOOL.name, READ));
    await scan("free", scripted);

    const [asked] = scripted.asked;
    const [message] = asked?.request.messages ?? [];
    if (message?.role !== "user") throw new Error("It is not of the person");
    expect(message.photos?.map((photo) => photo.bytes())).toEqual([JPEG]);
    expect(message.photos?.map((photo) => photo.mediaType())).toEqual(["image/jpeg"]);
    expect(JSON.stringify(message.content)).toContain("2026-12-07");
    expect(asked?.request.tools.map(({ name }) => name)).toEqual([RECEIPT_TOOL.name]);
  });

  it("sends a PNG receipt as a PNG, and reads it", async () => {
    api.reply(CREDENTIALS, 200, [credential("anthropic", "claude-haiku-5-5")]);
    const scripted = scriptedLlm(callsTool(RECEIPT_TOOL.name, READ));

    const scanned = await scan("free", scripted, stubAppAiUses(), { bytes: PNG, mediaType: "image/png" });

    expect(scanned.ok).toBe(true);
    const [message] = scripted.asked[0]?.request.messages ?? [];
    if (message?.role !== "user") throw new Error("It is not of the person");
    expect(message.photos?.map((photo) => [photo.bytes(), photo.mediaType()])).toEqual([[PNG, "image/png"]]);
  });

  it("is the app's for a premium plan whose model reads no photos, claimed as a receipt scan", async () => {
    api.reply(CREDENTIALS, 200, [credential("deepseek", "deepseek-v4-pro")]);
    const scripted = scriptedLlm(callsTool(RECEIPT_TOOL.name, READ));
    const app = stubAppAiUses();

    const scanned = await scan("premium", scripted, app);
    expect(scanned.ok && scanned.value.ownKeyFailure).toEqual({ code: "model_without_photos" });
    expect(app.journal).toEqual([`claim ${PERSON} ${TICKET} receipt_scan`, "call", "settle"]);
    expect(scripted.asked.map(({ connection }) => connection)).toEqual([APP_AI_CONNECTION]);
    expect(api.bodiesOf(USAGE)).toEqual([
      expect.objectContaining({ purpose: "receipt_scan", paid_by: "app", outcome: "ok" }),
    ]);
  });

  it("tells a free plan whose model reads no photos, and calls nothing", async () => {
    api.reply(CREDENTIALS, 200, [credential("deepseek", "deepseek-v4-pro")]);
    const scripted = scriptedLlm();
    const app = stubAppAiUses();

    expect(await scan("free", scripted, app)).toEqual(err({ code: "model_without_photos", called: false }));
    expect([scripted.asked, app.journal]).toEqual([[], []]);
  });

  it("records the scan with its purpose, paid by the person", async () => {
    api.reply(CREDENTIALS, 200, [credential("anthropic", "claude-haiku-5-5")]);
    await scan("premium", scriptedLlm(callsTool(RECEIPT_TOOL.name, READ)));
    expect(api.bodiesOf(USAGE)).toEqual([
      expect.objectContaining({ purpose: "receipt_scan", paid_by: "person", provider: "anthropic" }),
    ]);
  });

  // What the scan stored before it had a tool, and stores still.
  it.each<[string, JsonObject, JsonObject]>([
    [
      "a discount line, with a negative amount",
      { ...READ, items: [READ.items[0], { ...DISCOUNT }] },
      { ...READ, items: [READ.items[0], { ...DISCOUNT }] },
    ],
    ["a store without a name", { ...ONE_ITEM, store_name: "" }, { ...ONE_ITEM, store_name: "" }],
    [
      "an item whose quantity is 0, or that has none",
      { ...READ, items: [{ ...READ.items[0], quantity: 0 }, { ...YERBA_WITHOUT_QUANTITY }] },
      { ...READ, items: [{ ...READ.items[0], quantity: 1 }, { ...YERBA_WITHOUT_QUANTITY, quantity: 1 }] },
    ],
  ])("keeps %s, as it did before", async (_, read, kept) => {
    api.reply(CREDENTIALS, 200, [credential("anthropic", "claude-haiku-5-5")]);
    expect(await scan("free", scriptedLlm(callsTool(RECEIPT_TOOL.name, read)))).toEqual(
      ok({ value: kept, ownKeyFailure: null }),
    );
  });

  it.each<[string, JsonObject]>([
    ["a date that does not exist", { ...READ, ticket_date: "2026-02-30" }],
    ["a date in another format", { ...READ, ticket_date: "06/12/2026" }],
    ["a price that is text", { ...READ, total: "12000" }],
    ["a negative total", { ...READ, total: -1 }],
    ["no store at all", { ...READ, store_name: null }],
    ["what it was not asked", { ...READ, cashier: "Ana" }],
  ])("is a typed error when the model writes %s", async (_, read) => {
    api.reply(CREDENTIALS, 200, [credential("anthropic", "claude-haiku-5-5")]);
    expect(await scan("free", scriptedLlm(callsTool(RECEIPT_TOOL.name, read)))).toEqual(
      err({ code: "invalid_output", called: true }),
    );
  });

  it("gives the providers a JSON schema of its tool, as the AI SDK writes it", async () => {
    const schema = await zodSchema(RECEIPT_TOOL.schema).jsonSchema;
    expect(schema).toMatchObject({
      type: "object",
      additionalProperties: false,
      required: ["store_name", "ticket_date", "items", "total", "summary"],
    });
  });

  it("fits in what the app's AI reserves for it", () => {
    const request = requestOf(
      receiptCallOf({ useId: TICKET, photo: JPEG_PHOTO, now: NOW, signal: new AbortController().signal }),
    );
    const bytes = requestBytesOf(APP_AI_CONNECTION, request);
    expect(bytes).not.toBeNull();
    expect(bytes ?? Infinity).toBeLessThan(MOST_REQUEST_BYTES.receipt_scan);
  });
});

describe("the photo of a receipt", () => {
  it.each<[string, ReceiptPhoto]>([
    ["a JPEG", JPEG_PHOTO],
    ["a PNG", { bytes: PNG, mediaType: "image/png" }],
    ["a WebP", { bytes: WEBP, mediaType: "image/webp" }],
  ])("is %s with the type that the browser sent", async (_, photo) => {
    const file = new File([photo.bytes], "ticket", { type: photo.mediaType });
    expect(await readReceiptPhoto(file)).toEqual(ok(photo));
  });

  it("is a JPEG when the browser sends no type", async () => {
    expect(await readReceiptPhoto(new File([JPEG], "ticket"))).toEqual(ok(JPEG_PHOTO));
  });

  it.each<[string, FormDataEntryValue | null, string]>([
    ["nothing", null, "no_photo"],
    ["text", "a photo", "no_photo"],
    ["an empty file", new File([], "ticket.jpg"), "no_photo"],
    ["a HEIC", new File([JPEG], "ticket.heic", { type: "image/heic" }), "unsupported_photo"],
    ["a GIF", new File([JPEG], "ticket.gif", { type: "image/gif" }), "unsupported_photo"],
    ["a PDF", new File([JPEG], "ticket.pdf", { type: "application/pdf" }), "unsupported_photo"],
    ["a file too large", new File([new Uint8Array(MAX_RECEIPT_PHOTO_BYTES + 1)], "ticket.jpg"), "photo_too_large"],
  ])("is refused when it is %s", async (_, image, code) => {
    expect(await readReceiptPhoto(image)).toEqual(err({ code }));
  });

  it.each([
    ["image/jpeg", "jpg"],
    ["image/png", "png"],
    ["image/webp", "webp"],
  ] as const)("is stored as a %s with the extension %s", (mediaType, extension) => {
    expect(photoExtensionOf(mediaType)).toBe(extension);
  });

  it("is only bytes in a request: no field has them", () => {
    const photo = new PhotoPart(JPEG);
    expect(JSON.stringify({ photos: [photo] })).toBe('{"photos":[{"type":"photo"}]}');
  });
});
