import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import {
  budgetsFor,
  emptyState,
  saveBudget,
  type FinanceState,
} from '../../../../previews/controle-financeiro/finance-domain.mjs';
import {
  saveLedgerEntry,
  saveMonthlyLimit,
} from '../../../../previews/controle-financeiro/finance-ledger.mjs';
import { BudgetScreen } from './BudgetScreen';
import { OverviewScreen } from './OverviewScreen';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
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
// Moradia estourada (120%), Mercado perto do limite (86%), Contas de consumo com limite sem gasto,
// Outros arquivada com gasto e sem limite.
function fixture(): FinanceState {
  const state = emptyState();
  for (const e of [
    { id: 'a', categoryId: 'D01', amount: 120000 },
    { id: 'b', categoryId: 'D03', amount: 30000 },
    { id: 'c', categoryId: 'D16', amount: 5000 },
  ])
    saveLedgerEntry(state, entry(e));
  state.categories.find((c) => c.id === 'D16')!.active = false;
  saveBudget(state, MONTH, 'D01', 100000);
  saveBudget(state, MONTH, 'D03', 35000);
  saveBudget(state, MONTH, 'D02', 100000);
  return state;
}
function setup(state: FinanceState = fixture()) {
  let applied: FinanceState | undefined;
  const commands = {
    commit: vi.fn(async (change: (s: FinanceState) => void) => {
      applied = structuredClone(state);
      change(applied);
    }),
    notify: vi.fn(),
  };
  const onNavigate = vi.fn();
  const view = render(
    <BudgetScreen snapshot={{ state, month: MONTH }} commands={commands} onNavigate={onNavigate} />,
  );
  return { ...view, commands, onNavigate, applied: () => applied! };
}
const dialog = () => document.querySelector<HTMLElement>('#finance-react-dialog');
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
const typeLimit = (value: string) =>
  fireEvent.change(screen.getByLabelText('Limite (R$)'), { target: { value } });
const SAVED = 'Salvo. Acompanhe a sincronização.';

describe('BudgetScreen: leitura', () => {
  it('separa categorias com e sem limite, ordena pelo uso e mostra a situação de cada uma', () => {
    const { container } = setup();
    expect(screen.getByRole('heading', { name: 'Com limite' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Sem limite' })).toBeTruthy();
    const limited = [...container.querySelectorAll('.budget-row:not(.budget-none)')];
    expect(limited[0].textContent).toMatch(
      /Moradia.*Acima do limite.*R\$\s1\.200,00.* de R\$\s1\.000,00 · 120%.*Excedeu R\$\s200,00/,
    );
    expect(limited[1].textContent).toMatch(/Mercado.*Perto do limite.*86%.*Restam R\$\s50,00/);
    expect(limited[0].className).toContain('budget-over');
    expect(limited[1].className).toContain('budget-near');
    expect(
      screen.getByText('1 categoria(s) com limite sem gasto neste mês').closest('details')!
        .textContent,
    ).toContain('Contas de Consumo');
  });

  it('resume as contagens e mantém arquivadas com gasto', () => {
    setup();
    expect(
      screen.getByText(
        '3 com limite · 1 perto do limite · 1 acima · 13 sem limite. Alterações valem somente para novembro de 2026.',
      ),
    ).toBeTruthy();
    const archived = screen.getByText('Outros (arquivada)').closest('.budget-row')!;
    expect(archived.textContent).toMatch(/R\$\s50,00/);
    expect(
      within(archived as HTMLElement).getByRole('button', { name: 'Definir limite de Outros' }),
    ).toBeTruthy();
    expect(screen.getByText('12 categoria(s) sem gasto neste mês')).toBeTruthy();
  });

  it('sem limites, orienta e mostra que não há limite total', () => {
    setup(emptyState());
    expect(screen.getByText(/Nenhuma categoria com limite neste mês/)).toBeTruthy();
    expect(screen.getByText('Nenhum limite total definido.')).toBeTruthy();
    expect(screen.getByText(/Defina limites por categoria para acompanhar/)).toBeTruthy();
  });

  it('mostra o limite total e usa o mesmo painel mensal do Resumo', () => {
    const state = fixture();
    saveMonthlyLimit(state, MONTH, 250000);
    const { container, onNavigate } = setup(state);
    expect(container.querySelector('.wealth-value')!.textContent).toMatch(/R\$\s2\.500,00/);
    const summary = screen.getByLabelText('Orçamento mensal');
    fireEvent.click(within(summary).getByRole('button', { name: /Ajustar/ }));
    expect(onNavigate).toHaveBeenCalledWith('budget');
    // Convivência com o Resumo: mesmo estado, mesmo painel.
    cleanup();
    render(
      <OverviewScreen
        snapshot={{ state, month: MONTH }}
        todayIso="2026-11-15"
        commands={{
          newEntry() {},
          newFixed() {},
          payFixed() {},
          openEntry() {},
          showPending() {},
          reviewMonth() {},
        }}
        onNavigate={() => {}}
      />,
    );
    expect(screen.getByLabelText('Orçamento mensal').textContent).toBe(summary.textContent);
  });
});

describe('BudgetScreen: limite por categoria', () => {
  it('abre com o limite atual, grava em centavos e fecha', async () => {
    const { commands, applied } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Editar limite de Moradia' }));
    expect(screen.getByRole('heading', { name: 'Limite de Moradia' })).toBeTruthy();
    expect(
      screen.getByText(
        'O limite vale somente para Novembro de 2026. Deixe vazio para remover o limite.',
      ),
    ).toBeTruthy();
    expect((screen.getByLabelText('Limite (R$)') as HTMLInputElement).value).toBe('1000,00');
    typeLimit('1250,5');
    save();
    await waitFor(() => expect(dialog()).toBeNull());
    expect(commands.commit).toHaveBeenCalledWith(expect.any(Function), SAVED);
    expect(budgetsFor(applied(), MONTH).D01).toBe(125050);
    expect(budgetsFor(applied(), MONTH).D03).toBe(35000);
  });

  it('campo vazio remove o limite e zero é válido', async () => {
    const first = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Editar limite de Moradia' }));
    typeLimit('');
    save();
    await waitFor(() => expect(dialog()).toBeNull());
    expect(budgetsFor(first.applied(), MONTH).D01).toBeUndefined();
    cleanup();
    const second = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Editar limite de Mercado' }));
    typeLimit('0');
    save();
    await waitFor(() => expect(dialog()).toBeNull());
    expect(budgetsFor(second.applied(), MONTH).D03).toBe(0);
  });

  it('categoria sem limite abre vazia (Definir)', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Definir limite de Outros' }));
    expect((screen.getByLabelText('Limite (R$)') as HTMLInputElement).value).toBe('');
  });

  it('valor inválido mostra o erro e não grava', async () => {
    const { commands } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Editar limite de Moradia' }));
    typeLimit('1.250,00');
    save();
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toContain('Use um valor como 120,50'),
    );
    expect(commands.commit).not.toHaveBeenCalled();
    expect(dialog()).not.toBeNull();
  });

  it('falha ao gravar mantém o diálogo aberto com a mensagem e libera o botão', async () => {
    const { commands } = setup();
    commands.commit.mockRejectedValueOnce(new Error('O financeiro foi alterado em outra aba.'));
    fireEvent.click(screen.getByRole('button', { name: 'Editar limite de Moradia' }));
    typeLimit('900');
    save();
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('outra aba'));
    expect(dialog()).not.toBeNull();
    expect((screen.getByRole('button', { name: 'Salvar' }) as HTMLButtonElement).disabled).toBe(
      false,
    );
    expect((screen.getByLabelText('Limite (R$)') as HTMLInputElement).value).toBe('900');
  });

  it('Cancelar, Fechar e Esc fecham sem gravar', () => {
    const { commands } = setup();
    for (const close of [
      () => fireEvent.click(screen.getByRole('button', { name: 'Cancelar' })),
      () => fireEvent.click(screen.getByRole('button', { name: 'Fechar' })),
      () => fireEvent(dialog()!, new Event('cancel', { cancelable: true })),
    ]) {
      fireEvent.click(screen.getByRole('button', { name: 'Editar limite de Moradia' }));
      expect(dialog()).not.toBeNull();
      close();
      expect(dialog()).toBeNull();
    }
    expect(commands.commit).not.toHaveBeenCalled();
  });
});

