import { spentCents } from '../../src/domain/services/money.ts';
import { MAX_AMOUNT } from '../../previews/controle-financeiro/finance-domain.mjs';

// "Mercado" é a 3ª categoria de despesa do catálogo inicial (id estável).
export const MARKET_CATEGORY_ID = 'D03';
export const shoppingEntryId = (listId) => `shopping:${listId}`;

// Reflete no estado financeiro (por referência) o que mudou nas compras: finalizar a lista
// cria um lançamento de despesa já pago; sair de "finalizada" (reabrir, excluir) o remove.
// `completedId` só vem de completeList: restaurar backup não cria lançamentos retroativos.
// Devolve true se o estado mudou. Nunca lança: o financeiro não pode bloquear a compra.
export function applyShoppingToFinance(state, beforeLists, snapshot, completedId) {
  let changed = false;
  const stillCompleted = new Set(
    snapshot.lists.filter((l) => l.status === 'completed').map((l) => l.id),
  );
  for (const l of beforeLists) {
    if (l.status !== 'completed' || stillCompleted.has(l.id)) continue;
    const id = shoppingEntryId(l.id);
    const kept = state.entries.filter((e) => e.id !== id);
    if (kept.length !== state.entries.length) {
      state.entries = kept;
      changed = true;
    }
  }
  const list = snapshot.lists.find((l) => l.id === completedId && l.status === 'completed');
  const id = list && shoppingEntryId(list.id);
  if (!list || state.entries.some((e) => e.id === id)) return changed;
  const amount = spentCents(snapshot.items.filter((i) => i.shoppingListId === list.id));
  const category =
    state.categories.find((c) => c.id === MARKET_CATEGORY_ID && c.type === 'expense' && c.active) ??
    state.categories.find((c) => c.type === 'expense' && c.active);
  if (!category || amount < 1 || amount > MAX_AMOUNT || !list.purchaseDate) return changed;
  const name = (list.marketName || list.storeName || list.description || '').trim();
  state.entries.push({
    id,
    name: (name || 'Compra no mercado').slice(0, 80),
    type: 'expense',
    date: list.purchaseDate,
    amount,
    categoryId: category.id,
    paymentMethodId: null,
    paid: true,
    observation: '',
  });
  return true;
}
