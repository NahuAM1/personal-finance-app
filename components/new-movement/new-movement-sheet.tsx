'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { format } from 'date-fns';
import { Camera, Mic } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAuth } from '@/contexts/auth-context';
import { useFormContext } from '@/contexts/form-context';
import { useAgentContext } from '@/contexts/agent-context';
import { useCurrency } from '@/hooks/use-currency';
import { expenseCategories, incomeCategories } from '@/public/constants';
import { moneyInputToFields, type MoneyInputState } from '@/lib/currency/money-input';
import type { MovementChanges, MovementEditLock } from '@/lib/movement-edit';
import {
  buildMovementTransaction,
  categoryOptions,
  editDraftFromTransaction,
  formatTodayLabel,
  missingDraftFields,
  type DraftField,
  type EditDraft,
  type MovementKind,
  type NewTransaction,
} from '@/lib/new-movement/draft';
import { parseVoiceTransaction, type VoiceTransaction } from '@/lib/new-movement/voice';
import { USER_ROLES, type Transaction } from '@/types/database';
import { MovementForm, type MovementDateField } from './movement-form';
import { VoicePanel } from './voice-panel';
import { useVoiceTransaction } from './use-voice-transaction';
import { SM_QUERY, useMediaQuery } from './use-media-query';

export interface NewMovementSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Gasto or Ingreso when the sheet opens to create a movement. Defaults to Gasto. */
  initialType?: MovementKind;
  /**
   * Saves a new movement (the page's addTransaction). Resolving `false` keeps the sheet open
   * with the draft; anything else resets the draft and closes the sheet.
   */
  onSubmit: (transaction: NewTransaction) => Promise<boolean | void> | boolean | void;
  /** The page's transcriptionHandler: fills the Gasto or Ingreso draft from a voice note. */
  onTranscription: (response: string | VoiceTransaction) => void;
  /** Edit mode: the movement to edit. */
  movement?: Transaction | null;
  /** Edit mode: amount, currency, date and type belong to another module. */
  editLock?: MovementEditLock | null;
  /** Edit mode: saves the changes. Rejecting keeps the sheet open (the caller shows the toasts). */
  onUpdate?: (id: string, changes: MovementChanges) => Promise<void>;
}

const MISSING_MESSAGES: Record<DraftField, string> = {
  amount: 'Ingresá un monto',
  category: 'Elegí una categoría',
  description: 'Ingresá una descripción',
  date: 'Elegí una fecha',
};

const CATEGORIES: Record<MovementKind, readonly string[]> = {
  expense: expenseCategories,
  income: incomeCategories,
};

/**
 * Stitch "Nuevo movimiento" bottom sheet (centered dialog from sm). Creates a Gasto or an Ingreso
 * from the shared form drafts, or edits an existing movement when `movement` is set.
 */
