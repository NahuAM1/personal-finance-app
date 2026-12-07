import type { DictationProblem } from "./dictation";
import type { FeatureFailure } from "./feature-ai";
import type { PhotoProblem } from "./receipt-scan";

// What the routes of the features answer when they cannot do it: `{ error }`, which the
// clients already show, with an HTTP status. A refusal of the AI adds its `code`, which a
// client may act on (such as offering to connect the person's own AI); never a provider's.

export interface FeatureReply {
  status: number;
  error: string;
  /** Only of a refusal of the AI. */
  code?: FeatureFailure["code"];
}

type AiRefusalReply = Omit<FeatureReply, "code">;

/** The same as lib/ai/http.ts, which the gateway answers. */
const UNAVAILABLE = "El servicio de IA no está disponible en este momento. Probá de nuevo en unos minutos.";

// Whatever their own AI, connected or fixed, would get past says where to connect it.
const REPLIES: { readonly [code in Exclude<FeatureFailure["code"], "invalid_output">]: AiRefusalReply } = {
  no_key: {
    status: 403,
    error: "Para usar esta función, conectá tu propia IA en Configuración o pasate a Premium.",
  },
  rejected_key: {
    status: 403,
    error: "Tu proveedor de IA rechazó la clave que conectaste. Revisala o conectá otra en Configuración.",
  },
  unreadable_key: {
    status: 403,
    error: "No pudimos leer la clave de IA que conectaste. Conectala de nuevo en Configuración.",
  },
  model_without_photos: {
    status: 422,
    error: "El modelo de IA que conectaste no lee fotos. Conectá uno que las lea en Configuración.",
  },
  not_allowed: {
    status: 403,
    error: "Tu plan no incluye la IA de la app. Conectá tu propia IA en Configuración.",
  },
  daily_limit: {
    status: 429,
    error: "Llegaste al límite diario de la IA de la app. Probá de nuevo mañana o conectá tu propia IA en Configuración.",
  },
  month_limit: {
    status: 503,
    error: "La IA de la app no está disponible por el resto del mes. Podés conectar tu propia IA en Configuración.",
  },
  unavailable: { status: 503, error: UNAVAILABLE },
  no_credit: {
    status: 402,
    error: "Tu cuenta del proveedor de IA no tiene crédito. Cargá saldo en su consola y probá de nuevo.",
  },
  model_unavailable: {
    status: 502,
    error: "Tu clave no puede usar el modelo de IA que elegiste. Elegí otro en Configuración.",
  },
  no_tool_support: {
    status: 502,
    error: "El modelo de IA que elegiste no puede hacer esta tarea. Elegí otro en Configuración.",
  },
  invalid_base_url: {
    status: 502,
    error: "La dirección del servidor de IA que cargaste no es válida. Revisala en Configuración.",
  },
  timed_out: { status: 504, error: "La IA tardó demasiado en responder. Probá de nuevo." },
};

/** `invalidOutput`: what the feature says when the model did not answer as asked. */
export function replyTo({ code }: FeatureFailure, invalidOutput: string): FeatureReply {
  const reply = code === "invalid_output" ? { status: 502, error: invalidOutput } : REPLIES[code];
  return { ...reply, code };
}

const PHOTO_PROBLEMS: { readonly [code in PhotoProblem["code"]]: FeatureReply } = {
  // What the route answered before.
  no_photo: { status: 400, error: "No image provided" },
  photo_too_large: { status: 413, error: "La foto es demasiado grande. Probá con otra." },
  unsupported_photo: {
    status: 415,
    error: "La foto tiene que ser JPG, PNG o WebP. Probá sacarla de nuevo con la cámara.",
  },
};

export function photoProblemReply({ code }: PhotoProblem): FeatureReply {
  return PHOTO_PROBLEMS[code];
}

const DICTATION_PROBLEMS: { readonly [code in DictationProblem["code"]]: FeatureReply } = {
  empty: { status: 400, error: "No escuchamos nada. Probá de nuevo." },
  too_long: { status: 413, error: "El mensaje es demasiado largo. Probá con uno más corto." },
};

export function dictationProblemReply({ code }: DictationProblem): FeatureReply {
  return DICTATION_PROBLEMS[code];
}
