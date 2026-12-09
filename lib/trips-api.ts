import { localDateOf } from '@/lib/dates/local-time';
import { supabase } from '@/lib/supabase';
import {
  addTransaction,
  deleteTransaction,
  recalculateAllBalances,
} from '@/lib/database-api';
import type { Database, Trip, TripMember, TripExpense } from '@/types/database';
import { getUserSettingsStrict } from '@/lib/user-settings-api';
import { resolveMoney } from '@/lib/currency/resolve-money';
import type { MoneyFields, RateSource } from '@/lib/currency/money';
import {
  buildTripTransactionDescription,
  canManageExpense,
  getSharesToSettle,
  type DebtSettlement,
  type ShareInput,
  type TripExpenseWithShares,
} from '@/lib/trips';

type TripInsert = Database['public']['Tables']['trips']['Insert'];
type TripUpdate = Database['public']['Tables']['trips']['Update'];

/** Member fields the trip cards show (initials, names and the people count). */
export type TripMemberPreview = Pick<TripMember, 'id' | 'display_name'>;

export type TripWithTotals = Trip & {
  total_spent: number;
  /** Accepted members, in the order they joined. */
  members: TripMemberPreview[];
};

export const TRIP_TRANSACTION_CATEGORY = 'Viaje';

export interface TripExpenseInput {
  paid_by_member_id: string;
  description: string;
  amount: number;
  category: string | null;
  expense_date: string;
  split_method: TripExpense['split_method'];
  // `amount` is always in the trip currency. When the expense was paid in another currency
  // these record the original currency, amount and the rate to the trip currency.
  currency?: string;
  original_amount?: number;
  exchange_rate?: number;
  rate_source?: RateSource;
}

// ============================================
// Trips
// ============================================

/** Trips the user created or is an accepted member of (filtered by RLS). */
export async function getTrips(): Promise<TripWithTotals[]> {
  const { data, error } = await supabase
    .from('trips')
    .select('*, trip_expenses(amount), trip_members(id, display_name, invite_status, joined_at)')
    .order('created_at', { ascending: false });

  if (error) throw error;

  type MemberRow = TripMemberPreview & Pick<TripMember, 'invite_status' | 'joined_at'>;
  const rows = (data || []) as unknown as (Trip & {
    trip_expenses: { amount: number }[] | null;
    trip_members: MemberRow[] | null;
  })[];
  return rows.map(({ trip_expenses, trip_members, ...trip }) => ({
    ...trip,
    total_spent:
      Math.round((trip_expenses || []).reduce((sum, e) => sum + Number(e.amount), 0) * 100) / 100,
    members: (trip_members || [])
      .filter((m) => m.invite_status === 'accepted')
      .sort((a, b) => a.joined_at.localeCompare(b.joined_at))
      .map(({ id, display_name }) => ({ id, display_name })),
  }));
}

export async function createTrip(
  trip: Omit<TripInsert, 'id' | 'created_at' | 'updated_at' | 'is_active'>,
  creator: { displayName: string; email: string | null }
): Promise<Trip> {
  const { data: tripData, error: tripError } = await supabase
    .from('trips')
    .insert([trip])
    .select()
    .single();

  if (tripError) throw tripError;

  const { error: memberError } = await supabase.from('trip_members').insert([
    {
      trip_id: tripData.id,
      user_id: trip.created_by,
      display_name: creator.displayName,
      email: creator.email ? creator.email.toLowerCase() : null,
      is_admin: true,
      invite_status: 'accepted' as const,
    },
  ]);

  if (memberError) {
    // Compensate so we never leave a trip without its creator member.
    await supabase.from('trips').delete().eq('id', tripData.id);
    throw memberError;
  }

  return tripData as Trip;
}

export async function updateTrip(tripId: string, updates: TripUpdate): Promise<Trip> {
  const { data, error } = await supabase
    .from('trips')
    .update(updates)
    .eq('id', tripId)
    .select()
    .single();

  if (error) throw error;
  return data as Trip;
}

export async function deleteTrip(tripId: string): Promise<void> {
  const { error } = await supabase.from('trips').delete().eq('id', tripId);
  if (error) throw error;
}

// ============================================
// Members
// ============================================

export async function getTripMembers(tripId: string): Promise<TripMember[]> {
  const { data, error } = await supabase
    .from('trip_members')
    .select('*')
    .eq('trip_id', tripId)
    .order('joined_at', { ascending: true });

  if (error) throw error;
  return (data || []) as TripMember[];
}

/** Adds a person without an account. Other members record expenses for them. */
export async function addGuestMember(tripId: string, displayName: string): Promise<TripMember> {
  const { data, error } = await supabase
    .from('trip_members')
    .insert([
      {
        trip_id: tripId,
        user_id: null,
        email: null,
        display_name: displayName.trim(),
        invite_status: 'accepted' as const,
        is_admin: false,
      },
    ])
    .select()
    .single();

  if (error) throw error;
  return data as TripMember;
}

