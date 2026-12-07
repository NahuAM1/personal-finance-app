import "server-only";
import { err, ok } from "@/lib/result";
import type { Result } from "@/lib/result";
import type { UserRole } from "@/types/database";
import { planIncludesAppAi } from "./app-ai";
import { appAiUsesOf } from "./app-ai-use";
import type { AppAiRefusal, AppAiUse, AppAiUseRequest, AppAiUses } from "./app-ai-use";
import type { LlmPort } from "./llm-port";
import { takesPhotos } from "./model-registry";
import { readKey } from "./stored-key";
import type { KeyClients, KeyFailure, StoredKey } from "./stored-key";

// Ported from AUREN's src/modules/ai/person-ai.ts, and its `findAi` of
// src/modules/chat/chat-turn-of-web.ts. Unlike AUREN, a key that the person stored and
// that does not work gives way to the app's AI, for a plan that includes it, and says so.

/** What a failure to read the person's own AI says of it. */
export type OwnAiState =
  /** They stored none. */
  | "none"
  /** They stored one that does not work: its provider rejected it, or it cannot be read. */
  | "failed"
  /** Nobody knows whether they have one: the app's must not stand in for it. */
  | "unknown";

/** What answers a person: an AI of their own, or the app's, which each use claims. */
export type PersonAi<Own, Failure> =
  | { paidBy: "person"; own: Own }
  | {
      paidBy: "app";
      appAi: AppAiUses;
      /** Why their own does not answer, to tell them. Null: they have none. */
      ownKeyFailure: Failure | null;
    };

/**
 * Their own when they stored one that works: they may want their own AI, also with a plan
 * that includes the app's. Otherwise the app's, when there is one for them. Whether they
 * may use it today and this month is what the database says when it is claimed.
 */
export function personAi<Own, Failure>(
  stored: Result<Own, Failure>,
  stateOf: (failure: Failure) => OwnAiState,
  appAiUses: () => AppAiUses | null,
): Result<PersonAi<Own, Failure>, Failure> {
  if (stored.ok) return ok({ paidBy: "person", own: stored.value });
  const state = stateOf(stored.error);
  const appAi = state === "unknown" ? null : appAiUses();
  if (!appAi) return stored;
  return ok({ paidBy: "app", appAi, ownKeyFailure: state === "failed" ? stored.error : null });
}

const KEY_STATES = {
  no_key: "none",
  rejected_key: "failed",
  unreadable_key: "failed",
  unavailable: "unknown",
} as const satisfies Readonly<Record<KeyFailure["code"], OwnAiState>>;

export interface AiPerson {
  userId: string;
  /** Of `user.app_metadata`, through `roleFromAppMetadata`. */
  role: UserRole;
}

/**
 * The AI of a person: the key they stored, for every plan; without a key that works, the
 * app's for a premium plan; otherwise why not, which is the failure of their own key.
 */
export async function findPersonAi(
  clients: Pick<KeyClients, "server">,
  { userId, role }: AiPerson,
  appAiUses: () => AppAiUses | null = () => appAiUsesOf(clients.server),
): Promise<Result<PersonAi<StoredKey, KeyFailure>, KeyFailure>> {
  return personAi(
    await readKey(clients, userId),
    ({ code }) => KEY_STATES[code],
    () => (planIncludesAppAi(role) ? appAiUses() : null),
  );
}

/** The person's own model reads no photos, or nobody confirmed that it does. */
export interface PhotoFailure {
  code: "model_without_photos";
}

export type PhotoAiFailure = KeyFailure | PhotoFailure;

/**
 * The AI of a person for a use with a photo, as `findPersonAi` chooses it, but only one that
 * reads photos: for a model of their own that reads none, the app's for a premium plan, which
 * says why; otherwise they are told that their model does not read photos.
 */
export async function findPersonAiForPhotos(
  clients: Pick<KeyClients, "server">,
  person: AiPerson,
  appAiUses: () => AppAiUses | null = () => appAiUsesOf(clients.server),
): Promise<Result<PersonAi<StoredKey, PhotoAiFailure>, PhotoAiFailure>> {
  const appThatSees = (): AppAiUses | null => {
    const app = appAiUses();
    return app && takesPhotos(app.model.provider, app.model.model) ? app : null;
  };
  const found = await findPersonAi(clients, person, appThatSees);
  if (!found.ok || found.value.paidBy === "app") return found;

  const { provider, model } = found.value.own.connection;
  if (takesPhotos(provider, model)) return found;
  const blind: Result<StoredKey, PhotoAiFailure> = err({ code: "model_without_photos" });
  return personAi(
    blind,
    () => "failed",
    () => (planIncludesAppAi(person.role) ? appThatSees() : null),
  );
}

export interface Ran<T> {
  value: T;
  /** It was with the app's AI, and nothing could be charged for it. */
  settledAtZero: boolean;
}

/** Runs what calls the model. The app's is claimed before, and settled however it ends. */
export async function withAi<Own, Failure, T>(
  ai: PersonAi<Own, Failure>,
  use: AppAiUseRequest,
  llm: Pick<LlmPort, "streamChat">,
  run: (
    connection: Own | AppAiUse["connection"],
    llm: Pick<LlmPort, "streamChat">,
  ) => Promise<T>,
): Promise<Result<Ran<T>, AppAiRefusal>> {
  if (ai.paidBy === "person") return ok({ value: await run(ai.own, llm), settledAtZero: false });

  const claimed = await ai.appAi.claim(use);
  if (!claimed.ok) return claimed;
  const { connection, through, settle } = claimed.value;
  let value: T;
  let settledAtZero: boolean;
  try {
    value = await run(connection, through(llm));
  } finally {
    settledAtZero = await settle();
  }
  return ok({ value, settledAtZero });
}
