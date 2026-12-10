// Tipos mínimos das regras puras usadas pelas telas em React; o domínio continua em JavaScript.
export interface FinanceCategory {
  id: string;
  name: string;
  type: 'income' | 'expense';
  color: string;
  active: boolean;
}
export interface FinanceGoal {
  id: string;
  name: string;
  target: number;
  subtitle: string;
  current: number;
  openingAmount?: number;
  contributions?: { id: string; date: string; amount: number }[];
}
export interface FinanceState {
  revision: number;
  categories: FinanceCategory[];
  methods: { id: string; name: string }[];
  entries: unknown[];
  fixedAccounts?: unknown[];
  goals?: FinanceGoal[];
  monthlyLimits?: Record<string, number | null>;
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
  paymentMethodId?: string | null;
  remainingAmount?: number;
  seriesId?: string;
  seriesIndex?: number;
  seriesCount?: number;
}
export interface OverdueRow extends FinanceRow {
  month: string;
  remainingAmount: number;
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
): {
  categories: (FinanceCategory & { value: number })[];
  budget: {
    defined: boolean;
    scope: 'global' | 'categories';
    limit: number;
    used: number;
    remaining: number;
    outside: number;
  };
};
export function overdueRows(s: FinanceState, referenceMonth: string, asOf: string): OverdueRow[];
export function emptyState(): FinanceState;
export function saveBudget(
  s: FinanceState,
  month: string,
  categoryId: string,
  amount: number | null,
): void;
export function saveFixed(s: FinanceState, fixed: Record<string, unknown>): void;
export function budgetsFor(s: FinanceState, month: string): Record<string, number>;
export function copyPreviousBudget(s: FinanceState, month: string): void;
export function adjacentMonth(month: string, step: number): string | null;
export function cents(input: string, options?: { allowZero?: boolean }): number;
export function saveGoal(
  s: FinanceState,
  goal: {
    id: string;
    name: string;
    target: number;
    subtitle?: string;
    openingAmount?: number;
  },
): void;
export function saveContribution(
  s: FinanceState,
  goalId: string,
  contribution: { id: string; date: string; amount: number },
): void;
export function removeContribution(s: FinanceState, goalId: string, id: string): void;
export function removeGoal(s: FinanceState, id: string): void;
