import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import {
  emptyState,
  saveBudget,
  saveFixed,
  type FinanceState,
} from '../../../../previews/controle-financeiro/finance-domain.mjs';
import {
  saveLedgerEntry,
  saveMonthlyLimit,
  // @ts-expect-error Módulo da preview em JavaScript, sem declaração de tipos.
} from '../../../../previews/controle-financeiro/finance-ledger.mjs';
import { OverviewScreen } from './OverviewScreen';

afterEach(cleanup);
const TODAY = '2026-11-15';
const MONTH = '2026-11';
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
function stateWith(...entries: Record<string, unknown>[]): FinanceState {
  const state = emptyState();
  for (const e of entries) saveLedgerEntry(state, entry(e));
  return state;
}
function setup(state: FinanceState, month = MONTH) {
  const commands = {
    newEntry: vi.fn(),
    newFixed: vi.fn(),
    payFixed: vi.fn(),
    openEntry: vi.fn(),
    showPending: vi.fn(),
    reviewMonth: vi.fn(),
  };
  const onNavigate = vi.fn();
  const view = render(
    <OverviewScreen
      snapshot={{ state, month }}
      todayIso={TODAY}
      commands={commands}
      onNavigate={onNavigate}
    />,
  );
  return { ...view, commands, onNavigate };
}

