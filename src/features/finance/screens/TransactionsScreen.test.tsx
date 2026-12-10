import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import {
  emptyState,
  saveFixed,
  type FinanceState,
} from '../../../../previews/controle-financeiro/finance-domain.mjs';
import { saveLedgerEntry } from '../../../../previews/controle-financeiro/finance-ledger.mjs';
import { createFinanceBridge, type EntryRequest, type FixedRequest } from '../bridge';
import { account, MONTH, TODAY } from './fixedFixture';
import { TransactionsScreen } from './TransactionsScreen';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
const entry = (over: Record<string, unknown>) => ({
  id: 'e',
  name: 'Compra',
  type: 'expense',
  date: '2026-11-10',
  amount: 10000,
  categoryId: 'D01',
  paymentMethodId: 'P2',
  paid: true,
  observation: '',
  ...over,
});
// Hoje (15): Padaria pendente. Ontem (14): Salário. Dia 10: Mercado <b>x</b> (com observação),
// Cartão no crédito e Água. A conta fixa Aluguel vence no dia 20.
function fixture(): FinanceState {
  const s = emptyState();
  saveLedgerEntry(
    s,
    entry({ id: 'a', name: 'Padaria', date: TODAY, amount: 1850, categoryId: 'D03', paid: false }),
  );
  saveLedgerEntry(
    s,
    entry({
      id: 'b',
      name: 'Salário',
      date: '2026-11-14',
      amount: 500000,
      type: 'income',
      categoryId: 'R01',
    }),
  );
  saveLedgerEntry(
    s,
    entry({
      id: 'c',
      name: 'Mercado <b>x</b>',
      amount: 30000,
      categoryId: 'D03',
      observation: 'Ação do mês',
    }),
  );
  saveLedgerEntry(
    s,
    entry({ id: 'd', name: 'Fatura', amount: 12000, categoryId: 'D08', paymentMethodId: 'P4' }),
  );
  // O domínio não cria lançamento sem forma de pagamento; registros antigos ainda podem ter essa lacuna.
  s.entries.push(
    entry({
      id: 'f',
      name: 'Água',
      amount: 8000,
      categoryId: 'D02',
      paymentMethodId: null,
    }) as never,
  );
  saveFixed(
    s,
    account({
      id: 'rent',
      name: 'Aluguel',
      amount: 120000,
      dueDay: 20,
      startMonth: MONTH,
      from: MONTH,
    }),
  );
  return s;
}

function setup(initial: FinanceState = fixture(), month = MONTH) {
  const bridge = createFinanceBridge();
  const commit = vi.fn();
  const notify = vi.fn();
  let current = initial;
  let setState: (s: FinanceState) => void = () => {};
  function Harness() {
    const [state, set] = useState(initial);
    setState = set;
    return <TransactionsScreen snapshot={{ state, month }} todayIso={TODAY} bridge={bridge} />;
  }
  commit.mockImplementation(async (change: (s: FinanceState) => void) => {
    const next = structuredClone(current);
    change(next);
    current = next;
    act(() => setState(next));
  });
  bridge.attach({
    restore: async () => {},
    previousBackup: async () => null,
    showCategory() {},
    showPending() {},
    reviewMonth() {},
    notify,
    commit,
  });
  const entries: EntryRequest[] = [];
  const fixed: FixedRequest[] = [];
  bridge.onEntry((r) => entries.push(r));
  bridge.onFixed((r) => fixed.push(r));
  render(<Harness />);
  return { bridge, commit, notify, entries, fixed, state: () => current };
}
const list = () => document.querySelector<HTMLElement>('#transaction-list')!;
const names = () => [...list().querySelectorAll('.txn-info strong')].map((n) => n.textContent);
const select = (label: string) => screen.getByLabelText(label) as HTMLSelectElement;
const search = () => screen.getByLabelText('Buscar lançamento') as HTMLInputElement;
const pick = (label: string, value: string) =>
  fireEvent.change(select(label), { target: { value } });

