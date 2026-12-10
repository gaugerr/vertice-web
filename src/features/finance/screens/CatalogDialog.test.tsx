import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import {
  emptyState,
  type FinanceState,
} from '../../../../previews/controle-financeiro/finance-domain.mjs';
import { createFinanceBridge } from '../bridge';
import { CatalogDialog } from './CatalogDialog';
import { FixedDialogs } from './FixedDialogs';
import { MONTH } from './fixedFixture';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
const dialog = () => document.querySelector<HTMLElement>('#catalog-dialog');
const closed = () => waitFor(() => expect(dialog()).toBeNull());
const flush = () => act(async () => {});

// Estado vivo: cada gravação aplica a mudança de verdade (como o store) e republica, como o app antigo faz.
function setup(initial: FinanceState = emptyState()) {
  const bridge = createFinanceBridge();
  const commit = vi.fn();
  const selectCatalog = vi.fn();
  const notify = vi.fn();
  let current = initial;
  let setState: (s: FinanceState) => void = () => {};
  function Harness() {
    const [state, set] = useState(initial);
    setState = set;
    return (
      <>
        <FixedDialogs snapshot={{ state, month: MONTH }} bridge={bridge} />
        <CatalogDialog state={state} bridge={bridge} />
      </>
    );
  }
  commit.mockImplementation(async (change: (s: FinanceState) => void) => {
    const next = structuredClone(current);
    change(next);
    current = next;
    act(() => setState(next));
  });
  bridge.onCatalogSaved(selectCatalog);
  bridge.attach({
    restore: async () => {},
    previousBackup: async () => null,
    showCategory() {},
    showPending() {},
    reviewMonth() {},
    notify,
    commit,
  });
  render(<Harness />);
  return { bridge, commit, selectCatalog, notify, state: () => current };
}
const open = (bridge: ReturnType<typeof createFinanceBridge>, kind: 'categories' | 'methods') =>
  act(() => bridge.commands.openCatalog(kind));
const typeName = (value: string) =>
  fireEvent.change(screen.getByLabelText('Nome'), { target: { value } });
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Salvar cadastro' }));
const rowOf = (name: string) =>
  [...document.querySelectorAll<HTMLElement>('.catalog-row')].find((r) =>
    r.textContent!.includes(name),
  )!;

