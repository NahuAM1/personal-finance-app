import type { JSX } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { GUIDED_PROVIDERS, GUIDE_PAGES, GUIDE_STEPS } from "@/lib/ai/key-guide/guided-providers";
import type { AiProvider } from "@/lib/ai/model-registry";
import { NO_AI_ERRORS } from "@/lib/ai/settings/ai-form";
import type { AiChoice, AiError } from "@/lib/ai/settings/ai-form";
import { AiFields } from "../ai-fields";
import { FIELD_ERRORS, STEP_TEXTS } from "../texts";
import { KeyGuide } from "./key-guide";
import { useGuide } from "./use-guide";
import type { Guide, TypedKey } from "./use-guide";

// Ported from AUREN's src/modules/onboarding/key-guide/components/key-guide.test.tsx: the
// markup that the server renders, without a browser.

const NOTHING: TypedKey = { hasText: false, recognized: null };

function guideAt(changes: Partial<Guide>): Guide {
  return {
    stage: "choose",
    takesFocus: false,
    isDirect: false,
    typedKey: NOTHING,
    doneSteps: [],
    choose: vi.fn(),
    follow: vi.fn(),
    paste: vi.fn(),
    advance: vi.fn(),
    readKey: vi.fn(),
    toggleStep: vi.fn(),
    ...changes,
  };
}

function render(children: JSX.Element): string {
  return renderToStaticMarkup(children);
}

function textOf(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replaceAll("&quot;", '"')
    .replaceAll("&amp;", "&")
    .replaceAll("&#x27;", "'")
    .replace(/\s+/g, " ")
    .trim();
}

function tags(html: string, pattern: RegExp): string[] {
  return html.match(pattern) ?? [];
}

function inputs(html: string, name: string): string[] {
  return tags(html, /<input[^>]*>/g).filter((tag) => tag.includes(`name="${name}"`));
}

function valueOf(tag = ""): string {
  return tag.match(/ value="([^"]*)"/)?.[1] ?? "";
}

function button(html: string, name: string): string {
  const found = tags(html, /<button[^>]*>.*?<\/button>/g).filter((tag) => textOf(tag) === name);
  expect(found).toHaveLength(1);
  return found[0] ?? "";
}

interface GuideOptions {
  guide?: Partial<Guide>;
  provider?: AiProvider | null;
  inSettings?: boolean;
}

function renderGuide({ guide = {}, provider = null, inSettings = false }: GuideOptions): string {
  return render(
    <KeyGuide
      guide={guideAt(guide)}
      place={
        inSettings
          ? { level: 3, label: "Conectar una IA", onCancel: vi.fn() }
          : { level: 2, label: null, onCancel: null }
      }
      provider={provider}
      onProviderChange={vi.fn()}
    />,
  );
}

interface FieldsOptions {
  guide?: Partial<Guide>;
  provider?: AiProvider | null;
  initial?: AiChoice | null;
  error?: AiError | null;
  pending?: boolean;
}

function renderFields({
  guide = {},
  provider = null,
  initial = null,
  error = null,
  pending = false,
}: FieldsOptions): string {
  return render(
    <AiFields
      guide={guideAt({ stage: "key", ...guide })}
      level={2}
      provider={provider}
      onProviderChange={vi.fn()}
      initial={initial}
      error={error}
      pending={pending}
    />,
  );
}

