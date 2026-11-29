import test from 'node:test';
import assert from 'node:assert/strict';
import {
  emptyState,
  saveFixed,
  fixedRows,
  payFixed,
  skipFixed,
  deleteFixedAccount,
  endFixed,
  validateState,
} from './finance-domain.mjs';

const account = (s, over = {}) =>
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
    ...over,
  });

test('excluir este mês remove só essa cobrança e mantém os demais meses', () => {
  const s = emptyState();
  account(s);
  skipFixed(s, 'rent', '2026-11');
  assert.equal(fixedRows(s, '2026-11').length, 0);
  assert.equal(fixedRows(s, '2026-10').length, 1);
  assert.equal(fixedRows(s, '2026-12').length, 1);
  validateState(s);
});

test('mês já pago não pode ser excluído', () => {
  const s = emptyState();
  account(s);
  payFixed(s, 'rent', '2026-11', { date: '2026-11-08', amount: 100000, settle: true });
  assert.throws(() => skipFixed(s, 'rent', '2026-11'), /já paga/);
  assert.equal(fixedRows(s, '2026-11')[0].paid, true);
});

test('mês excluído não pode ser excluído de novo nem pago', () => {
  const s = emptyState();
  account(s);
  skipFixed(s, 'rent', '2026-11');
  assert.throws(() => skipFixed(s, 'rent', '2026-11'), /não está disponível/);
  assert.throws(
    () => payFixed(s, 'rent', '2026-11', { date: '2026-11-08', amount: 100000 }),
    /não está disponível/,
  );
});

test('excluir conta sem pagamentos remove a conta e as cobranças dela', () => {
  const s = emptyState();
  account(s);
  skipFixed(s, 'rent', '2026-11');
  deleteFixedAccount(s, 'rent');
  assert.equal(s.fixedAccounts.length, 0);
  assert.deepEqual(
    Object.keys(s.occurrences).filter((k) => k.startsWith('rent:')),
    [],
  );
  assert.equal(fixedRows(s, '2026-12').length, 0);
  validateState(s);
});

test('conta com pagamento não pode ser excluída, só encerrada', () => {
  const s = emptyState();
  account(s);
  payFixed(s, 'rent', '2026-10', { date: '2026-10-08', amount: 100000, settle: true });
  assert.throws(() => deleteFixedAccount(s, 'rent'), /encerre a recorrência/);
  endFixed(s, 'rent', '2026-10');
  assert.equal(s.fixedAccounts[0].endMonth, '2026-10');
  assert.equal(fixedRows(s, '2026-11').length, 0);
});
