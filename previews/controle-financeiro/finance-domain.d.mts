// Tipos mínimos das regras puras usadas pelas telas em React; o domínio continua em JavaScript.
export interface FinanceCategory {
  id: string;
  name: string;
  type: 'income' | 'expense';
  color: string;
  icon?: string;
  active: boolean;
}
export interface FinanceMethod {
  id: string;
  name: string;
  active?: boolean;
}
export interface FixedVersion {
  from: string;
  amount: number;
  categoryId: string;
  paymentMethodId: string | null;
  dueDay: number;
}
export interface FixedAccount {
  id: string;
  name: string;
  startMonth: string;
  endMonth: string | null;
  observation?: string;
  versions: FixedVersion[];
}
export interface FixedPayment {
  date: string;
  amount: number;
  settled?: boolean;
  snapshot: { categoryId: string; paymentMethodId: string | null };
  history?: { date: string; amount: number; observation?: string }[];
}
export interface FinanceWallet {
  id: string;
  name: string;
  active: boolean;
  openingBalance: number;
  openingDate: string;
}
export interface FinanceMove {
  id: string;
  kind: string;
  fromWalletId: string;
  toWalletId: string;
  amount: number;
  date: string;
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
export interface FinanceEntry {
  id: string;
  name: string;
  type: 'income' | 'expense';
  amount: number;
  date: string;
  categoryId: string;
  paymentMethodId: string | null;
  walletId?: string;
  paid: boolean;
  paidAmount?: number | null;
  observation?: string;
  seriesId?: string;
  seriesKind?: 'installments' | 'repeat';
  seriesIndex?: number;
  seriesCount?: number;
}
export interface FinanceState {
  revision: number;
  categories: FinanceCategory[];
  methods: FinanceMethod[];
  entries: FinanceEntry[];
  fixedAccounts?: FixedAccount[];
  occurrences?: Record<string, { payment?: FixedPayment; skipped?: boolean }>;
  wallets?: FinanceWallet[];
  moves?: FinanceMove[];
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
  observation?: string;
  paymentDate?: string;
  month?: string;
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
export function summaryTotals(s: FinanceState, month: string, rows?: FinanceRow[]): SummaryTotals;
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
  otherIds: string[];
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
export function fixedRows(s: FinanceState, month: string): FinanceRow[];
export function payFixed(
  s: FinanceState,
  id: string,
  month: string,
  payment: {
    date: string;
    amount: number;
    observation?: string;
    settle?: boolean;
    walletId?: string | null;
  },
): void;
export function skipFixed(s: FinanceState, id: string, month: string): void;
export function deleteFixedAccount(s: FinanceState, id: string): void;
export function undoFixed(s: FinanceState, id: string, month: string): void;
export function adjustFixed(
  s: FinanceState,
  id: string,
  month: string,
  amount: number,
  note?: string,
): void;
export function endFixed(s: FinanceState, id: string, month: string): void;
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
export function saveCatalog(
  s: FinanceState,
  kind: 'categories' | 'methods',
  item: { id: string; name: string; type?: string },
): void;
export function toggleCatalog(s: FinanceState, kind: 'categories' | 'methods', id: string): void;

export function validMonth(month: string): boolean;
