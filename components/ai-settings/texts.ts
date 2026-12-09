import type { GuideStep, GuidedProvider } from "@/lib/ai/key-guide/guided-providers";
import { MONTH_DAYS, MONTH_USES } from "@/lib/ai/key-guide/monthly-cost";
import type { AiProvider } from "@/lib/ai/model-registry";
import type { AiErrors } from "@/lib/ai/settings/ai-form";

// The copy of AUREN's messages/es.json (keyGuide, onboarding.ai, settings.ai and their errors)
// in this app's Spanish, which uses vos.

export const APP_NAME = "Personal Wallet";

const LOCALE = "es-AR";

/** Dollars with two decimals, as the app shows money: 0,48. */
export function formatDollars(amount: number): string {
  return new Intl.NumberFormat(LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(
    amount,
  );
}

/** A price per million tokens: whole when it is, else with two decimals. */
export function formatPrice(price: number): string {
  return new Intl.NumberFormat(LOCALE, {
    minimumFractionDigits: Number.isInteger(price) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(price);
}

export function formatCount(count: number): string {
  return new Intl.NumberFormat(LOCALE, { useGrouping: "always" }).format(count);
}

/** The day that the prices were read, of a date as the registry writes it. */
export function formatReadOn(readOn: string): string {
  return new Intl.DateTimeFormat(LOCALE, { dateStyle: "medium", timeZone: "UTC" }).format(
    new Date(`${readOn}T12:00:00Z`),
  );
}

export const PROVIDER_NAMES: { readonly [provider in AiProvider]: string } = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  google: "Google",
  deepseek: "DeepSeek",
  openai_compatible: "Otro (compatible con OpenAI)",
};

interface ProviderText {
  name: string;
  about: string;
}

export const GUIDED_PROVIDER_TEXTS: { readonly [provider in GuidedProvider]: ProviderText } = {
  anthropic: {
    name: "Claude, de Anthropic",
    about: "De las más económicas. Se carga crédito por adelantado y te va a pedir una tarjeta.",
  },
  openai: {
    name: "GPT, de OpenAI",
    about:
      "La empresa de ChatGPT, pero tu suscripción de ChatGPT no sirve: esto se paga aparte. Crédito por adelantado, desde US$5.",
  },
  google: {
    name: "Gemini, de Google",
    about:
      "Su clave gratis no es para datos personales: leé el aviso. Con el pago activado, desde US$5 por adelantado.",
  },
  deepseek: {
    name: "DeepSeek",
    about:
      "Guarda los datos en China y, según su política, puede usarlos para entrenar sus modelos. Se carga saldo por adelantado, y en sus horas pico cuesta el doble.",
  },
};

interface StepText {
  title: string;
  detail: string;
}

const COPY_KEY = {
  title: "Copiá la clave",
  detail:
    "Copiala entera apenas la crees: es posible que no puedas volver a verla. No la compartas con nadie: quien la tenga puede gastar tu crédito.",
};

export const STEP_TEXTS: {
  readonly [provider in GuidedProvider]: { readonly [step in GuideStep]: StepText };
} = {
  anthropic: {
    open: {
      title: "Abrí la consola de Claude",
      detail: "Creá una cuenta o iniciá sesión si ya tenés una.",
    },
    credit: {
      title: "Cargá crédito",
      detail:
        "En la página de facturación, tocá «Buy credits», escribí cuánto querés cargar y confirmá. Te va a pedir una tarjeta. El crédito no se devuelve y vence al año: empezá con poco.",
    },
    create: {
      title: "Creá la clave",
      detail: `Tocá «Create key» y ponele un nombre, por ejemplo ${APP_NAME}. En «Linked account», elegite a vos. Elegí un solo espacio de trabajo: sin eso, no funciona acá. Como vencimiento, elegí «Never» o vas a tener que cambiarla cuando venza.`,
    },
    copy: COPY_KEY,
  },
  openai: {
    open: {
      title: "Abrí la plataforma de OpenAI",
      detail:
        "Creá una cuenta o iniciá sesión si ya tenés una. La suscripción de ChatGPT es otra cosa: no incluye esto.",
    },
    credit: {
      title: "Cargá crédito",
      detail:
        "En la página de facturación, tocá «Add payment details» y completá los datos de pago. El mínimo es US$5. Mirá «Use auto-reload»: viene activado y te vuelve a cobrar cuando queda poco crédito, pero podés desactivarlo. El crédito vence al año.",
    },
    create: {
      title: "Creá la clave",
      detail: `En la página de claves, creá una nueva y ponele un nombre, por ejemplo ${APP_NAME}.`,
    },
    copy: COPY_KEY,
  },
  google: {
    open: {
      title: "Abrí Google AI Studio",
      detail:
        "Entrá con tu cuenta de Google y aceptá sus condiciones. Si es tu primera vez, te crea un proyecto y una clave.",
    },
    credit: {
      title: "Activá el pago",
      detail:
        "Buscá tu proyecto y, en la columna «Billing Tier», tocá «Set up billing». Te va a pedir tu país, tus datos y un medio de pago. El mínimo por adelantado es US$5. Sin este paso, la clave es la gratis, con las condiciones del aviso.",
    },
    create: {
      title: "Creá la clave",
      detail:
        "En la página «API Keys», tocá «Create API key» en el proyecto con el pago activado. Si ya te creó una clave en ese proyecto, usá esa.",
    },
    copy: {
      title: "Copiá la clave",
      detail: "Copiala entera. No la compartas con nadie: quien la tenga puede gastar tu crédito.",
    },
  },
  deepseek: {
    open: {
      title: "Abrí la plataforma de DeepSeek",
      detail: "Creá una cuenta o iniciá sesión si ya tenés una.",
    },
    credit: {
      title: "Cargá saldo",
      detail: "En la página de recarga, cargá saldo. Te va a pedir un medio de pago: empezá con poco.",
    },
    create: {
      title: "Creá la clave",
      detail: `En la página de claves, creá una nueva y ponele un nombre, por ejemplo ${APP_NAME}.`,
    },
    copy: {
      ...COPY_KEY,
      detail: COPY_KEY.detail.replace("tu crédito", "tu saldo"),
    },
  },
};

export const GUIDE_TEXTS = {
  whatIsIt: {
    title: "¿Qué es una clave API?",
    text: `Es como una contraseña que le permite a ${APP_NAME} usar una IA a tu nombre. La creás en la página de la empresa de esa IA y le pagás a ella lo que uses, no a ${APP_NAME}.`,
  },
  choose: {
    title: "Elegí una IA",
    legend: "IA que querés usar",
    recommended: "Recomendada para empezar",
    cost: (amount: string): string => `Aprox. US$${amount} por mes (estimado)`,
    hasKey: "Ya tengo una clave",
    advanced: "Opciones avanzadas",
    next: "Ver los pasos",
    incomplete: "Elegí una IA para ver los pasos.",
  },
  googleNotice: {
    title: "Antes de usar la clave gratis de Google",
    text: `Según sus condiciones, Google usa lo que enviás con la clave gratis para mejorar sus productos, puede leerlo una persona y no tenés que enviar datos sensibles, confidenciales ni personales. Tus finanzas en ${APP_NAME} lo son.`,
    paid: "Activá el pago en tu cuenta de Google antes de usarla acá: con el pago, Google dice que no usa tus mensajes para mejorar sus productos. En el Espacio Económico Europeo, Suiza y el Reino Unido, sus condiciones lo exigen.",
    link: "Leer las condiciones de Google",
  },
  guide: {
    title: (provider: string): string => `Conseguí tu clave de ${provider}`,
    intro: (count: number, provider: string): string =>
      `Son ${count} pasos, en la página de ${provider}. Cada enlace se abre en otra pestaña: volvé acá para seguir.`,
    progress: (done: number, total: number): string => `${done} de ${total} pasos hechos`,
    done: "Hecho",
    markDone: (step: string): string => `Hecho: ${step}`,
    openPage: (site: string): string => `Abrir ${site}`,
    newTab: "(se abre en otra pestaña)",
    next: "Pegar mi clave",
    another: "Elegir otra IA",
  },
  key: {
    title: "Pegá tu clave",
    advancedTitle: "Opciones avanzadas",
    direct: "Pegala acá. Si empieza de una forma que conocemos, te decimos de qué empresa es.",
    using: (provider: string, model: string): string => `Vas a usar ${provider} · ${model}.`,
    askProvider: "¿De qué empresa es tu clave?",
    recognized: (provider: string, model: string): string =>
      `Parece una clave de ${provider}. Vas a usar ${model}.`,
    ofAnother: (recognized: string, chosen: string): string =>
      `Esta clave parece de ${recognized} y elegiste ${chosen}. No la vamos a enviar a ${chosen}.`,
    useRecognized: (recognized: string): string => `Usar ${recognized}`,
    ofAnotherError:
      "Esta clave parece de otra empresa, así que no la enviamos. Cambiá la empresa o pegá otra clave.",
    steps: "Ver los pasos para conseguirla",
    another: "Elegir otra IA",
    backToGuide: "Volver a la guía",
  },
  trouble: {
    keyRejected: (provider: string): string =>
      `Qué hacer: copiala otra vez, entera y sin espacios. Si sigue igual, creá otra clave en la página de ${provider} y pegala acá.`,
    keyRejectedAnthropic:
      "Qué hacer: copiala otra vez, entera y sin espacios. Si sigue igual, creá otra en la página de Anthropic: con un solo espacio de trabajo y sin vencimiento.",
    keyWithoutCredit: (provider: string): string =>
      `Qué hacer: cargá crédito en la página de ${provider}, esperá unos minutos y volvé a probar con la misma clave.`,
    providerUnavailable: (provider: string): string =>
      `Qué hacer: esperá unos minutos y volvé a probar con la misma clave. Si sigue igual, mirá en la página de ${provider} si tu cuenta tiene algún aviso.`,
  },
} as const;

/** The month of the estimates, in words, next to what it costs. */
export function costNote(readOn: string): string {
  const { chat, dictation, receipt_scan: receipts, shopping_recommendations: advice } = MONTH_USES;
  const perDay = (perMonth: number): string => formatCount(perMonth / MONTH_DAYS);
  return `Calculamos el mes con ${perDay(chat.perMonth)} mensajes por día al asistente (unos ${formatCount(chat.readTokens)} tokens leídos y ${formatCount(chat.writtenTokens)} escritos en cada uno), ${perDay(dictation.perMonth)} dictados por día, ${receipts.perMonth} tickets escaneados y ${advice.perMonth} recomendaciones de compra por mes, con los precios del ${formatReadOn(readOn)}. Un token es un pedacito de palabra. Lo que pagues depende de cuánto la uses.`;
}

export const FIELD_TEXTS = {
  provider: "Proveedor",
  model: "Modelo",
  chooseModel: "Elegí un modelo",
  price: (input: string, output: string, date: string): string =>
    `US$${input} por millón de tokens de entrada y US$${output} por millón de salida (precios del ${date}). Lo paga tu cuenta del proveedor.`,
  monthlyCost: (amount: string): string => `Aprox. US$${amount} por mes (estimado).`,
  modelName: "Nombre del modelo",
  modelNameHint: "Como lo escribe tu proveedor. Tiene que poder usar herramientas.",
  baseUrl: "Dirección de la API",
  baseUrlHint: "Por ejemplo: https://api.ejemplo.com/v1",
  apiKey: "Clave API",
  apiKeyHint: "Después solo vas a ver sus últimos 4 caracteres. La guardamos cifrada.",
  showKey: "Mostrar la clave",
  hideKey: "Ocultar la clave",
  keyPage: "¿Cómo consigo una clave?",
  pending: "Comprobando tu clave…",
  pendingNote: "Le hacemos una consulta mínima a tu proveedor. Puede tardar hasta 20 segundos.",
} as const;

export const FIELD_ERRORS: {
  readonly [code in NonNullable<AiErrors[keyof AiErrors]>]: string;
} = {
  provider_required: "Elegí un proveedor.",
  model_required: "Elegí un modelo.",
  model_name_required: "Escribí el nombre del modelo.",
  model_name_invalid: "Revisá el nombre del modelo: va sin espacios ni acentos.",
  model_unavailable: "Tu clave no puede usar este modelo. Elegí otro o revisá tu cuenta del proveedor.",
  model_without_tools: `Este modelo no puede usar herramientas, y ${APP_NAME} las necesita. Elegí otro.`,
  base_url_required: "Escribí la dirección de la API.",
  base_url_invalid: "Revisá la dirección: no parece correcta.",
  base_url_not_https: "La dirección tiene que empezar con https://.",
  base_url_unreachable: "No podemos usar esa dirección. Revisá que esté bien escrita y que sea pública.",
  base_url_not_api: "En esa dirección no respondió una API compatible con OpenAI.",
  key_required: "Pegá tu clave.",
  key_rejected: "El proveedor no aceptó esta clave. Copiala otra vez o creá una nueva.",
  key_of_another_provider:
    "Esta clave parece de otra empresa, así que no la enviamos. Cambiá la empresa o pegá otra clave.",
};

export function fieldErrorText(code: AiErrors[keyof AiErrors]): string | null {
  return code === null ? null : FIELD_ERRORS[code];
}

/** What went wrong with the request, not with a field. */
export const REQUEST_ERRORS = {
  unexpected: "Algo salió mal de nuestro lado. Volvé a intentarlo en un momento.",
  connection: "No pudimos conectarnos. Revisá tu conexión y volvé a intentarlo.",
  key_without_credit:
    "Tu cuenta del proveedor no tiene crédito o llegó a su límite. Revisala allá y volvé a probar.",
  provider_unavailable:
    "El proveedor no respondió a tiempo. No guardamos tu clave: volvé a probar en unos minutos.",
  rate_limited: "Probaste muchas claves seguidas. Esperá unos minutos y volvé a intentarlo.",
} as const;

/** The same, when it was the model that changed, with the key that is stored. */
export const MODEL_ERRORS = {
  ...REQUEST_ERRORS,
  provider_unavailable:
    "El proveedor no respondió a tiempo. Tu modelo sigue siendo el mismo: volvé a probar en unos minutos.",
  key_unreadable: "No pudimos leer la clave que guardaste. Pegala otra vez para usar este modelo.",
  key_refused: "Tu proveedor ya no acepta la clave que guardaste. Pegá otra para usar este modelo.",
  address_unusable:
    "No pudimos usar la dirección de la API que guardaste. Revisala en «Cambiar clave».",
  changed_elsewhere: "Tu IA cambió en otra pestaña. Cerrá y volvé a abrir esta ventana para ver la actual.",
} as const;

export const SETTINGS_TEXTS = {
  /** The row of Configuración, and the title of its window. */
  title: "Tu IA",
  description: `La IA que usan el asistente, el escaneo de tickets, el dictado de movimientos y las recomendaciones de compra.`,
  loading: "Cargando tu IA…",
  unavailable: "No pudimos ver qué IA tenés conectada. Volvé a intentarlo en un momento.",
  retry: "Reintentar",
  notConnected: "Sin conectar",
  none: `Todavía no conectaste una IA propia. Si tu plan es Premium, ${APP_NAME} usa la suya, con un límite por día. Con tu propia clave, la usás sin ese límite y pagás lo que consuma.`,
  ownFirst: "Mientras tengas una clave guardada, usamos la tuya, también si tu plan incluye la IA de la app.",
  keyEnding: (last4: string): string => `Termina en ${last4}`,
  valid: "Válida",
  invalid: "Rechazada",
  invalidHint: "Tu proveedor dejó de aceptar esta clave. Cambiala para volver a usar tu IA.",
  addKey: "Conectar una IA",
  changeKey: "Cambiar clave",
  changeModel: "Cambiar modelo",
  deleteKey: "Eliminar clave",
  cancel: "Cancelar",
  keyNote: "La clave que guardaste sigue en uso hasta que comprobemos la nueva.",
  keySubmit: "Validar y guardar",
  keySaved: (provider: string, model: string): string =>
    `Tu clave funciona y quedó guardada: ${provider} · ${model}.`,
  modelNote: "Usamos la clave que ya guardaste. Para cambiar de proveedor, cambiá la clave.",
  modelSubmit: "Comprobar y guardar",
  modelPending: "Comprobando el modelo…",
  modelSaved: (model: string): string => `Guardamos el modelo: ${model}.`,
  confirmDelete: {
    title: "¿Eliminar tu clave?",
    body: (last4: string): string =>
      `Eliminamos la clave que guardaste, la que termina en ${last4}. Desde ese momento, si tu plan es Premium responde la IA de la app; si no, las funciones de IA te van a pedir que conectes una.`,
    provider:
      "La clave sigue existiendo en la página de tu proveedor. Si no la usás en otro lugar, eliminala también allá.",
    submit: "Eliminar mi clave",
    pending: "Eliminando tu clave…",
  },
  deleted: "Eliminamos tu clave.",
  deleteChanged: MODEL_ERRORS.changed_elsewhere,
} as const;
