'use client';

import { useEffect, useState } from 'react';
import { replaceTranscriptionPlaceholder } from '@/public/utils/transcriptionUtils';
import { MicrophoneComponent } from '@/components/microphone-component';
import { Button } from './ui/button';
import { Card } from './ui/card';
import CircularProgress from '@mui/material/CircularProgress';
import { useToast } from '@/hooks/use-toast';
import { toastAiNotice, toastAiProblem } from '@/components/ai-settings/ai-toasts';
import { routeProblemOf, type RouteProblem } from '@/lib/ai/settings/connect-ai';

const UNAVAILABLE = 'El servicio de IA no está disponible en este momento. Probá de nuevo en unos minutos.';

interface VoiceChatProps {
  onResponse?: (response: string) => void;
}

export default function VoiceChat({ onResponse }: VoiceChatProps) {
  const [transcript, setTranscript] = useState('');
  const [transcriptDone, setTranscriptDone] = useState(false);
  const [hidden, setHidden] = useState(true);
  const [loading, setLoading] = useState(false);
  const { toast } = useToast();

  const sendToOpenAI = async (text: string) => {
    setLoading(true);
    const message: string = replaceTranscriptionPlaceholder(text);
    // The sentence that the route wrote for the person, and the code of a refusal of the AI.
    let problem: RouteProblem = { message: null, code: null };

    try {
      toast({
        title: 'Procesando',
        description:
          'La transacción se esta procesando, por favor aguarde un instante',
        variant: 'info',
      });
      const response = await fetch('/api/transcribe-transaction', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          message,
        }),
      });

      if (!response.ok) {
        problem = await routeProblemOf(response);
        throw new Error('Error al procesar la solicitud');
      }

      const data = await response.json();

      if (onResponse) {
        onResponse(data.content);
      }
      // Why their own AI did not understand it, when the app's did.
      if (typeof data.notice === 'string') toastAiNotice(data.notice);
    } catch (err) {
      console.error('[VoiceChat] Error sending to OpenAI:', err);
      toastAiProblem('No se pudo procesar la transacción', problem.message ?? UNAVAILABLE, problem.code);
    } finally {
      setTranscriptDone(false);
      setLoading(false);
      setTranscript('');
    }
  };

  useEffect(() => {
    const handleTranscript = async () => {
      if (transcript && transcriptDone) {
        await sendToOpenAI(transcript);
      }
    };
    handleTranscript();
  }, [transcript, transcriptDone]);

  return (
    <>
      <div
        className={`${
          hidden ? 'flex md:flex-row-reverse' : 'hidden'
        } mb-4 w-full`}
      >
        {loading ? (
          <Card className='flex w-full items-center justify-center p-6 text-primary'>
            {/* color='inherit' follows the text-primary token */}
            <CircularProgress color='inherit' />
          </Card>
        ) : (
          <Button
            onClick={() => setHidden(false)}
            variant='secondary'
            size='lg'
            className='w-full md:w-auto'
          >
            <svg className='w-4 h-4' fill='none' stroke='currentColor' viewBox='0 0 24 24' aria-hidden='true'>
              <path strokeLinecap='round' strokeLinejoin='round' strokeWidth={2} d='M5 3v4M3 5h4M6 17v4m-2-2h4m5-16l2.286 6.857L21 12l-5.714 2.143L13 21l-2.286-6.857L5 12l5.714-2.143L13 3z' />
            </svg>
            Generar con IA
          </Button>
        )}
      </div>
      <div className={`${hidden ? 'hidden' : 'flex'} mb-4 w-full`}>
        <MicrophoneComponent
          transcript={transcript}
          setTranscript={setTranscript}
          setHidden={setHidden}
          setTranscriptDone={setTranscriptDone}
        />
      </div>
    </>
  );
}
