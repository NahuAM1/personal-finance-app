/** Movement detected by /api/transcribe-transaction from a voice note. */
export interface VoiceTransaction {
  type: 'income' | 'expense';
  amount: number;
  category: string;
  description: string;
  currency?: string | null;
}

function extractJson(raw: string): string {
  const fenced = raw.match(/```json([\s\S]*?)```/) || raw.match(/```([\s\S]*?)```/);
  return fenced ? fenced[1].trim() : raw;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/**
 * Reads the transcription response (a JSON string, possibly inside a code fence, or an object)
 * with the same rules as the page's transcription handler. Returns null when it is not a usable
 * income or expense.
 */
export function parseVoiceTransaction(raw: unknown): VoiceTransaction | null {
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(extractJson(raw));
    } catch {
      return null;
    }
  }
  if (!isRecord(parsed)) return null;

  const { type, category, description, currency } = parsed;
  if (type !== 'income' && type !== 'expense') return null;
  if (typeof category !== 'string' || typeof description !== 'string') return null;

  const amount =
    typeof parsed.amount === 'number'
      ? parsed.amount
      : typeof parsed.amount === 'string' && parsed.amount.trim() !== ''
        ? Number(parsed.amount)
        : NaN;
  if (!Number.isFinite(amount)) return null;

  const result: VoiceTransaction = { type, amount, category, description };
  if (typeof currency === 'string' || currency === null) result.currency = currency;
  return result;
}
