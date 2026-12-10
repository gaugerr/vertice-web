import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import {
  emptyState,
  payFixed,
  saveFixed,
  type FinanceState,
} from '../../../../previews/controle-financeiro/finance-domain.mjs';
import {
  saveLedgerEntry,
  saveMove,
  saveWallet,
  walletBalance,
} from '../../../../previews/controle-financeiro/finance-ledger.mjs';
import { account } from './fixedFixture';
import { WalletsScreen } from './WalletsScreen';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
const TODAY = '2026-11-15';
const SAVED = 'Salvo. Acompanhe a sincronização.';
const wallet = (over: Record<string, unknown>) => ({
  id: 'w',
  name: 'Conta',
  openingBalance: 0,
  openingDate: '2026-01-01',
  active: true,
  ...over,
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
// Corrente: 1.000 + receita 500 - despesa 200 - transferência 300 - pagamento de conta fixa 120 = 880.
// Poupança: 300 (transferência). Velha: arquivada, saldo inicial negativo. Não contam: lançamento pendente,
// lançamento após hoje e lançamento sem conta.
function fixture(): FinanceState {
  const s = emptyState();
  saveWallet(s, wallet({ id: 'main', name: 'Corrente <b>', openingBalance: 100000 }));
  saveWallet(s, wallet({ id: 'save', name: 'Poupança' }));
  saveWallet(s, wallet({ id: 'old', name: 'Velha', openingBalance: -5000, active: false }));
  saveLedgerEntry(s, entry({ id: 'x1', walletId: 'main', amount: 20000 }));
  saveLedgerEntry(
    s,
    entry({
      id: 'x2',
      walletId: 'main',
      amount: 50000,
      type: 'income',
      categoryId: 'R01',
      date: '2026-11-11',
    }),
  );
  saveLedgerEntry(s, entry({ id: 'x3', walletId: 'main', amount: 99999, paid: false }));
  saveLedgerEntry(s, entry({ id: 'x4', walletId: 'main', amount: 77777, date: '2026-11-20' }));
  saveLedgerEntry(s, entry({ id: 'x5', amount: 66666 }));
  saveMove(s, {
    id: 'm1',
    kind: 'transfer',
    fromWalletId: 'main',
    toWalletId: 'save',
    amount: 30000,
    date: '2026-11-12',
  });
  saveFixed(
    s,
    account({ id: 'rent', name: 'Aluguel', amount: 12000, startMonth: '2026-11', from: '2026-11' }),
  );
  payFixed(s, 'rent', '2026-11', { date: '2026-11-13', amount: 12000, walletId: 'main' });
  return s;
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
  const view = render(
    <WalletsScreen snapshot={{ state, month: '2026-11' }} todayIso={TODAY} commands={commands} />,
  );
  return { ...view, commands, applied: () => applied! };
}
const dialog = () => document.querySelector<HTMLElement>('#finance-react-dialog');
const panel = (name: string) =>
  screen.getByRole('heading', { name }).closest('section') as HTMLElement;
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const closed = () => waitFor(() => expect(dialog()).toBeNull());

describe('WalletsScreen: leitura', () => {
  it('mostra cada conta com o saldo de hoje: inicial + lançamentos pagos + pagamentos fixos + transferências', () => {
    setup();
    const value = (name: string) =>
      panel(name).querySelector('.wealth-value')!.textContent!.replace(/\s/g, ' ');
    expect(value('Corrente <b>')).toBe('R$ 880,00');
    expect(value('Poupança')).toBe('R$ 300,00');
    expect(value('Velha')).toBe('-R$ 50,00');
    expect(within(panel('Poupança')).getByText('Conta ativa')).toBeTruthy();
    expect(within(panel('Velha')).getByText('Arquivada')).toBeTruthy();
    expect(panel('Poupança').textContent).toMatch(
      /Saldo atual: inicial de 01 de jan\. de 2026 mais os movimentos vinculados até hoje\./,
    );
  });

  it('o saldo da tela é o do domínio (walletBalance) e o nome do usuário é só texto', () => {
    const state = fixture();
    const { container } = setup(state);
    expect(walletBalance(state, 'main', TODAY)).toBe(88000);
    expect(screen.getByRole('heading', { name: 'Corrente <b>' })).toBeTruthy();
    expect(container.querySelector('h2 b')).toBeNull();
  });

  it('lista as transferências, mais recentes primeiro, no máximo 20', () => {
    const state = fixture();
    for (let i = 0; i < 22; i++)
      saveMove(state, {
        id: `t${i}`,
        kind: 'transfer',
        fromWalletId: 'save',
        toWalletId: 'main',
        amount: 100 + i,
        date: `2026-02-${String(i + 1).padStart(2, '0')}`,
      });
    setup(state);
    const rows = [...panel('Transferências').querySelectorAll('.old-pending-row')];
    expect(rows).toHaveLength(20);
    expect(rows[0].textContent).toMatch(/12 de nov\. de 2026 · R\$\s300,00/);
    expect(rows[1].textContent).toMatch(/22 de fev\. de 2026/);
    expect(rows.at(-1)!.textContent).not.toMatch(/0[1-3] de fev\./);
  });

  it('sem contas e sem movimentos, orienta o primeiro cadastro', () => {
    setup(emptyState());
    expect(screen.getByText(/Cadastre sua primeira conta para acompanhar o saldo/)).toBeTruthy();
    expect(screen.getByText('Nenhum movimento registrado.')).toBeTruthy();
  });

  it('Transferir com menos de duas contas ativas avisa em vez de abrir', () => {
    const state = emptyState();
    saveWallet(state, wallet({ id: 'a', name: 'Única' }));
    const { commands } = setup(state);
    fireEvent.click(screen.getByRole('button', { name: 'Transferir' }));
    expect(commands.notify).toHaveBeenCalledWith('Cadastre duas contas ativas para transferir.');
    expect(dialog()).toBeNull();
  });
});

describe('WalletsScreen: cadastro e edição', () => {
  it('nova conta: abre com saldo 0,00 e a data de hoje e grava o saldo em centavos', async () => {
    const { commands, applied } = setup(emptyState());
    fireEvent.click(screen.getByRole('button', { name: /Nova conta/ }));
    expect(screen.getByRole('heading', { name: 'Nova conta' })).toBeTruthy();
    expect((screen.getByLabelText('Saldo inicial (R$)') as HTMLInputElement).value).toBe('0,00');
    expect((screen.getByLabelText('Data do saldo inicial') as HTMLInputElement).value).toBe(TODAY);
    expect(screen.getByText(/Esse valor não é uma receita/)).toBeTruthy();
    type('Nome', 'Carteira');
    type('Saldo inicial (R$)', '150,5');
    save();
    await closed();
    expect(commands.commit).toHaveBeenCalledWith(expect.any(Function), SAVED);
    expect(applied().wallets).toEqual([
      expect.objectContaining({
        name: 'Carteira',
        openingBalance: 15050,
        openingDate: TODAY,
        active: true,
      }),
    ]);
  });

  it('aceita saldo inicial negativo e nunca grava -0', async () => {
    const first = setup(emptyState());
    fireEvent.click(screen.getByRole('button', { name: /Nova conta/ }));
    type('Nome', 'No vermelho');
    type('Saldo inicial (R$)', '-12,34');
    save();
    await closed();
    expect(first.applied().wallets![0].openingBalance).toBe(-1234);
    cleanup();
    const second = setup(emptyState());
    fireEvent.click(screen.getByRole('button', { name: /Nova conta/ }));
    type('Nome', 'Zerada');
    type('Saldo inicial (R$)', '-0,00');
    save();
    await closed();
    expect(Object.is(second.applied().wallets![0].openingBalance, 0)).toBe(true);
  });

  it('nome vazio e valor inválido não gravam', async () => {
    const { commands } = setup(emptyState());
    fireEvent.click(screen.getByRole('button', { name: /Nova conta/ }));
    save();
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Confira: Nome.'));
    type('Nome', 'Carteira');
    type('Saldo inicial (R$)', '1.000,00');
    save();
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toContain('Use um valor como 120,50'),
    );
    expect(commands.commit).not.toHaveBeenCalled();
  });

  it('repetir depois de uma falha reaproveita o mesmo id: não cria duas contas', async () => {
    const { commands } = setup(emptyState());
    const ids: string[] = [];
    commands.commit.mockImplementation(async (change) => {
      const copy = emptyState();
      change(copy);
      ids.push(copy.wallets![0].id);
      if (ids.length === 1) throw new Error('Sem conexão com o armazenamento.');
    });
    fireEvent.click(screen.getByRole('button', { name: /Nova conta/ }));
    type('Nome', 'Carteira');
    save();
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Sem conexão'));
    save();
    await closed();
    expect(ids[0]).toBe(ids[1]);
  });

  it('editar preenche os valores e renomear preserva saldo, data e situação', async () => {
    const { applied } = setup();
    fireEvent.click(within(panel('Velha')).getByRole('button', { name: 'Editar' }));
    expect(screen.getByRole('heading', { name: 'Editar conta' })).toBeTruthy();
    expect((screen.getByLabelText('Saldo inicial (R$)') as HTMLInputElement).value).toBe('-50,00');
    type('Nome', 'Conta antiga');
    save();
    await closed();
    expect(applied().wallets!.find((w) => w.id === 'old')).toMatchObject({
      name: 'Conta antiga',
      openingBalance: -5000,
      openingDate: '2026-01-01',
      active: false,
    });
  });

  it('conta com movimentos não permite mudar o saldo inicial (regra do domínio) e nada é gravado', async () => {
    const { applied } = setup();
    fireEvent.click(within(panel('Corrente <b>')).getByRole('button', { name: 'Editar' }));
    type('Saldo inicial (R$)', '2000');
    save();
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe(
        'O saldo inicial de uma conta com movimentos não pode ser alterado.',
      ),
    );
    expect(dialog()).not.toBeNull();
    expect(applied().wallets!.find((w) => w.id === 'main')!.openingBalance).toBe(100000);
  });

  it('conta sem movimentos permite mudar o saldo inicial', async () => {
    const state = emptyState();
    saveWallet(state, wallet({ id: 'a', name: 'Nova', openingBalance: 1000 }));
    const { applied } = setup(state);
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
    type('Saldo inicial (R$)', '25');
    save();
    await closed();
    expect(applied().wallets![0].openingBalance).toBe(2500);
  });

  it('Cancelar, Fechar e Esc fecham sem gravar', () => {
    const { commands } = setup();
    for (const close of [
      () => fireEvent.click(screen.getByRole('button', { name: 'Cancelar' })),
      () => fireEvent.click(screen.getByRole('button', { name: 'Fechar' })),
      () => fireEvent(dialog()!, new Event('cancel', { cancelable: true })),
    ]) {
      fireEvent.click(screen.getByRole('button', { name: /Nova conta/ }));
      expect(dialog()).not.toBeNull();
      close();
      expect(dialog()).toBeNull();
    }
    expect(commands.commit).not.toHaveBeenCalled();
  });
});

