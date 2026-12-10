export function isCreditMethod(method?: { name?: string } | null): boolean;
export function paidCopy(input: { type: string; isCredit: boolean; paid: boolean }): {
  label: string;
  hint: string;
};
export function seriesPreview(input: {
  amount: number;
  date: string;
  mode: string;
  count: number;
}): { amounts: number[]; dates: string[]; first: string; last: string; total: number } | null;
export function seriesSummary(
  preview: NonNullable<ReturnType<typeof seriesPreview>>,
  mode: string,
): string;
