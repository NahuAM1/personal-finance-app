import { addMonths } from "@/lib/dates/local-time";
import type { CreditInstallment, CreditPurchase, OmitNew } from "@/types/database";

export type NewCreditPurchase = OmitNew<CreditPurchase, "id" | "created_at" | "updated_at">;
export type NewCreditInstallment = OmitNew<CreditInstallment, "id" | "credit_purchase_id" | "created_at" | "updated_at">;

/** A card purchase in installments, as the agent's add_card_purchase tool reads it. */
export interface CreditPurchaseInput {
  description: string;
  category: string;
  totalAmount: number;
  installments: number;
  /** The day of the purchase in Argentina, as YYYY-MM-DD. */
  startDate: string;
  cardId: string | null;
}

export interface AgentCreditPurchaseRecords {
  purchase: NewCreditPurchase;
  installments: NewCreditInstallment[];
}

export function buildAgentCreditPurchase(payload: CreditPurchaseInput, userId: string): AgentCreditPurchaseRecords {
  const monthlyAmount = Math.ceil((payload.totalAmount / payload.installments) * 100) / 100;

  const purchase: NewCreditPurchase = {
    user_id: userId,
    card_id: payload.cardId,
    description: payload.description,
    category: payload.category,
    total_amount: payload.totalAmount,
    installments: payload.installments,
    monthly_amount: monthlyAmount,
    start_date: payload.startDate,
  };

  // Calendar arithmetic on the day itself: no Date in the zone of the server, which turned a
  // purchase of the 1st into dues on the 29th.
  const installments: NewCreditInstallment[] = Array.from({ length: payload.installments }, (_, i) => ({
    installment_number: i + 1,
    due_date: addMonths(payload.startDate, i),
    amount: monthlyAmount,
    paid: false,
    paid_date: null,
    transaction_id: null,
  }));

  return { purchase, installments };
}