describe("choosing an AI", () => {
  it("says what a key is, and what each AI costs in a month, the recommended one first", () => {
    const html = renderGuide({});
    const text = textOf(html);

    expect(text).toContain("¿Qué es una clave API?");
    expect(inputs(html, "guideProvider").map(valueOf)).toEqual([...GUIDED_PROVIDERS]);
    expect(text.indexOf("Recomendada para empezar")).toBeLessThan(text.indexOf("GPT, de OpenAI"));
    expect(text.match(/Recomendada para empezar/g)).toHaveLength(1);
    for (const amount of ["0,48", "1,62", "0,69"]) {
      expect(text).toContain(`Aprox. US$${amount} por mes (estimado)`);
    }
  });

  it("says what the month of this app is taken to be, and when the prices were read", () => {
    expect(textOf(renderGuide({}))).toContain(
      "Calculamos el mes con 10 mensajes por día al asistente (unos 12.000 tokens leídos y 500 escritos en cada uno), 2 dictados por día, 20 tickets escaneados y 4 recomendaciones de compra por mes, con los precios del 24 nov 2026.",
    );
  });

  it("goes on only with one chosen", () => {
    expect(button(renderGuide({}), "Ver los pasos")).toContain('disabled=""');
    expect(button(renderGuide({ provider: "openai" }), "Ver los pasos")).not.toContain("disabled=");
    expect(textOf(renderGuide({}))).toContain("Elegí una IA para ver los pasos.");
  });

  it("lets who has a key, or knows what to do, go straight to it", () => {
    for (const name of ["Ya tengo una clave", "Opciones avanzadas"]) {
      expect(button(renderGuide({}), name)).toMatch(/<button[^>]* type="button"/);
    }
  });

  it("warns about the free key of Google as soon as it is chosen, and only then", () => {
    expect(textOf(renderGuide({ provider: "anthropic" }))).not.toContain("Antes de usar la clave");
    const text = textOf(renderGuide({ provider: "google" }));
    expect(text).toContain("Google usa lo que enviás con la clave gratis para mejorar sus productos");
    expect(text).toContain("puede leerlo una persona");
    expect(text).toContain("no tenés que enviar datos sensibles, confidenciales ni personales");
  });

  it("has no names of form fields that the server reads", () => {
    const html = renderGuide({ provider: "anthropic" });
    for (const name of ["provider", "model", "apiKey"]) expect(inputs(html, name)).toEqual([]);
  });

  it("has a name and a way out in the settings, one heading below", () => {
    const html = renderGuide({ inSettings: true });

    expect(html).toMatch(/<form[^>]*aria-label="Conectar una IA"/);
    expect(button(html, "Cancelar")).toMatch(/<button[^>]* type="button"/);
    expect(html).toMatch(/<h3[^>]*>Elegí una IA<\/h3>/);
    expect(html).not.toContain("<h2");
    expect(renderGuide({})).toMatch(/<h2[^>]*>Elegí una IA<\/h2>/);
    expect(renderGuide({})).not.toContain("Cancelar");
  });
});

describe("the steps", () => {
  it("have a text for each step of each provider, without blanks to fill", () => {
    for (const provider of GUIDED_PROVIDERS) {
      expect(Object.keys(STEP_TEXTS[provider])).toEqual([...GUIDE_STEPS]);
    }
    expect(JSON.stringify(STEP_TEXTS)).not.toMatch(/[{}]appName|undefined/);
  });

  it.each(GUIDED_PROVIDERS)("are numbered, with the pages of %s in another tab", (provider) => {
    const html = renderGuide({ guide: { stage: "steps" }, provider });
    const steps = STEP_TEXTS[provider];
    const links = tags(html, /<a [^>]*>/g);

    // Not the <line> of the icons.
    expect(tags(html, /<li(?=[\s>])[^>]*>/g)).toHaveLength(GUIDE_STEPS.length);
    expect(tags(html, /<h3[^>]*>.*?<\/h3>/g).map(textOf)).toEqual(
      GUIDE_STEPS.map((step, index) => `${index + 1}. ${steps[step].title}`),
    );
    for (const page of Object.values(GUIDE_PAGES[provider])) {
      expect(links.some((link) => link.includes(`href="${page}"`))).toBe(true);
    }
    for (const link of links) {
      expect(link).toContain('target="_blank"');
      expect(link).toContain('rel="noopener noreferrer"');
    }
  });

  it("can be marked as done, and says how many are", () => {
    const html = renderGuide({
      guide: { stage: "steps", doneSteps: ["anthropic/open", "openai/credit"] },
      provider: "anthropic",
    });
    const boxes = tags(html, /<input[^>]*type="checkbox"[^>]*>/g);

    expect(boxes).toHaveLength(4);
    expect(boxes.filter((box) => box.includes('checked=""'))).toHaveLength(1);
    expect(boxes[0]).toContain('aria-label="Hecho: Abrí la consola de Claude"');
    expect(html).toMatch(/<p[^>]*role="status"[^>]*>1 de 4 pasos hechos<\/p>/);
    // What is marked is not sent anywhere.
    expect(boxes.some((box) => box.includes("name="))).toBe(false);
  });

  it("never holds the field back", () => {
    const html = renderGuide({ guide: { stage: "steps" }, provider: "deepseek" });

    expect(button(html, "Pegar mi clave")).not.toContain("disabled=");
    expect(button(html, "Elegir otra IA")).toMatch(/<button[^>]* type="button"/);
  });

  it("warn about the free key of Google, and only with Google", () => {
    const warned = (provider: AiProvider): boolean =>
      textOf(renderGuide({ guide: { stage: "steps" }, provider })).includes(
        "Antes de usar la clave gratis de Google",
      );
    expect(GUIDED_PROVIDERS.filter(warned)).toEqual(["google"]);
  });

  it("say what to expect of paying", () => {
    const text = (provider: AiProvider): string =>
      textOf(renderGuide({ guide: { stage: "steps" }, provider }));
    expect(text("anthropic")).toContain("Te va a pedir una tarjeta");
    expect(text("openai")).toContain("El mínimo es US$5");
    expect(text("google")).toContain("El mínimo por adelantado es US$5");
    expect(text("deepseek")).toContain("Te va a pedir un medio de pago");
  });
});

