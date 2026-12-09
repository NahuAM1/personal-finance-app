'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { replaceTranscriptionPlaceholder } from '@/public/utils/transcriptionUtils';
import { useToast } from '@/hooks/use-toast';
import { toastAiNotice, toastAiProblem } from '@/components/ai-settings/ai-toasts';
import { routeProblemOf, type RouteProblem } from '@/lib/ai/settings/connect-ai';

const UNAVAILABLE = 'El servicio de IA no está disponible en este momento. Probá de nuevo en unos minutos.';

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
      // The sentence that the route wrote for the person, and the code of a refusal of the AI.
      let problem: RouteProblem = { message: null, code: null };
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
          problem = await routeProblemOf(response);
          throw new Error('Error al procesar la solicitud');
        }
        const data = await response.json();
        onResponseRef.current(data.content);
        // Why their own AI did not understand it, when the app's did.
        if (typeof data.notice === 'string') toastAiNotice(data.notice);
      } catch (err) {
        console.error('[NewMovementSheet] Error sending the voice note:', err);
        toastAiProblem('No se pudo procesar la transacción', problem.message ?? UNAVAILABLE, problem.code);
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
