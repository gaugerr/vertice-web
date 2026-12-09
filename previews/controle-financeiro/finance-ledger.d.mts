import type { FinanceState } from './finance-domain.mjs';
export function saveMonthlyLimit(s: FinanceState, month: string, limit: number | null): void;
export function saveLedgerEntry(s: FinanceState, entry: Record<string, unknown>): void;
