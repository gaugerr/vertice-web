import { test, expect } from 'vitest';
import {
  emptyState,
  saveFixed,
  skipFixed,
  fixedRows,
} from '../../previews/controle-financeiro/finance-domain.mjs';
import { financeRows, readFinance, changesBetween } from './mapping.mjs';

// Exclusão de uma competência precisa sobreviver à ida e volta pelo mapeamento de workspace.
test('competência excluída vai como fixed_skipped e continua excluída ao ler de volta', () => {
  const s = emptyState();
  saveFixed(s, {
    id: 'rent',
    name: 'Aluguel',
    startMonth: '2026-10',
    endMonth: null,
    from: '2026-10',
    amount: 100000,
    categoryId: 'D01',
    paymentMethodId: 'P2',
    dueDay: 10,
  });
  skipFixed(s, 'rent', '2026-11');
  const rows = financeRows(s);
  const skipped = rows.find((r) => r.entity === 'finance_entries' && r.id === 'rent:2026-11');
  expect(skipped.body.fixed_skipped).toBe(true);
  const back = readFinance(rows.map((r) => ({ entity: r.entity, id: r.id, body: { ...r.body } })));
  expect(fixedRows(back, '2026-11')).toHaveLength(0);
  expect(fixedRows(back, '2026-12')).toHaveLength(1);
});

test('uma exclusão nova gera alteração para a competência excluída', () => {
  const s = emptyState();
  saveFixed(s, {
    id: 'rent',
    name: 'Aluguel',
    startMonth: '2026-10',
    endMonth: null,
    from: '2026-10',
    amount: 100000,
    categoryId: 'D01',
    paymentMethodId: 'P2',
    dueDay: 10,
  });
  const before = financeRows(s);
  skipFixed(s, 'rent', '2026-11');
  const changes = changesBetween(before, financeRows(s));
  expect(changes.some((c) => c.id === 'rent:2026-11' && c.body.fixed_skipped === true)).toBe(true);
});
