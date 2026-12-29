export const planningViews: string[];
export const reactViews: string[];
export const financeTitles: Record<string, string>;
export function financeGroup(view: string): string;
export function financeRoute(view: string): string;
export function financeView(route: string): string | null;