describe('Lançamentos em React', () => {
  it('agrupa por dia (Hoje, Ontem, data) e mostra texto do usuário como texto', () => {
    setup();
    // A lista vem em ordem de data, do mais recente ao mais antigo.
    expect([...list().querySelectorAll('.day-heading')].map((h) => h.textContent)).toEqual([
      'sexta-feira, 20 de novembro',
      'Hoje',
      'Ontem',
      'terça-feira, 10 de novembro',
    ]);
    expect(names()).toContain('Mercado <b>x</b>');
    expect(list().querySelector('b')).toBeNull();
    // Sem filtro, os totais ficam no Resumo.
    expect(document.querySelector('.compact-summary')).toBeNull();
    // Dentro de um grupo, a data está no cabeçalho e não se repete na linha.
    expect(list().querySelector('.txn-info small')!.textContent).not.toMatch(/nov/);
  });

  it('busca sem acento, sem diferenciar maiúsculas, em nome e observação', () => {
    setup();
    fireEvent.change(search(), { target: { value: 'SALARIO' } });
    expect(names()).toEqual(['Salário']);
    fireEvent.change(search(), { target: { value: 'acao do mes' } });
    expect(names()).toEqual(['Mercado <b>x</b>']);
  });

  it('filtros de tipo, situação, origem, categoria e forma; Limpar volta a tudo', () => {
    setup();
    pick('Mostrar', 'income');
    expect(names()).toEqual(['Salário']);
    pick('Mostrar', 'pending');
    expect(names()).toEqual(['Aluguel', 'Padaria']);
    pick('Mostrar', 'fixed');
    expect(names()).toEqual(['Aluguel']);
    pick('Mostrar', 'entry');
    expect(names()).not.toContain('Aluguel');
    pick('Mostrar', 'all');
    pick('Categoria', 'D03');
    expect(names()).toEqual(['Padaria', 'Mercado <b>x</b>']);
    pick('Pagamento', 'P2');
    expect(names()).toEqual(['Padaria', 'Mercado <b>x</b>']);
    pick('Pagamento', 'none');
    expect(screen.getByText(/Nenhum lançamento com esses filtros/)).toBeTruthy();
    pick('Categoria', 'all');
    expect(names()).toEqual(['Água']);
    fireEvent.click(screen.getByRole('button', { name: 'Limpar' }));
    expect(names()).toHaveLength(6);
    expect(screen.queryByRole('button', { name: 'Limpar' })).toBeNull();
  });

  it('com filtro ativo mostra os totais da lista (despesas em centavos, sem a receita)', () => {
    setup();
    pick('Mostrar', 'expense');
    const summary = document.querySelector<HTMLElement>('.compact-summary')!;
    expect(summary.textContent).toMatch(/Receitas\s*R\$\s*0,00/);
    // Só o que já foi pago entra nas despesas: Mercado 300 + Fatura 120 + Água 80. Padaria e Aluguel estão pendentes.
    expect(summary.textContent).toMatch(/Despesas\s*R\$\s*500,00/);
    expect(summary.textContent).toMatch(/Lançamentos\s*5/);
  });

  it('atalhos de outras telas definem os filtros pela ponte e sobrevivem à troca de tela', () => {
    const { bridge } = setup();
    act(() => bridge.setFilters({ status: 'pending', type: 'expense' }));
    expect(select('Mostrar').value).toBe('expense-pending');
    expect(
      within(select('Mostrar')).getByRole('option', { name: 'Despesas pendentes' }),
    ).toBeTruthy();
    expect(names()).toEqual(['Aluguel', 'Padaria']);
    cleanup();
    render(
      <TransactionsScreen
        snapshot={{ state: fixture(), month: MONTH }}
        todayIso={TODAY}
        bridge={bridge}
      />,
    );
    expect(names()).toEqual(['Aluguel', 'Padaria']);
    act(() => bridge.setFilters({ category: '__overview_others__', type: 'expense' }));
    expect(
      within(select('Categoria')).getByRole('option', { name: 'Outros (agrupados)' }),
    ).toBeTruthy();
  });

  it('mês sem lançamentos e filtro sem resultado têm avisos diferentes', () => {
    const { entries } = setup(emptyState());
    expect(screen.getByText(/Nenhum lançamento em novembro de 2026/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Novo lançamento/ }));
    expect(entries).toEqual([{ kind: 'new' }]);
    cleanup();
    setup();
    fireEvent.change(search(), { target: { value: 'zzz' } });
    expect(screen.getByText(/Nenhum lançamento com esses filtros/)).toBeTruthy();
  });

  it('o menu da linha avulsa edita e copia pela ponte', () => {
    const { entries } = setup();
    const row = within(list()).getByText('Salário', { selector: 'strong' }).closest('article')!;
    fireEvent.click(within(row).getByRole('button', { name: 'Editar', hidden: true }));
    fireEvent.click(within(row).getByRole('button', { name: 'Copiar', hidden: true }));
    expect(entries).toEqual([
      { kind: 'edit', id: 'b' },
      { kind: 'copy', id: 'b' },
    ]);
  });

  it('exclui só depois de confirmar e grava pelo commit; cancelar não grava', async () => {
    const { commit, state } = setup();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const row = () =>
      within(list()).getByText('Padaria', { selector: 'strong' }).closest('article')!;
    fireEvent.click(within(row()).getByRole('button', { name: 'Excluir', hidden: true }));
    expect(confirm).toHaveBeenCalledWith(
      'Excluir o lançamento “Padaria”? Essa ação não pode ser desfeita.',
    );
    expect(commit).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    fireEvent.click(within(row()).getByRole('button', { name: 'Excluir', hidden: true }));
    await vi.waitFor(() => expect(screen.queryByText('Padaria')).toBeNull());
    expect(commit.mock.calls[0][1]).toBe('Lançamento excluído.');
    expect(state().entries.map((e) => e.id)).not.toContain('a');
  });

  it('erro ao excluir vai para o aviso, não para um alerta', async () => {
    const { commit, notify } = setup();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    commit.mockRejectedValueOnce(new Error('Falha ao gravar.'));
    const row = within(list()).getByText('Padaria', { selector: 'strong' }).closest('article')!;
    fireEvent.click(within(row).getByRole('button', { name: 'Excluir', hidden: true }));
    await vi.waitFor(() => expect(notify).toHaveBeenCalledWith('Falha ao gravar.'));
    expect(screen.getByText('Padaria')).toBeTruthy();
  });

  it('a linha de conta fixa paga ou abre os detalhes pelos diálogos do React; paga não oferece Pagar', () => {
    const { fixed } = setup();
    const row = within(list()).getByText('Aluguel', { selector: 'strong' }).closest('article')!;
    expect(within(row).queryByRole('button', { name: 'Editar', hidden: true })).toBeNull();
    fireEvent.click(within(row).getByRole('button', { name: /Pagar/, hidden: true }));
    fireEvent.click(within(row).getByRole('button', { name: /Detalhes/, hidden: true }));
    expect(fixed).toEqual([
      { kind: 'pay', id: 'rent' },
      { kind: 'details', id: 'rent' },
    ]);
  });
});