describe('WalletsScreen: arquivar e reativar', () => {
  it('alterna a situação sem apagar o histórico e sem pedir confirmação', async () => {
    const confirm = vi.spyOn(window, 'confirm');
    const { commands, applied } = setup();
    fireEvent.click(within(panel('Poupança')).getByRole('button', { name: 'Arquivar' }));
    await waitFor(() =>
      expect(commands.commit).toHaveBeenCalledWith(
        expect.any(Function),
        'Conta atualizada. O histórico foi preservado.',
      ),
    );
    expect(applied().wallets!.find((w) => w.id === 'save')!.active).toBe(false);
    expect(walletBalance(applied(), 'save', TODAY)).toBe(30000);
    cleanup();
    const again = setup();
    fireEvent.click(within(panel('Velha')).getByRole('button', { name: 'Reativar' }));
    await waitFor(() => expect(again.applied()).toBeDefined());
    expect(again.applied().wallets!.find((w) => w.id === 'old')!.active).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
  });

  it('falha ao arquivar vai para o aviso do app', async () => {
    const { commands } = setup();
    commands.commit.mockRejectedValueOnce(new Error('O financeiro foi alterado em outra aba.'));
    fireEvent.click(within(panel('Poupança')).getByRole('button', { name: 'Arquivar' }));
    await waitFor(() =>
      expect(commands.notify).toHaveBeenCalledWith('O financeiro foi alterado em outra aba.'),
    );
  });
});

