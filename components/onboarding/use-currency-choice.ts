"use client";

import { useState } from "react";
import { toast } from "sonner";
import { useCurrency } from "@/hooks/use-currency";
import { isArsRateType, isSupportedCurrency } from "@/lib/currency/currencies";
import type { ArsRateType } from "@/types/database";
import { ONBOARDING_TEXTS } from "./texts";

// What components/currency/currency-settings-dialog.tsx does with the base currency and the rate
// type, without its window. The base currency changes only through the reconversion of
// CurrencyProvider, after the person confirms it.

const TEXTS = ONBOARDING_TEXTS.currency;

export interface CurrencyChoice {
  baseCurrency: string;
  rateType: ArsRateType;
  isReconverting: boolean;
  savingRateType: boolean;
  /** The base currency waiting for the person's confirmation. */
  pendingBase: string | null;
  chooseBase: (next: string) => void;
  chooseRateType: (next: string) => void;
  confirmBase: () => void;
  cancelBase: () => void;
}

export function useCurrencyChoice(): CurrencyChoice {
  const { baseCurrency, rateType, setRateType, isReconverting, startBaseChange } = useCurrency();
  const [pendingBase, setPendingBase] = useState<string | null>(null);
  const [savingRateType, setSavingRateType] = useState<boolean>(false);

  const chooseBase = (next: string): void => {
    if (!isSupportedCurrency(next) || next === baseCurrency) return;
    setPendingBase(next);
  };

  const saveRateType = async (next: ArsRateType): Promise<void> => {
    setSavingRateType(true);
    try {
      await setRateType(next);
      toast.success(TEXTS.rateSaved);
    } catch {
      toast.error(TEXTS.rateFailed);
    } finally {
      setSavingRateType(false);
    }
  };

  const chooseRateType = (next: string): void => {
    if (!isArsRateType(next) || next === rateType) return;
    void saveRateType(next);
  };

  const confirmBase = (): void => {
    const target = pendingBase;
    setPendingBase(null);
    if (target) void startBaseChange(target);
  };

  return {
    baseCurrency,
    rateType,
    isReconverting,
    savingRateType,
    pendingBase,
    chooseBase,
    chooseRateType,
    confirmBase,
    cancelBase: () => setPendingBase(null),
  };
}
