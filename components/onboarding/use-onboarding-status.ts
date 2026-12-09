"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { readOnboarding } from "./onboarding-client";
import type { OnboardingStatus } from "./onboarding-client";

export type OnboardingLoad =
  | { state: "loading" }
  | { state: "failed" }
  | { state: "ready"; status: OnboardingStatus };

export interface OnboardingStatusState {
  load: OnboardingLoad;
  reload: () => void;
}

/** Whether the person completed the onboarding, and whether their plan includes the app's AI. */
export function useOnboardingStatus(): OnboardingStatusState {
  const [load, setLoad] = useState<OnboardingLoad>({ state: "loading" });
  // Only the last reading is shown: an earlier one may arrive later.
  const readings = useRef<number>(0);

  const reload = useCallback((): void => {
    const reading = readings.current + 1;
    readings.current = reading;
    setLoad({ state: "loading" });
    void readOnboarding().then((read) => {
      if (reading !== readings.current) return;
      setLoad(read.ok ? { state: "ready", status: read.value } : { state: "failed" });
    });
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  return { load, reload };
}
