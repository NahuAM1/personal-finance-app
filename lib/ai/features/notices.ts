import type { PhotoAiFailure } from "../person-ai";
import type { FeatureFailure } from "./feature-ai";

// What a feature that did answer adds when the person's own AI could not: why, and where to
// fix it. A notice of the response next to what it brings, never an error.

interface OwnAiProblem {
  /** Goes after "porque". */
  why: string;
  /** A sentence that ends with where they fix it. */
  fix: string;
}

const OWN_KEY_FAILED = {
  rejected_key: {
    why: "tu proveedor rechazó la clave que conectaste",
    fix: "Revisala en Configuración.",
  },
  unreadable_key: {
    why: "no pudimos leer la clave que conectaste",
    fix: "Conectala de nuevo en Configuración.",
  },
  model_without_photos: {
    why: "el modelo que conectaste no lee fotos",
    fix: "Podés elegir uno que las lea en Configuración.",
  },
} as const satisfies { readonly [code in PhotoAiFailure["code"]]?: OwnAiProblem };

const OWN_CALL_FAILED = {
  rejected_key: OWN_KEY_FAILED.rejected_key,
  no_credit: {
    why: "tu cuenta del proveedor no tiene crédito",
    fix: "Cargá saldo en su consola o conectá otra IA en Configuración.",
  },
  model_unavailable: {
    why: "tu clave no puede usar el modelo que elegiste",
    fix: "Elegí otro en Configuración.",
  },
  no_tool_support: {
    why: "el modelo que elegiste no puede hacer esta tarea",
    fix: "Elegí otro en Configuración.",
  },
  invalid_base_url: {
    why: "la dirección del servidor que conectaste no es válida",
    fix: "Revisala en Configuración.",
  },
} as const satisfies { readonly [code in FeatureFailure["code"]]?: OwnAiProblem };

function isOneOf<Problems extends object>(problems: Problems, code: string): code is Extract<keyof Problems, string> {
  return Object.hasOwn(problems, code);
}

/** When the app's AI answered because their own key does not work. */
export function standInNotice(ownKeyFailure: PhotoAiFailure | null): string | null {
  if (!ownKeyFailure || !isOneOf(OWN_KEY_FAILED, ownKeyFailure.code)) return null;
  const { why, fix } = OWN_KEY_FAILED[ownKeyFailure.code];
  return `No pudimos usar tu IA porque ${why}, así que respondió la IA de la app. ${fix}`;
}

/** When their own AI was called and failed, and the app wrote what it could without one. */
export function fallbackNotice({ code }: FeatureFailure): string | null {
  if (!isOneOf(OWN_CALL_FAILED, code)) return null;
  const { why, fix } = OWN_CALL_FAILED[code];
  return `No pudimos usar tu IA porque ${why}, así que te mostramos las razones de la app. ${fix}`;
}
