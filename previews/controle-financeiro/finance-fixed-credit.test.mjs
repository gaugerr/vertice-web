// Contas fixas com forma Crédito: não são reconhecidas na criação; seguem o pagamento manual, como as demais.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  emptyState,
  saveFixed,
  fixedRows,
  monthClassification,
  payFixed,
  undoFixed,
  monthlyRows,
  adjustFixed,
} from './finance-domain.mjs';
import { validateLedger } from './finance-ledger.mjs';

const TODAY = '2026-11-27';
const fixedCredit = (over) => ({
  id: 'f',
  name: 'Academia',
  startMonth: '2026-11',
  endMonth: null,
  from: '2026-11',
  amount: 8990,
  categoryId: 'D06',
  paymentMethodId: 'P4',
  dueDay: 15,
  ...over,
});

test('conta fixa de crédito nasce pendente, com valor restante e sem pagamento', () => {
  const s = emptyState();
  saveFixed(s, fixedCredit());
  const [row] = fixedRows(s, '2026-11');
  assert.equal(row.paid, false);
  assert.equal(row.paidAmount, 0);
  assert.equal(row.remainingAmount, 8990);
  assert.equal(row.date, '2026-11-15');
});

test('conta fixa de crédito gera ocorrências pendentes em todos os meses de vigência', () => {
  const s = emptyState();
  saveFixed(s, fixedCredit({ endMonth: '2027-01' }));
  for (const month of ['2026-11', '2026-12', '2027-01']) {
    const [row] = fixedRows(s, month);
    assert.equal(row.paid, false, month);
    assert.equal(row.remainingAmount, 8990, month);
  }
  assert.equal(fixedRows(s, '2027-02').length, 0);
});

test('conta fixa de crédito pendente conta como não paga, não como lançada', () => {
  const s = emptyState();
  saveFixed(s, fixedCredit({ endMonth: '2026-12' }));
  const nov = monthClassification(s, '2026-11', TODAY);
  assert.equal(nov.creditRecognized, 0);
  assert.equal(nov.unpaid, 8990);
});

test('conta fixa de crédito aceita pagamento manual e registra o valor pago', () => {
  const s = emptyState();
  saveFixed(s, fixedCredit());
  payFixed(s, 'f', '2026-11', { date: '2026-11-15', amount: 8990 });
  const [row] = fixedRows(s, '2026-11');
  assert.equal(row.paid, true);
  assert.equal(row.paidAmount, 8990);
  assert.equal(row.remainingAmount, 0);
  assert.doesNotThrow(() => validateLedger(s));
});

test('pagamento de conta fixa de crédito pode ser desfeito e volta a ficar pendente', () => {
  const s = emptyState();
  saveFixed(s, fixedCredit());
  payFixed(s, 'f', '2026-11', { date: '2026-11-15', amount: 8990 });
  undoFixed(s, 'f', '2026-11');
  const [row] = fixedRows(s, '2026-11');
  assert.equal(row.paid, false);
  assert.equal(row.remainingAmount, 8990);
});

test('contas fixas futuras não entram em compromissos futuros: divergência documentada, sem alteração de cálculo', () => {
  const s = emptyState();
  saveFixed(s, fixedCredit({ endMonth: '2027-06' }));
  assert.equal(monthClassification(s, '2026-11', TODAY).compromissosFuturos.count, 0);
  assert.ok(monthlyRows(s, '2026-12').length > 0);
});

test('ajuste de uma competência de conta fixa de crédito altera só esse mês, sem pagamento', () => {
  const s = emptyState();
  saveFixed(s, fixedCredit({ endMonth: '2026-12' }));
  adjustFixed(s, 'f', '2026-12', 9990, 'reajuste de dezembro');
  const dez = fixedRows(s, '2026-12')[0];
  assert.equal(dez.amount, 9990);
  assert.equal(dez.paid, false);
  assert.equal(dez.remainingAmount, 9990);
  assert.equal(fixedRows(s, '2026-11')[0].amount, 8990);
  assert.equal(s.fixedAccounts[0].versions[0].amount, 8990);
  assert.equal(s.occurrences['f:2026-12'].payment, undefined);
  assert.doesNotThrow(() => validateLedger(s));
});

test('ajuste de conta fixa já paga continua recusado, inclusive no crédito', () => {
  const s = emptyState();
  saveFixed(s, fixedCredit());
  payFixed(s, 'f', '2026-11', { date: '2026-11-15', amount: 8990 });
  assert.throws(() => adjustFixed(s, 'f', '2026-11', 9000), /Desfaça os pagamentos/);
});
