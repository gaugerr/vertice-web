import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import {
  emptyState,
  saveCatalog,
  type FinanceEntry,
  type FinanceState,
} from '../../../../previews/controle-financeiro/finance-domain.mjs';
import {
  saveLedgerEntry,
  saveWallet,
} from '../../../../previews/controle-financeiro/finance-ledger.mjs';
import { today } from '../../../shared/lib/date';
import { createFinanceBridge, type CatalogKind } from '../bridge';
import { EntryDialog } from './EntryDialog';
import { money } from './format';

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
// Despesa mais recente: Cinema (Lazer, Cartão de Débito). Receita: Salário (Pix). Contas: Corrente e uma arquivada.
function fixture(): FinanceState {
  const s = emptyState();
  saveLedgerEntry(s, entry({ id: 'm', name: 'Mercado', categoryId: 'D03', date: '2026-11-05' }));
  saveLedgerEntry(
    s,
    entry({
      id: 'c',
      name: 'Cinema',
      categoryId: 'D08',
      paymentMethodId: 'P3',
      date: '2026-11-10',
    }),
  );
  saveLedgerEntry(
    s,
    entry({
      id: 's',
      name: 'Salário',
      type: 'income',
      categoryId: 'R01',
      paymentMethodId: 'P7',
      amount: 500000,
    }),
  );
  saveWallet(s, {
    id: 'main',
    name: 'Corrente',
    openingBalance: 0,
    openingDate: '2026-01-01',
    active: true,
  });
  saveWallet(s, {
    id: 'old',
    name: 'Velha',
    openingBalance: 0,
    openingDate: '2026-01-01',
    active: false,
  });
  return s;
}