describe('WalletsScreen: transferências', () => {
  const open = () => fireEvent.click(screen.getByRole('button', { name: 'Transferir' }));

  it('oferece só contas ativas e grava a transferência, movendo os saldos em centavos exatos', async () => {
    const { applied, commands } = setup();
    open();
    expect(screen.getByRole('heading', { name: 'Transferir entre contas' })).toBeTruthy();
    expect(
      [...(screen.getByLabelText('De') as HTMLSelectElement).options].map((o) => o.textContent),
    ).toEqual(['Sem conta vinculada', 'Corrente <b>', 'Poupança']);
    expect(
      screen.getByText(/Transferências movimentam os saldos; não são receitas nem despesas\./),
    ).toBeTruthy();
    type('De', 'save');
    type('Para', 'main');
    type('Valor (R$)', '100,10');
    save();
    await closed();
    expect(commands.commit).toHaveBeenCalledWith(expect.any(Function), SAVED);
    const move = applied().moves!.find((m) => m.amount === 10010)!;
    expect(move).toMatchObject({
      kind: 'transfer',
      fromWalletId: 'save',
      toWalletId: 'main',
      date: TODAY,
    });
    expect(walletBalance(applied(), 'save', TODAY)).toBe(30000 - 10010);
    expect(walletBalance(applied(), 'main', TODAY)).toBe(88000 + 10010);
  });

  it('campos vazios, mesma conta e data anterior ao saldo inicial não gravam', async () => {
    const { applied } = setup();
    open();
    save();
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe('Confira: De, Para, Valor (R$).'),
    );
    type('De', 'main');
    type('Para', 'main');
    type('Valor (R$)', '10');
    save();
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe('Escolha duas contas ativas diferentes.'),
    );
    type('Para', 'save');
    type('Data', '2025-12-31');
    save();
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe(
        'O movimento deve ser posterior ao saldo inicial da conta.',
      ),
    );
    expect(dialog()).not.toBeNull();
    expect(applied().moves).toHaveLength(1);
  });

  it('desfazer pede confirmação, remove só o movimento e recalcula os saldos', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
    const { commands, applied } = setup();
    const undo = () =>
      fireEvent.click(within(panel('Transferências')).getByRole('button', { name: 'Desfazer' }));
    undo();
    expect(commands.commit).not.toHaveBeenCalled();
    undo();
    await waitFor(() =>
      expect(commands.commit).toHaveBeenCalledWith(expect.any(Function), 'Movimento desfeito.'),
    );
    expect(confirm).toHaveBeenLastCalledWith(
      'Desfazer este movimento? Os saldos serão recalculados.',
    );
    expect(applied().moves).toEqual([]);
    expect(walletBalance(applied(), 'main', TODAY)).toBe(88000 + 30000);
    expect(walletBalance(applied(), 'save', TODAY)).toBe(0);
    expect(applied().entries).toHaveLength(5);
  });
});
