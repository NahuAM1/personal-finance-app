'use client';

import type { GeneralQuestionPayload } from '@/types/agent';

interface GeneralAnswerDisplayProps {
  payload: GeneralQuestionPayload;
}

export function GeneralAnswerDisplay({ payload }: GeneralAnswerDisplayProps) {
  return (
    <p className="mt-1 text-sm leading-relaxed text-foreground">
      {payload.answer}
    </p>
  );
}