function setup(initial: FinanceState = fixture()) {
  const bridge = createFinanceBridge();
  const commit = vi.fn();
  const notify = vi.fn();
  let current = initial;
  let setState: (s: FinanceState) => void = () => {};
  function Harness() {
    const [state, set] = useState(initial);
    setState = set;
    return <EntryDialog snapshot={{ state, month: MONTH }} bridge={bridge} />;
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
  const catalogs: CatalogKind[] = [];
  bridge.onCatalog((kind) => catalogs.push(kind));
  render(<Harness />);
  return {
    bridge,
    commit,
    notify,
    catalogs,
    state: () => current,
    update: (next: FinanceState) => {
      current = next;
      act(() => setState(next));
    },
  };
}
const open = (fn: () => void) => act(fn);
const dialog = () => document.querySelector<HTMLElement>('#entry-dialog');
// O rótulo do valor inclui o "R$" do campo.
const field = (label: string) =>
  screen.getByLabelText(label === 'Valor' ? /^Valor/ : label) as HTMLInputElement &
    HTMLSelectElement;
const type = (label: string, value: string) =>
  fireEvent.change(field(label), { target: { value } });
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
const closed = () => waitFor(() => expect(dialog()).toBeNull());
const find = (state: FinanceState, name: string) => state.entries.find((e) => e.name === name)!;

describe('novo lançamento', () => {
  it('abre com a categoria e a forma do último lançamento e grava em centavos', async () => {
    const { bridge, commit, state } = setup();
    open(() => bridge.commands.newEntry());
    expect(screen.getByRole('heading', { name: 'Novo lançamento' })).toBeTruthy();
    expect(document.activeElement).toBe(field('Valor'));
    expect(field('Categoria').value).toBe('D08');
    expect(field('Forma de pagamento').value).toBe('P3');
    expect(field('Data').value).toBe(today());
    expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(true);
    type('Valor', '35,9');
    type('Descrição', 'Pizza');
    save();
    await closed();
    expect(commit).toHaveBeenCalledWith(
      expect.any(Function),
      `Despesa de ${money(3590)} registrada. Acompanhe a sincronização.`,
    );
    expect(find(state(), 'Pizza')).toMatchObject({
      amount: 3590,
      type: 'expense',
      categoryId: 'D08',
      paymentMethodId: 'P3',
      paid: true,
      date: today(),
    });
  });

  it('sem histórico nada vem escolhido, e os campos obrigatórios vazios são resumidos', async () => {
    const { bridge, commit } = setup(emptyState());
    open(() => bridge.commands.newEntry());
    expect(field('Categoria').value).toBe('');
    expect(within(field('Categoria')).getByRole('option', { name: 'Selecione…' })).toBeTruthy();
    save();
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe(
        'Confira: Valor, Descrição, Categoria, Forma de pagamento.',
      ),
    );
    expect(commit).not.toHaveBeenCalled();
  });

  it('valor fora do formato ou fora do limite mostra a mensagem do domínio e mantém o formulário', async () => {
    const { bridge, commit } = setup();
    open(() => bridge.commands.newEntry());
    type('Descrição', 'Teste');
    type('Valor', '1.234,50');
    save();
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toContain('Use um valor como 120,50'),
    );
    type('Valor', '0');
    save();
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('valor positivo'));
    expect(commit).not.toHaveBeenCalled();
    expect(dialog()).not.toBeNull();
  });

  it('trocar o tipo refaz categoria e forma com o histórico do tipo', () => {
    const { bridge } = setup();
    open(() => bridge.commands.newEntry());
    fireEvent.click(screen.getByRole('radio', { name: 'Receita' }));
    expect(field('Categoria').value).toBe('R01');
    expect(field('Forma de recebimento').value).toBe('P7');
    const categories = [...field('Categoria').options].map((o) => o.textContent);
    expect(categories).toContain('Salário');
    expect(categories).not.toContain('Lazer');
    expect(screen.getByText('Já foi recebido')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'Despesa' }));
    expect(field('Categoria').value).toBe('D08');
    expect(field('Forma de pagamento').value).toBe('P3');
  });

  it('o texto do "pago" acompanha a forma (crédito) e a escolha, e grava o que ficou marcado', async () => {
    const { bridge, state } = setup();
    open(() => bridge.commands.newEntry());
    expect(screen.getByText('Já foi pago')).toBeTruthy();
    type('Forma de pagamento', 'P4');
    expect(screen.getByText('Contar como gasto deste mês')).toBeTruthy();
    expect(screen.getByText('Entra no resultado do mês, sem fatura.')).toBeTruthy();
    type('Forma de pagamento', 'P2');
    fireEvent.click(screen.getByRole('checkbox'));
    expect(screen.getByText('Previsto até ser marcado como pago.')).toBeTruthy();
    type('Valor', '10');
    type('Descrição', 'Previsto');
    save();
    await closed();
    expect(find(state(), 'Previsto').paid).toBe(false);
  });

  it('repetir um nome já usado sugere a categoria do último, só em lançamento novo', () => {
    const { bridge } = setup();
    open(() => bridge.commands.newEntry());
    type('Descrição', 'mercado');
    fireEvent.blur(field('Descrição'));
    expect(field('Categoria').value).toBe('D03');
  });

  it('vincula uma conta ativa; a arquivada não é oferecida', async () => {
    const { bridge, state } = setup();
    open(() => bridge.commands.newEntry());
    const wallets = [...field('Conta').options].map((o) => o.textContent);
    expect(wallets).toEqual(['Sem conta vinculada', 'Corrente']);
    type('Valor', '20');
    type('Descrição', 'Com conta');
    type('Conta', 'main');
    save();
    await closed();
    expect(find(state(), 'Com conta').walletId).toBe('main');
  });

  it('parcelar divide o total sem perder centavos e mostra a prévia; contagem abaixo de 2 é recusada', async () => {
    const { bridge, state } = setup();
    open(() => bridge.commands.newEntry());
    type('Valor', '100');
    type('Descrição', 'Sofá');
    type('Data', '2026-11-30');
    type('Frequência', 'installments');
    type('Número de parcelas ou meses', '3');
    expect(document.querySelector('#series-preview')!.textContent).toContain('3 parcelas de');
    expect(document.querySelector('#series-preview')!.textContent).toContain('Total');
    save();
    await closed();
    const parcels = state().entries.filter((e) => e.name === 'Sofá');
    expect(parcels.map((e) => e.amount)).toEqual([3334, 3333, 3333]);
    expect(parcels.map((e) => e.date)).toEqual(['2026-11-30', '2026-12-30', '2027-01-30']);
    expect(parcels.map((e) => e.seriesIndex)).toEqual([1, 2, 3]);
    expect(parcels.reduce((n, e) => n + e.amount, 0)).toBe(10000);

    open(() => bridge.commands.newEntry());
    type('Valor', '100');
    type('Descrição', 'Outro');
    type('Frequência', 'repeat');
    type('Número de parcelas ou meses', '1');
    expect(document.querySelector('#series-preview')!.textContent).toContain(
      'Informe valor, data e de 2 a 120',
    );
    save();
    // O campo tem mínimo 2: o navegador recusa antes de o domínio ser chamado.
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe('Confira: Número de parcelas ou meses.'),
    );
  });

  it('uma falha ao gravar mantém o formulário e tentar de novo não duplica o lançamento', async () => {
    const { bridge, commit, state } = setup();
    open(() => bridge.commands.newEntry());
    type('Valor', '12');
    type('Descrição', 'Café');
    commit.mockRejectedValueOnce(new Error('Falha ao gravar.'));
    save();
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Falha ao gravar.'));
    save();
    await closed();
    expect(state().entries.filter((e) => e.name === 'Café')).toHaveLength(1);
  });

  it('Editar abre o cadastro por cima, e o cadastro salvo fica escolhido', async () => {
    const { bridge, catalogs, state, update } = setup();
    open(() => bridge.commands.newEntry());
    fireEvent.click(screen.getByRole('button', { name: 'Editar categorias' }));
    fireEvent.click(screen.getByRole('button', { name: 'Editar formas de pagamento' }));
    expect(catalogs).toEqual(['categories', 'methods']);
    expect(dialog()!.hasAttribute('open')).toBe(true);
    const next = structuredClone(state());
    saveCatalog(next, 'categories', { id: 'novo', name: 'Hobby', type: 'expense' });
    update(next);
    act(() => bridge.commands.catalogSaved('categories', 'novo'));
    await waitFor(() => expect(field('Categoria').value).toBe('novo'));
  });
});

