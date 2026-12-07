import type { Card, CreditInstallment, CreditPurchase, Loan, LoanPayment, Service, Transaction } from '@/types/database';
import { formatCardLabel } from '@/lib/cards';
import { deriveServiceStatus, type ServiceWithStatus } from '@/lib/services';
import { isBeforeDay } from '@/lib/dashboard/dates';

export type UpcomingPaymentKind = 'card' | 'service' | 'loan';

export interface UpcomingPayment {
  id: string;
  kind: UpcomingPaymentKind;
  /** Short title of the payment card: card, service or counterparty name. */
  name: string;
  /** Longer description for the accessible name, such as the full card label. */
  detail: string | null;
  /** yyyy-MM-dd */
  dueDate: string;
  /** Amount in the base currency. */
  amount: number;
  overdue: boolean;
  /** Amount in its original currency; null when a grouped payment mixes currencies. */
  original: { amount: number; currency: string } | null;
}

export interface UpcomingPaymentsInput {
  creditInstallments: CreditInstallment[];
  creditPurchases: CreditPurchase[];
  cards: Card[];
  services: Service[];
  transactions: Transaction[];
  loans: Loan[];
  loanPayments: LoanPayment[];
}

// Loans the user pays back; "given" loans are money coming in. Same rule as lib/expected-spend.ts.
const OUTGOING_LOAN_TYPES: ReadonlySet<Loan['loan_type']> = new Set<Loan['loan_type']>(['received', 'payment_plan']);

const KIND_ORDER: Readonly<Record<UpcomingPaymentKind, number>> = { card: 0, service: 1, loan: 2 };

interface Priced {
  amount: number;
  currency: string;
  original_amount: number;
}

function sumOriginals(items: readonly Priced[]): UpcomingPayment['original'] {
  const currency: string = items[0].currency;
  if (items.some((item: Priced) => item.currency !== currency)) return null;
  return { amount: items.reduce((sum: number, item: Priced) => sum + item.original_amount, 0), currency };
}

// A payment plus the obligation it belongs to: a card, a purchase without card or a loan.
interface Candidate {
  obligation: string;
  payment: UpcomingPayment;
}

/**
 * Keeps, per obligation, every overdue payment plus only the next upcoming one, so a
 * 12-installment purchase does not fill the list with future months.
 */
function overdueAndNext(candidates: readonly Candidate[]): UpcomingPayment[] {
  const nextByObligation: Map<string, UpcomingPayment> = new Map();
  const overdue: UpcomingPayment[] = [];
  candidates.forEach(({ obligation, payment }: Candidate) => {
    if (payment.overdue) {
      overdue.push(payment);
      return;
    }
    const current: UpcomingPayment | undefined = nextByObligation.get(obligation);
    if (!current || payment.dueDate < current.dueDate) nextByObligation.set(obligation, payment);
  });
  return [...overdue, ...Array.from(nextByObligation.values())];
}

interface CardGroup {
  card: Card;
  dueDate: string;
  installments: CreditInstallment[];
}

function cardPayments(input: UpcomingPaymentsInput, ref: Date): UpcomingPayment[] {
  const purchases: Map<string, CreditPurchase> = new Map(input.creditPurchases.map((purchase: CreditPurchase) => [purchase.id, purchase]));
  const cards: Map<string, Card> = new Map(input.cards.map((card: Card) => [card.id, card]));
  const groups: Map<string, CardGroup> = new Map();
  const withoutCard: Candidate[] = [];

  input.creditInstallments.forEach((installment: CreditInstallment) => {
    if (installment.paid) return;
    const purchase: CreditPurchase | undefined = purchases.get(installment.credit_purchase_id);
    if (!purchase) return;
    const card: Card | undefined = purchase.card_id === null ? undefined : cards.get(purchase.card_id);
    if (card) {
      const key: string = `card:${card.id}:${installment.due_date}`;
      const group: CardGroup = groups.get(key) ?? { card, dueDate: installment.due_date, installments: [] };
      group.installments.push(installment);
      groups.set(key, group);
      return;
    }
    withoutCard.push({
      obligation: `purchase:${purchase.id}`,
      payment: {
        id: `installment:${installment.id}`,
        kind: 'card',
        name: purchase.description,
        detail: `Cuota ${installment.installment_number} de ${purchase.installments}`,
        dueDate: installment.due_date,
        amount: installment.amount,
        overdue: isBeforeDay(installment.due_date, ref),
        original: { amount: installment.original_amount, currency: installment.currency },
      },
    });
  });

  const statements: Candidate[] = Array.from(groups.entries()).map(([id, group]: [string, CardGroup]) => {
    const count: number = group.installments.length;
    return {
      obligation: `card:${group.card.id}`,
      payment: {
        id,
        kind: 'card',
        name: group.card.name,
        detail: `${formatCardLabel(group.card)} · ${count} ${count === 1 ? 'cuota' : 'cuotas'}`,
        dueDate: group.dueDate,
        amount: group.installments.reduce((sum: number, installment: CreditInstallment) => sum + installment.amount, 0),
        overdue: isBeforeDay(group.dueDate, ref),
        original: sumOriginals(group.installments),
      },
    };
  });

  return [...overdueAndNext(statements), ...overdueAndNext(withoutCard)];
}

function servicePayments(input: UpcomingPaymentsInput, ref: Date): UpcomingPayment[] {
  return input.services
    .filter((service: Service) => service.is_active)
    .map((service: Service) => deriveServiceStatus(service, input.transactions, ref))
    .filter((item: ServiceWithStatus) => item.status === 'pending')
    .map((item: ServiceWithStatus) => ({
      id: `service:${item.service.id}`,
      kind: 'service',
      name: item.service.name,
      detail: null,
      dueDate: item.dueDate,
      amount: item.service.amount,
      overdue: isBeforeDay(item.dueDate, ref),
      original: { amount: item.service.original_amount, currency: item.service.currency },
    }));
}

function loanPayments(input: UpcomingPaymentsInput, ref: Date): UpcomingPayment[] {
  const loans: Map<string, Loan> = new Map(
    input.loans.filter((loan: Loan) => OUTGOING_LOAN_TYPES.has(loan.loan_type)).map((loan: Loan) => [loan.id, loan]),
  );
  const candidates: Candidate[] = input.loanPayments.flatMap((payment: LoanPayment): Candidate[] => {
    const loan: Loan | undefined = loans.get(payment.loan_id);
    if (payment.paid || !loan) return [];
    return [
      {
        obligation: `loan:${loan.id}`,
        payment: {
          id: `loan:${payment.id}`,
          kind: 'loan',
          name: loan.counterparty_name,
          detail: loan.payment_mode === 'installments' ? `Cuota ${payment.payment_number} de ${loan.installments_count}` : null,
          dueDate: payment.due_date,
          amount: payment.amount,
          overdue: isBeforeDay(payment.due_date, ref),
          original: { amount: payment.original_amount, currency: payment.currency },
        },
      },
    ];
  });
  return overdueAndNext(candidates);
}

/** "Próximos pagos" of Inicio: card statements, unpaid services of the month and loan payments, earliest first. */
export function buildUpcomingPayments(input: UpcomingPaymentsInput, ref: Date = new Date()): UpcomingPayment[] {
  return [...cardPayments(input, ref), ...servicePayments(input, ref), ...loanPayments(input, ref)].sort(
    (a: UpcomingPayment, b: UpcomingPayment) =>
      a.dueDate.localeCompare(b.dueDate) || KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.name.localeCompare(b.name),
  );
}
