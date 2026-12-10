import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
// @ts-expect-error Módulo compartilhado em JavaScript, sem declaração de tipos.
import { DemoTransport, DEMO_ACTORS } from '../../../../shared/workspaces/demo.mjs';
import { WorkspaceContext } from '../../../app/repository-context';
import { openAccountWorkspace, type AccountWorkspace } from '../../../access/workspace';
import { today } from '../../../shared/lib/date';
import {
  saveBudget,
  saveFixed,
  type FinanceState,
} from '../../../../previews/controle-financeiro/finance-domain.mjs';
import {
  saveLedgerEntry,
  saveWallet,
} from '../../../../previews/controle-financeiro/finance-ledger.mjs';
import { account } from '../screens/fixedFixture';
import FinanceApp from './FinanceApp';

// jsdom não implementa matchMedia.
window.matchMedia ??= (() => ({
  matches: false,
  addEventListener() {},
  removeEventListener() {},
})) as unknown as typeof window.matchMedia;
let workspace: AccountWorkspace | undefined;
beforeEach(() => {
  // O cache de espaços fica no localStorage, por usuário: não pode vazar entre testes.
  localStorage.clear();
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
});
const Where = () => <output data-testid="where">{useLocation().pathname}</output>;
async function open() {
  const actor = DEMO_ACTORS[0];
  workspace = await openAccountWorkspace(
    { uid: actor.uid, email: actor.email },
    new DemoTransport(actor, { name: 'test-' + crypto.randomUUID() }),
  );
  return workspace;
}
const tree = (url: string, value: AccountWorkspace | null) => (
  <StrictMode>
    <MemoryRouter initialEntries={[url]}>
      <WorkspaceContext.Provider value={value}>
        <Routes>
          <Route path="/financeiro/*" element={<FinanceApp />} />
        </Routes>
        <Where />
      </WorkspaceContext.Provider>
    </MemoryRouter>
  </StrictMode>
);
const at = (url: string, value: AccountWorkspace | null) => render(tree(url, value));
afterEach(() => {
  cleanup();
  workspace?.close();
});

it('monta o Financeiro da preview sobre o espaço da conta (também em StrictMode) e sai sem erro', async () => {
  const { container, unmount } = at('/financeiro', await open());
  const tabs = container.querySelector<HTMLElement>('#finance-tabs')!;
  await waitFor(() => expect(tabs.classList.contains('loading')).toBe(false), { timeout: 4000 });
  expect(tabs.hidden).toBe(false);
  expect(container.querySelector<HTMLElement>('#finance-area')!.hidden).toBe(false);
  // O Resumo é desenhado pelo React; o contêiner do app antigo fica vazio e oculto.
  expect(container.querySelector('#finance-react-screen')!.textContent).toContain('Vamos começar');
  expect(container.querySelector<HTMLElement>('#content')!.hidden).toBe(true);
  unmount();
}, 10000);

it('abre a tela da rota e mantém a rota em sincronia com a tela escolhida', async () => {
  const { container } = at('/financeiro/more/wealth', await open());
  await waitFor(
    () => expect(container.querySelector('#page-title')!.textContent).toBe('Patrimônio'),
    {
      timeout: 4000,
    },
  );
  fireEvent.click(container.querySelector('#finance-tabs [data-view="transactions"]')!);
  await waitFor(() =>
    expect(screen.getByTestId('where').textContent).toBe('/financeiro/transactions'),
  );
  fireEvent.click(screen.getByRole('link', { name: 'Análises' }));
  await waitFor(() => expect(container.querySelector('#page-title')!.textContent).toBe('Análises'));
  expect(screen.getByTestId('where').textContent).toBe('/financeiro/analysis');
  fireEvent.click(container.querySelector('#finance-tabs [data-view="overview"]')!);
  await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/financeiro'));
}, 10000);

it('rota de tela desconhecida volta para o Resumo', async () => {
  at('/financeiro/nada', await open());
  await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/financeiro'));
});

it('sem espaço da conta, avisa em vez de montar', () => {
  at('/financeiro', null);
  expect(screen.getByRole('alert').textContent).toContain('Abra sua conta');
});

it('?cadastro= abre o cadastro pedido pela gaveta', async () => {
  const { container } = at('/financeiro?cadastro=categories', await open());
  await waitFor(
    () =>
      expect(container.querySelector('#catalog-dialog h2')!.textContent).toBe(
        'Categorias financeiras',
      ),
    { timeout: 4000 },
  );
}, 10000);

it('Análises, Patrimônio, Metas e Lançamentos saem do app antigo: só o React as desenha', async () => {
  const { container } = at('/financeiro/analysis', await open());
  const legacy = container.querySelector<HTMLElement>('#content')!;
  const react = container.querySelector<HTMLElement>('#finance-react-screen')!;
  await waitFor(() => expect(react.textContent).toContain('Guardado no mês'), { timeout: 4000 });
  expect(react.hidden).toBe(false);
  expect(legacy.hidden).toBe(true);
  expect(legacy.childElementCount).toBe(0);
  expect(container.querySelector('#page-title')!.textContent).toBe('Análises');

  fireEvent.click(screen.getByRole('link', { name: 'Patrimônio' }));
  await waitFor(() => expect(react.textContent).toContain('Investimentos registrados'));
  fireEvent.click(screen.getByRole('button', { name: /Ver metas/ }));
  await waitFor(() =>
    expect(screen.getByTestId('where').textContent).toBe('/financeiro/planning/goals'),
  );
  // Metas também é do React; o app antigo só reassume em telas ainda não migradas.
  await waitFor(() => expect(react.textContent).toContain('Suas metas'));
  expect(legacy.hidden).toBe(true);
  fireEvent.click(container.querySelector('#finance-tabs [data-view="transactions"]')!);
  await waitFor(() => expect(react.textContent).toContain('Lançamentos de'));
  expect(legacy.hidden).toBe(true);
  expect(legacy.childElementCount).toBe(0);
}, 10000);

it('o Resumo em React abre o formulário de lançamento (também em React) e leva a Orçamento', async () => {
  const { container } = at('/financeiro', await open());
  const react = container.querySelector<HTMLElement>('#finance-react-screen')!;
  await waitFor(() => expect(react.textContent).toContain('Vamos começar'), { timeout: 4000 });
  fireEvent.click(within(react).getByRole('button', { name: /Novo lançamento/ }));
  await waitFor(() => expect(container.querySelector('#entry-dialog')).not.toBeNull());
  // O formulário é do React: o app antigo já não tem diálogo de lançamento.
  expect(container.querySelector('#financial-dialog')).toBeNull();
  const entry = container.querySelector<HTMLElement>('#entry-dialog')!;
  expect(within(entry).getByRole('heading', { name: 'Novo lançamento' })).toBeTruthy();
  fireEvent.click(within(entry).getByRole('button', { name: 'Cancelar' }));
  await waitFor(() => expect(container.querySelector('#entry-dialog')).toBeNull());
  fireEvent.click(within(react).getByRole('button', { name: 'Planejar' }));
  await waitFor(() =>
    expect(screen.getByTestId('where').textContent).toBe('/financeiro/planning/budget'),
  );
  await waitFor(() => expect(react.textContent).toContain('Orçamento por categoria'));
  const legacy = container.querySelector<HTMLElement>('#content')!;
  expect(legacy.hidden).toBe(true);
  expect(legacy.childElementCount).toBe(0);
  fireEvent.click(container.querySelector('#finance-tabs [data-view="transactions"]')!);
  await waitFor(() => expect(react.textContent).toContain('Lançamentos de'));
  expect(legacy.hidden).toBe(true);
}, 10000);

