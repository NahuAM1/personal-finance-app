"use client";

import type { JSX } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useOwnAi } from "@/hooks/use-own-ai";
import { AiSettingsPanel } from "./ai-settings-panel";
import { SETTINGS_TEXTS } from "./texts";

interface AiSettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** "Tu IA", in Configuración: the person's own AI, read each time the window opens. */
export function AiSettingsDialog({ open, onOpenChange }: AiSettingsDialogProps): JSX.Element {
  const { load, view, setView, actions, finish } = useOwnAi(open);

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
          onSaved={finish}
          onDeleted={() => finish(SETTINGS_TEXTS.deleted)}
        />
      </DialogContent>
    </Dialog>
  );
}
