'use client';

import { useEffect, useRef } from 'react';
import { Loader2 } from 'lucide-react';
import type { AgentMessage } from '@/types/agent';
import { DollarRateDisplay } from './confirmation-modals/dollar-rate-display';
import { useAgentContext } from '@/contexts/agent-context';

interface AgentMessageListProps {
  messages: AgentMessage[];
}

export function AgentMessageList({ messages }: AgentMessageListProps) {
  const bottomRef = useRef<HTMLDivElement>(null);
  const { status } = useAgentContext();

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  if (messages.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 p-4 text-sm text-muted-foreground">
        {status === 'executing' || status === 'classifying' ? (
          <Loader2 className="h-5 w-5 animate-spin text-primary" />
        ) : (
          <span>¿En qué te puedo ayudar?</span>
        )}
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto p-4 space-y-3">
      {messages.map(message => (
        <div
          key={message.id}
          className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}
        >
          <div
            className={`min-w-0 max-w-[85%] break-words rounded-lg px-4 py-2.5 text-sm leading-relaxed ${
              message.role === 'user'
                ? 'bg-primary text-primary-foreground'
                : 'bg-muted text-foreground'
            }`}
          >
            <p>{message.content}</p>

            {/* Structured inline display only for dollar_rate (rates grid) */}
            {message.payload?.action === 'dollar_rate' && (
              <div className="mt-2">
                <DollarRateDisplay payload={message.payload} />
              </div>
            )}
          </div>
        </div>
      ))}
      <div ref={bottomRef} />
    </div>
  );
}
