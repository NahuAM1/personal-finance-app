"use client";

import type { JSX, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { monthlyCost } from "@/lib/ai/key-guide/monthly-cost";
import { findModel } from "@/lib/ai/model-registry";
import type { AiError, DeleteError, ModelError, OwnAi, SavedModel } from "@/lib/ai/settings/ai-form";
import type { Result } from "@/lib/result";
import { cn } from "@/lib/utils";
import { DeleteForm } from "./delete-form";
import { KeyForm } from "./key-form";
import { ModelForm } from "./model-form";
import { FIELD_TEXTS, PROVIDER_NAMES, SETTINGS_TEXTS, formatDollars } from "./texts";

// What AUREN's src/modules/settings/components/ai-group.tsx shows of the person's own AI, in
// one window: what is connected, and changing the key, the model, or deleting the key.

/** What is known of the person's own AI. */
export type OwnAiLoad =
  | { state: "loading" }
  | { state: "unavailable" }
  | { state: "ready"; ownAi: OwnAi | null };

/** What the window shows of what is connected. */
export type PanelView = "summary" | "key" | "model" | "delete";

/** What the window asks the server. */
export interface OwnAiActions {
  saveKey: (formData: FormData) => Promise<Result<SavedModel, AiError>>;
  changeModel: (formData: FormData) => Promise<Result<SavedModel, ModelError>>;
  deleteKey: (formData: FormData) => Promise<Result<"deleted", DeleteError>>;
  reload: () => void;
}

interface AiSettingsPanelProps {
  load: OwnAiLoad;
  view: PanelView;
  onViewChange: (view: PanelView) => void;
  actions: OwnAiActions;
  /** What was stored, said in a sentence. */
  onSaved: (said: string) => void;
  onDeleted: () => void;
}

/** The name of a model, or what identifies it when it is not in the list. */
function modelName({ provider, model }: Pick<OwnAi, "provider" | "model">): string {
  return findModel(provider, model)?.label ?? model;
}

interface RowProps {
  label: string;
  children: ReactNode;
}

function Row({ label, children }: RowProps): JSX.Element {
  return (
    <div className="flex items-start justify-between gap-4 px-4 py-3 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words text-right text-foreground">{children}</dd>
    </div>
  );
}

/** Never the key: only its last characters. */
function KeyStatus({ last4, status }: Pick<OwnAi, "last4" | "status">): JSX.Element {
  const isValid = status === "valid";

  return (
    <span className="inline-flex flex-wrap items-center justify-end gap-2">
      <span aria-hidden>•••• {last4}</span>
      <span className="sr-only">{SETTINGS_TEXTS.keyEnding(last4)}</span>
      <span
        className={cn(
          "rounded-full px-2.5 py-1 text-xs font-medium",
          isValid ? "bg-brand-soft text-primary" : "bg-destructive/10 text-destructive",
        )}
      >
        {isValid ? SETTINGS_TEXTS.valid : SETTINGS_TEXTS.invalid}
      </span>
    </span>
  );
}

interface ConnectionProps {
  ownAi: OwnAi;
  onViewChange: (view: PanelView) => void;
}

function Connection({ ownAi, onViewChange }: ConnectionProps): JSX.Element {
  const { provider, model, baseUrl, last4, status } = ownAi;
  const listed = findModel(provider, model);

  return (
    <div className="flex flex-col gap-4">
      <dl className="divide-y overflow-hidden rounded-md border bg-card">
        <Row label={FIELD_TEXTS.provider}>{PROVIDER_NAMES[provider]}</Row>
        <Row label={FIELD_TEXTS.model}>{modelName({ provider, model })}</Row>
        {baseUrl ? <Row label={FIELD_TEXTS.baseUrl}>{baseUrl}</Row> : null}
        <Row label={FIELD_TEXTS.apiKey}>
          <KeyStatus last4={last4} status={status} />
        </Row>
        {listed ? (
          <Row label="Costo">{FIELD_TEXTS.monthlyCost(formatDollars(monthlyCost(listed)))}</Row>
        ) : null}
      </dl>
      {status === "invalid" ? <p className="text-sm">{SETTINGS_TEXTS.invalidHint}</p> : null}
      <p className="text-sm text-muted-foreground">{SETTINGS_TEXTS.ownFirst}</p>
      <div className="flex flex-col gap-2">
        <Button type="button" onClick={() => onViewChange("key")} className="w-full">
          {SETTINGS_TEXTS.changeKey}
        </Button>
        <Button type="button" variant="outline" onClick={() => onViewChange("model")} className="w-full">
          {SETTINGS_TEXTS.changeModel}
        </Button>
        <Button
          type="button"
          variant="ghost"
          onClick={() => onViewChange("delete")}
          className="w-full text-destructive"
        >
          {SETTINGS_TEXTS.deleteKey}
        </Button>
      </div>
    </div>
  );
}

/** The person's own AI: what is connected, and how to connect, change or delete it. */
export function AiSettingsPanel({
  load,
  view,
  onViewChange,
  actions,
  onSaved,
  onDeleted,
}: AiSettingsPanelProps): JSX.Element {
  if (load.state === "loading") {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        {SETTINGS_TEXTS.loading}
      </p>
    );
  }

  if (load.state === "unavailable") {
    return (
      <div className="flex flex-col gap-3">
        <p role="alert" className="text-sm">
          {SETTINGS_TEXTS.unavailable}
        </p>
        <Button type="button" variant="outline" onClick={actions.reload} className="w-full">
          {SETTINGS_TEXTS.retry}
        </Button>
      </div>
    );
  }

  const { ownAi } = load;
  const saved = ({ provider, model }: SavedModel): void =>
    onSaved(SETTINGS_TEXTS.keySaved(PROVIDER_NAMES[provider], modelName({ provider, model })));

  if (!ownAi) {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-sm">
          <span className="font-medium">{SETTINGS_TEXTS.notConnected}. </span>
          <span className="text-muted-foreground">{SETTINGS_TEXTS.none}</span>
        </p>
        <KeyForm
          label={SETTINGS_TEXTS.addKey}
          initial={null}
          reason={null}
          saveKey={actions.saveKey}
          onSaved={saved}
          onCancel={null}
        />
      </div>
    );
  }

  const toSummary = (): void => onViewChange("summary");
  const { provider, model, baseUrl } = ownAi;

  switch (view) {
    case "key":
      return (
        <KeyForm
          label={SETTINGS_TEXTS.changeKey}
          initial={{ provider, model, baseUrl }}
          reason={null}
          saveKey={actions.saveKey}
          onSaved={saved}
          onCancel={toSummary}
        />
      );
    case "model":
      return (
        <ModelForm
          connection={{ provider, model, baseUrl }}
          changeModel={actions.changeModel}
          saveKey={actions.saveKey}
          onSaved={(changed) => onSaved(SETTINGS_TEXTS.modelSaved(modelName(changed)))}
          onCancel={toSummary}
        />
      );
    case "delete":
      return (
        <DeleteForm
          connection={ownAi}
          deleteKey={actions.deleteKey}
          onDeleted={onDeleted}
          onCancel={toSummary}
        />
      );
    case "summary":
      return <Connection ownAi={ownAi} onViewChange={onViewChange} />;
  }
}
