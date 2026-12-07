"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { JSX } from "react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AiSettingsPanel } from "./ai-settings-panel";
import type { OwnAiActions, OwnAiLoad, PanelView } from "./ai-settings-panel";
import { changeModel, deleteKey, readOwnAi, saveKey } from "./own-ai-client";
import { SETTINGS_TEXTS } from "./texts";

interface AiSettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** "Tu IA", in Configuración: the person's own AI, read each time the window opens. */
export function AiSettingsDialog({ open, onOpenChange }: AiSettingsDialogProps): JSX.Element {
  const [load, setLoad] = useState<OwnAiLoad>({ state: "loading" });
  const [view, setView] = useState<PanelView>("summary");
  // Only the last reading is shown: an earlier one may arrive later.
  const readings = useRef(0);

  const reload = useCallback((): void => {
    const reading = readings.current + 1;
    readings.current = reading;
    setLoad({ state: "loading" });
    void readOwnAi().then((read) => {
      if (reading !== readings.current) return;
      setLoad(read.ok ? { state: "ready", ownAi: read.value } : { state: "unavailable" });
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    setView("summary");
    reload();
  }, [open, reload]);

  const actions: OwnAiActions = { saveKey, changeModel, deleteKey, reload };
  const done = (said: string): void => {
    toast.success(said);
    setView("summary");
    reload();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{SETTINGS_TEXTS.title}</DialogTitle>
          <DialogDescription>{SETTINGS_TEXTS.description}</DialogDescription>
        </DialogHeader>
        <AiSettingsPanel
          load={load}
          view={view}
          onViewChange={setView}
          actions={actions}
          onSaved={done}
          onDeleted={() => done(SETTINGS_TEXTS.deleted)}
        />
      </DialogContent>
    </Dialog>
  );
}