describe("pasting the key", () => {
  it("sends the chosen AI with the model that was chosen for the person", () => {
    const html = renderFields({ provider: "openai" });

    expect(inputs(html, "provider").map(valueOf)).toEqual(["openai"]);
    expect(inputs(html, "model").map(valueOf)).toEqual(["gpt-6-luna"]);
    expect(inputs(html, "apiKey")).toHaveLength(1);
    expect(textOf(html)).toContain("Vas a usar OpenAI · GPT-6 Luna.");
    expect(html).not.toContain("<select");
    expect(html).not.toContain("baseUrl");
  });

  it("asks for the key in a field that nobody fills in nor reads back", () => {
    const [field] = inputs(renderFields({ provider: "openai" }), "apiKey");

    expect(field).toContain('type="password"');
    // React 18 writes it as it is named; HTML does not tell the cases apart.
    expect(field).toMatch(/ autocomplete="new-password"/i);
    expect(field).not.toContain("value=");
  });

  it("keeps the model that is stored", () => {
    const initial: AiChoice = { provider: "anthropic", model: "claude-opus-5-5", baseUrl: null };

    expect(inputs(renderFields({ provider: "anthropic", initial }), "model").map(valueOf)).toEqual([
      "claude-opus-5-5",
    ]);
    // Of another provider, it says nothing.
    expect(inputs(renderFields({ provider: "google", initial }), "model").map(valueOf)).toEqual([
      "gemini-3.5-flash-lite",
    ]);
  });

  it("asks for nothing else before there is a key", () => {
    const html = renderFields({ guide: { isDirect: true } });

    expect(inputs(html, "provider")).toEqual([]);
    expect(inputs(html, "apiKey")[0]).toContain('required=""');
  });

  it("uses the AI of a key that is recognized, and says so", () => {
    const html = renderFields({
      guide: { isDirect: true, typedKey: { hasText: true, recognized: "google" } },
    });

    expect(inputs(html, "provider").map(valueOf)).toEqual(["google"]);
    expect(inputs(html, "model").map(valueOf)).toEqual(["gemini-3.5-flash-lite"]);
    expect(html).toMatch(/role="status"[^>]*>Parece una clave de Google\./);
    expect(textOf(html)).toContain("Antes de usar la clave gratis de Google");
  });

  it("asks whose it is when that is not certain", () => {
    const guide = { isDirect: true, typedKey: { hasText: true, recognized: null } };
    const html = renderFields({ guide });

    expect(inputs(html, "provider").map(valueOf)).toEqual([...GUIDED_PROVIDERS]);
    for (const choice of inputs(html, "provider")) expect(choice).toContain('required=""');
    expect(inputs(html, "model")).toEqual([]);

    const answered = renderFields({ guide, provider: "deepseek" });
    expect(inputs(answered, "provider").filter((tag) => tag.includes('checked=""')).map(valueOf)).toEqual(
      ["deepseek"],
    );
    expect(inputs(answered, "model").map(valueOf)).toEqual(["deepseek-flash"]);
  });

  it("says that a key is of another one, and offers to change", () => {
    const html = renderFields({
      provider: "anthropic",
      guide: { typedKey: { hasText: true, recognized: "openai" } },
    });

    expect(html).toMatch(/<p[^>]*role="alert"/);
    expect(textOf(html)).toContain(
      "Esta clave parece de OpenAI y elegiste Anthropic. No la vamos a enviar a Anthropic.",
    );
    expect(button(html, "Usar OpenAI")).toMatch(/<button[^>]* type="button"/);
    expect(textOf(html)).not.toContain("Parece una clave de OpenAI.");
  });

  it("says nothing of a key for another server", () => {
    const html = renderFields({
      provider: "openai_compatible",
      guide: { stage: "advanced", typedKey: { hasText: true, recognized: "openai" } },
    });

    expect(html).not.toContain('role="alert"');
    expect(html).not.toContain("Usar OpenAI");
  });

  it.each<[AiProvider, AiError, string]>([
    [
      "openai",
      { code: "invalid_input", fields: { ...NO_AI_ERRORS, apiKey: "key_rejected" } },
      "creá otra clave en la página de OpenAI",
    ],
    [
      "anthropic",
      { code: "invalid_input", fields: { ...NO_AI_ERRORS, apiKey: "key_rejected" } },
      "con un solo espacio de trabajo y sin vencimiento",
    ],
    ["google", { code: "key_without_credit" }, "cargá crédito en la página de Google"],
    ["deepseek", { code: "provider_unavailable" }, "esperá unos minutos y volvé a probar"],
    [
      "google",
      { code: "invalid_input", fields: { ...NO_AI_ERRORS, apiKey: "key_of_another_provider" } },
      "así que no la enviamos",
    ],
  ])("with %s, says what to do about %j", (provider, error, text) => {
    expect(textOf(renderFields({ provider, error }))).toContain(text);
  });

  it.each<[AiError, string | null]>([
    [
      { code: "invalid_input", fields: { ...NO_AI_ERRORS, apiKey: "key_rejected" } },
      GUIDE_PAGES.openai.create,
    ],
    [{ code: "key_without_credit" }, GUIDE_PAGES.openai.credit],
    [{ code: "provider_unavailable" }, null],
    [{ code: "unexpected" }, null],
    [{ code: "invalid_input", fields: { ...NO_AI_ERRORS, apiKey: "key_required" } }, null],
  ])("with %j, opens the page where it is solved and keeps the key: %j", (error, page) => {
    const links = tags(renderFields({ provider: "openai", error }), /<a [^>]*>/g);

    expect(links).toHaveLength(page ? 1 : 0);
    if (page) {
      expect(links[0]).toContain(`href="${page}"`);
      expect(links[0]).toContain('target="_blank"');
    }
  });

  it("says nothing of the page of another server", () => {
    const html = renderFields({
      provider: "openai_compatible",
      guide: { stage: "advanced" },
      error: { code: "key_without_credit" },
    });

    expect(html).not.toContain("<a ");
    expect(textOf(html)).not.toContain("Qué hacer");
  });

  it("describes the field with what to do", () => {
    const html = renderFields({
      provider: "openai",
      error: { code: "invalid_input", fields: { ...NO_AI_ERRORS, apiKey: "key_rejected" } },
    });
    const [, ids = ""] = inputs(html, "apiKey")[0]?.match(/aria-describedby="([^"]+)"/) ?? [];

    const described = ids
      .split(" ")
      .map((id) => textOf(html.split(`id="${id}"`)[1]?.replace(/^[^>]*>/, "").split("</p>")[0] ?? ""));
    expect(described[0]).toBe(FIELD_ERRORS.key_rejected);
    expect(described.join(" ")).toContain("Qué hacer: copiala otra vez");
  });

  it("does not let go anywhere while it is on its way", () => {
    const html = renderFields({ provider: "anthropic", pending: true });

    for (const name of ["Ver los pasos para conseguirla", "Elegir otra IA", "Opciones avanzadas"]) {
      expect(button(html, name)).toContain('disabled=""');
    }
  });
});