it('Orçamento em React grava pelo store único do app antigo e mostra o resultado na própria tela', async () => {
  const ws = await open();
  const { container } = at('/financeiro/planning/budget', ws);
  const react = container.querySelector<HTMLElement>('#finance-react-screen')!;
  const legacy = container.querySelector<HTMLElement>('#content')!;
  await waitFor(() => expect(react.textContent).toContain('Orçamento por categoria'), {
    timeout: 4000,
  });
  expect(legacy.hidden).toBe(true);
  expect(legacy.childElementCount).toBe(0);
  fireEvent.click(within(react).getByRole('button', { name: 'Ajustar limite mensal' }));
  // O diálogo é do React: o do app antigo não abre.
  expect(container.querySelector('#financial-dialog')).toBeNull();
  const dialog = container.querySelector<HTMLElement>('#finance-react-dialog')!;
  fireEvent.change(within(dialog).getByLabelText('Limite (R$)'), { target: { value: '2000' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
  await waitFor(() => expect(container.querySelector('#finance-react-dialog')).toBeNull());
  await waitFor(() =>
    expect(react.querySelector('.wealth-value')?.textContent).toMatch(/2\.000,00/),
  );
  expect(container.querySelector('#toast')!.textContent).toBe('Salvo. Acompanhe a sincronização.');
  const saved = (await (ws.client as { finance(): Promise<unknown> }).finance()) as {
    monthlyLimits?: Record<string, number>;
  };
  expect(Object.values(saved.monthlyLimits ?? {})).toEqual([200000]);
}, 10000);

it('no StrictMode fica um único ouvinte do espaço e o unmount o remove', async () => {
  const ws = await open();
  const listeners = (ws.client as unknown as { listeners: Set<unknown> }).listeners;
  const base = listeners.size;
  const { container, unmount } = at('/financeiro', ws);
  await waitFor(() =>
    expect(container.querySelector('#finance-react-screen')?.textContent).toBeTruthy(),
  );
  expect(listeners.size).toBe(base + 1);
  unmount();
  expect(listeners.size).toBe(base);
});

it('com um diálogo React aberto, a alteração concorrente não recarrega a tela: avisa e o conflito aparece ao salvar', async () => {
  const ws = await open();
  const client = ws.client as {
    commitFinance(change: (state: FinanceState) => void): Promise<unknown>;
    finance(): Promise<{ monthlyBudgets?: Record<string, Record<string, number>> }>;
  };
  const month = today().slice(0, 7);
  await client.commitFinance((s) => saveBudget(s, month, 'D01', 100000));
  const { container } = at('/financeiro/planning/budget', ws);
  const react = container.querySelector<HTMLElement>('#finance-react-screen')!;
  await waitFor(() => expect(react.textContent).toMatch(/Moradia.*de R\$\s1\.000,00/), {
    timeout: 4000,
  });
  fireEvent.click(within(react).getByRole('button', { name: 'Editar limite de Moradia' }));
  const dialog = container.querySelector<HTMLElement>('#finance-react-dialog')!;
  expect((within(dialog).getByLabelText('Limite (R$)') as HTMLInputElement).value).toBe('1000,00');

  // Outro dispositivo (ou aba) altera o mesmo limite enquanto o formulário está aberto.
  await client.commitFinance((s) => saveBudget(s, month, 'D01', 50000));
  await waitFor(() =>
    expect(container.querySelector('#toast')!.textContent).toBe(
      'O financeiro mudou. Revise antes de salvar.',
    ),
  );
  // A tela e o ponto de partida do formulário continuam os que o usuário viu.
  expect(react.textContent).toMatch(/Moradia.*de R\$\s1\.000,00/);
  expect(container.querySelector('#finance-react-dialog')).not.toBeNull();

  fireEvent.change(within(dialog).getByLabelText('Limite (R$)'), { target: { value: '700' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
  await waitFor(() =>
    expect(within(dialog).getByRole('alert').textContent).toContain('Este registro foi alterado'),
  );
  expect(container.querySelector('#finance-react-dialog')).not.toBeNull();
  // O valor do outro dispositivo foi preservado.
  expect((await client.finance()).monthlyBudgets?.[month]?.D01).toBe(50000);
}, 10000);

it('Metas em React: o botão "Nova meta" da barra abre o formulário React e tudo grava, em centavos, no store único', async () => {
  const ws = await open();
  const client = ws.client as {
    finance(): Promise<{
      revision: number;
      goals?: {
        name: string;
        target: number;
        current: number;
        contributions?: { amount: number }[];
      }[];
    }>;
  };
  const { container } = at('/financeiro/planning/goals', ws);
  const react = container.querySelector<HTMLElement>('#finance-react-screen')!;
  const legacy = container.querySelector<HTMLElement>('#content')!;
  await waitFor(() => expect(react.textContent).toContain('Crie uma meta para começar'), {
    timeout: 4000,
  });
  expect(legacy.hidden).toBe(true);
  expect(legacy.childElementCount).toBe(0);

  // "Nova meta" é o botão do app antigo, que passa o pedido ao React.
  fireEvent.click(screen.getByRole('button', { name: 'Nova meta' }));
  expect(container.querySelector('#financial-dialog')).toBeNull();
  let dialog = container.querySelector<HTMLElement>('#finance-react-dialog')!;
  const type = (label: string, value: string) =>
    fireEvent.change(within(dialog).getByLabelText(label), { target: { value } });
  type('Nome da meta', 'Viagem');
  type('Objetivo (R$)', '1000');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
  await waitFor(() => expect(container.querySelector('#finance-react-dialog')).toBeNull());
  await waitFor(() => expect(react.textContent).toContain('Viagem'));
  expect(container.querySelector('#toast')!.textContent).toBe('Salvo. Acompanhe a sincronização.');

  // Dois aportes: 0,10 + 0,20 = 0,30 exatos.
  for (const amount of ['0,10', '0,20']) {
    fireEvent.click(within(react).getByRole('button', { name: /Guardar/ }));
    dialog = container.querySelector<HTMLElement>('#finance-react-dialog')!;
    type('Valor do aporte (R$)', amount);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(container.querySelector('#finance-react-dialog')).toBeNull());
  }
  await waitFor(() => expect(react.querySelector('.goal-total')!.textContent).toMatch(/R\$\s0,30/));
  let saved = (await client.finance()).goals!;
  expect(saved).toEqual([expect.objectContaining({ name: 'Viagem', target: 100000, current: 30 })]);

  // Espera a sincronização assentar: o eco do servidor também sobe a `revision`, e uma gravação
  // iniciada nessa janela acusa conflito (comportamento do store, não da tela).
  let last = -1;
  await waitFor(
    async () => {
      const now = ((await client.finance()) as { revision: number }).revision;
      const settled = now === last;
      last = now;
      expect(settled).toBe(true);
    },
    { interval: 150, timeout: 5000 },
  );
  // Histórico: desfazer um aporte retira o valor só da meta e o histórico continua aberto.
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  fireEvent.click(within(react).getByRole('button', { name: 'Ver aportes' }));
  dialog = container.querySelector<HTMLElement>('#finance-react-dialog')!;
  expect(dialog.querySelectorAll('.contribution-row')).toHaveLength(2);
  fireEvent.click(within(dialog).getByRole('button', { name: /Desfazer aporte de R\$\s0,20/ }));
  await waitFor(() => expect(dialog.querySelectorAll('.contribution-row')).toHaveLength(1));
  expect(container.querySelector('#toast')!.textContent).toBe('Aporte desfeito.');
  saved = (await client.finance()).goals!;
  expect(saved[0].current).toBe(10);
}, 15000);

it('Contas fixas em React: cadastro, pagamento e os diálogos também servem às telas do app antigo, no store único', async () => {
  const ws = await open();
  const client = ws.client as {
    finance(): Promise<{
      fixedAccounts: { name: string; versions: { amount: number; dueDay: number }[] }[];
      occurrences: Record<string, { payment?: { amount: number; settled: boolean } }>;
    }>;
  };
  const { container } = at('/financeiro/planning/fixed', ws);
  const react = container.querySelector<HTMLElement>('#finance-react-screen')!;
  const legacy = container.querySelector<HTMLElement>('#content')!;
  await waitFor(() => expect(react.textContent).toContain('Nenhuma conta fixa cadastrada'), {
    timeout: 4000,
  });
  expect(legacy.hidden).toBe(true);
  expect(legacy.childElementCount).toBe(0);

  // "Nova conta fixa" é o botão do app antigo; o formulário é do React.
  fireEvent.click(screen.getByRole('button', { name: 'Nova conta fixa' }));
  expect(container.querySelector('#financial-dialog')).toBeNull();
  let dialog = container.querySelector<HTMLElement>('#finance-react-dialog')!;
  const type = (label: string, value: string) =>
    fireEvent.change(within(dialog).getByLabelText(label), { target: { value } });
  type('Nome da conta', 'Aluguel');
  type('Valor mensal (R$)', '1200,50');
  type('Dia do vencimento', '28');
  type('Categoria', 'D01');
  type('Forma de pagamento', 'P2');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
  await waitFor(() => expect(container.querySelector('#finance-react-dialog')).toBeNull());
  await waitFor(() => expect(react.querySelector('.registered-account')).not.toBeNull());
  expect(container.querySelector('#toast')!.textContent).toBe('Salvo. Acompanhe a sincronização.');
  let saved = await client.finance();
  expect(saved.fixedAccounts).toEqual([
    expect.objectContaining({
      name: 'Aluguel',
      versions: [expect.objectContaining({ amount: 120050, dueDay: 28 })],
    }),
  ]);

  // Pagamento rápido pelo menu da linha.
  const rowMenu = react.querySelector('article.transaction details')!;
  fireEvent.click(within(rowMenu as HTMLElement).getByRole('button', { name: /Pagar/ }));
  dialog = container.querySelector<HTMLElement>('#finance-react-dialog')!;
  fireEvent.click(within(dialog).getByRole('button', { name: /Pagar R\$\s1\.200,50/ }));
  await waitFor(() => expect(container.querySelector('#finance-react-dialog')).toBeNull());
  await waitFor(() =>
    expect(
      within(react.querySelectorAll('section.panel')[2] as HTMLElement).queryByText('Aluguel'),
    ).not.toBeNull(),
  );
  saved = await client.finance();
  expect(Object.values(saved.occurrences).map((o) => o.payment)).toEqual([
    expect.objectContaining({ amount: 120050, settled: true }),
  ]);

  // O menu da linha de uma conta fixa, em Lançamentos, chama os mesmos diálogos.
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  fireEvent.click(container.querySelector('#finance-tabs [data-view="transactions"]')!);
  const detailsButton = await waitFor(() => {
    const el = [...react.querySelectorAll('button')].find((b) => b.textContent === 'Detalhes');
    expect(el).toBeDefined();
    return el!;
  });
  fireEvent.click(detailsButton);
  dialog = container.querySelector<HTMLElement>('#finance-react-dialog')!;
  expect(container.querySelector('#fixed-detail')).toBeNull();
  expect(within(dialog).getByRole('heading', { name: 'Aluguel', level: 2 })).toBeTruthy();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Desfazer pagamento' }));
  await waitFor(() =>
    expect(container.querySelector('#toast')!.textContent).toBe('Pagamento desfeito.'),
  );
  saved = await client.finance();
  expect(Object.values(saved.occurrences).filter((o) => o.payment)).toHaveLength(0);
}, 20000);

describe('Contas em React, com o store real', () => {
  type Saved = {
    wallets?: { id: string; name: string; openingBalance: number; active: boolean }[];
    moves?: { amount: number; fromWalletId: string; toWalletId: string }[];
    occurrences: Record<string, { payment?: { history?: { walletId?: string }[] } }>;
  };
  const clientOf = (ws: AccountWorkspace) =>
    ws.client as {
      finance(): Promise<Saved>;
      commitFinance(change: (state: FinanceState) => void): Promise<unknown>;
    };
  const type = (root: HTMLElement, label: string, value: string) =>
    fireEvent.change(within(root).getByLabelText(label), { target: { value } });
  const money = (root: HTMLElement) =>
    root.querySelector('.wealth-value')!.textContent!.replace(/\s/g, ' ');

  it('cadastra contas, transfere e desfaz; os dados persistem em centavos e sobrevivem a recarregar', async () => {
    const ws = await open();
    const client = clientOf(ws);
    const first = at('/financeiro/more/wallets', ws);
    const react = first.container.querySelector<HTMLElement>('#finance-react-screen')!;
    const legacy = first.container.querySelector<HTMLElement>('#content')!;
    await waitFor(() => expect(react.textContent).toContain('Cadastre sua primeira conta'), {
      timeout: 4000,
    });
    expect(legacy.hidden).toBe(true);
    expect(legacy.childElementCount).toBe(0);
    // Esta tela não tem o botão "Novo ..." da barra nem o seletor de mês: continuam do app antigo.
    expect(first.container.querySelector<HTMLElement>('#new-entry')!.hidden).toBe(true);
    expect(first.container.querySelector<HTMLElement>('#finance-area .toolbar')!.hidden).toBe(true);

    for (const [name, amount] of [
      ['Corrente', '1000,50'],
      ['Poupança', '0'],
    ]) {
      fireEvent.click(within(react).getByRole('button', { name: /Nova conta/ }));
      const dialog = first.container.querySelector<HTMLElement>('#finance-react-dialog')!;
      expect(first.container.querySelector('#financial-dialog')).toBeNull();
      type(dialog, 'Nome', name);
      type(dialog, 'Saldo inicial (R$)', amount);
      type(dialog, 'Data do saldo inicial', '2026-01-01');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
      await waitFor(() =>
        expect(first.container.querySelector('#finance-react-dialog')).toBeNull(),
      );
    }
    await waitFor(() => expect(react.querySelectorAll('.wealth-value')).toHaveLength(2));
    expect(first.container.querySelector('#toast')!.textContent).toBe(
      'Salvo. Acompanhe a sincronização.',
    );

    fireEvent.click(within(react).getByRole('button', { name: 'Transferir' }));
    const dialog = first.container.querySelector<HTMLElement>('#finance-react-dialog')!;
    // A ordem das contas é a do estado lido do espaço; por isso tudo é procurado pelo nome.
    let saved = await client.finance();
    const id = Object.fromEntries(saved.wallets!.map((w) => [w.name, w.id]));
    type(dialog, 'De', id['Corrente']);
    type(dialog, 'Para', id['Poupança']);
    type(dialog, 'Valor (R$)', '200,25');
    type(dialog, 'Data', '2026-06-01');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(first.container.querySelector('#finance-react-dialog')).toBeNull());
    await waitFor(() => expect(react.textContent).toContain('Transferência'));

    saved = await client.finance();
    expect(saved.wallets!.map((w) => [w.name, w.openingBalance]).sort()).toEqual([
      ['Corrente', 100050],
      ['Poupança', 0],
    ]);
    expect(saved.moves).toEqual([
      expect.objectContaining({
        amount: 20025,
        fromWalletId: id['Corrente'],
        toWalletId: id['Poupança'],
      }),
    ]);
    const balance = (root: HTMLElement, name: string) =>
      money(within(root).getByRole('heading', { name }).closest('section') as HTMLElement);
    expect([balance(react, 'Corrente'), balance(react, 'Poupança')]).toEqual([
      'R$ 800,25',
      'R$ 200,25',
    ]);

    // Recarregar: a tela é montada de novo sobre o mesmo espaço e mostra o mesmo estado.
    first.unmount();
    const second = at('/financeiro/more/wallets', ws);
    const again = second.container.querySelector<HTMLElement>('#finance-react-screen')!;
    await waitFor(() => expect(again.querySelectorAll('.wealth-value')).toHaveLength(2), {
      timeout: 4000,
    });
    expect([balance(again, 'Corrente'), balance(again, 'Poupança')]).toEqual([
      'R$ 800,25',
      'R$ 200,25',
    ]);

    vi.spyOn(window, 'confirm').mockReturnValue(true);
    fireEvent.click(within(again).getByRole('button', { name: 'Desfazer' }));
    await waitFor(() =>
      expect(second.container.querySelector('#toast')!.textContent).toBe('Movimento desfeito.'),
    );
    saved = await client.finance();
    expect(saved.moves ?? []).toEqual([]);
    await waitFor(() => expect(balance(again, 'Corrente')).toBe('R$ 1.000,50'));
    expect(balance(again, 'Poupança')).toBe('R$ 0,00');

    const savings = within(again)
      .getByRole('heading', { name: 'Poupança' })
      .closest('section') as HTMLElement;
    fireEvent.click(within(savings).getByRole('button', { name: 'Arquivar' }));
    await waitFor(() => expect(savings.textContent).toContain('Arquivada'));
    expect((await client.finance()).wallets!.find((w) => w.name === 'Poupança')!.active).toBe(
      false,
    );
  }, 25000);

  it('um pagamento de conta fixa com conta vinculada reduz o saldo na tela de Contas', async () => {
    const ws = await open();
    const client = clientOf(ws);
    const month = today().slice(0, 7);
    await client.commitFinance((s) => {
      saveWallet(s, {
        id: 'w1',
        name: 'Corrente',
        openingBalance: 100000,
        openingDate: `${month}-01`,
        active: true,
      });
      saveFixed(
        s,
        account({ id: 'rent', name: 'Aluguel', amount: 30000, startMonth: month, from: month }),
      );
    });
    const view = at('/financeiro/planning/fixed', ws);
    const react = view.container.querySelector<HTMLElement>('#finance-react-screen')!;
    await waitFor(() => expect(react.querySelector('article.transaction')).not.toBeNull(), {
      timeout: 4000,
    });
    fireEvent.click(
      within(react.querySelector('article.transaction details')! as HTMLElement).getByRole(
        'button',
        { name: /Pagar/ },
      ),
    );
    const dialog = view.container.querySelector<HTMLElement>('#finance-react-dialog')!;
    fireEvent.change(within(dialog).getByLabelText('Debitar da conta'), {
      target: { value: 'w1' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: /Pagar R\$\s300,00/ }));
    await waitFor(() => expect(view.container.querySelector('#finance-react-dialog')).toBeNull());
    expect(
      (await client.finance()).occurrences[`rent:${month}`].payment!.history![0].walletId,
    ).toBe('w1');
    // A data do pagamento é hoje; a data do saldo inicial é o dia 1: o pagamento entra no saldo.
    fireEvent.click(screen.getByRole('link', { name: 'Contas' }));
    await waitFor(() => expect(react.textContent).toContain('Saldo atual'));
    expect(
      money(react.querySelector('section.panel .wealth-value')!.parentElement as HTMLElement),
    ).toBe('R$ 700,00');
  }, 20000);

  it('com o diálogo de conta aberto, uma alteração concorrente do mesmo registro não é sobrescrita em silêncio', async () => {
    const ws = await open();
    const client = clientOf(ws);
    await client.commitFinance((s) =>
      saveWallet(s, {
        id: 'w1',
        name: 'Corrente',
        openingBalance: 0,
        openingDate: '2026-01-01',
        active: true,
      }),
    );
    const { container } = at('/financeiro/more/wallets', ws);
    const react = container.querySelector<HTMLElement>('#finance-react-screen')!;
    await waitFor(() => expect(react.textContent).toContain('Corrente'), { timeout: 4000 });
    fireEvent.click(within(react).getByRole('button', { name: 'Editar' }));
    const dialog = container.querySelector<HTMLElement>('#finance-react-dialog')!;

    // Outro dispositivo renomeia a mesma conta enquanto o formulário está aberto.
    await client.commitFinance((s) => {
      s.wallets!.find((w) => w.id === 'w1')!.name = 'Conta do casal';
    });
    await waitFor(() =>
      expect(container.querySelector('#toast')!.textContent).toBe(
        'O financeiro mudou. Revise antes de salvar.',
      ),
    );
    expect(react.textContent).toContain('Corrente');
    type(dialog, 'Nome', 'Meu nome');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    await waitFor(() =>
      expect(within(dialog).getByRole('alert').textContent).toContain('Este registro foi alterado'),
    );
    expect((await client.finance()).wallets![0].name).toBe('Conta do casal');
  }, 20000);
});

describe('Cadastros em React, com o store real', () => {
  type Saved = {
    categories: { id: string; name: string; type: string; active: boolean }[];
    methods: { id: string; name: string; active: boolean }[];
  };
  const clientOf = (ws: AccountWorkspace) =>
    ws.client as {
      finance(): Promise<Saved>;
      commitFinance(change: (state: FinanceState) => void): Promise<unknown>;
    };
  const catalog = (container: HTMLElement) =>
    container.querySelector<HTMLElement>('#catalog-dialog')!;
  const rowOf = (root: HTMLElement, name: string) =>
    [...root.querySelectorAll<HTMLElement>('.catalog-row')].find((r) =>
      r.textContent!.includes(name),
    )!;
  const optionsOf = (root: ParentNode, name: string) =>
    [...root.querySelectorAll<HTMLOptionElement>(`select[name=${name}] option`)].map(
      (o) => o.textContent,
    );

  it('criar, arquivar e ver as opções mudarem no formulário de conta fixa aberto, sem recarregar; persiste', async () => {
    const ws = await open();
    const client = clientOf(ws);
    const first = at('/financeiro/planning/fixed', ws);
    const { container } = first;
    await waitFor(
      () => expect(container.querySelector('#finance-react-screen .empty')).not.toBeNull(),
      { timeout: 4000 },
    );
    // Menu "Mais do Financeiro": o cadastro abre pelo React; o diálogo antigo não existe mais.
    expect(container.querySelector('#financial-dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Formas de pagamento' }));
    expect(
      within(catalog(container)).getByRole('heading', { name: 'Formas de pagamento' }),
    ).toBeTruthy();
    fireEvent.change(within(catalog(container)).getByLabelText('Nome'), {
      target: { value: 'Cheque' },
    });
    fireEvent.click(within(catalog(container)).getByRole('button', { name: 'Salvar cadastro' }));
    await waitFor(() =>
      expect(container.querySelector('#toast')!.textContent).toBe('Cadastro salvo.'),
    );
    expect((await client.finance()).methods.map((m) => m.name)).toContain('Cheque');
    fireEvent.click(within(catalog(container)).getByRole('button', { name: 'Fechar' }));
    await waitFor(() => expect(container.querySelector('#catalog-dialog')).toBeNull());

    // A nova opção já aparece no formulário, sem recarregar a aplicação.
    fireEvent.click(screen.getByRole('button', { name: 'Nova conta fixa' }));
    const form = container.querySelector<HTMLElement>('#finance-react-dialog')!;
    expect(optionsOf(form, 'paymentMethodId')).toContain('Cheque');

    // Cadastro aberto por cima do formulário: arquivar a opção a tira do formulário aberto.
    fireEvent.click(within(form).getByRole('button', { name: 'Editar formas de pagamento' }));
    expect(container.querySelector('#financial-dialog')).toBeNull();
    fireEvent.click(
      within(rowOf(catalog(container), 'Cheque')).getByRole('button', { name: 'Arquivar' }),
    );
    await waitFor(() => expect(optionsOf(form, 'paymentMethodId')).not.toContain('Cheque'));
    expect((await client.finance()).methods.find((m) => m.name === 'Cheque')!.active).toBe(false);

    // Recarregar: os cadastros continuam, e o arquivado fica na aba Arquivadas.
    first.unmount();
    const second = at('/financeiro?cadastro=methods', ws);
    await waitFor(() => expect(catalog(second.container)).not.toBeNull(), { timeout: 4000 });
    fireEvent.click(within(catalog(second.container)).getByRole('button', { name: /Arquivadas/ }));
    expect(rowOf(catalog(second.container), 'Cheque').textContent).toContain('Arquivada');
  }, 25000);

  it('o formulário de lançamento acompanha o cadastro, sem recarregar', async () => {
    const ws = await open();
    const client = clientOf(ws);
    const { container } = at('/financeiro/transactions', ws);
    await waitFor(
      () => expect(container.querySelector('#page-title')!.textContent).toBe('Lançamentos'),
      { timeout: 4000 },
    );
    fireEvent.click(container.querySelector('#new-entry')!);
    const form = await waitFor(() => {
      const el = container.querySelector<HTMLElement>('#entry-dialog');
      expect(el).not.toBeNull();
      return el!;
    });
    expect(form.hasAttribute('open')).toBe(true);
    const select = () => form.querySelector<HTMLSelectElement>('select[name=categoryId]')!;
    expect(optionsOf(form, 'categoryId')).toContain('Lazer');

    // O atalho "Editar" do formulário abre o cadastro, por cima, sem fechar o formulário.
    fireEvent.click(within(form).getByRole('button', { name: 'Editar categorias' }));
    expect(form.hasAttribute('open')).toBe(true);
    expect(
      within(catalog(container)).getByText(/Ao fechar, você volta ao lançamento/),
    ).toBeTruthy();
    fireEvent.change(within(catalog(container)).getByLabelText('Nome'), {
      target: { value: 'Hobby' },
    });
    fireEvent.click(within(catalog(container)).getByRole('button', { name: 'Salvar cadastro' }));
    await waitFor(() => expect(optionsOf(form, 'categoryId')).toContain('Hobby'));
    // O cadastro novo fica escolhido ao voltar.
    const hobby = (await client.finance()).categories.find((c) => c.name === 'Hobby')!;
    await waitFor(() => expect(select().value).toBe(hobby.id));

    fireEvent.click(
      within(rowOf(catalog(container), 'Lazer')).getByRole('button', { name: 'Arquivar' }),
    );
    await waitFor(() => expect(optionsOf(form, 'categoryId')).not.toContain('Lazer'));
    expect(select().value).toBe(hobby.id);
    // O que o usuário já tinha preenchido no formulário continua lá.
    expect(form.hasAttribute('open')).toBe(true);
  }, 25000);

  it('com o cadastro aberto, uma alteração concorrente do mesmo item não é sobrescrita em silêncio', async () => {
    const ws = await open();
    const client = clientOf(ws);
    const { container } = at('/financeiro/planning/fixed', ws);
    await waitFor(
      () => expect(container.querySelector('#finance-react-screen .empty')).not.toBeNull(),
      { timeout: 4000 },
    );
    fireEvent.click(screen.getByRole('button', { name: 'Formas de pagamento' }));
    const dialog = catalog(container);
    const pix = (await client.finance()).methods.find((m) => m.name === 'Pix')!;
    fireEvent.click(within(rowOf(dialog, 'Pix')).getByRole('button', { name: 'Renomear' }));

    // Outro dispositivo renomeia a mesma forma enquanto o cadastro está aberto.
    await client.commitFinance((s) => {
      s.methods.find((m) => m.id === pix.id)!.name = 'Pix do casal';
    });
    await waitFor(() =>
      expect(container.querySelector('#toast')!.textContent).toBe(
        'O financeiro mudou. Revise antes de salvar.',
      ),
    );
    expect(rowOf(dialog, 'Pix').textContent).not.toContain('Pix do casal');
    fireEvent.change(within(dialog).getByLabelText('Nome'), { target: { value: 'Meu Pix' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar cadastro' }));
    await waitFor(() =>
      expect(within(dialog).getByRole('alert').textContent).toContain('Este registro foi alterado'),
    );
    expect((await client.finance()).methods.find((m) => m.id === pix.id)!.name).toBe(
      'Pix do casal',
    );
  }, 25000);
});

describe('Lançamentos em React, com o store real', () => {
  type Saved = {
    entries: {
      id: string;
      name: string;
      amount: number;
      type: string;
      paid: boolean;
      date: string;
      categoryId: string;
      paymentMethodId: string | null;
    }[];
  };
  const clientOf = (ws: AccountWorkspace) =>
    ws.client as {
      finance(): Promise<Saved>;
      commitFinance(change: (state: FinanceState) => void): Promise<unknown>;
    };
  const field = (root: HTMLElement, label: string) =>
    within(root).getByLabelText(label === 'Valor' ? /^Valor/ : label) as HTMLInputElement;
  const type = (root: HTMLElement, label: string, value: string) =>
    fireEvent.change(field(root, label), { target: { value } });
  const list = (container: HTMLElement) =>
    container.querySelector<HTMLElement>('#finance-react-screen #transaction-list')!;
  const rowOf = (container: HTMLElement, name: string) =>
    within(list(container)).getByText(name, { selector: 'strong' }).closest('article')!;
  const entryDialog = (container: HTMLElement) =>
    container.querySelector<HTMLElement>('#entry-dialog')!;
  const found = <T,>(read: () => T | null | undefined) =>
    waitFor(() => {
      const value = read();
      expect(value).toBeTruthy();
      return value!;
    });

  it('cria, edita, copia e exclui; os valores persistem em centavos e sobrevivem a recarregar', async () => {
    const ws = await open();
    const client = clientOf(ws);
    const first = at('/financeiro/transactions', ws);
    const container = first.container;
    await waitFor(() => expect(list(container)).not.toBeNull(), { timeout: 4000 });
    expect(container.querySelector<HTMLElement>('#content')!.childElementCount).toBe(0);
    expect(within(list(container)).getByText(/Nenhum lançamento em/)).toBeTruthy();

    // Criar pelo botão da barra: o diálogo é do React e o do app antigo não abre.
    fireEvent.click(container.querySelector('#new-entry')!);
    const form = await found(() => entryDialog(container));
    expect(container.querySelector('#financial-dialog')).toBeNull();
    type(form, 'Valor', '35,9');
    type(form, 'Descrição', 'Pizza <b>');
    type(form, 'Categoria', 'D04');
    type(form, 'Forma de pagamento', 'P2');
    fireEvent.click(within(form).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(container.querySelector('#entry-dialog')).toBeNull());
    expect(container.querySelector('#toast')!.textContent).toMatch(
      /Despesa de R\$.*35,90 registrada/,
    );
    // A lista atualiza sozinha e mostra o nome como texto.
    expect(rowOf(container, 'Pizza <b>').textContent).toContain('Alimentação Fora');
    expect(list(container).querySelector('b')).toBeNull();
    let saved = await client.finance();
    expect(saved.entries).toHaveLength(1);
    expect(saved.entries[0]).toMatchObject({
      name: 'Pizza <b>',
      amount: 3590,
      type: 'expense',
      paid: true,
      categoryId: 'D04',
      paymentMethodId: 'P2',
    });

    // Editar pelo menu da linha: o mesmo registro é atualizado.
    const id = saved.entries[0].id;
    fireEvent.click(
      within(rowOf(container, 'Pizza <b>')).getByRole('button', { name: 'Editar', hidden: true }),
    );
    const edit = await found(() => entryDialog(container));
    expect(within(edit).getByRole('heading', { name: 'Editar lançamento' })).toBeTruthy();
    expect(field(edit, 'Valor').value).toBe('35,90');
    type(edit, 'Valor', '40');
    fireEvent.click(within(edit).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(container.querySelector('#entry-dialog')).toBeNull());
    saved = await client.finance();
    expect(saved.entries).toHaveLength(1);
    expect(saved.entries[0]).toMatchObject({ id, amount: 4000 });

    // Copiar cria outro lançamento e não mexe no original.
    fireEvent.click(
      within(rowOf(container, 'Pizza <b>')).getByRole('button', { name: 'Copiar', hidden: true }),
    );
    const copy = await found(() => entryDialog(container));
    expect(within(copy).getByRole('heading', { name: 'Copiar lançamento' })).toBeTruthy();
    type(copy, 'Descrição', 'Pizza de novo');
    fireEvent.click(within(copy).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(container.querySelector('#entry-dialog')).toBeNull());
    saved = await client.finance();
    expect(saved.entries.map((e) => e.name).sort()).toEqual(['Pizza <b>', 'Pizza de novo']);
    expect(saved.entries.find((e) => e.id === id)!.amount).toBe(4000);

    // Recarregar: os dados continuam, em centavos.
    first.unmount();
    const second = at('/financeiro/transactions', ws);
    await waitFor(() => expect(list(second.container)).not.toBeNull(), { timeout: 4000 });
    await found(() => rowOf(second.container, 'Pizza de novo'));
    expect(rowOf(second.container, 'Pizza <b>').textContent).toMatch(/40,00/);

    // Excluir só depois de confirmar.
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const menu = () =>
      within(rowOf(second.container, 'Pizza de novo')).getByRole('button', {
        name: 'Excluir',
        hidden: true,
      });
    fireEvent.click(menu());
    expect((await client.finance()).entries).toHaveLength(2);
    confirm.mockReturnValue(true);
    fireEvent.click(menu());
    await waitFor(() =>
      expect(within(list(second.container)).queryByText('Pizza de novo')).toBeNull(),
    );
    expect((await client.finance()).entries.map((e) => e.name)).toEqual(['Pizza <b>']);
    expect(second.container.querySelector('#toast')!.textContent).toBe('Lançamento excluído.');
  }, 30000);

  it('a navegação entre meses (do app antigo) troca a lista, e os atalhos do Resumo chegam já filtrados', async () => {
    const ws = await open();
    const client = clientOf(ws);
    const thisMonth = today().slice(0, 7);
    const next = new Date(`${thisMonth}-15T12:00:00`);
    next.setMonth(next.getMonth() + 1);
    const nextMonth = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}`;
    await client.commitFinance((s) => {
      saveLedgerEntry(s, {
        id: 'a',
        name: 'Deste mês',
        amount: 1000,
        date: `${thisMonth}-02`,
        categoryId: 'D03',
        paymentMethodId: 'P2',
        type: 'expense',
        paid: false,
        observation: '',
      });
      saveLedgerEntry(s, {
        id: 'b',
        name: 'Do próximo',
        amount: 2000,
        date: `${nextMonth}-02`,
        categoryId: 'D03',
        paymentMethodId: 'P2',
        type: 'expense',
        paid: true,
        observation: '',
      });
    });
    const previous = new Date(`${thisMonth}-15T12:00:00`);
    previous.setMonth(previous.getMonth() - 1);
    const prevMonth = `${previous.getFullYear()}-${String(previous.getMonth() + 1).padStart(2, '0')}`;
    await client.commitFinance((s) => {
      saveLedgerEntry(s, {
        id: 'c',
        name: 'Mês passado',
        amount: 3000,
        date: `${prevMonth}-10`,
        categoryId: 'D03',
        paymentMethodId: 'P2',
        type: 'expense',
        paid: false,
        observation: '',
      });
    });
    const { container } = at('/financeiro/transactions', ws);
    await found(() => rowOf(container, 'Deste mês'));
    expect(within(list(container)).queryByText('Do próximo')).toBeNull();
    fireEvent.click(container.querySelector('#next-month')!);
    await found(() => rowOf(container, 'Do próximo'));
    expect(within(list(container)).queryByText('Deste mês')).toBeNull();
    expect(container.querySelector('#month')!.textContent).toBe(
      container
        .querySelector('#finance-react-screen .panel-heading h2')!
        .textContent!.replace('Lançamentos de ', '')
        .replace(/^./, (c) => c.toUpperCase()),
    );
    fireEvent.click(container.querySelector('#prev-month')!);
    await found(() => rowOf(container, 'Deste mês'));

    // "Abrir mês", nas pendências anteriores do Resumo, abre Lançamentos naquele mês, já filtrado.
    fireEvent.click(container.querySelector('#finance-tabs [data-view="overview"]')!);
    const overview = container.querySelector<HTMLElement>('#finance-react-screen')!;
    fireEvent.click(
      await found(() =>
        within(overview).queryByRole('button', { name: 'Abrir mês', hidden: true }),
      ),
    );
    await waitFor(() =>
      expect(screen.getByTestId('where').textContent).toBe('/financeiro/transactions'),
    );
    await found(() => rowOf(container, 'Mês passado'));
    expect((within(container).getByLabelText('Mostrar') as HTMLSelectElement).value).toBe(
      'expense-pending',
    );
    expect(within(list(container)).queryByText('Deste mês')).toBeNull();
  }, 30000);

  it('com o formulário aberto, uma alteração concorrente do mesmo lançamento não é sobrescrita em silêncio', async () => {
    const ws = await open();
    const client = clientOf(ws);
    await client.commitFinance((s) => {
      saveLedgerEntry(s, {
        id: 'k',
        name: 'Aluguel do galpão',
        amount: 100000,
        date: today(),
        categoryId: 'D01',
        paymentMethodId: 'P2',
        type: 'expense',
        paid: false,
        observation: '',
      });
    });
    const { container } = at('/financeiro/transactions', ws);
    fireEvent.click(
      within(await found(() => rowOf(container, 'Aluguel do galpão'))).getByRole('button', {
        name: 'Editar',
        hidden: true,
      }),
    );
    const form = await found(() => entryDialog(container));

    // Outro dispositivo muda o valor do mesmo lançamento.
    await client.commitFinance((s) => {
      s.entries.find((e) => e.id === 'k')!.amount = 150000;
    });
    await waitFor(() =>
      expect(container.querySelector('#toast')!.textContent).toBe(
        'O financeiro mudou. Revise antes de salvar.',
      ),
    );
    // A tela não foi recarregada por baixo do formulário.
    expect(rowOf(container, 'Aluguel do galpão').textContent).toMatch(/1\.000,00/);
    type(form, 'Valor', '900');
    fireEvent.click(within(form).getByRole('button', { name: 'Salvar' }));
    await waitFor(() =>
      expect(within(form).getByRole('alert').textContent).toContain('Este registro foi alterado'),
    );
    expect((await client.finance()).entries.find((e) => e.id === 'k')!.amount).toBe(150000);
    expect(entryDialog(container)).not.toBeNull();
  }, 30000);
});

describe('Backup em React, com o store real', () => {
  type Saved = { revision: number; entries: { id: string; name: string; amount: number }[] };
  const clientOf = (ws: AccountWorkspace) =>
    ws.client as {
      finance(): Promise<Saved>;
      commitFinance(change: (state: FinanceState) => void): Promise<unknown>;
      db: { workspaceMeta: { get(key: string): Promise<{ value: Saved } | undefined> } };
    };
  const seed = (id: string, name: string, amount: number) => (s: FinanceState) =>
    saveLedgerEntry(s, {
      id,
      name,
      amount,
      date: today(),
      categoryId: 'D01',
      paymentMethodId: 'P2',
      type: 'expense',
      paid: true,
      observation: '',
    });
  let blobs: Blob[] = [];
  beforeEach(() => {
    blobs = [];
    URL.createObjectURL = vi.fn((blob: Blob) => (blobs.push(blob), 'blob:teste'));
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  });
  const text = (blob: Blob) =>
    new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.readAsText(blob);
    });
  const panel = (container: HTMLElement) =>
    container.querySelector<HTMLElement>('.main-grid .panel')!;
  const choose = async (container: HTMLElement, content: string) => {
    const file = Object.assign(new File([content], 'b.json'), { text: async () => content });
    fireEvent.change(container.querySelector<HTMLInputElement>('input[type=file]')!, {
      target: { files: [file] },
    });
    await waitFor(() => expect(container.querySelector('#finance-react-dialog')).not.toBeNull());
    return container.querySelector<HTMLElement>('#finance-react-dialog')!;
  };

  it('exporta, restaura por cima de outros dados e guarda a cópia anterior; persiste ao recarregar', async () => {
    const ws = await open();
    const client = clientOf(ws);
    await client.commitFinance(seed('a', 'Aluguel', 120000));
    const first = at('/financeiro', ws);
    const container = first.container;
    await waitFor(() => expect(panel(container).textContent).toContain('Backup do financeiro'), {
      timeout: 4000,
    });
    // O painel é do React: o app antigo não tem mais os botões nem o diálogo de restauração.
    expect(container.querySelector('#export-finance')).toBeNull();
    expect(container.querySelector('#financial-dialog')).toBeNull();

    const exportButton = within(panel(container)).getByRole('button', { name: 'Exportar backup' });
    await waitFor(() => expect((exportButton as HTMLButtonElement).disabled).toBe(false), {
      timeout: 4000,
    });
    fireEvent.click(exportButton);
    expect(blobs).toHaveLength(1);
    const exported = await text(blobs[0]);
    expect(JSON.parse(exported)).toMatchObject({
      app: 'vertice-finance-preview',
      formatVersion: 1,
    });
    expect(JSON.parse(exported).state.entries.map((e: { name: string }) => e.name)).toEqual([
      'Aluguel',
    ]);

    // Os dados mudam depois do backup: outro lançamento entra e o primeiro é alterado.
    await client.commitFinance(seed('b', 'Mercado', 5000));
    await waitFor(() => expect(container.querySelector('#toast')!.textContent).toBe(''), {
      timeout: 100,
    }).catch(() => {});
    const before = await client.finance();
    expect(before.entries.map((e) => e.name).sort()).toEqual(['Aluguel', 'Mercado']);

    // Restaurar: a confirmação mostra o conteúdo e só então os dados são substituídos.
    const dialog = await choose(container, exported);
    expect(dialog.textContent).toContain('1 lançamentos');
    expect((await client.finance()).entries).toHaveLength(2);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Restaurar backup' }));
    await waitFor(() => expect(container.querySelector('#finance-react-dialog')).toBeNull());
    await waitFor(async () =>
      expect((await client.finance()).entries.map((e) => e.name)).toEqual(['Aluguel']),
    );
    expect(container.querySelector('#toast')!.textContent).toBe(
      'Backup restaurado. Acompanhe o envio na sincronização.',
    );
    expect(within(panel(container)).getByRole('status').textContent).toBe(
      'Backup restaurado. A cópia anterior está disponível para download.',
    );
    // A cópia anterior tem os dados de antes da troca e pode ser baixada.
    const kept = (await client.db.workspaceMeta.get('finance-before-restore'))!.value;
    expect(kept.entries.map((e) => e.name).sort()).toEqual(['Aluguel', 'Mercado']);
    fireEvent.click(
      within(panel(container)).getByRole('button', { name: 'Baixar cópia anterior à restauração' }),
    );
    await waitFor(() => expect(blobs).toHaveLength(2));
    expect(
      JSON.parse(await text(blobs[1]))
        .state.entries.map((e: { name: string }) => e.name)
        .sort(),
    ).toEqual(['Aluguel', 'Mercado']);

    // Recarregar: os dados restaurados continuam, e a cópia anterior segue disponível.
    first.unmount();
    const second = at('/financeiro', ws);
    await waitFor(
      () =>
        expect(
          within(panel(second.container)).queryByRole('button', {
            name: 'Baixar cópia anterior à restauração',
          }),
        ).not.toBeNull(),
      { timeout: 4000 },
    );
    expect((await client.finance()).entries.map((e) => e.name)).toEqual(['Aluguel']);
  }, 30000);

  it('arquivo inválido não abre a confirmação nem altera os dados', async () => {
    const ws = await open();
    const client = clientOf(ws);
    await client.commitFinance(seed('a', 'Aluguel', 120000));
    const { container } = at('/financeiro', ws);
    await waitFor(
      () =>
        expect(
          (
            within(panel(container)).getByRole('button', {
              name: 'Restaurar backup',
            }) as HTMLButtonElement
          ).disabled,
        ).toBe(false),
      { timeout: 4000 },
    );
    const file = Object.assign(new File(['{bad'], 'b.json'), { text: async () => '{bad' });
    fireEvent.change(container.querySelector<HTMLInputElement>('input[type=file]')!, {
      target: { files: [file] },
    });
    await waitFor(() =>
      expect(within(panel(container)).getByRole('status').textContent).toBe(
        'O arquivo não é um backup JSON válido.',
      ),
    );
    expect(container.querySelector('#finance-react-dialog')).toBeNull();
    expect((await client.finance()).entries.map((e) => e.name)).toEqual(['Aluguel']);
  }, 30000);

  it('com a confirmação aberta, uma alteração de outro aparelho não é sobrescrita em silêncio', async () => {
    const ws = await open();
    const client = clientOf(ws);
    await client.commitFinance(seed('a', 'Aluguel', 120000));
    const { container } = at('/financeiro', ws);
    await waitFor(
      () =>
        expect(
          (
            within(panel(container)).getByRole('button', {
              name: 'Exportar backup',
            }) as HTMLButtonElement
          ).disabled,
        ).toBe(false),
      { timeout: 4000 },
    );
    fireEvent.click(within(panel(container)).getByRole('button', { name: 'Exportar backup' }));
    const exported = await text(blobs[0]);
    const dialog = await choose(container, exported);

    // Outro aparelho grava enquanto a confirmação está aberta.
    await client.commitFinance(seed('b', 'Mercado', 5000));
    await waitFor(() =>
      expect(container.querySelector('#toast')!.textContent).toBe(
        'O financeiro mudou. Revise antes de salvar.',
      ),
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Restaurar backup' }));
    await waitFor(() =>
      expect(within(dialog).getByRole('alert').textContent).toContain('Atualize a tela'),
    );
    expect(container.querySelector('#finance-react-dialog')).not.toBeNull();
    expect((await client.finance()).entries.map((e) => e.name).sort()).toEqual([
      'Aluguel',
      'Mercado',
    ]);
  }, 30000);
});

it('muda o mês pelo seletor e "Planejamento" volta à última aba visitada', async () => {
  const { container } = at('/financeiro/planning/goals', await open());
  await waitFor(() =>
    expect(container.querySelector('#finance-react-screen')?.textContent).toBeTruthy(),
  );
  const label = () => container.querySelector('#month')!.textContent;
  const first = label();
  fireEvent.click(container.querySelector('#next-month')!);
  expect(label()).not.toBe(first);
  fireEvent.click(container.querySelector('#prev-month')!);
  expect(label()).toBe(first);
  fireEvent.click(container.querySelector('#finance-tabs [data-view="overview"]')!);
  await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/financeiro'));
  fireEvent.click(container.querySelector('#finance-tabs [data-view="planning"]')!);
  await waitFor(() =>
    expect(screen.getByTestId('where').textContent).toBe('/financeiro/planning/goals'),
  );
});

it('trocar o espaço sem desmontar a rota reinicia o mês e a aba de Planejamento; dentro do espaço eles persistem', async () => {
  const first = await open();
  const { container, rerender } = at('/financeiro/planning/fixed', first);
  const where = () => screen.getByTestId('where').textContent;
  const month = () => container.querySelector('#month')!.textContent;
  const tab = (view: string) =>
    fireEvent.click(container.querySelector(`#finance-tabs [data-view="${view}"]`)!);
  await waitFor(() =>
    expect(container.querySelector('#finance-react-screen')?.textContent).toBeTruthy(),
  );
  const current = month();
  // Dentro do espaço: mês e última aba de planejamento sobrevivem à troca de tela.
  fireEvent.click(container.querySelector('#next-month')!);
  const moved = month();
  expect(moved).not.toBe(current);
  fireEvent.click(screen.getByRole('button', { name: 'Metas' }));
  await waitFor(() => expect(where()).toBe('/financeiro/planning/goals'));
  tab('overview');
  await waitFor(() => expect(where()).toBe('/financeiro'));
  expect(month()).toBe(moved);
  tab('planning');
  await waitFor(() => expect(where()).toBe('/financeiro/planning/goals'));
  tab('overview');
  await waitFor(() => expect(where()).toBe('/financeiro'));

  // Outro espaço, mesma rota montada: recomeça do mês atual e de Orçamentos.
  const second = await open();
  first.close();
  rerender(tree('/financeiro', second));
  await waitFor(() => expect(container.querySelector('#finance-tabs.loading')).toBeNull());
  await waitFor(() =>
    expect(container.querySelector('#finance-react-screen')?.textContent).toBeTruthy(),
  );
  expect(month()).toBe(current);
  tab('planning');
  await waitFor(() => expect(where()).toBe('/financeiro/planning/budget'));

  // E a navegação normal no segundo espaço volta a valer.
  fireEvent.click(screen.getByRole('button', { name: 'Contas fixas' }));
  await waitFor(() => expect(where()).toBe('/financeiro/planning/fixed'));
  fireEvent.click(container.querySelector('#next-month')!);
  expect(month()).toBe(moved);
  tab('overview');
  await waitFor(() => expect(where()).toBe('/financeiro'));
  expect(month()).toBe(moved);
  tab('planning');
  await waitFor(() => expect(where()).toBe('/financeiro/planning/fixed'));
}, 15000);