describe('BudgetScreen: limite total do mês', () => {
  it('define e remove o limite total', async () => {
    const state = fixture();
    saveMonthlyLimit(state, MONTH, 250000);
    const { applied } = setup(state);
    fireEvent.click(screen.getByRole('button', { name: 'Ajustar limite mensal' }));
    expect(within(dialog()!).getByRole('heading', { name: 'Limite total do mês' })).toBeTruthy();
    expect(
      screen.getByText('Vazio remove o limite; zero é válido. Limites por categoria não mudam.'),
    ).toBeTruthy();
    expect((screen.getByLabelText('Limite (R$)') as HTMLInputElement).value).toBe('2500,00');
    typeLimit('3000');
    save();
    await waitFor(() => expect(dialog()).toBeNull());
    expect(applied().monthlyLimits?.[MONTH]).toBe(300000);
    fireEvent.click(screen.getByRole('button', { name: 'Ajustar limite mensal' }));
    typeLimit('');
    save();
    await waitFor(() => expect(dialog()).toBeNull());
    expect(applied().monthlyLimits?.[MONTH] ?? null).toBeNull();
  });
});

describe('BudgetScreen: copiar mês anterior', () => {
  const withPrevious = () => {
    const state = fixture();
    saveBudget(state, '2026-10', 'D05', 77700);
    saveMonthlyLimit(state, '2026-10', 400000);
    return state;
  };

  it('só copia depois de confirmar e substitui os limites do mês', async () => {
    const confirm = vi
      .spyOn(window, 'confirm')
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true);
    const { commands, applied } = setup(withPrevious());
    fireEvent.click(screen.getByRole('button', { name: 'Copiar mês anterior' }));
    expect(commands.commit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Copiar mês anterior' }));
    await waitFor(() => expect(commands.commit).toHaveBeenCalledOnce());
    expect(confirm.mock.calls[0][0]).toBe(
      'Copiar os limites de Outubro de 2026 para Novembro de 2026? Os limites deste mês serão substituídos.',
    );
    expect(commands.commit).toHaveBeenCalledWith(
      expect.any(Function),
      'Limites copiados somente para este mês.',
    );
    expect(budgetsFor(applied(), MONTH)).toEqual({ D05: 77700 });
    expect(applied().monthlyLimits?.[MONTH]).toBe(400000);
  });

  it('falha ao copiar avisa pelo aviso do app, sem abrir diálogo', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const { commands } = setup();
    commands.commit.mockRejectedValueOnce(new Error('Não há mês anterior disponível.'));
    fireEvent.click(screen.getByRole('button', { name: 'Copiar mês anterior' }));
    await waitFor(() =>
      expect(commands.notify).toHaveBeenCalledWith('Não há mês anterior disponível.'),
    );
    expect(dialog()).toBeNull();
  });
});
