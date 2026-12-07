'use client';

import { X, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAgentContext } from '@/contexts/agent-context';
import { AgentAvatar } from './agent-avatar';
import { AgentMicrophone } from './agent-microphone';
import { AgentMessageList } from './agent-message-list';
import { AgentTTSToggle } from './agent-tts-toggle';
import { AgentReceiptScanner } from './agent-receipt-scanner';
import { ConfirmTransaction } from './confirmation-modals/confirm-transaction';
import { ConfirmSavingsGoal } from './confirmation-modals/confirm-savings-goal';
import { ConfirmCreditPurchase } from './confirmation-modals/confirm-credit-purchase';
import { ConfirmInvestment } from './confirmation-modals/confirm-investment';
import { ConfirmSavingsDeposit } from './confirmation-modals/confirm-savings-deposit';
import { ConfirmDeleteTransaction } from './confirmation-modals/confirm-delete-transaction';
import type {
  AddTransactionPayload,
  CreateSavingsGoalPayload,
  CreditPurchasePayload,
  CreateInvestmentPayload,
  SavingsDepositPayload,
  DeleteTransactionPayload,
} from '@/types/agent';

export function AgentDrawer() {
  const {
    isOpen,
    status,
    messages,
    pendingPayload,
    pendingImagePreview,
    isSpeaking,
    scannerActive,
    sendTranscription,
    confirmAction,
    cancelAction,
    selectCreditPurchaseCard,
    toggleDrawer,
    onScanComplete,
    onScanCancel,
  } = useAgentContext();

  if (!isOpen) return null;

  const isProcessing = status === 'classifying' || status === 'executing';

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
                <p className="truncate text-label text-muted-foreground">
                  {status === 'idle' && 'Listo para ayudarte'}
                  {status === 'listening' && 'Escuchando...'}
                  {status === 'classifying' && 'Analizando...'}
                  {status === 'executing' && 'Procesando...'}
                  {status === 'confirming' && 'Esperando confirmación'}
                  {status === 'scanning' && 'Escaneando ticket...'}
                  {status === 'done' && 'Completado'}
                  {status === 'error' && 'Ocurrió un error'}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <AgentTTSToggle />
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
              <AgentReceiptScanner
                onComplete={onScanComplete}
                onCancel={onScanCancel}
              />
            ) : (
              <>
                <AgentMessageList messages={messages} />

                {/* Loading indicator */}
                {isProcessing && (
                  <div className="flex justify-center py-2">
                    <Loader2 className="h-5 w-5 animate-spin text-primary" />
                  </div>
                )}

                {/* Confirmation Card (overlay at bottom of messages) */}
                {status === 'confirming' && pendingPayload && (
                  <div className="px-4 pb-2">
                    {(pendingPayload.action === 'add_expense' || pendingPayload.action === 'add_income') && (
                      <ConfirmTransaction
                        payload={pendingPayload as AddTransactionPayload}
                        imagePreview={pendingImagePreview}
                        onConfirm={confirmAction}
                        onCancel={cancelAction}
                      />
                    )}
                    {pendingPayload.action === 'create_savings_goal' && (
                      <ConfirmSavingsGoal
                        payload={pendingPayload as CreateSavingsGoalPayload}
                        onConfirm={confirmAction}
                        onCancel={cancelAction}
                      />
                    )}
                    {pendingPayload.action === 'credit_purchase' && (
                      <ConfirmCreditPurchase
                        payload={pendingPayload as CreditPurchasePayload}
                        onCardChange={selectCreditPurchaseCard}
                        onConfirm={confirmAction}
                        onCancel={cancelAction}
                      />
                    )}
                    {pendingPayload.action === 'create_investment' && (
                      <ConfirmInvestment
                        payload={pendingPayload as CreateInvestmentPayload}
                        onConfirm={confirmAction}
                        onCancel={cancelAction}
                      />
                    )}
                    {pendingPayload.action === 'savings_deposit' && (
                      <ConfirmSavingsDeposit
                        payload={pendingPayload as SavingsDepositPayload}
                        onConfirm={confirmAction}
                        onCancel={cancelAction}
                      />
                    )}
                    {pendingPayload.action === 'delete_transaction' && (
                      <ConfirmDeleteTransaction
                        payload={pendingPayload as DeleteTransactionPayload}
                        onConfirm={confirmAction}
                        onCancel={cancelAction}
                      />
                    )}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Footer - Microphone (hidden during scanning) */}
          {!scannerActive && (
            <div className="border-t px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
              <AgentMicrophone
                onTranscription={sendTranscription}
                disabled={isProcessing || status === 'confirming'}
              />
            </div>
          )}
        </div>
      </div>
    </>
  );
}