// ============================================
// Expenses
// ============================================

export async function getTripExpenses(tripId: string): Promise<TripExpenseWithShares[]> {
  const { data, error } = await supabase
    .from('trip_expenses')
    .select('*, trip_expense_shares(*)')
    .eq('trip_id', tripId)
    .order('expense_date', { ascending: false })
    .order('created_at', { ascending: false });

  if (error) throw error;
  return (data || []) as unknown as TripExpenseWithShares[];
}

async function insertShares(expenseId: string, shares: ShareInput[]): Promise<void> {
  const { error } = await supabase
    .from('trip_expense_shares')
    .insert(shares.map((s) => ({ ...s, expense_id: expenseId })));
  if (error) throw error;
}

/**
 * Converts an amount in the trip currency to the user's base currency at the given date.
 * Resolved before any write so a failed lookup never leaves a half-created expense.
 */
async function tripAmountInBase(
  userId: string,
  tripCurrency: string,
  amount: number,
  date: string
): Promise<MoneyFields> {
  const settings = await getUserSettingsStrict(userId);
  return resolveMoney({
    currency: tripCurrency,
    originalAmount: amount,
    base: settings.base_currency,
    date,
    rateType: settings.ars_rate_type,
  });
}

async function createPersonalTransaction(
  userId: string,
  tripName: string,
  input: TripExpenseInput,
  money: MoneyFields
): Promise<string> {
  const tx = await addTransaction({
    user_id: userId,
    type: 'expense',
    ...money,
    category: TRIP_TRANSACTION_CATEGORY,
    description: buildTripTransactionDescription(tripName, input.description),
    date: input.expense_date,
    is_recurring: false,
    installments: null,
    current_installment: null,
    paid: true,
    parent_transaction_id: null,
    due_date: null,
    balance_total: null,
    ticket_id: null,
    service_id: null,
  });
  return tx.id;
}

async function setExpenseTransactionId(expenseId: string, transactionId: string | null): Promise<void> {
  const { error } = await supabase
    .from('trip_expenses')
    .update({ transaction_id: transactionId })
    .eq('id', expenseId);
  if (error) throw error;
}

function isPaidByUser(members: TripMember[], memberId: string, userId: string): boolean {
  return members.find((m) => m.id === memberId)?.user_id === userId;
}

export function hasSettledShares(expense: TripExpenseWithShares): boolean {
  return (expense.trip_expense_shares || []).some((s) => s.is_settled);
}

/**
 * Creates an expense with its shares. When the payer is the current user, a
 * personal "Viaje" transaction is created too and linked to the expense.
 */
export async function createTripExpense(params: {
  trip: Pick<Trip, 'id' | 'name' | 'currency'>;
  input: TripExpenseInput;
  shares: ShareInput[];
  members: TripMember[];
  currentUserId: string;
}): Promise<void> {
  const { trip, input, shares, members, currentUserId } = params;

  const payerIsMe = isPaidByUser(members, input.paid_by_member_id, currentUserId);
  const personalMoney = payerIsMe
    ? await tripAmountInBase(currentUserId, trip.currency, input.amount, input.expense_date)
    : null;

  const { data: expense, error } = await supabase
    .from('trip_expenses')
    .insert([{ ...input, trip_id: trip.id, created_by: currentUserId }])
    .select()
    .single();

  if (error) throw error;

  try {
    await insertShares(expense.id, shares);
  } catch (sharesError) {
    await supabase.from('trip_expenses').delete().eq('id', expense.id);
    throw sharesError;
  }

  if (personalMoney) {
    const transactionId = await createPersonalTransaction(currentUserId, trip.name, input, personalMoney);
    await setExpenseTransactionId(expense.id, transactionId);
  }
}

/**
 * Updates an expense, replaces its shares and keeps the current user's
 * personal transaction in sync (create / update / delete as needed).
 * Expenses with settled shares cannot be edited (their debts were already paid).
 */