describe('editar e copiar', () => {
  it('editar preenche o formulário e grava no mesmo id', async () => {
    const { bridge, state } = setup();
    open(() => bridge.commands.openEntry('m'));
    expect(screen.getByRole('heading', { name: 'Editar lançamento' })).toBeTruthy();
    expect(field('Valor').value).toBe('100,00');
    expect(field('Descrição').value).toBe('Mercado');
    expect(field('Categoria').value).toBe('D03');
    type('Valor', '120,5');
    save();
    await closed();
    const saved = state().entries.filter((e) => e.id === 'm');
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ amount: 12050, name: 'Mercado' });
  });

  it('lançamento antigo sem forma de pagamento continua podendo ser salvo assim', async () => {
    const legacy = fixture();
    legacy.entries.push(entry({ id: 'x', name: 'Antigo', paymentMethodId: null }) as FinanceEntry);
    const { bridge, state } = setup(legacy);
    open(() => bridge.commands.openEntry('x'));
    expect(field('Forma de pagamento').required).toBe(false);
    expect(
      within(field('Forma de pagamento')).getByRole('option', { name: 'Não informado' }),
    ).toBeTruthy();
    type('Valor', '11');
    save();
    await closed();
    expect(state().entries.find((e) => e.id === 'x')).toMatchObject({
      amount: 1100,
      paymentMethodId: null,
    });
  });

  it('copiar cria outro lançamento, sem herdar a série nem o "pago", e não altera o original', async () => {
    const { bridge, state } = setup();
    open(() => bridge.commands.copyEntry('m'));
    expect(screen.getByRole('heading', { name: 'Copiar lançamento' })).toBeTruthy();
    expect(field('Descrição').value).toBe('Mercado');
    expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(false);
    expect(field('Frequência').value).toBe('single');
    save();
    await closed();
    const all = state().entries.filter((e) => e.name === 'Mercado');
    expect(all).toHaveLength(2);
    expect(all.map((e) => e.id)).toContain('m');
    expect(state().entries.find((e) => e.id === 'm')).toMatchObject({ amount: 10000, paid: true });
  });

  it('editar uma parcela altera só ela e preserva a série; encerrar remove as próximas em aberto', async () => {
    const s = fixture();
    saveLedgerEntry(s, entry({ id: 'rep', name: 'Academia', paid: false, date: '2026-11-05' }), {
      mode: 'repeat',
      count: 3,
    });
    const { bridge, commit, state } = setup(s);
    open(() => bridge.commands.openEntry('rep:1'));
    expect(
      screen.getByText('Altera só esta parcela. Pagamentos anteriores são preservados.'),
    ).toBeTruthy();
    expect(screen.queryByLabelText('Frequência')).toBeNull();
    expect(dialog()!.querySelector('details')!.open).toBe(true);
    type('Valor', '90');
    save();
    await closed();
    expect(state().entries.find((e) => e.id === 'rep:1')).toMatchObject({
      amount: 9000,
      seriesId: 'rep',
      seriesIndex: 2,
    });
    expect(state().entries.find((e) => e.id === 'rep:0')!.amount).toBe(10000);

    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    open(() => bridge.commands.openEntry('rep:1'));
    fireEvent.click(screen.getByRole('button', { name: 'Encerrar parcelas/repetições em aberto' }));
    expect(commit).toHaveBeenCalledTimes(1);
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Encerrar parcelas/repetições em aberto' }));
    await closed();
    expect(commit).toHaveBeenLastCalledWith(
      expect.any(Function),
      'Série encerrada; pagamentos preservados.',
    );
    expect(
      state()
        .entries.filter((e) => e.seriesId === 'rep')
        .map((e) => e.id),
    ).toEqual(['rep:0']);
  });

  it('pedido de um lançamento que não existe mais avisa e não abre nada', () => {
    const { bridge, notify } = setup();
    open(() => bridge.commands.openEntry('sumiu'));
    expect(notify).toHaveBeenCalledWith('Lançamento não encontrado.');
    expect(dialog()).toBeNull();
  });
});
