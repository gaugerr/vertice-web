import {
  emptyState,
  payFixed,
  saveFixed,
  type FinanceState,
} from '../../../../previews/controle-financeiro/finance-domain.mjs';

export const MONTH = '2026-11';
export const TODAY = '2026-11-15';
export const account = (over: Record<string, unknown>) => ({
  id: 'a',
  name: 'Conta',
  amount: 10000,
  dueDay: 5,
  categoryId: 'D01',
  paymentMethodId: 'P2',
  startMonth: '2026-10',
  from: '2026-10',
  endMonth: null,
  observation: '',
  ...over,
});
// Aluguel (vence dia 20: pendente), Internet (vence dia 5: atrasada), Luz (paga em novembro) e uma conta
// encerrada. Outubro do Aluguel foi pago, então ele tem histórico e não pode ser excluído.
export function fixedFixture(): FinanceState {
  const s = emptyState();
  saveFixed(s, account({ id: 'rent', name: 'Aluguel <b>', amount: 120000, dueDay: 20 }));
  saveFixed(
    s,
    account({
      id: 'net',
      name: 'Internet',
      amount: 10000,
      dueDay: 5,
      startMonth: MONTH,
      from: MONTH,
    }),
  );
  saveFixed(
    s,
    account({
      id: 'light',
      name: 'Luz',
      amount: 20000,
      dueDay: 10,
      categoryId: 'D02',
      startMonth: MONTH,
      from: MONTH,
    }),
  );
  saveFixed(
    s,
    account({
      id: 'old',
      name: 'Antiga',
      amount: 5000,
      startMonth: '2026-01',
      from: '2026-01',
      endMonth: '2026-03',
    }),
  );
  payFixed(s, 'rent', '2026-10', { date: '2026-10-20', amount: 120000, observation: 'ok' });
  payFixed(s, 'light', MONTH, { date: '2026-11-10', amount: 20000 });
  return s;
}
