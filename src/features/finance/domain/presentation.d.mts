export function budgetStatus(
  used: number,
  limit: number | null,
): { key: 'none' | 'over' | 'near' | 'ok'; label: string };
export function budgetPercent(used: number, limit: number | null): number;
export function paymentStatus(input: {
  type: 'income' | 'expense';
  paid: boolean;
  partial: boolean;
  credit: boolean;
}): { key: 'received' | 'partial' | 'pending' | 'credit' | 'paid'; label: string };
export function dayLabel(iso: string, todayIso: string): string;