describe("useGuide", () => {
  interface ProbeProps {
    error: AiError | null;
  }

  function Probe({ error }: ProbeProps): JSX.Element {
    return <>{useGuide("key", false, error).stage}</>;
  }

  it("shows the field that is wrong, and only then every field", () => {
    const fields = { ...NO_AI_ERRORS, model: "model_unavailable" as const };
    expect(render(<Probe error={{ code: "invalid_input", fields }} />)).toBe("advanced");
    expect(render(<Probe error={null} />)).toBe("key");
    expect(render(<Probe error={{ code: "key_without_credit" }} />)).toBe("key");
  });
});

describe("the advanced options", () => {
  it("have every provider, and the model that was chosen for the person, with its monthly cost", () => {
    const html = renderFields({ provider: "anthropic", guide: { stage: "advanced" } });

    expect(inputs(html, "provider").map(valueOf)).toEqual([...GUIDED_PROVIDERS, "openai_compatible"]);
    expect(html).toMatch(/<option value="claude-haiku-5-5" selected="">/);
    expect(html).toContain('href="https://platform.claude.com/settings/keys"');
    expect(textOf(html)).toContain(
      "Aprox. US$0,48 por mes (estimado). US$0,10 por millón de tokens de entrada y US$0,50 por millón de salida (precios del 24 nov 2026).",
    );
  });

  it("start with the provider of a key that was recognized", () => {
    const html = renderFields({
      guide: { stage: "advanced", typedKey: { hasText: true, recognized: "google" } },
    });

    expect(inputs(html, "provider").filter((tag) => tag.includes('checked=""')).map(valueOf)).toEqual(
      ["google"],
    );
    expect(html).toMatch(/<option value="gemini-3.5-flash-lite" selected="">/);
  });

  it("have another server", () => {
    const html = renderFields({ provider: "openai_compatible", guide: { stage: "advanced" } });

    for (const name of ["modelName", "baseUrl", "apiKey"]) expect(inputs(html, name)).toHaveLength(1);
  });

  it("ask for the provider, and choose none", () => {
    const html = renderFields({ guide: { stage: "advanced" } });

    expect(html).not.toContain("checked=");
    for (const choice of inputs(html, "provider")) expect(choice).toContain('required=""');
    expect(inputs(html, "model")).toEqual([]);
    expect(html).not.toContain("<select");
    expect(button(html, "Volver a la guía")).toMatch(/<button[^>]* type="button"/);
  });
});
