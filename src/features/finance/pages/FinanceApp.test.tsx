import { StrictMode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
// @ts-expect-error Módulo compartilhado em JavaScript, sem declaração de tipos.
import { DemoTransport, DEMO_ACTORS } from '../../../../shared/workspaces/demo.mjs';
import { WorkspaceContext } from '../../../app/repository-context';
import { openAccountWorkspace, type AccountWorkspace } from '../../../access/workspace';
import { today } from '../../../shared/lib/date';
import {
  saveBudget,
  type FinanceState,
} from '../../../../previews/controle-financeiro/finance-domain.mjs';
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
const at = (url: string, value: AccountWorkspace | null) =>
  render(
    <StrictMode>
      <MemoryRouter initialEntries={[url]}>
        <WorkspaceContext.Provider value={value}>
          <Routes>
            <Route path="/financeiro/*" element={<FinanceApp />} />
          </Routes>
          <Where />
        </WorkspaceContext.Provider>
      </MemoryRouter>
    </StrictMode>,
  );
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
    () => expect(container.querySelector('#catalog-title')!.textContent).toContain('Categorias'),
    { timeout: 4000 },
  );
}, 10000);

it('Análises e Patrimônio saem do app antigo: só o React as desenha, e o app antigo reassume nas demais', async () => {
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
  await waitFor(() => expect(legacy.hidden).toBe(false));
  expect(react.hidden).toBe(true);
  expect(react.childElementCount).toBe(0);
  expect(legacy.textContent).toContain('Lançamentos de');
}, 10000);

it('o Resumo em React aciona o app antigo: abre o formulário e leva a Orçamento (também em React)', async () => {
  const { container } = at('/financeiro', await open());
  const react = container.querySelector<HTMLElement>('#finance-react-screen')!;
  await waitFor(() => expect(react.textContent).toContain('Vamos começar'), { timeout: 4000 });
  fireEvent.click(within(react).getByRole('button', { name: /Novo lançamento/ }));
  await waitFor(() =>
    expect(container.querySelector('#financial-dialog')!.hasAttribute('open')).toBe(true),
  );
  expect(container.querySelector('#financial-dialog-title')!.textContent).toContain('lançamento');
  fireEvent.click(container.querySelector('#financial-form [data-close]')!);
  fireEvent.click(within(react).getByRole('button', { name: 'Planejar' }));
  await waitFor(() =>
    expect(screen.getByTestId('where').textContent).toBe('/financeiro/planning/budget'),
  );
  await waitFor(() => expect(react.textContent).toContain('Orçamento por categoria'));
  const legacy = container.querySelector<HTMLElement>('#content')!;
  expect(legacy.hidden).toBe(true);
  expect(legacy.childElementCount).toBe(0);
  // Lançamentos ainda é do app antigo: ele reassume e o contêiner React esvazia.
  fireEvent.click(container.querySelector('#finance-tabs [data-view="transactions"]')!);
  await waitFor(() => expect(legacy.hidden).toBe(false));
  expect(react.hidden).toBe(true);
  expect(react.childElementCount).toBe(0);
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
  expect(container.querySelector('#financial-dialog')!.hasAttribute('open')).toBe(false);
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
  expect(container.querySelector('#financial-dialog')!.hasAttribute('open')).toBe(false);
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
  expect(container.querySelector('#financial-dialog')!.hasAttribute('open')).toBe(false);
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

  // Lançamentos ainda é do app antigo: o menu da linha chama o diálogo do React pela ponte.
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  fireEvent.click(container.querySelector('#finance-tabs [data-view="transactions"]')!);
  await waitFor(() => expect(legacy.hidden).toBe(false));
  const legacyRow = await waitFor(() => {
    const el = legacy.querySelector<HTMLElement>('[data-fixed-action="details"]');
    expect(el).not.toBeNull();
    return el!;
  });
  fireEvent.click(legacyRow);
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