export function NewMovementSheet({ open, onOpenChange, ...props }: NewMovementSheetProps) {
  const isMobile = !useMediaQuery(SM_QUERY);
  const contentRef = useRef<HTMLDivElement>(null);
  const isEdit = Boolean(props.movement);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        ref={contentRef}
        className='gap-0 p-0 pb-0 before:mb-0 before:mt-2 sm:max-w-md sm:p-0'
        onOpenAutoFocus={(event) => {
          // Mobile: never open the OS keyboard (the keypad writes the amount). Desktop: start typing the amount.
          event.preventDefault();
          const content = contentRef.current;
          const amount = isMobile
            ? null
            : content?.querySelector<HTMLInputElement>('input[name$="-amount"]:not(:disabled)');
          (amount ?? content)?.focus();
        }}
      >
        <DialogHeader className='px-4 pr-16 pt-3 sm:px-6 sm:pt-6'>
          <DialogTitle>{isEdit ? 'Editar movimiento' : 'Nuevo movimiento'}</DialogTitle>
          <DialogDescription className='sr-only'>
            {isEdit ? 'Cambiá los datos del movimiento.' : 'Registrá un gasto o un ingreso.'}
          </DialogDescription>
        </DialogHeader>
        {/* Content unmounts when the sheet closes, so every opening starts from the props. */}
        <NewMovementBody {...props} isMobile={isMobile} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

interface NewMovementBodyProps extends Omit<NewMovementSheetProps, 'open' | 'onOpenChange'> {
  isMobile: boolean;
  onClose: () => void;
}

function NewMovementBody({
  initialType,
  onSubmit,
  onTranscription,
  movement,
  editLock,
  onUpdate,
  isMobile,
  onClose,
}: NewMovementBodyProps) {
  const forms = useFormContext();
  const { baseCurrency, isReconverting } = useCurrency();
  const { openReceiptScanner } = useAgentContext();
  const { hasRole } = useAuth();
  const router = useRouter();

  const [editDraft, setEditDraft] = useState<EditDraft | null>(() =>
    movement ? editDraftFromTransaction(movement, baseCurrency) : null
  );
  const [createKind, setCreateKind] = useState<MovementKind>(initialType ?? 'expense');
  const [today] = useState(() => new Date());
  // Editing keeps the stored rate until the currency or the date changes.
  const [refetchRate, setRefetchRate] = useState(!movement);
  const [showErrors, setShowErrors] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const isEdit = editDraft !== null;
  const locked = isEdit && Boolean(editLock);
  const kind: MovementKind = editDraft ? editDraft.kind : createKind;
  const todayIso = format(today, 'yyyy-MM-dd');

  // Create mode reads and writes the Gasto / Ingreso drafts of the form context; edit mode a local draft.
  const createDraft = kind === 'expense' ? forms.expenseForm : forms.incomeForm;
  const money: MoneyInputState = editDraft
    ? editDraft.money
    : {
        amount: createDraft.amount,
        currency: createDraft.currency,
        rate: createDraft.rate,
        rateSource: createDraft.rateSource,
      };
  const category = editDraft ? editDraft.category : createDraft.category;
  const description = editDraft ? editDraft.description : createDraft.description;
  const date = editDraft ? editDraft.date : todayIso;

  const updateEdit = (patch: Partial<EditDraft>) =>
    setEditDraft((current) => (current ? { ...current, ...patch } : current));

  const setMoney = (next: MoneyInputState) => {
    if (editDraft) {
      if (next.currency !== editDraft.money.currency) setRefetchRate(true);
      updateEdit({ money: next });
    } else if (kind === 'expense') forms.setExpenseMoney(next);
    else forms.setIncomeMoney(next);
  };
  const setCategory = (next: string) => {
    if (editDraft) updateEdit({ category: next });
    else if (kind === 'expense') forms.setExpenseCategory(next);
    else forms.setIncomeCategory(next);
  };
  const setDescription = (next: string) => {
    if (editDraft) updateEdit({ description: next });
    else if (kind === 'expense') forms.setExpenseDescription(next);
    else forms.setIncomeDescription(next);
  };
  const changeKind = (next: MovementKind) => {
    setShowErrors(false);
    if (editDraft) updateEdit({ kind: next });
    else setCreateKind(next);
  };

  const voice = useVoiceTransaction((content) => {
    const parsed = parseVoiceTransaction(content);
    if (!parsed) {
      // Unreadable answer: the page handler keeps its own error path.
      onTranscription(content);
      return;
    }
    setShowErrors(false);
    setCreateKind(parsed.type);
    onTranscription(parsed);
  });

  const missing = missingDraftFields(
    { amount: money.amount, category, description, date },
    { requireDate: isEdit }
  );
  const errors: Partial<Record<DraftField, string>> = showErrors
    ? Object.fromEntries(missing.map((field) => [field, MISSING_MESSAGES[field]]))
    : {};

  const handleSubmit = async () => {
    if (submitting) return;
    if (missing.length > 0) {
      setShowErrors(true);
      return;
    }
    const fields = moneyInputToFields(money, baseCurrency);
    if (!fields) {
      toast.error('Ingresá un monto y una cotización válidos');
      return;
    }

    setSubmitting(true);
    try {
      if (editDraft && movement) {
        if (!onUpdate) return;
        await onUpdate(movement.id, { type: kind, category, description, date, money: fields });
        onClose();
        return;
      }
      const saved = await onSubmit(
        buildMovementTransaction({ kind, money: fields, category, description, date: todayIso })
      );
      if (saved === false) return;
      if (kind === 'expense') forms.resetExpenseForm();
      else forms.resetIncomeForm();
      onClose();
    } catch {
      // The caller reports the failure; the sheet stays open with the draft.
    } finally {
      setSubmitting(false);
    }
  };

  const dateField: MovementDateField = isEdit
    ? {
        mode: 'editable',
        value: date,
        onChange: (next) => {
          setRefetchRate(true);
          updateEdit({ date: next });
        },
      }
    : { mode: 'today', value: todayIso, label: formatTodayLabel(today) };

  const actions = isEdit ? undefined : (
    <>
      <Button
        type='button'
        variant='outline'
        size='icon'
        className='rounded-full'
        aria-label='Dictar por voz'
        title='Entrada por voz'
        onClick={voice.openRecorder}
      >
        <Mic aria-hidden='true' />
      </Button>
      <Button
        type='button'
        variant='secondary'
        size='icon'
        className='rounded-full'
        aria-label='Escanear ticket con cámara'
        title='Escanear ticket'
        onClick={() => {
          onClose();
          // The scanner opens in the agent's drawer, and the agent is Premium/Admin.
          if (hasRole([USER_ROLES.PREMIUM, USER_ROLES.ADMIN])) openReceiptScanner();
          else router.push('/smartpocket?tab=tickets');
        }}
      >
        <Camera aria-hidden='true' />
      </Button>
    </>
  );

  const voiceActive = voice.recorderOpen || voice.processing;

  return (
    <Tabs
      value={kind}
      onValueChange={(value) => {
        if (value === 'expense' || value === 'income') changeKind(value);
      }}
      className='flex min-w-0 flex-col'
    >
      <div className='px-4 pb-4 pt-4 sm:px-6'>
        <TabsList aria-label='Tipo de movimiento' className='grid w-full grid-cols-2'>
          <TabsTrigger value='expense' disabled={locked || voiceActive}>
            Gasto
          </TabsTrigger>
          <TabsTrigger value='income' disabled={locked || voiceActive}>
            Ingreso
          </TabsTrigger>
        </TabsList>
      </div>

      <TabsContent value={kind} className='mt-0 focus-visible:ring-0 focus-visible:ring-offset-0'>
        {voiceActive ? (
          <div className='px-4 pb-6 sm:px-6'>
            <VoicePanel
              processing={voice.processing}
              transcript={voice.transcript}
              setTranscript={voice.setTranscript}
              setTranscriptDone={voice.setTranscriptDone}
              setHidden={voice.setRecorderHidden}
            />
          </div>
        ) : (
          <MovementForm
            key={kind}
            kind={kind}
            money={money}
            category={category}
            description={description}
            categories={categoryOptions(CATEGORIES[kind], category)}
            date={dateField}
            baseCurrency={baseCurrency}
            onMoneyChange={setMoney}
            onCategoryChange={setCategory}
            onDescriptionChange={setDescription}
            useKeypad={isMobile}
            locked={locked}
            lockReason={editLock?.reason}
            reconverting={isReconverting}
            autoFetchRate={refetchRate}
            errors={errors}
            actions={actions}
            submitLabel={isEdit ? 'Guardar cambios' : 'Guardar'}
            submitting={submitting}
            onSubmit={handleSubmit}
          />
        )}
      </TabsContent>
    </Tabs>
  );
}
