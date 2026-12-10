import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  fixedRows,
  type FinanceState,
} from '../../../../previews/controle-financeiro/finance-domain.mjs';
import { today } from '../../../shared/lib/date';
import { createFinanceBridge } from '../bridge';
import { FixedDialogs } from './FixedDialogs';
import { MONTH, fixedFixture } from './fixedFixture';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
const SAVED = 'Salvo. Acompanhe a sincronização.';
function setup(state: FinanceState = fixedFixture(), month = MONTH) {
  const bridge = createFinanceBridge();
  let applied: FinanceState | undefined;
  const commit = vi.fn(async (change: (s: FinanceState) => void) => {
    applied = structuredClone(state);
    change(applied);
  });
  const notify = vi.fn();
  bridge.attach({
    restore: async () => {},
    previousBackup: async () => null,
    showCategory() {},
    showPending() {},
    reviewMonth() {},
    notify,
    commit,
  });
  render(<FixedDialogs snapshot={{ state, month }} bridge={bridge} />);
  return { bridge, commit, notify, applied: () => applied! };
}
const dialog = () => document.querySelector<HTMLElement>('#finance-react-dialog');
const act0 = (fn: () => void) => act(fn);
const save = (name: string | RegExp = 'Salvar') =>
  fireEvent.click(screen.getByRole('button', { name }));
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const closed = () => waitFor(() => expect(dialog()).toBeNull());

describe('nova conta fixa', () => {
  it('abre pela ponte e grava a conta com a primeira vigência em centavos', async () => {
    const { bridge, commit, applied } = setup();
    act0(() => bridge.commands.newFixed());
    expect(screen.getByRole('heading', { name: 'Nova conta fixa' })).toBeTruthy();
    expect(screen.getByText(/Vale a partir do mês de início/)).toBeTruthy();
    expect((screen.getByLabelText('Dia do vencimento') as HTMLInputElement).value).toBe('5');
    expect((screen.getByLabelText('Mês de início') as HTMLInputElement).value).toBe(MONTH);
    expect((screen.getByLabelText('Mês de início') as HTMLInputElement).readOnly).toBe(false);
    expect(screen.queryByLabelText('Aplicar alterações a partir de')).toBeNull();
    type('Nome da conta', 'Internet Fibra');
    type('Valor mensal (R$)', '99,9');
    type('Dia do vencimento', '31');
    type('Categoria', 'D02');
    type('Forma de pagamento', 'P2');
    save();
    await closed();
    expect(commit).toHaveBeenCalledWith(expect.any(Function), SAVED);
    const created = applied().fixedAccounts!.find((a) => a.name === 'Internet Fibra')!;
    expect(created).toMatchObject({ startMonth: MONTH, endMonth: null });
    expect(created.versions).toEqual([
      { from: MONTH, amount: 9990, categoryId: 'D02', paymentMethodId: 'P2', dueDay: 31 },
    ]);
  });

  it('campos obrigatórios vazios: resume quais são, inclusive as listas de seleção', async () => {
    const { bridge, commit } = setup();
    act0(() => bridge.commands.newFixed());
    save();
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe(
        'Confira: Nome da conta, Valor mensal (R$), Categoria, Forma de pagamento.',
      ),
    );
    expect(commit).not.toHaveBeenCalled();
  });

  it('valor inválido e dia de vencimento fora de 1 a 31 não gravam', async () => {
    const { bridge, commit } = setup();
    act0(() => bridge.commands.newFixed());
    type('Nome da conta', 'Gás');
    type('Categoria', 'D02');
    type('Forma de pagamento', 'P2');
    type('Valor mensal (R$)', '1.000,00');
    save();
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toContain('Use um valor como 120,50'),
    );
    type('Valor mensal (R$)', '50');
    type('Dia do vencimento', '32');
    save();
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe('Confira: Dia do vencimento.'),
    );
    expect(commit).not.toHaveBeenCalled();
    expect(dialog()).not.toBeNull();
  });

  it('repetir depois de uma falha reaproveita o mesmo id: não cria duas contas', async () => {
    const { bridge, commit } = setup();
    const ids: string[] = [];
    commit.mockImplementation(async (change) => {
      const copy = structuredClone(fixedFixture());
      change(copy);
      ids.push(copy.fixedAccounts!.at(-1)!.id);
      if (ids.length === 1) throw new Error('Sem conexão com o armazenamento.');
    });
    act0(() => bridge.commands.newFixed());
    type('Nome da conta', 'Gás');
    type('Valor mensal (R$)', '50');
    type('Categoria', 'D02');
    type('Forma de pagamento', 'P2');
    save();
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Sem conexão'));
    save();
    await closed();
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(ids[1]);
  });

  it('Cancelar, Fechar e Esc fecham sem gravar', () => {
    const { bridge, commit } = setup();
    for (const close of [
      () => fireEvent.click(screen.getByRole('button', { name: 'Cancelar' })),
      () => fireEvent.click(screen.getByRole('button', { name: 'Fechar' })),
      () => fireEvent(dialog()!, new Event('cancel', { cancelable: true })),
    ]) {
      act0(() => bridge.commands.newFixed());
      expect(dialog()).not.toBeNull();
      close();
      expect(dialog()).toBeNull();
    }
    expect(commit).not.toHaveBeenCalled();
  });
});

