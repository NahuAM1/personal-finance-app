import { inspect } from "node:util";
import { describe, expect, it } from "vitest";
import { PhotoPart, isPhotoMediaType, photosOf } from "./chat-message";
import type { ChatMessage } from "./chat-message";

const JPEG = Uint8Array.from([0xff, 0xd8, 0x50, 0x4c, 0x41, 0x54, 0x45, 0xff, 0xd9]);
const PHOTO = new PhotoPart(JPEG);
const MESSAGES: ChatMessage[] = [
  { role: "user", content: [{ type: "text", text: "hola" }], photos: [PHOTO, new PhotoPart(JPEG)] },
  { role: "assistant", content: [{ type: "text", text: "hola" }] },
];

/** What tells the bytes of a photo: its letters, its numbers and its base64. */
const TRACES = ["PLATE", "80,76,65,84,69", "255,216", Buffer.from(JPEG).toString("base64")];

describe("a photo of a message", () => {
  it("gives its bytes to whoever asks for them", () => {
    expect(PHOTO.bytes()).toEqual(JPEG);
  });

  it.each([
    ["JSON", JSON.stringify(MESSAGES)],
    ["a text", String(PHOTO)],
    ["what the console prints", inspect(MESSAGES, { depth: 9, showHidden: true, getters: true })],
    ["its fields", JSON.stringify(Object.entries(PHOTO))],
    ["a copy", JSON.stringify(structuredClone(Object.assign({}, PHOTO)))],
  ])("is not in %s", (_, written) => {
    for (const trace of TRACES) expect(written).not.toContain(trace);
  });

  it("has its bytes in no field, so that nothing can come across them", () => {
    expect(Reflect.ownKeys(PHOTO)).toEqual(["type"]);
    expect(inspect(PHOTO, { depth: 9, showHidden: true, getters: true })).not.toMatch(/Uint8Array|255/);
    expect(JSON.stringify(structuredClone({ ...PHOTO }))).toBe('{"type":"photo"}');
  });

  it("is written as what it is, and nothing else", () => {
    expect(JSON.stringify(PHOTO)).toBe('{"type":"photo"}');
  });
});

describe("the type of a photo", () => {
  it("is a JPEG unless it says another", () => {
    expect(PHOTO.mediaType()).toBe("image/jpeg");
    expect(new PhotoPart(JPEG, "image/png").mediaType()).toBe("image/png");
    expect(new PhotoPart(JPEG, "image/webp").mediaType()).toBe("image/webp");
  });

  it("is in no field either", () => {
    const png = new PhotoPart(JPEG, "image/png");

    expect(Reflect.ownKeys(png)).toEqual(["type"]);
    expect(JSON.stringify(png)).toBe('{"type":"photo"}');
  });

  it.each(["image/jpeg", "image/png", "image/webp"])("may be %s", (type) => {
    expect(isPhotoMediaType(type)).toBe(true);
  });

  it.each(["", "image/heic", "image/gif", "image/jpg", "image/svg+xml", "application/pdf", "text/plain"])(
    "may not be %j",
    (type) => {
      expect(isPhotoMediaType(type)).toBe(false);
    },
  );
});

describe("photosOf", () => {
  it("counts them in all of the messages", () => {
    expect(photosOf(MESSAGES)).toBe(2);
    expect(photosOf([])).toBe(0);
  });
});
