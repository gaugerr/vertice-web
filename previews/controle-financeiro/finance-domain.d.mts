// Tipos mínimos das regras puras usadas pelas telas em React; o domínio continua em JavaScript.
export interface FinanceCategory {
  id: string;
  name: string;
  type: 'income' | 'expense';
  color: string;
}
export interface FinanceState {
  revision: number;
  categories: FinanceCategory[];
  [key: string]: unknown;
}
export interface FinanceRow {
  id: string;
  name: string;
  type: 'income' | 'expense';
  date: string;
  amount: number;
  paid: boolean;
  paidAmount?: number | null;
  categoryId: string;
  source: 'entry' | 'fixed';
  accountId?: string;
}
export interface SummaryTotals {
  income: number;
  invested: number;
  operatingExpense: number;
  resultBeforeSaving: number;
  remainingAfterSaving: number;
}
export function monthlyRows(s: FinanceState, month: string): FinanceRow[];
export function summaryTotals(s: FinanceState, month: string): SummaryTotals;
export function investedTotal(s: FinanceState, todayIso: string): number;
export function savingsMessage(totals: { income: number; invested: number }): string;
export function monthProjection(
  s: FinanceState,
  month: string,
  todayIso: string,
): { daysInMonth: number; daysPassed: number; dailySpend: number; projected: number } | null;
export function recentMonths(
  s: FinanceState,
  todayIso: string,
  count?: number,
): { month: string; hasData: boolean; income: number; invested: number; balance: number }[];
export function compareMonths(
  s: FinanceState,
  month: string,
): { previous: string | null; hasPrior: boolean };
export function overviewData(
  s: FinanceState,
  month: string,
): { categories: (FinanceCategory & { value: number })[] };
export function emptyState(): FinanceState;
