"use client";

import { useState } from "react";
import type { Result } from "@/lib/result";

export interface SentForm<E> {
  pending: boolean;
  /** Of the last time it was sent. Null before, while it is on its way, and after a success. */
  error: E | null;
  send: (formData: FormData) => void;
  /** What went wrong is over. */
  forget: () => void;
}

/** A form that goes to the server, and what came back. */
export function useSentForm<T, E>(
  request: (formData: FormData) => Promise<Result<T, E>>,
  onSuccess: (value: T) => void,
): SentForm<E> {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<E | null>(null);

  const send = (formData: FormData): void => {
    setPending(true);
    setError(null);
    void request(formData).then((result) => {
      setPending(false);
      if (result.ok) onSuccess(result.value);
      else setError(result.error);
    });
  };

  return { pending, error, send, forget: () => setError(null) };
}
