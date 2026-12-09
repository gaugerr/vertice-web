export function budgetStatus(
  used: number,
  limit: number | null,
): { key: 'none' | 'over' | 'near' | 'ok'; label: string };
export function budgetPercent(used: number, limit: number | null): number;
