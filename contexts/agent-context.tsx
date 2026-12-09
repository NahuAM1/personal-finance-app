'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { z } from 'zod';
import { openAiSettings, toastAiNotice } from '@/components/ai-settings/ai-toasts';
import { useAuth } from '@/contexts/auth-context';
import { useCurrency } from '@/hooks/use-currency';
import { createAgentChatClient } from '@/lib/agent/chat/chat-client';
import { INITIAL_CHAT, chatReducer, isAnswering } from '@/lib/agent/chat/chat-state';
import type { AgentChatState } from '@/lib/agent/chat/chat-state';
import { MAX_TEXT_LENGTH } from '@/lib/agent/chat/chat-view';
import type { ChatEvent } from '@/lib/agent/chat/chat-view';
import { scannedReceiptMessage } from '@/lib/agent/chat/scanned-receipt';
import { createTTSService } from '@/lib/agent/tts/tts-service';
import type { TTSService } from '@/lib/agent/tts/tts-service';

// The agent of the whole app: one request per message to /api/agent, which stores the
// conversation and writes what the person tells it on the server. The answer says what it saved,
// with "Deshacer" (/api/agent/undo); nothing is written from the browser.

export interface ScanCompleteData {
  storeName: string;
  totalAmount: number;
  ticketDate: string;
  ticketId: string;
  notes: string | null;
  imagePreview: string;
}

interface AgentContextType {
  isOpen: boolean;
  chat: AgentChatState;
  /** Whether an answer is coming: nothing else can be sent meanwhile. */
  answering: boolean;
  greeting: string;
  voiceEnabled: boolean;
  isSpeaking: boolean;
  scannerActive: boolean;
  sendMessage: (text: string) => void;
  undoAnswer: (answerId: string) => void;
  /** Opens "Tu IA" in Configuración, where the person connects their own AI. */
  connectAi: () => void;
  toggleDrawer: () => void;
  toggleVoice: () => void;
  setOnActionCompleted: (callback: () => void) => void;
  onScanComplete: (data: ScanCompleteData) => void;
  onScanCancel: () => void;
  /** Opens the drawer on the receipt scanner (Inicio "Escanear ticket", sheet camera button). */
  openReceiptScanner: () => void;
}

const AgentContext = createContext<AgentContextType | null>(null);

const nameSchema = z.object({ full_name: z.string() });

/** How the drawer greets them: by the first of their names, if they gave one. */
function greetingOf(metadata: object | undefined): string {
  const [first = ''] = (nameSchema.safeParse(metadata).data?.full_name ?? '').trim().split(/\s+/);
  return first === '' ? 'Hola. ¿En qué te puedo ayudar?' : `Hola ${first}. ¿En qué te puedo ayudar?`;
}

