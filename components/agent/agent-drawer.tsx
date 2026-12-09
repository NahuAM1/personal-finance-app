'use client';

import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/contexts/auth-context';
import { useAgentContext } from '@/contexts/agent-context';
import { USER_ROLES } from '@/types/database';
import { AgentAvatar } from './agent-avatar';
import { AgentMicrophone } from './agent-microphone';
import { AgentMessageList } from './agent-message-list';
import { AgentTTSToggle } from './agent-tts-toggle';
import { AgentReceiptScanner } from './agent-receipt-scanner';

export function AgentDrawer() {
  const {
    isOpen,
    chat,
    answering,
    greeting,
    isSpeaking,
    scannerActive,
    sendMessage,
    undoAnswer,
    connectAi,
    toggleDrawer,
    onScanComplete,
    onScanCancel,
  } = useAgentContext();
  // The voice of the answers is read by /api/agent/tts, which is Premium/Admin.
  const { hasRole } = useAuth();
  const canSpeak = hasRole([USER_ROLES.PREMIUM, USER_ROLES.ADMIN]);

  if (!isOpen) return null;

  const status = scannerActive ? 'Escaneando ticket...' : answering ? 'Respondiendo...' : 'Listo para ayudarte';

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/40 z-40 transition-opacity"
        onClick={toggleDrawer}
        aria-hidden="true"
      />

      {/* Drawer: bottom sheet on mobile, floating panel above the agent button on desktop */}
      <div className="fixed inset-x-0 bottom-0 z-50 flex justify-center px-4 lg:inset-x-auto lg:bottom-6 lg:right-6 lg:px-0">
        <div className="flex max-h-[85vh] w-full max-w-lg flex-col rounded-t-xl border border-b-0 bg-background shadow-lg animate-in slide-in-from-bottom duration-300 lg:max-h-[min(40rem,calc(100dvh-3rem))] lg:w-[26rem] lg:rounded-xl lg:border-b">
          {/* Header */}
          <div className="flex items-center justify-between gap-3 border-b px-4 py-3">
            <div className="flex min-w-0 items-center gap-3">
              <AgentAvatar isSpeaking={isSpeaking} size={40} />
              <div className="min-w-0">
                <h2 className="truncate text-title-sm text-foreground">SmartPocket AI</h2>
                <p className="truncate text-label text-muted-foreground">{status}</p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {canSpeak && <AgentTTSToggle />}
              <Button
                variant="ghost"
                size="icon"
                onClick={toggleDrawer}
                className="rounded-full"
                aria-label="Cerrar agente"
              >
                <X className="h-5 w-5" />
              </Button>
            </div>
          </div>

          {/* Content - Scanner or Messages */}
          <div className="flex-1 overflow-hidden flex flex-col min-h-0">
            {scannerActive ? (
              <AgentReceiptScanner onComplete={onScanComplete} onCancel={onScanCancel} />
            ) : (
              <AgentMessageList
                items={chat.items}
                history={chat.history}
                answering={answering}
                greeting={greeting}
                onUndo={undoAnswer}
                onSend={sendMessage}
                onConnectAi={connectAi}
              />
            )}
          </div>

          {/* Footer - Microphone (hidden during scanning) */}
          {!scannerActive && (
            <div className="border-t px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
              <AgentMicrophone onTranscription={sendMessage} disabled={answering} />
            </div>
          )}
        </div>
      </div>
    </>
  );
}