export async function updateTripExpense(params: {
  trip: Pick<Trip, 'id' | 'name' | 'currency' | 'created_by'>;
  expense: TripExpenseWithShares;
  input: TripExpenseInput;
  shares: ShareInput[];
  members: TripMember[];
  currentUserId: string;
}): Promise<void> {
  const { trip, expense, input, shares, members, currentUserId } = params;

  if (!canManageExpense({ currentUserId, tripOwnerId: trip.created_by, expenseCreatedBy: expense.created_by })) {
    throw new Error('Solo quien creó el gasto o el dueño del viaje pueden editarlo');
  }

  if (hasSettledShares(expense)) {
    throw new Error('Este gasto tiene deudas saldadas y ya no se puede editar');
  }

  const wasMine = isPaidByUser(members, expense.paid_by_member_id, currentUserId);
  const isMine = isPaidByUser(members, input.paid_by_member_id, currentUserId);
  const personalMoney = isMine
    ? await tripAmountInBase(currentUserId, trip.currency, input.amount, input.expense_date)
    : null;

  // `input` carries both `amount` (trip currency) and `original_amount` (expense currency).
  const { error: updateError } = await supabase
    .from('trip_expenses')
    .update(input)
    .eq('id', expense.id);
  if (updateError) throw updateError;

  const { error: deleteSharesError } = await supabase
    .from('trip_expense_shares')
    .delete()
    .eq('expense_id', expense.id);
  if (deleteSharesError) throw deleteSharesError;

  await insertShares(expense.id, shares);

  let touchedTransactions = false;

  if (expense.transaction_id && wasMine && isMine && personalMoney) {
    const { error } = await supabase
      .from('transactions')
      .update({
        ...personalMoney,
        date: input.expense_date,
        description: buildTripTransactionDescription(trip.name, input.description),
      })
      .eq('id', expense.transaction_id)
      .eq('user_id', currentUserId);
    if (error) throw error;
    touchedTransactions = true;
  } else if (expense.transaction_id && wasMine && !isMine) {
    await setExpenseTransactionId(expense.id, null);
    await deleteTransaction(expense.transaction_id, currentUserId);
    touchedTransactions = true;
  } else if (isMine && personalMoney && !(expense.transaction_id && wasMine)) {
    const transactionId = await createPersonalTransaction(currentUserId, trip.name, input, personalMoney);
    await setExpenseTransactionId(expense.id, transactionId);
  }

  if (touchedTransactions) {
    await recalculateAllBalances(currentUserId);
  }
}

/** Deletes an expense and, if it was paid by the current user, its transaction. */
export async function deleteTripExpense(params: {
  trip: Pick<Trip, 'created_by'>;
  expense: TripExpenseWithShares;
  members: TripMember[];
  currentUserId: string;
}): Promise<void> {
  const { trip, expense, members, currentUserId } = params;

  if (!canManageExpense({ currentUserId, tripOwnerId: trip.created_by, expenseCreatedBy: expense.created_by })) {
    throw new Error('Solo quien creó el gasto o el dueño del viaje pueden eliminarlo');
  }

  if (hasSettledShares(expense)) {
    throw new Error('Este gasto tiene deudas saldadas y ya no se puede eliminar');
  }

  const { error } = await supabase.from('trip_expenses').delete().eq('id', expense.id);
  if (error) throw error;

  if (expense.transaction_id && isPaidByUser(members, expense.paid_by_member_id, currentUserId)) {
    await deleteTransaction(expense.transaction_id, currentUserId);
    await recalculateAllBalances(currentUserId);
  }
}

// ============================================
// Settlements
// ============================================

/**
 * Marks every unsettled share between the two members as settled and, only for
 * the current user, records the payment as a personal transaction
 * ("Saldo de deuda" when paying, "Cobro de deuda" when collecting).
 */
export async function settleDebt(params: {
  trip: Pick<Trip, 'name' | 'currency'>;
  settlement: DebtSettlement;
  expenses: TripExpenseWithShares[];
  members: TripMember[];
  currentUserId: string;
}): Promise<void> {
  const { trip, settlement, expenses, members, currentUserId } = params;
  const shareIds = getSharesToSettle(expenses, settlement.fromMemberId, settlement.toMemberId);
  if (shareIds.length === 0) return;

  const currentMember = members.find((m) => m.user_id === currentUserId);
  const settledAt = new Date();
  const today = localDateOf(settledAt);
  // The personal transaction converts the trip currency to the base at the settlement date.
  // It is resolved first so a failed lookup does not leave shares settled without a transaction.
  const money = currentMember
    ? await tripAmountInBase(currentUserId, trip.currency, settlement.amount, today)
    : null;

  const { error } = await supabase
    .from('trip_expense_shares')
    .update({ is_settled: true, settled_at: settledAt.toISOString() })
    .in('id', shareIds);
  if (error) throw error;

  if (!currentMember || !money) return;

  const nameOf = (id: string) => members.find((m) => m.id === id)?.display_name || 'Desconocido';
  const base = {
    user_id: currentUserId,
    ...money,
    date: today,
    is_recurring: false,
    installments: null,
    current_installment: null,
    paid: true,
    parent_transaction_id: null,
    due_date: null,
    balance_total: null,
    ticket_id: null,
    service_id: null,
  };

  if (currentMember.id === settlement.fromMemberId) {
    await addTransaction({
      ...base,
      type: 'expense',
      category: 'Saldo de deuda',
      description: `Saldo deuda a ${nameOf(settlement.toMemberId)} - ${trip.name}`,
    });
  } else if (currentMember.id === settlement.toMemberId) {
    await addTransaction({
      ...base,
      type: 'income',
      category: 'Cobro de deuda',
      description: `Cobro deuda de ${nameOf(settlement.fromMemberId)} - ${trip.name}`,
    });
  }
}
