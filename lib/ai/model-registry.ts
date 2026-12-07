// The browser imports this module: it must not import server code.

/** The values of `user_ai_credentials.provider`. */
export const AI_PROVIDERS = [
  "anthropic",
  "openai",
  "google",
  "deepseek",
  "openai_compatible",
] as const;

export type AiProvider = (typeof AI_PROVIDERS)[number];

export interface AiModel {
  id: string;
  provider: AiProvider;
  label: string;
  /** Models without tool calling are not in the registry. */
  toolCalling: true;
  /** Null: the provider does not confirm it. */
  imageInput: boolean | null;
  /** Null: the provider does not confirm it. */
  structuredOutput: boolean | null;
  /** US dollars per million tokens, approximate. */
  inputPrice: number;
  /** US dollars per million tokens, approximate. */
  outputPrice: number;
  /** When the capabilities and prices were read from the provider's pages. */
  readOn: string;
}

const READ_ON = "2026-11-24";

const MODELS: readonly AiModel[] = [
  {
    id: "claude-sonnet-5-5",
    provider: "anthropic",
    label: "Claude Sonnet 5.5",
    toolCalling: true,
    imageInput: true,
    structuredOutput: null,
    inputPrice: 2,
    outputPrice: 10,
    readOn: READ_ON,
  },
  {
    id: "claude-haiku-5-5",
    provider: "anthropic",
    label: "Claude Haiku 5.5",
    toolCalling: true,
    imageInput: true,
    structuredOutput: null,
    // Up to 100 thousand tokens of input.
    inputPrice: 0.1,
    outputPrice: 0.5,
    readOn: READ_ON,
  },
  {
    id: "claude-opus-5-5",
    provider: "anthropic",
    label: "Claude Opus 5.5",
    toolCalling: true,
    imageInput: true,
    structuredOutput: null,
    inputPrice: 4,
    outputPrice: 20,
    readOn: READ_ON,
  },
  {
    id: "gpt-6.2-sol",
    provider: "openai",
    label: "GPT-6.2 Sol",
    toolCalling: true,
    imageInput: true,
    structuredOutput: true,
    inputPrice: 2,
    outputPrice: 10,
    readOn: READ_ON,
  },
  {
    id: "gpt-6-luna",
    provider: "openai",
    label: "GPT-6 Luna",
    toolCalling: true,
    imageInput: true,
    structuredOutput: null,
    inputPrice: 0.1,
    outputPrice: 0.5,
    // Its page says it takes images: https://developers.openai.com/api/docs/models/gpt-6-luna
    readOn: "2026-11-25",
  },
  {
    id: "gemini-4-hydrogen",
    provider: "google",
    label: "Gemini 4 Hydrogen",
    toolCalling: true,
    imageInput: true,
    structuredOutput: true,
    inputPrice: 1.5,
    outputPrice: 7.5,
    readOn: READ_ON,
  },
  {
    id: "gemini-3.5-flash-lite",
    provider: "google",
    label: "Gemini 3.5 Flash-Lite",
    toolCalling: true,
    imageInput: true,
    structuredOutput: true,
    inputPrice: 0.3,
    outputPrice: 2.5,
    readOn: READ_ON,
  },
  {
    id: "deepseek-flash",
    provider: "deepseek",
    label: "DeepSeek Flash",
    toolCalling: true,
    imageInput: true,
    structuredOutput: null,
    // Off-peak prices.
    inputPrice: 0.15,
    outputPrice: 0.6,
    readOn: READ_ON,
  },
  {
    id: "deepseek-v4-pro",
    provider: "deepseek",
    label: "DeepSeek V4 Pro",
    toolCalling: true,
    imageInput: false,
    structuredOutput: null,
    // Off-peak prices.
    inputPrice: 0.66,
    outputPrice: 1.98,
    readOn: READ_ON,
  },
];

/**
 * Whether a model takes photos. False too for one whose image input nobody confirmed, and
 * for one that is not in the registry.
 */
export function takesPhotos(provider: AiProvider, id: string): boolean {
  return findModel(provider, id)?.imageInput === true;
}

/** What a photo may take of input, of a JPEG whose long side is at most 1024 pixels. */
export interface PhotoTokens {
  /** Of tokens, the most. */
  most: number;
  /** Where it was read. */
  page: string;
  readOn: string;
}

/**
 * Of what the app sends, by provider. Null: nobody says it. The AI of AUREN reserves what a
 * message may cost, so this is never less than the most.
 */
export const PHOTO_TOKENS: { readonly [provider in AiProvider]: PhotoTokens | null } = {
  // ceil(width / 28) x ceil(height / 28), of 1024 x 1024. Larger ones are made smaller first.
  anthropic: {
    most: 1369,
    page: "https://platform.claude.com/docs/en/build-with-claude/vision",
    readOn: "2026-11-25",
  },
  // ceil(width / 32) x ceil(height / 32) patches (1,024 of 1024 x 1024), times a multiplier
  // that the page gives per model. Its table has no row for gpt-6.2-sol nor gpt-6-luna, so this
  // takes its largest one, 2.46, and one more for the rounding that the page allows.
  openai: {
    most: 2521,
    page: "https://developers.openai.com/api/docs/guides/images-vision",
    readOn: "2026-11-25",
  },
  // The default resolution is 1,120. This is the one of `ultra_high`, which is the most that
  // the page gives for one image, and that this app does not ask for.
  google: {
    most: 2240,
    page: "https://aistudio.google.com/docs/media-resolution",
    readOn: "2026-11-25",
  },
  // "An upper bound of 1024 tokens per image".
  deepseek: {
    most: 1024,
    page: "https://api-docs.deepseek.com/guides/vision/",
    readOn: "2026-11-25",
  },
  openai_compatible: null,
};

/** Of a photo, whoever the provider is. */
export const MOST_PHOTO_TOKENS = Math.max(
  ...Object.values(PHOTO_TOKENS).map((tokens) => tokens?.most ?? 0),
);

/** Where each provider creates keys. Null: not confirmed, or not one page. */
export const KEY_PAGES: { readonly [provider in AiProvider]: string | null } = {
  anthropic: "https://platform.claude.com/settings/keys",
  openai: "https://platform.openai.com/api-keys",
  google: "https://aistudio.google.com/api-keys",
  deepseek: "https://platform.deepseek.com/api_keys",
  openai_compatible: null,
};

/** Empty for `openai_compatible`: its models are typed by hand. */
export function listModels(provider: AiProvider): AiModel[] {
  return MODELS.filter((model) => model.provider === provider);
}

export function findModel(provider: AiProvider, id: string): AiModel | null {
  return listModels(provider).find((model) => model.id === id) ?? null;
}
