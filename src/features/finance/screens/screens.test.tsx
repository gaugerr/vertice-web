import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import {
  emptyState,
  type FinanceState,
} from '../../../../previews/controle-financeiro/finance-domain.mjs';
// @ts-expect-error Módulo da preview em JavaScript, sem declaração de tipos.
import { saveLedgerEntry } from '../../../../previews/controle-financeiro/finance-ledger.mjs';
import { AnalysisScreen } from './AnalysisScreen';
import { WealthScreen } from './WealthScreen';

afterEach(cleanup);
const TODAY = '2026-11-15';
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
function withEntries(...entries: Record<string, unknown>[]): FinanceState {
  const state = emptyState();
  for (const e of entries) saveLedgerEntry(state, entry(e));
  return state;
}
const commands = () => ({ showCategory: vi.fn(), openEntry: vi.fn(), openFixed: vi.fn() });

describe('AnalysisScreen', () => {
  const state = withEntries(
    { id: 'salary', name: 'Salário', type: 'income', categoryId: 'R01', amount: 500000 },
    { id: 'rent', name: 'Aluguel <b>', amount: 120000 },
    { id: 'food', name: 'Feira', categoryId: 'D03', amount: 30000 },
    { id: 'save', name: 'CDB', categoryId: 'D15', amount: 50000 },
  );

  it('mostra os painéis do mês e trata o texto do usuário como texto, não HTML', () => {
    const { container } = render(
      <AnalysisScreen
        snapshot={{ state, month: '2026-11' }}
        todayIso={TODAY}
        commands={commands()}
      />,
    );
    for (const title of ['Fechamento previsto', 'Guardado no mês', 'Últimos 6 meses'])
      expect(screen.getByRole('heading', { name: title })).toBeTruthy();
    expect(screen.getByText('Aluguel <b>')).toBeTruthy();
    expect(container.querySelector('.top-expenses b')).toBeNull();
    expect(screen.getByText(/Você guardou 10% do que entrou/)).toBeTruthy();
  });

  it('pede ao app antigo para filtrar por categoria e abrir o lançamento', () => {
    const cmd = commands();
    render(
      <AnalysisScreen snapshot={{ state, month: '2026-11' }} todayIso={TODAY} commands={cmd} />,
    );
    const ranking = document.querySelector<HTMLElement>('.category-ranking')!;
    fireEvent.click(within(ranking).getByRole('button', { name: /Moradia/ }));
    expect(cmd.showCategory).toHaveBeenCalledWith('D01');
    fireEvent.click(
      within(document.querySelector<HTMLElement>('.top-expenses')!).getByRole('button', {
        name: /Aluguel/,
      }),
    );
    expect(cmd.openEntry).toHaveBeenCalledWith('rent');
  });

  it('mês sem dados: avisos vazios, sem projeção fora do mês atual nem comparação', () => {
    render(
      <AnalysisScreen
        snapshot={{ state: emptyState(), month: '2025-01' }}
        todayIso={TODAY}
        commands={commands()}
      />,
    );
    expect(screen.getAllByText('Nenhuma despesa paga neste mês.')).toHaveLength(3);
    expect(screen.queryByRole('heading', { name: 'Fechamento previsto' })).toBeNull();
    expect(screen.getByText(/Ainda não há lançamentos no mês anterior/)).toBeTruthy();
  });

  it('compara com o mês anterior e não imprime "0" quando nada foi guardado', () => {
    const compared = withEntries(
      { id: 'a', date: '2026-10-10', amount: 20000 },
      { id: 'b', date: '2026-11-10', amount: 30000 },
    );
    const { container } = render(
      <AnalysisScreen
        snapshot={{ state: compared, month: '2026-11' }}
        todayIso={TODAY}
        commands={commands()}
      />,
    );
    expect(screen.getByText(/R\$\s?100,00 a mais · antes/)).toBeTruthy();
    // Sem valor guardado, a linha "Restante após guardar" some; `&&` com 0 imprimiria um "0" solto.
    expect(container.querySelector('.month-comparison')!.children).toHaveLength(4);
  });
});

describe('WealthScreen', () => {
  it('mostra o guardado do mês e o acumulado até hoje, e leva às metas', () => {
    const state = withEntries(
      { id: 'a', date: '2026-10-10', categoryId: 'D15', amount: 20000 },
      { id: 'b', date: '2026-11-10', categoryId: 'D15', amount: 30000 },
    );
    const onNavigate = vi.fn();
    render(
      <WealthScreen
        snapshot={{ state, month: '2026-11' }}
        todayIso={TODAY}
        onNavigate={onNavigate}
      />,
    );
    const values = [...document.querySelectorAll('.wealth-value')].map((n) =>
      n.textContent!.replace(/\s/g, ' '),
    );
    expect(values).toEqual(['R$ 300,00', 'R$ 500,00']);
    fireEvent.click(screen.getByRole('button', { name: /Ver metas/ }));
    expect(onNavigate).toHaveBeenCalledWith('goals');
  });
});