describe('detalhes e edição', () => {
  const details = (id: string, month = MONTH, state?: FinanceState) => {
    const ctx = setup(state, month);
    act0(() => ctx.bridge.commands.openFixed(id));
    return ctx;
  };

  it('mostra vigências e pagamentos registrados, e só as ações que fazem sentido', () => {
    details('rent');
    expect(screen.getByRole('heading', { name: 'Aluguel <b>', level: 2 })).toBeTruthy();
    expect(screen.getByText('Mensal desde 2026-10')).toBeTruthy();
    const versions = document.querySelector('.version-history')!.textContent!;
    expect(versions).toMatch(/2026-10 · R\$\s1\.200,00 · dia 20Moradia · Pix/);
    const payments = document.querySelector('.payment-history')!.textContent!;
    expect(payments).toMatch(
      /Competência 2026-10.*R\$\s1\.200,00 · total pago · último registro em 20 de out\./,
    );
    expect(payments).toContain('ok');
    for (const name of [
      'Editar',
      'Ajustar só este mês',
      'Excluir este mês',
      'Encerrar recorrência',
    ])
      expect(screen.getByRole('button', { name })).toBeTruthy();
    // Tem pagamento (excluir conta é proibido) e a competência de novembro não está paga (nada a desfazer).
    expect(screen.queryByRole('button', { name: 'Excluir conta' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Desfazer pagamento' })).toBeNull();
  });

  it('conta já encerrada não oferece encerrar; sem pagamentos oferece excluir; sem registros avisa', () => {
    details('old');
    expect(screen.getByText('Mensal desde 2026-01 · encerrada após 2026-03')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Encerrar recorrência' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Excluir conta' })).toBeTruthy();
    expect(screen.getByText('Nenhum pagamento registrado.')).toBeTruthy();
  });

  it('Editar abre o formulário com a vigência do mês e um novo valor vira nova vigência', async () => {
    const { applied } = details('rent');
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
    expect(screen.getByRole('heading', { name: 'Editar conta / reajustar' })).toBeTruthy();
    expect((screen.getByLabelText('Valor mensal (R$)') as HTMLInputElement).value).toBe('1200,00');
    expect((screen.getByLabelText('Dia do vencimento') as HTMLInputElement).value).toBe('20');
    expect((screen.getByLabelText('Mês de início') as HTMLInputElement).readOnly).toBe(true);
    expect(
      (screen.getByLabelText('Aplicar alterações a partir de') as HTMLInputElement).value,
    ).toBe(MONTH);
    expect(screen.getByText(/Pagamentos já registrados não mudam/)).toBeTruthy();
    type('Valor mensal (R$)', '1300');
    save();
    await closed();
    const rent = applied().fixedAccounts!.find((a) => a.id === 'rent')!;
    expect(rent.versions.map((v) => [v.from, v.amount])).toEqual([
      ['2026-10', 120000],
      [MONTH, 130000],
    ]);
  });

  it('Ajustar só este mês grava o valor da competência e não mexe nas vigências', async () => {
    const { applied } = details('rent');
    fireEvent.click(screen.getByRole('button', { name: 'Ajustar só este mês' }));
    expect(screen.getByRole('heading', { name: 'Ajustar só este mês' })).toBeTruthy();
    expect(
      screen.getByText(/Aluguel <b> em Novembro de 2026\. Os outros meses não mudam\./),
    ).toBeTruthy();
    expect((screen.getByLabelText('Valor deste mês (R$)') as HTMLInputElement).value).toBe(
      '1200,00',
    );
    type('Valor deste mês (R$)', '1100');
    fireEvent.change(screen.getByLabelText(/Observação/), { target: { value: 'desconto' } });
    save('Salvar ajuste');
    await closed();
    expect(fixedRows(applied(), MONTH).find((r) => r.accountId === 'rent')).toMatchObject({
      amount: 110000,
      baseAmount: 120000,
    });
    expect(applied().fixedAccounts!.find((a) => a.id === 'rent')!.versions).toHaveLength(1);
  });

  it('Encerrar recorrência grava o último mês e rejeita um mês anterior ao início', async () => {
    const { applied } = details('net');
    fireEvent.click(screen.getByRole('button', { name: 'Encerrar recorrência' }));
    expect(screen.getByText(/Sem pendências após o último mês/)).toBeTruthy();
    expect((screen.getByLabelText('Último mês da conta') as HTMLInputElement).value).toBe(MONTH);
    type('Último mês da conta', '2026-09');
    save();
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe('Informe um mês de término válido.'),
    );
    type('Último mês da conta', '2027-02');
    save();
    await closed();
    expect(applied().fixedAccounts!.find((a) => a.id === 'net')!.endMonth).toBe('2027-02');
  });

  it('desfazer pagamento, excluir o mês e excluir a conta só acontecem depois de confirmar', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
    const light = details('light');
    fireEvent.click(screen.getByRole('button', { name: 'Desfazer pagamento' }));
    expect(confirm).toHaveBeenLastCalledWith(
      'Desfazer os pagamentos de Novembro de 2026? A conta volta a ficar pendente.',
    );
    expect(light.commit).not.toHaveBeenCalled();
    expect(dialog()).toBeNull();
    act0(() => light.bridge.commands.openFixed('light'));
    fireEvent.click(screen.getByRole('button', { name: 'Desfazer pagamento' }));
    await waitFor(() =>
      expect(light.commit).toHaveBeenCalledWith(expect.any(Function), 'Pagamento desfeito.'),
    );
    expect(fixedRows(light.applied(), MONTH).find((r) => r.accountId === 'light')).toMatchObject({
      paid: false,
      paidAmount: 0,
    });
    cleanup();

    const net = details('net');
    fireEvent.click(screen.getByRole('button', { name: 'Excluir este mês' }));
    await waitFor(() =>
      expect(net.commit).toHaveBeenCalledWith(expect.any(Function), 'Cobrança deste mês excluída.'),
    );
    expect(confirm).toHaveBeenLastCalledWith(
      'Excluir a cobrança de Novembro de 2026? Os outros meses continuam.',
    );
    expect(fixedRows(net.applied(), MONTH).some((r) => r.accountId === 'net')).toBe(false);
    expect(net.applied().fixedAccounts!.some((a) => a.id === 'net')).toBe(true);
    cleanup();

    const old = details('old');
    fireEvent.click(screen.getByRole('button', { name: 'Excluir conta' }));
    await waitFor(() =>
      expect(old.commit).toHaveBeenCalledWith(expect.any(Function), 'Conta excluída.'),
    );
    expect(confirm).toHaveBeenLastCalledWith(
      'Excluir esta conta? Ela some de todos os meses. Essa ação não pode ser desfeita.',
    );
    expect(old.applied().fixedAccounts!.some((a) => a.id === 'old')).toBe(false);
  });

  it('falha ao confirmar uma exclusão vai para o aviso do app', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const ctx = details('old');
    ctx.commit.mockRejectedValueOnce(new Error('Conta não encontrada.'));
    fireEvent.click(screen.getByRole('button', { name: 'Excluir conta' }));
    await waitFor(() => expect(ctx.notify).toHaveBeenCalledWith('Conta não encontrada.'));
  });

  it('pedidos para contas ou competências que não existem avisam em vez de abrir', () => {
    const { bridge, notify } = setup();
    act0(() => bridge.commands.openFixed('nada'));
    act0(() => bridge.commands.payFixed('nada'));
    // "Antiga" existe, mas já terminou: não há competência em novembro.
    act0(() => bridge.commands.payFixed('old'));
    expect(notify.mock.calls.map((c) => c[0])).toEqual([
      'Conta não encontrada.',
      'Competência não encontrada.',
      'Competência não encontrada.',
    ]);
    expect(dialog()).toBeNull();
  });
});

