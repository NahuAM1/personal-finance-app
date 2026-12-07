'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { replaceTranscriptionPlaceholder } from '@/public/utils/transcriptionUtils';
import { useToast } from '@/hooks/use-toast';

const UNAVAILABLE = 'El servicio de IA no está disponible en este momento. Probá de nuevo en unos minutos.';

/** The sentence that the route wrote for the person, when it wrote one. */
async function routeErrorOf(response: Response): Promise<string | null> {
  try {
    const body: { error?: string } | null = await response.json();
    return typeof body?.error === 'string' && body.error.trim() !== '' ? body.error : null;
  } catch {
    return null;
  }
}

/**
 * Voice entry of the sheet: same request, toasts and error handling as VoiceChat. The microphone
 * fills `transcript`; when the recording stops, the text goes to /api/transcribe-transaction and
 * the raw `content` of the response reaches `onResponse`.
 */
export function useVoiceTransaction(onResponse: (content: string) => void) {
  const [recorderOpen, setRecorderOpen] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [transcriptDone, setTranscriptDone] = useState(false);
  const [processing, setProcessing] = useState(false);
  const { toast } = useToast();

  const onResponseRef = useRef(onResponse);
  onResponseRef.current = onResponse;
  const toastRef = useRef(toast);
  toastRef.current = toast;
  // A late speech result after "stop" must not send the note twice.
  const sendingRef = useRef(false);

  useEffect(() => {
    if (!transcript || !transcriptDone || sendingRef.current) return;
    sendingRef.current = true;

    const send = async () => {
      setProcessing(true);
      let routeError: string | null = null;
      try {
        toastRef.current({
          title: 'Procesando',
          description: 'La transacción se esta procesando, por favor aguarde un instante',
          variant: 'info',
        });
        const response = await fetch('/api/transcribe-transaction', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: replaceTranscriptionPlaceholder(transcript) }),
        });
        if (!response.ok) {
          routeError = await routeErrorOf(response);
          throw new Error('Error al procesar la solicitud');
        }
        const data = await response.json();
        onResponseRef.current(data.content);
        // Why their own AI did not understand it, when the app's did.
        if (typeof data.notice === 'string') {
          toastRef.current({ title: 'Aviso', description: data.notice, variant: 'info' });
        }
      } catch (err) {
        console.error('[NewMovementSheet] Error sending the voice note:', err);
        toastRef.current({
          title: 'No se pudo procesar la transacción',
          description: routeError ?? UNAVAILABLE,
          variant: 'destructive',
        });
      } finally {
        sendingRef.current = false;
        setTranscriptDone(false);
        setTranscript('');
        setProcessing(false);
      }
    };
    void send();
  }, [transcript, transcriptDone]);

  /** Shows the recorder with a clean state (a previous empty recording must not auto-send). */
  const openRecorder = useCallback(() => {
    setTranscript('');
    setTranscriptDone(false);
    setRecorderOpen(true);
  }, []);

  /** MicrophoneComponent hides itself with `setHidden(true)` on stop and on close. */
  const setRecorderHidden = useCallback((hidden: boolean) => setRecorderOpen(!hidden), []);

  return {
    recorderOpen,
    // True from "stop" on, so the form does not flash back before the request starts.
    processing: processing || (transcriptDone && transcript !== ''),
    transcript,
    setTranscript,
    setTranscriptDone,
    openRecorder,
    setRecorderHidden,
  };
}