describe('OverviewScreen', () => {
  it('sem nenhum dado, guia os primeiros passos', () => {
    const { commands, onNavigate } = setup(emptyState());
    expect(screen.getByRole('heading', { name: 'Vamos começar' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Novo lançamento/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Nova conta fixa' }));
    fireEvent.click(screen.getByRole('button', { name: 'Planejar' }));
    expect(commands.newEntry).toHaveBeenCalledOnce();
    expect(commands.newFixed).toHaveBeenCalledOnce();
    expect(onNavigate).toHaveBeenCalledWith('budget');
    expect(screen.queryByLabelText('Saldos e movimentação mensal')).toBeNull();
  });

  it('mostra o saldo do mês e o quanto da receita já foi gasto', () => {
    setup(
      stateWith(
        { id: 'a', type: 'income', categoryId: 'R01', amount: 500000 },
        { id: 'b', amount: 125000 },
        { id: 'c', categoryId: 'D15', amount: 50000 },
      ),
    );
    const balance = screen.getByLabelText('Saldos e movimentação mensal');
    expect(balance.textContent).toMatch(/Sobrou no mês.*R\$\s3\.250,00/);
    expect(screen.getByText('Você gastou 25% do que entrou')).toBeTruthy();
    expect(within(balance).getByRole('img').getAttribute('aria-label')).toBe(
      'Gasto de 25% do que entrou',
    );
  });

  it('sem receitas pagas avisa em vez de calcular a porcentagem', () => {
    setup(stateWith({ id: 'b', amount: 5000 }));
    expect(screen.getByText('Sem receitas no mês')).toBeTruthy();
  });

  it('gasto acima da receita enche a barra e a marca como excedida', () => {
    const { container } = setup(
      stateWith(
        { id: 'a', type: 'income', categoryId: 'R01', amount: 10000 },
        { id: 'b', amount: 30000 },
      ),
    );
    const fill = container.querySelector<HTMLElement>('.spend-fill')!;
    expect(fill.classList.contains('over')).toBe(true);
    expect(fill.style.width).toBe('100%');
  });

  describe('orçamento mensal', () => {
    it('sem limites, convida a definir e leva ao Orçamento', () => {
      const { onNavigate } = setup(stateWith({ id: 'a', amount: 1000 }));
      expect(screen.getByText(/Defina limites por categoria/)).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: /Definir/ }));
      expect(onNavigate).toHaveBeenCalledWith('budget');
    });

    it('com limite total, mostra o uso e o que resta, e limita a barra a 100%', () => {
      const state = stateWith({ id: 'a', amount: 60000 });
      saveMonthlyLimit(state, MONTH, 100000);
      setup(state);
      expect(screen.getByText(/Restam\s+R\$\s400,00/)).toBeTruthy();
      expect(
        screen.getByRole('progressbar', { name: 'Uso do orçamento' }).getAttribute('aria-valuenow'),
      ).toBe('60');
      cleanup();
      saveMonthlyLimit(state, MONTH, 20000);
      setup(state);
      expect(screen.getByText(/Excedeu\s+R\$\s400,00/)).toBeTruthy();
      expect(
        screen.getByRole('progressbar', { name: 'Uso do orçamento' }).getAttribute('aria-valuenow'),
      ).toBe('100');
      expect(screen.getByRole('button', { name: /Ajustar/ })).toBeTruthy();
    });

    it('com limites por categoria, informa o gasto fora das categorias com limite', () => {
      const state = stateWith(
        { id: 'a', amount: 30000 },
        { id: 'b', categoryId: 'D03', amount: 7000 },
      );
      saveBudget(state, MONTH, 'D01', 50000);
      setup(state);
      expect(screen.getByText(/Soma dos limites por categoria/)).toBeTruthy();
      expect(screen.getByText(/R\$\s70,00 em categorias sem limite/)).toBeTruthy();
    });
  });

  describe('contas próximas do vencimento', () => {
    const fixed = () => {
      const state = stateWith({
        id: 'bill',
        name: 'Dentista <i>',
        date: '2026-11-25',
        paid: false,
        amount: 8000,
      });
      saveFixed(state, {
        id: 'rent',
        name: 'Aluguel',
        amount: 120000,
        dueDay: 20,
        categoryId: 'D01',
        paymentMethodId: 'P2',
        startMonth: MONTH,
        from: MONTH,
        endMonth: null,
      });
      return state;
    };

    it('lista as próximas, trata o nome como texto e abre pagamento ou edição', () => {
      const { container, commands } = setup(fixed());
      const bills = [...container.querySelectorAll('.bill')];
      expect(bills.map((b) => b.querySelector('.bill-date small')!.textContent)).toEqual([
        'FIXA',
        'AVULSA',
      ]);
      expect(container.querySelector('.bill-info i')).toBeNull();
      expect(screen.getAllByText('Dentista <i>')).toHaveLength(2);
      expect(within(bills[0] as HTMLElement).getByText('Pix')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Pagar competência' }));
      fireEvent.click(screen.getByRole('button', { name: 'Editar pagamento' }));
      expect(commands.payFixed).toHaveBeenCalledWith('rent');
      expect(commands.openEntry).toHaveBeenCalledWith('bill');
    });

    it('sem contas a vencer, avisa', () => {
      setup(stateWith({ id: 'a', amount: 1000 }));
      expect(screen.getByText('Nenhuma conta a vencer neste mês.')).toBeTruthy();
    });

    it('atrasadas do mês e pendências de meses anteriores abrem os atalhos', () => {
      const { commands } = setup(
        stateWith(
          { id: 'late', name: 'Luz', date: '2026-11-05', paid: false },
          { id: 'old', name: 'Água', date: '2026-10-05', paid: false },
        ),
      );
      fireEvent.click(screen.getByRole('button', { name: 'Ver contas pendentes e atrasadas' }));
      expect(commands.showPending).toHaveBeenCalledOnce();
      expect(screen.getByText('Pendências de meses anteriores')).toBeTruthy();
      expect(screen.getByText(/1 conta\(s\) · R\$\s100,00 em aberto/)).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Abrir mês' }));
      expect(commands.reviewMonth).toHaveBeenCalledWith('2026-10');
    });

    it('sem atrasos, não mostra esses atalhos', () => {
      setup(stateWith({ id: 'a', amount: 1000 }));
      expect(screen.queryByRole('button', { name: 'Ver contas pendentes e atrasadas' })).toBeNull();
      expect(screen.queryByText('Pendências de meses anteriores')).toBeNull();
    });
  });

  describe('últimos lançamentos', () => {
    it('mostra os cinco mais recentes com a situação de cada um', () => {
      const { container } = setup(
        stateWith(
          { id: '1', name: 'Mercado', date: '2026-11-14' },
          { id: '2', name: 'Cartão <u>', date: '2026-11-13', paymentMethodId: 'P4' },
          { id: '3', name: 'Seguro', date: '2026-11-12', paid: false },
          { id: '4', name: 'Salário', type: 'income', categoryId: 'R01', date: '2026-11-11' },
          { id: '5', name: 'Livro', date: '2026-11-10' },
          { id: '6', name: 'Antigo', date: '2026-11-01' },
        ),
      );
      const items = [...container.querySelectorAll('.recent-transactions li')].map((li) =>
        li.textContent!.replace(/\s+/g, ' '),
      );
      expect(items).toHaveLength(5);
      expect(items[1]).toMatch(/Cartão <u>.*No crédito/);
      expect(items[2]).toMatch(/Seguro.*Pendente/);
      expect(items[3]).toMatch(/Salário.*\+\s?R\$\s100,00/);
      expect(items[0]).toMatch(/−\s?R\$\s100,00/);
      expect(container.querySelector('.recent-transactions u')).toBeNull();
      expect(screen.queryByText('Antigo')).toBeNull();
    });

    it('mês sem lançamentos oferece criar um e "Ver todos" leva a Lançamentos', () => {
      const state = stateWith({ id: 'a', date: '2026-10-10' });
      const { commands, onNavigate } = setup(state);
      expect(screen.getByText('Nenhum lançamento em novembro de 2026.')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: /Novo lançamento/ }));
      expect(commands.newEntry).toHaveBeenCalledOnce();
      fireEvent.click(screen.getByRole('button', { name: /Ver todos/ }));
      expect(onNavigate).toHaveBeenCalledWith('transactions');
    });
  });
});