describe('CatalogDialog: leitura', () => {
  it('categorias: título, contagens, tipo e situação de cada uma, e as abas Ativas / Arquivadas', () => {
    const { bridge } = setup();
    open(bridge, 'categories');
    expect(screen.getByRole('heading', { name: 'Categorias financeiras' })).toBeTruthy();
    expect(screen.getByText(/Renomear mantém os vínculos\. Arquivar oculta a opção/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Ativas/ }).textContent).toBe('Ativas (20)');
    expect(screen.getByRole('button', { name: /Arquivadas/ }).textContent).toBe('Arquivadas (0)');
    expect(rowOf('Salário').textContent).toContain('Receita · Ativa');
    expect(rowOf('Moradia').textContent).toContain('Despesa · Ativa');
    fireEvent.click(screen.getByRole('button', { name: /Arquivadas/ }));
    expect(screen.getByRole('button', { name: /Arquivadas/ }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(screen.getByText('Nenhum cadastro arquivado.')).toBeTruthy();
  });

  it('formas de pagamento: sem o campo Tipo, e sem lista ativa mostra o aviso', () => {
    const state = emptyState();
    for (const m of state.methods) m.active = false;
    const { bridge } = setup(state);
    open(bridge, 'methods');
    expect(screen.getByRole('heading', { name: 'Formas de pagamento' })).toBeTruthy();
    expect(screen.queryByLabelText('Tipo')).toBeNull();
    expect(screen.getByText('Nenhum cadastro ativo.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Arquivadas/ }));
    expect(rowOf('Pix').textContent).toContain('Arquivada');
    expect(rowOf('Pix').textContent).not.toContain('Despesa');
  });

  it('o aviso de voltar ao formulário só aparece quando há outro formulário aberto por baixo', () => {
    const { bridge } = setup();
    open(bridge, 'categories');
    expect(document.querySelector('#catalog-return')).toBeNull();
    cleanup();
    const second = setup();
    const under = document.createElement('dialog');
    under.id = 'financial-dialog';
    under.setAttribute('open', '');
    document.body.append(under);
    open(second.bridge, 'categories');
    expect(
      screen.getByText('Ao fechar, você volta ao lançamento com os dados preenchidos.'),
    ).toBeTruthy();
    under.remove();
  });

  it('Fechar e Esc fecham sem gravar', () => {
    const { bridge, commit } = setup();
    for (const close of [
      () => fireEvent.click(screen.getByRole('button', { name: 'Fechar' })),
      () => fireEvent(dialog()!, new Event('cancel', { cancelable: true })),
    ]) {
      open(bridge, 'categories');
      expect(dialog()).not.toBeNull();
      close();
      expect(dialog()).toBeNull();
    }
    expect(commit).not.toHaveBeenCalled();
  });
});

describe('CatalogDialog: criar, renomear e arquivar', () => {
  it('cria uma categoria de receita, avisa quem escuta e limpa o formulário', async () => {
    const { bridge, commit, selectCatalog, state } = setup();
    const heard = vi.fn();
    bridge.onCatalogSaved(heard);
    open(bridge, 'categories');
    typeName('Freelas');
    fireEvent.change(screen.getByLabelText('Tipo'), { target: { value: 'income' } });
    save();
    await waitFor(() => expect(heard).toHaveBeenCalledOnce());
    expect(commit).toHaveBeenCalledWith(expect.any(Function), 'Cadastro salvo.');
    const created = state().categories.find((c) => c.name === 'Freelas')!;
    expect(created).toMatchObject({ type: 'income', active: true, icon: '↙' });
    expect(heard).toHaveBeenCalledWith('categories', created.id);
    expect(selectCatalog).toHaveBeenCalledWith('categories', created.id);
    expect((screen.getByLabelText('Nome') as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText('Tipo') as HTMLSelectElement).value).toBe('expense');
    expect(screen.getByRole('alert').textContent).toBe('');
    expect(rowOf('Freelas').textContent).toContain('Receita · Ativa');
    expect(screen.getByRole('button', { name: /Ativas/ }).textContent).toBe('Ativas (21)');
  });

  it('cria uma forma de pagamento', async () => {
    const { bridge, state, selectCatalog } = setup();
    open(bridge, 'methods');
    typeName('Cheque');
    save();
    await waitFor(() => expect(selectCatalog).toHaveBeenCalled());
    expect(state().methods.find((m) => m.name === 'Cheque')).toMatchObject({ active: true });
    expect(selectCatalog.mock.calls[0][0]).toBe('methods');
  });

  it('nome repetido (sem diferenciar maiúsculas, inclusive entre arquivados) é recusado pelo domínio', async () => {
    const state = emptyState();
    state.categories.find((c) => c.name === 'Lazer')!.active = false;
    const { bridge, selectCatalog } = setup(state);
    open(bridge, 'categories');
    typeName('  lazer ');
    save();
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe(
        'Já existe um cadastro com esse nome, inclusive entre os arquivados.',
      ),
    );
    expect((screen.getByLabelText('Nome') as HTMLInputElement).value).toBe('  lazer ');
    expect(selectCatalog).not.toHaveBeenCalled();
  });

  it('o mesmo nome em tipos diferentes de categoria é permitido', async () => {
    const { bridge, state } = setup();
    open(bridge, 'categories');
    typeName('Moradia');
    fireEvent.change(screen.getByLabelText('Tipo'), { target: { value: 'income' } });
    save();
    await waitFor(() =>
      expect(state().categories.filter((c) => c.name === 'Moradia')).toHaveLength(2),
    );
  });

  it('nome vazio não grava; nome acima de 50 caracteres é recusado', async () => {
    const { bridge, commit } = setup();
    open(bridge, 'categories');
    save();
    expect(commit).not.toHaveBeenCalled();
    typeName('x'.repeat(51));
    save();
    await waitFor(() => expect(screen.getByRole('alert').textContent).not.toBe(''));
  });

  it('renomear preenche o nome, trava o tipo e preserva o resto do cadastro', async () => {
    const { bridge, state, selectCatalog } = setup();
    open(bridge, 'categories');
    const before = structuredClone(state().categories.find((c) => c.name === 'Salário')!);
    fireEvent.click(within(rowOf('Salário')).getByRole('button', { name: 'Renomear' }));
    expect((screen.getByLabelText('Nome') as HTMLInputElement).value).toBe('Salário');
    expect((screen.getByLabelText('Tipo') as HTMLSelectElement).value).toBe('income');
    expect((screen.getByLabelText('Tipo') as HTMLSelectElement).disabled).toBe(true);
    typeName('Salário CLT');
    save();
    await waitFor(() => expect(selectCatalog).toHaveBeenCalledWith('categories', before.id));
    expect(state().categories.find((c) => c.id === before.id)).toEqual({
      ...before,
      name: 'Salário CLT',
    });
    expect((screen.getByLabelText('Tipo') as HTMLSelectElement).disabled).toBe(false);
    expect(state().categories).toHaveLength(20);
  });

  it('"Novo cadastro" abandona a edição e libera o tipo', () => {
    const { bridge } = setup();
    open(bridge, 'categories');
    fireEvent.click(within(rowOf('Salário')).getByRole('button', { name: 'Renomear' }));
    fireEvent.click(screen.getByRole('button', { name: 'Novo cadastro' }));
    expect((screen.getByLabelText('Nome') as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText('Tipo') as HTMLSelectElement).disabled).toBe(false);
  });

  it('arquivar e reativar mudam só a situação e atualizam as abas, sem confirmação', async () => {
    const confirm = vi.spyOn(window, 'confirm');
    const { bridge, state, commit } = setup();
    open(bridge, 'methods');
    const before = structuredClone(state().methods.find((m) => m.name === 'Pix')!);
    fireEvent.click(within(rowOf('Pix')).getByRole('button', { name: 'Arquivar' }));
    await waitFor(() =>
      expect(state().methods.find((m) => m.id === before.id)!.active).toBe(false),
    );
    expect(commit).toHaveBeenCalledWith(
      expect.any(Function),
      'Cadastro atualizado; o histórico foi preservado.',
    );
    expect(state().methods.find((m) => m.id === before.id)).toEqual({ ...before, active: false });
    expect(screen.getByRole('button', { name: /Arquivadas/ }).textContent).toBe('Arquivadas (1)');
    fireEvent.click(screen.getByRole('button', { name: /Arquivadas/ }));
    fireEvent.click(within(rowOf('Pix')).getByRole('button', { name: 'Reativar' }));
    await waitFor(() => expect(state().methods.find((m) => m.id === before.id)!.active).toBe(true));
    expect(confirm).not.toHaveBeenCalled();
  });

  it('falha ao arquivar aparece no próprio diálogo', async () => {
    const { bridge, commit } = setup();
    commit.mockRejectedValueOnce(new Error('O financeiro foi alterado em outra aba.'));
    open(bridge, 'methods');
    fireEvent.click(within(rowOf('Pix')).getByRole('button', { name: 'Arquivar' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('outra aba'));
  });

  it('repetir depois de uma falha reaproveita o mesmo id: não cria dois cadastros', async () => {
    const { bridge, commit, state } = setup();
    open(bridge, 'methods');
    const original = commit.getMockImplementation()!;
    const ids: string[] = [];
    commit.mockImplementation(async (change: (s: FinanceState) => void) => {
      const probe = structuredClone(state());
      change(probe);
      ids.push(probe.methods.at(-1)!.id);
      if (ids.length === 1) throw new Error('Sem conexão com o armazenamento.');
      await original(change);
    });
    typeName('Cheque');
    save();
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Sem conexão'));
    save();
    await waitFor(() => expect(state().methods.some((m) => m.name === 'Cheque')).toBe(true));
    expect(ids[0]).toBe(ids[1]);
    expect(state().methods.filter((m) => m.name === 'Cheque')).toHaveLength(1);
  });
});

describe('CatalogDialog sobre o formulário de conta fixa', () => {
  it('abre por cima do formulário, que continua aberto, e o cadastro novo fica escolhido', async () => {
    const { bridge, state } = setup();
    act(() => bridge.commands.newFixed());
    const form = document.querySelector<HTMLElement>('#finance-react-dialog')!;
    fireEvent.click(within(form).getByRole('button', { name: 'Editar categorias' }));
    expect(dialog()).not.toBeNull();
    expect(document.querySelector('#finance-react-dialog')).not.toBeNull();
    expect(
      screen.getByText('Ao fechar, você volta ao lançamento com os dados preenchidos.'),
    ).toBeTruthy();
    typeName('Pets 2');
    save();
    await waitFor(() => expect(state().categories.some((c) => c.name === 'Pets 2')).toBe(true));
    const id = state().categories.find((c) => c.name === 'Pets 2')!.id;
    await flush();
    const select = within(form).getByRole('combobox', { name: /Categoria/ }) as HTMLSelectElement;
    expect(select.value).toBe(id);
    expect([...select.options].some((o) => o.value === id)).toBe(true);
    fireEvent.click(within(dialog()!).getByRole('button', { name: 'Fechar' }));
    await closed();
    expect(document.querySelector('#finance-react-dialog')).not.toBeNull();
  });

  it('uma categoria de receita não entra na lista de despesa do formulário e uma arquivada some', async () => {
    const { bridge, state } = setup();
    act(() => bridge.commands.newFixed());
    const form = document.querySelector<HTMLElement>('#finance-react-dialog')!;
    const select = () =>
      within(form).getByRole('combobox', { name: /Categoria/ }) as HTMLSelectElement;
    fireEvent.click(within(form).getByRole('button', { name: 'Editar categorias' }));
    typeName('Renda nova');
    fireEvent.change(screen.getByLabelText('Tipo'), { target: { value: 'income' } });
    save();
    await waitFor(() => expect(state().categories.some((c) => c.name === 'Renda nova')).toBe(true));
    await flush();
    expect([...select().options].some((o) => o.textContent === 'Renda nova')).toBe(false);
    expect(select().value).toBe('');
    fireEvent.click(within(rowOf('Lazer')).getByRole('button', { name: 'Arquivar' }));
    await waitFor(() =>
      expect([...select().options].some((o) => o.textContent === 'Lazer')).toBe(false),
    );
  });
});
