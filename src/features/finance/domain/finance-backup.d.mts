import type { FinanceState } from './finance-domain.mjs';
export const BACKUP_LIMIT: number;
export function createBackup(state: FinanceState, exportedAt?: string): string;
export function readBackup(raw: string, notes?: string[]): FinanceState;