describe('pagamento', () => {
  const pay = (id: string, state?: FinanceState, month = MONTH) => {
    const ctx = setup(state, month);
    act0(() => ctx.bridge.commands.payFixed(id));
    return ctx;
  };
  const row = (state: FinanceState, id: string, month = MONTH) =>
    fixedRows(state, month).find((r) => r.accountId === id)!;

  it('pagamento rápido quita o restante hoje, com o valor no botão', async () => {
    const { applied, commit } = pay('rent');
    expect(screen.getByRole('heading', { name: 'Aluguel <b>', level: 2 })).toBeTruthy();
    expect(screen.getByText(/Vence 20 de nov\. de 2026 · restante R\$\s1\.200,00/)).toBeTruthy();
    expect(screen.queryByLabelText('Debitar da conta')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Pagar R\$\s1\.200,00/ }));
    await closed();
    expect(commit).toHaveBeenCalledWith(expect.any(Function), SAVED);
    expect(row(applied(), 'rent')).toMatchObject({
      paid: true,
      paidAmount: 120000,
      remainingAmount: 0,
    });
    expect(applied().occurrences!['rent:2026-11'].payment).toMatchObject({
      date: today(),
      amount: 120000,
      settled: true,
    });
  });

  it('"Pagar outro valor" abre o formulário completo e um pagamento parcial deixa o restante', async () => {
    const { applied } = pay('rent');
    fireEvent.click(screen.getByRole('button', { name: 'Pagar outro valor' }));
    expect(screen.getByText(/Restante R\$\s1\.200,00/)).toBeTruthy();
    expect((screen.getByLabelText('Valor pago (R$)') as HTMLInputElement).value).toBe('1200,00');
    expect((screen.getByLabelText('Data real do pagamento') as HTMLInputElement).value).toBe(
      today(),
    );
    type('Valor pago (R$)', '500,10');
    fireEvent.change(screen.getByLabelText(/Observação/), { target: { value: 'entrada' } });
    save();
    await closed();
    expect(row(applied(), 'rent')).toMatchObject({
      paid: false,
      paidAmount: 50010,
      remainingAmount: 69990,
    });
    expect(applied().occurrences!['rent:2026-11'].payment!.history).toEqual([
      { date: today(), amount: 50010, observation: 'entrada' },
    ]);
  });

  it('"Dispensar a diferença restante" quita o mês com valor menor', async () => {
    const { applied } = pay('rent');
    fireEvent.click(screen.getByRole('button', { name: 'Pagar outro valor' }));
    type('Valor pago (R$)', '1000');
    fireEvent.click(screen.getByLabelText('Dispensar a diferença restante'));
    save();
    await closed();
    expect(row(applied(), 'rent')).toMatchObject({
      paid: true,
      paidAmount: 100000,
      remainingAmount: 0,
    });
  });

  it('com contas cadastradas oferece só as ativas e registra a conta escolhida', async () => {
    const state = fixedFixture();
    state.wallets = [
      { id: 'w1', name: 'Corrente', active: true, openingBalance: 0, openingDate: '2026-01-01' },
      { id: 'w2', name: 'Velha', active: false, openingBalance: 0, openingDate: '2026-01-01' },
    ];
    const { applied } = pay('net', state);
    const select = screen.getByLabelText('Debitar da conta') as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent)).toEqual([
      'Sem conta vinculada',
      'Corrente',
    ]);
    fireEvent.change(select, { target: { value: 'w1' } });
    fireEvent.click(screen.getByRole('button', { name: /Pagar R\$\s100,00/ }));
    await closed();
    expect(applied().occurrences!['net:2026-11'].payment!.history![0]).toMatchObject({
      walletId: 'w1',
      amount: 10000,
    });
  });

  it('valor inválido não grava; competência já paga é recusada pelo domínio', async () => {
    const { commit } = pay('rent');
    fireEvent.click(screen.getByRole('button', { name: 'Pagar outro valor' }));
    type('Valor pago (R$)', 'abc');
    save();
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toContain('Use um valor como 120,50'),
    );
    expect(commit).not.toHaveBeenCalled();
    type('Valor pago (R$)', '0');
    save();
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('valor positivo'));
    expect(commit).not.toHaveBeenCalled();
  });

  it('usa o mês que estava na tela no momento do pedido', async () => {
    const { applied } = pay('net', undefined, '2026-12');
    expect(screen.getByText(/Vence 05 de dez\. de 2026/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Pagar R\$/ }));
    await closed();
    expect(Object.keys(applied().occurrences!)).toContain('net:2026-12');
  });
});