export function AgentProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const { baseCurrency } = useCurrency();
  const userId = user?.id ?? null;
  const client = useMemo(() => createAgentChatClient(), []);
  const [chat, dispatch] = useReducer(chatReducer, INITIAL_CHAT);
  const [isOpen, setIsOpen] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [scannerActive, setScannerActive] = useState(false);

  const busyRef = useRef(false);
  const stopperRef = useRef<AbortController | null>(null);
  const voiceRef = useRef(voiceEnabled);
  const onActionCompletedRef = useRef<(() => void) | null>(null);
  const ttsServiceRef = useRef<TTSService | null>(null);
  voiceRef.current = voiceEnabled;

  // Nothing of the conversation stays when they sign out.
  useEffect(() => {
    if (userId) return;
    stopperRef.current?.abort();
    busyRef.current = false;
    dispatch({ type: 'reset' });
    setIsOpen(false);
    setScannerActive(false);
    ttsServiceRef.current?.stop();
  }, [userId]);

  // The stored conversation, each time the drawer opens: another page may have added to it.
  useEffect(() => {
    if (!isOpen || !userId || busyRef.current) return;
    let isCurrent = true;
    dispatch({ type: 'history_asked' });
    void client.history().then((read) => {
      if (!isCurrent) return;
      dispatch(read.ok ? { type: 'history_loaded', messages: read.value } : { type: 'history_failed' });
    });
    return () => {
      isCurrent = false;
    };
  }, [isOpen, userId, client]);

  const getTTSService = useCallback((): TTSService => {
    if (!ttsServiceRef.current) {
      ttsServiceRef.current = createTTSService({
        onStart: () => setIsSpeaking(true),
        onEnd: () => setIsSpeaking(false),
      });
    }
    return ttsServiceRef.current;
  }, []);

  const speakIfEnabled = useCallback(
    (text: string) => {
      if (voiceRef.current && text.trim() !== '') void getTTSService().speak(text);
    },
    [getTTSService],
  );

  const sendMessage = useCallback(
    (written: string) => {
      const text = written.trim().slice(0, MAX_TEXT_LENGTH);
      if (text === '' || busyRef.current) return;
      busyRef.current = true;
      dispatch({ type: 'sent', text });

      const stopper = new AbortController();
      stopperRef.current = stopper;
      let said = '';
      let step = 0;
      const onEvent = (event: ChatEvent): void => {
        dispatch({ type: 'event', event });
        if (event.type === 'text') {
          said += (said !== '' && event.step !== step ? '\n\n' : '') + event.text;
          step = event.step;
        }
        if (event.type === 'done') {
          if (event.actions.includes('open_receipt_scanner')) setScannerActive(true);
          if (event.notice) toastAiNotice(event.notice);
          speakIfEnabled(said || (event.problem?.message ?? ''));
        }
        if (event.type === 'failed') speakIfEnabled(event.problem.message);
        // What it saved is on the screen behind the drawer too.
        if ((event.type === 'done' || event.type === 'failed') && event.changes.length > 0) {
          onActionCompletedRef.current?.();
        }
      };

      void client.send(text, stopper.signal, onEvent).then((outcome) => {
        busyRef.current = false;
        if (stopperRef.current === stopper) stopperRef.current = null;
        if (outcome.ok || stopper.signal.aborted) return;
        if (outcome.error.kind === 'broke') {
          dispatch({ type: 'broke' });
          return;
        }
        dispatch({ type: 'refused', problem: outcome.error.problem });
        speakIfEnabled(outcome.error.problem.message);
      });
    },
    [client, speakIfEnabled],
  );

  const undoAnswer = useCallback(
    (answerId: string) => {
      dispatch({ type: 'undo_asked', answerId });
      void client.undo(answerId).then((undone) => {
        if (undone.ok) {
          dispatch({ type: 'undo_done', answerId, note: undone.value.message });
          if (undone.value.reverted > 0) onActionCompletedRef.current?.();
          return;
        }
        const { problem, undone: isUndone } = undone.error;
        dispatch({ type: 'undo_failed', answerId, note: problem.message, undone: isUndone });
        // An undo that could not finish reverted some of it.
        if (problem.code === 'incomplete') onActionCompletedRef.current?.();
      });
    },
    [client],
  );

  const connectAi = useCallback(() => {
    setIsOpen(false);
    openAiSettings(window);
  }, []);

  const onScanComplete = useCallback(
    (data: ScanCompleteData) => {
      setScannerActive(false);
      // In the base currency of the person, as the old drawer saved a ticket.
      sendMessage(scannedReceiptMessage(data, baseCurrency));
    },
    [sendMessage, baseCurrency],
  );

  const onScanCancel = useCallback(() => {
    setScannerActive(false);
  }, []);

  const openReceiptScanner = useCallback(() => {
    setIsOpen(true);
    setScannerActive(true);
  }, []);

  const toggleDrawer = useCallback(() => {
    setIsOpen((open) => !open);
  }, []);

  const toggleVoice = useCallback(() => {
    setVoiceEnabled((enabled) => {
      if (enabled) ttsServiceRef.current?.stop();
      return !enabled;
    });
  }, []);

  const setOnActionCompleted = useCallback((callback: () => void) => {
    onActionCompletedRef.current = callback;
  }, []);

  const greeting = greetingOf(user?.user_metadata);
  const answering = isAnswering(chat);

  const value = useMemo<AgentContextType>(
    () => ({
      isOpen,
      chat,
      answering,
      greeting,
      voiceEnabled,
      isSpeaking,
      scannerActive,
      sendMessage,
      undoAnswer,
      connectAi,
      toggleDrawer,
      toggleVoice,
      setOnActionCompleted,
      onScanComplete,
      onScanCancel,
      openReceiptScanner,
    }),
    [
      isOpen, chat, answering, greeting, voiceEnabled, isSpeaking, scannerActive, sendMessage, undoAnswer,
      connectAi, toggleDrawer, toggleVoice, setOnActionCompleted, onScanComplete, onScanCancel, openReceiptScanner,
    ],
  );

  return <AgentContext.Provider value={value}>{children}</AgentContext.Provider>;
}

export function useAgentContext(): AgentContextType {
  const context = useContext(AgentContext);
  if (!context) {
    throw new Error('useAgentContext must be used within an AgentProvider');
  }
  return context;
}
