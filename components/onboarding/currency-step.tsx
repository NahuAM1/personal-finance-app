"use client";

import type { JSX, ReactNode } from "react";
import { CurrencySelect } from "@/components/currency/currency-select";
import { ReconversionProgress } from "@/components/currency/reconversion-progress";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ARS_RATE_TYPES, ARS_RATE_TYPE_LABELS } from "@/lib/currency/currencies";
import { StepLayout } from "./onboarding-shell";
import { ONBOARDING_TEXTS } from "./texts";
import { useCurrencyChoice } from "./use-currency-choice";
import type { CurrencyChoice } from "./use-currency-choice";

const TEXTS = ONBOARDING_TEXTS.currency;

interface CurrencyStepViewProps {
  choice: CurrencyChoice;
  /** How a reconversion of the history is going, when one runs. */
  progress: ReactNode;
  onContinue: () => void;
}

/** Step 1: the base currency and the rate type of the dollar, with what the person has. */
export function CurrencyStepView({ choice, progress, onContinue }: CurrencyStepViewProps): JSX.Element {
  const { baseCurrency, rateType, isReconverting, savingRateType, pendingBase } = choice;
  const footer = (
    <Button type="button" size="lg" onClick={onContinue} disabled={savingRateType} className="w-full">
      {ONBOARDING_TEXTS.continue}
    </Button>
  );

  return (
    <StepLayout title={TEXTS.title} intro={TEXTS.intro} footer={footer}>
      {progress}
      <div className="min-w-0 space-y-2">
        <Label htmlFor="onboarding-base-currency">{TEXTS.base}</Label>
        <CurrencySelect
          id="onboarding-base-currency"
          value={baseCurrency}
          onChange={choice.chooseBase}
          disabled={isReconverting}
          className="w-full"
          aria-label={TEXTS.base}
        />
        <p className="text-label font-normal text-muted-foreground">{TEXTS.baseHint}</p>
      </div>
      <div className="min-w-0 space-y-2">
        <Label htmlFor="onboarding-rate-type">{TEXTS.rateType}</Label>
        <Select value={rateType} onValueChange={choice.chooseRateType} disabled={savingRateType || isReconverting}>
          <SelectTrigger id="onboarding-rate-type" className="w-full">
            <SelectValue placeholder={TEXTS.ratePlaceholder} />
          </SelectTrigger>
          <SelectContent>
            {ARS_RATE_TYPES.map((type) => (
              <SelectItem key={type} value={type}>
                {ARS_RATE_TYPE_LABELS[type]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-label font-normal text-muted-foreground">{TEXTS.rateHint}</p>
      </div>

      <AlertDialog open={pendingBase !== null} onOpenChange={(open) => (open ? null : choice.cancelBase())}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{TEXTS.confirmTitle(pendingBase ?? "")}</AlertDialogTitle>
            <AlertDialogDescription>{TEXTS.confirmBody(pendingBase ?? "", baseCurrency)}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{TEXTS.cancel}</AlertDialogCancel>
            <AlertDialogAction onClick={choice.confirmBase}>{TEXTS.confirm}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </StepLayout>
  );
}

export function CurrencyStep({ onContinue }: { onContinue: () => void }): JSX.Element {
  const choice = useCurrencyChoice();
  return <CurrencyStepView choice={choice} progress={<ReconversionProgress />} onContinue={onContinue} />;
}
