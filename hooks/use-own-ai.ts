"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import type { OwnAiActions, OwnAiLoad, PanelView } from "@/components/ai-settings/ai-settings-panel";
import { changeModel, deleteKey, readOwnAi, saveKey } from "@/components/ai-settings/own-ai-client";
import type { OwnAi, RequestFailure } from "@/lib/ai/settings/ai-form";
import type { Result } from "@/lib/result";

// The person's own AI, as the window "Tu IA" of Configuración and the AI step of the onboarding
// read it: once on opening, again after each change, and only the last reading is shown.

export type ReadOwnAi = () => Promise<Result<OwnAi | null, RequestFailure>>;

/** Where a session of the own AI shows what it knows. */
export interface OwnAiPorts {
  read: ReadOwnAi;
  showLoad: (load: OwnAiLoad) => void;
  showView: (view: PanelView) => void;
  /** What was stored or deleted, said to the person. */
  notify: (said: string) => void;
}

export interface OwnAiSession {
  /** What is connected, read again. */
  open: () => void;
  reload: () => void;
  /** After a change: say it, and show what is connected, read again. */
  finish: (said: string) => void;
}

export function ownAiSession({ read, showLoad, showView, notify }: OwnAiPorts): OwnAiSession {
  // Only the last reading is shown: an earlier one may arrive later.
  let readings = 0;

  const reload = (): void => {
    readings += 1;
    const reading = readings;
    showLoad({ state: "loading" });
    void read().then((result) => {
      if (reading !== readings) return;
      showLoad(result.ok ? { state: "ready", ownAi: result.value } : { state: "unavailable" });
    });
  };

  return {
    open: (): void => {
      showView("summary");
      reload();
    },
    reload,
    finish: (said: string): void => {
      notify(said);
      showView("summary");
      reload();
    },
  };
}

export interface OwnAiState {
  load: OwnAiLoad;
  view: PanelView;
  setView: (view: PanelView) => void;
  actions: OwnAiActions;
  finish: (said: string) => void;
}

function notify(said: string): void {
  toast.success(said);
}

/** The person's own AI, read each time `active` turns true. */
export function useOwnAi(active: boolean, read: ReadOwnAi = readOwnAi): OwnAiState {
  const [load, setLoad] = useState<OwnAiLoad>({ state: "loading" });
  const [view, setView] = useState<PanelView>("summary");
  const session = useMemo(
    () => ownAiSession({ read, showLoad: setLoad, showView: setView, notify }),
    [read],
  );

  useEffect(() => {
    if (!active) return;
    session.open();
  }, [active, session]);

  const actions = useMemo<OwnAiActions>(
    () => ({ saveKey, changeModel, deleteKey, reload: session.reload }),
    [session],
  );
  const finish = useCallback((said: string): void => session.finish(said), [session]);

  return { load, view, setView, actions, finish };
}
