import type { FinanceMove, FinanceState, FinanceWallet } from './finance-domain.mjs';
export function saveMonthlyLimit(s: FinanceState, month: string, limit: number | null): void;
export function saveLedgerEntry(s: FinanceState, entry: Record<string, unknown>): void;
export function saveWallet(s: FinanceState, wallet: FinanceWallet): void;
export function saveMove(s: FinanceState, move: FinanceMove): void;
export function walletBalance(s: FinanceState, id: string, at: string): number;
