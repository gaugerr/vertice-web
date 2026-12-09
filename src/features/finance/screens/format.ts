// Mesmos formatos do Financeiro antigo; valores em centavos inteiros, só para exibição.
export const money = (cents: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(cents / 100);
export const compactMoney = (cents: number) =>
  new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 }).format(
    cents / 100,
  );
export const monthName = (month: string) =>
  new Date(`${month}-15T12:00:00`)
    .toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })
    .replace(/^./, (c) => c.toUpperCase());
export const shortMonth = (month: string) =>
  new Date(`${month}-15T12:00:00`).toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '');
export const dateName = (date: string) =>
  new Date(`${date}T12:00:00`).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
// Valor em centavos para um campo de texto (formato do Financeiro: 120,50).
export const decimal = (cents: number) => (cents / 100).toFixed(2).replace('.', ',');
