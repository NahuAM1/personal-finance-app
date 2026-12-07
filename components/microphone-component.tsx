'use client';

import { X } from 'lucide-react';
import { useEffect, useState, useRef, useCallback } from 'react';
import { Button } from './ui/button';
import { Card } from './ui/card';

interface SpeechRecognitionResult {
  readonly isFinal: boolean;
  readonly length: number;
  item(index: number): SpeechRecognitionAlternative;
  [index: number]: SpeechRecognitionAlternative;
}

interface SpeechRecognitionAlternative {
  readonly transcript: string;
  readonly confidence: number;
}

interface SpeechRecognitionResultList {
  readonly length: number;
  item(index: number): SpeechRecognitionResult;
  [index: number]: SpeechRecognitionResult;
}

interface SpeechRecognitionEvent extends Event {
  readonly results: SpeechRecognitionResultList;
  readonly resultIndex: number;
}

interface SpeechRecognitionInstance extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEvent) => void) | null;
  onerror: ((event: Event) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

declare global {
  interface Window {
    webkitSpeechRecognition: new () => SpeechRecognitionInstance;
    SpeechRecognition: new () => SpeechRecognitionInstance;
  }
}

interface MicrophoneComponentProps {
  transcript: string;
  setTranscript: (transcript: string) => void;
  setHidden: (hidden: boolean) => void;
  setTranscriptDone: (transcriptDone: boolean) => void;
}

export function MicrophoneComponent({
  transcript,
  setTranscript,
  setHidden,
  setTranscriptDone,
}: MicrophoneComponentProps) {
  const [isRecording, setIsRecording] = useState(false);
  const [recordingComplete, setRecordingComplete] = useState(false);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const accumulatedTranscriptRef = useRef<string>('');

  const getRecognitionInstance = useCallback((): SpeechRecognitionInstance | null => {
    if (recognitionRef.current) {
      return recognitionRef.current;
    }

    const SpeechRecognitionClass =
      window.SpeechRecognition || window.webkitSpeechRecognition;

    if (!SpeechRecognitionClass) {
      return null;
    }

    const recognition = new SpeechRecognitionClass();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = 'es-AR';
    recognitionRef.current = recognition;
    return recognition;
  }, []);

  const startRecording = useCallback(() => {
    setIsRecording(true);
    setRecordingComplete(false);
    accumulatedTranscriptRef.current = '';

    const recognition = getRecognitionInstance();
    if (!recognition) return;

    recognition.onresult = (event: SpeechRecognitionEvent) => {
      let finalTranscript = accumulatedTranscriptRef.current;
      let interimTranscript = '';

      for (let i = 0; i < event.results.length; i++) {
        const result = event.results[i];
        if (result.isFinal) {
          const segmentText = result[0].transcript.trim();
          if (!finalTranscript.includes(segmentText)) {
            finalTranscript += (finalTranscript ? ' ' : '') + segmentText;
          }
        } else {
          interimTranscript += result[0].transcript;
        }
      }

      accumulatedTranscriptRef.current = finalTranscript;
      const fullTranscript = finalTranscript + (interimTranscript ? ' ' + interimTranscript : '');
      setTranscript(fullTranscript.trim());
    };

    recognition.onend = () => {
      if (isRecording) {
        try {
          recognition.start();
        } catch {
          // Already started
        }
      }
    };

    recognition.onerror = () => {
      setIsRecording(false);
    };

    try {
      recognition.start();
    } catch {
      // Already started, stop and restart
      recognition.stop();
      setTimeout(() => {
        try {
          recognition.start();
        } catch {
          // Ignore
        }
      }, 100);
    }
  }, [getRecognitionInstance, setTranscript, isRecording]);

  const stopRecording = useCallback(() => {
    if (recognitionRef.current) {
      recognitionRef.current.onend = null;
      recognitionRef.current.stop();
      setRecordingComplete(true);
      setIsRecording(false);
      setHidden(true);
      setTranscriptDone(true);
    }
  }, [setHidden, setTranscriptDone]);

  const handleToggleRecording = useCallback(() => {
    if (!isRecording) {
      startRecording();
    } else {
      stopRecording();
    }
  }, [isRecording, startRecording, stopRecording]);

  const handleClose = useCallback(() => {
    if (isRecording) {
      if (recognitionRef.current) {
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      }
      setIsRecording(false);
    }
    setHidden(true);
    setTranscript('');
    accumulatedTranscriptRef.current = '';
  }, [isRecording, setHidden, setTranscript]);

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      }
    };
  }, []);

  return (
    <Card className='relative flex min-h-[320px] w-full items-center justify-center px-4 pb-8 pt-14'>
      <div className='absolute right-2 top-2'>
        <Button
          onClick={handleClose}
          variant='ghost'
          size='icon'
          className='text-muted-foreground'
          aria-label='Cerrar grabación'
        >
          <X className='w-5 h-5' aria-hidden='true' />
        </Button>
      </div>

      <div className='w-full'>
        {(isRecording || transcript) && (
          <div className='mx-auto w-full max-w-sm rounded-md border bg-background p-4'>
            <div className='flex w-full items-center justify-between gap-3'>
              <div className='min-w-0 space-y-1'>
                <p className='text-title-sm text-foreground'>
                  {recordingComplete ? 'Grabación completada' : 'Grabando\u2026'}
                </p>
                <p className='text-sm text-muted-foreground'>
                  {recordingComplete
                    ? 'Procesando tu mensaje\u2026'
                    : 'Habla claramente\u2026'}
                </p>
              </div>
              {isRecording && (
                <span
                  className='h-3 w-3 shrink-0 rounded-full bg-destructive animate-pulse motion-reduce:animate-none'
                  aria-hidden='true'
                />
              )}
            </div>

            {transcript && (
              <div className='mt-4 max-h-40 overflow-y-auto rounded-md bg-muted p-3'>
                <p className='mb-0 break-words text-sm text-foreground'>{transcript}</p>
              </div>
            )}
          </div>
        )}

        <div className='flex items-center w-full justify-center'>
          {isRecording ? (
            <button
              onClick={handleToggleRecording}
              className='mt-8 flex h-16 w-16 items-center justify-center rounded-full bg-destructive text-destructive-foreground transition-colors duration-150 hover:bg-destructive/90 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background motion-reduce:transition-none touch-manipulation'
              aria-label='Detener grabación'
            >
              <svg
                className='h-7 w-7'
                viewBox='0 0 24 24'
                xmlns='http://www.w3.org/2000/svg'
                aria-hidden='true'
              >
                <path fill='currentColor' d='M6 19h4V5H6v14zm8-14v14h4V5h-4z' />
              </svg>
            </button>
          ) : (
            <button
              onClick={handleToggleRecording}
              className='mt-8 flex h-16 w-16 items-center justify-center rounded-full bg-primary text-primary-foreground transition-colors duration-150 hover:bg-primary/90 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background motion-reduce:transition-none touch-manipulation'
              aria-label='Iniciar grabación'
            >
              <svg
                viewBox='0 0 256 256'
                xmlns='http://www.w3.org/2000/svg'
                className='h-7 w-7'
                aria-hidden='true'
              >
                <path
                  fill='currentColor'
                  d='M128 176a48.05 48.05 0 0 0 48-48V64a48 48 0 0 0-96 0v64a48.05 48.05 0 0 0 48 48ZM96 64a32 32 0 0 1 64 0v64a32 32 0 0 1-64 0Zm40 143.6V232a8 8 0 0 1-16 0v-24.4A80.11 80.11 0 0 1 48 128a8 8 0 0 1 16 0a64 64 0 0 0 128 0a8 8 0 0 1 16 0a80.11 80.11 0 0 1-72 79.6Z'
                />
              </svg>
            </button>
          )}
        </div>

        <p className='mt-4 text-center text-sm text-muted-foreground'>
          {isRecording ? 'Toca para detener' : 'Toca para grabar'}
        </p>
      </div>
    </Card>
  );
}
