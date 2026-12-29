import type { FinanceState } from '../../src/features/finance/domain/finance-domain.mjs';

export interface FinanceRow {
  entity: string;
  id: string;
  body: Record<string, unknown>;
}
export function financeRows(state: FinanceState): FinanceRow[];
export function changesBetween(before: FinanceRow[], after: FinanceRow[]): unknown[];
