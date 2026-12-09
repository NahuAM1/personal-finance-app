'use client';

import { useEffect, useRef } from 'react';
import type { JSX } from 'react';
import { Loader2, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CONNECT_AI_LABEL, offersToConnectAi } from '@/lib/ai/settings/connect-ai';
import type { AgentChatState, AnswerItem, ChatItem } from '@/lib/agent/chat/chat-state';
import { AgentRates } from './agent-rates';

// The conversation of the drawer of the agent: what was said, the answers as they arrive, with
// "Deshacer" for what they saved, why one did not complete, and what to ask next. It only shows:
// the drawer (agent-drawer.tsx) says what each button does.

/** What the person can ask before anything else. */
const QUICK_QUESTIONS = ['¿Cuánto gasté este mes?', '¿A cuánto está el dólar hoy?'];

export interface AgentMessageListProps {
  items: ChatItem[];
  history: AgentChatState['history'];
  /** Whether an answer is coming: nothing else can be sent meanwhile. */
  answering: boolean;
  greeting: string;
  onUndo: (answerId: string) => void;
  onSend: (text: string) => void;
  onConnectAi: () => void;
}

interface AnswerProps {
  answer: AnswerItem;
  isLast: boolean;
  answering: boolean;
  onUndo: (answerId: string) => void;
  onSend: (text: string) => void;
  onConnectAi: () => void;
}

function UndoRow({ answer, onUndo }: Pick<AnswerProps, 'answer' | 'onUndo'>): JSX.Element | null {
  const { id, undo, undoNote } = answer;
  if (undo === 'none' && undoNote === null) return null;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-label text-muted-foreground">
      {id !== null && (undo === 'available' || undo === 'undoing') && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 gap-1 rounded-full px-3 text-xs"
          disabled={undo === 'undoing'}
          onClick={() => onUndo(id)}
        >
          <Undo2 className="h-3 w-3" aria-hidden="true" />
          {undo === 'undoing' ? 'Deshaciendo...' : 'Deshacer'}
        </Button>
      )}
      {undo === 'undone' && <span>Deshecho.</span>}
      {undoNote !== null && <span>{undoNote}</span>}
    </div>
  );
}

function Answer({ answer, isLast, answering, onUndo, onSend, onConnectAi }: AnswerProps): JSX.Element {
  const { text, status, problem, rates, suggestion } = answer;
  const isWaiting = status === 'streaming' && text === '';
  return (
    <div className="flex flex-col items-start gap-2">
      <div className="min-w-0 max-w-[85%] break-words rounded-lg bg-muted px-4 py-2.5 text-sm leading-relaxed text-foreground">
        {isWaiting ? (
          <Loader2 className="h-4 w-4 animate-spin text-primary" aria-label="Respondiendo" />
        ) : (
          text !== '' && <p className="whitespace-pre-line">{text}</p>
        )}
        {rates.length > 0 && <AgentRates rates={rates} />}
        {problem !== null && (
          <p className={`${text === '' ? '' : 'mt-2 '}text-label text-muted-foreground`}>{problem.message}</p>
        )}
        {problem !== null && offersToConnectAi(problem.code) && (
          <Button type="button" size="sm" className="mt-2 h-7 rounded-full px-3 text-xs" onClick={onConnectAi}>
            {CONNECT_AI_LABEL}
          </Button>
        )}
        <UndoRow answer={answer} onUndo={onUndo} />
      </div>
      {isLast && !answering && suggestion !== null && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 rounded-full px-3 text-xs"
          onClick={() => onSend(suggestion)}
        >
          {suggestion}
        </Button>
      )}
    </div>
  );
}

function Empty({ history, greeting, onSend }: Pick<AgentMessageListProps, 'history' | 'greeting' | 'onSend'>): JSX.Element {
  if (history === 'loading' || history === 'idle') {
    return (
      <div className="flex flex-1 items-center justify-center p-4">
        <Loader2 className="h-5 w-5 animate-spin text-primary" aria-label="Cargando la conversación" />
      </div>
    );
  }
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-4 text-center text-sm text-muted-foreground">
      <span>{greeting}</span>
      {history === 'failed' && <span className="text-label">No pudimos cargar la conversación anterior.</span>}
      <div className="flex flex-wrap justify-center gap-2">
        {QUICK_QUESTIONS.map((question) => (
          <Button
            key={question}
            type="button"
            variant="outline"
            size="sm"
            className="h-8 rounded-full px-3 text-xs"
            onClick={() => onSend(question)}
          >
            {question}
          </Button>
        ))}
      </div>
    </div>
  );
}

export function AgentMessageList({
  items,
  history,
  answering,
  greeting,
  onUndo,
  onSend,
  onConnectAi,
}: AgentMessageListProps): JSX.Element {
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [items]);

  if (items.length === 0) return <Empty history={history} greeting={greeting} onSend={onSend} />;

  return (
    <div className="flex-1 space-y-3 overflow-y-auto p-4">
      {items.map((item, index) =>
        item.role === 'user' ? (
          <div key={item.key} className="flex justify-end">
            <div className="min-w-0 max-w-[85%] whitespace-pre-line break-words rounded-lg bg-primary px-4 py-2.5 text-sm leading-relaxed text-primary-foreground">
              {item.text}
            </div>
          </div>
        ) : (
          <Answer
            key={item.key}
            answer={item}
            isLast={index === items.length - 1}
            answering={answering}
            onUndo={onUndo}
            onSend={onSend}
            onConnectAi={onConnectAi}
          />
        ),
      )}
      <div ref={bottomRef} />
    </div>
  );
}
