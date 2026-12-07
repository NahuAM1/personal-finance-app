'use client';

import { Loader2 } from 'lucide-react';
import { MicrophoneComponent } from '@/components/microphone-component';

interface VoicePanelProps {
  processing: boolean;
  transcript: string;
  setTranscript: (transcript: string) => void;
  setTranscriptDone: (done: boolean) => void;
  setHidden: (hidden: boolean) => void;
}

/** "Dictar por voz": the existing recorder inside the sheet, then a processing state. */
export function VoicePanel({
  processing,
  transcript,
  setTranscript,
  setTranscriptDone,
  setHidden,
}: VoicePanelProps) {
  if (processing) {
    return (
      <div
        role='status'
        className='flex min-h-[320px] flex-col items-center justify-center gap-3 rounded-md border bg-background p-6 text-center'
      >
        <Loader2 className='h-8 w-8 animate-spin text-primary motion-reduce:animate-none' aria-hidden='true' />
        <p className='text-title-sm text-foreground'>Procesando tu mensaje…</p>
      </div>
    );
  }

  return (
    <MicrophoneComponent
      transcript={transcript}
      setTranscript={setTranscript}
      setHidden={setHidden}
      setTranscriptDone={setTranscriptDone}
    />
  );
}
