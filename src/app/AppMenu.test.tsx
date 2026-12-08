import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { WorkspaceContext } from './repository-context';
import { AppMenu } from './AppMenu';
import type { AccountWorkspace } from '../access/workspace';

afterEach(cleanup);
const workspace = {
  actorEmail: 'ana@example.com',
  spaceId: 'p',
  spaces: () => [],
  refreshSpaces: async () => [],
  sync: async () => ({ label: 'Sincronizado', needsReview: false }),
  onChange: () => () => {},
} as unknown as AccountWorkspace;
function Where() {
  const l = useLocation();
  return <p data-testid="where">{l.pathname + l.search}</p>;
}
const show = (onClose = vi.fn(), ws: AccountWorkspace | null = workspace, at = '/') =>
  render(
    <MemoryRouter initialEntries={[at]}>
      <WorkspaceContext.Provider value={ws}>
        <AppMenu onClose={onClose} />
        <Routes>
          <Route path="*" element={<Where />} />
        </Routes>
      </WorkspaceContext.Provider>
    </MemoryRouter>,
  );

it('lista Compras, Financeiro, Cadastros e Aplicativo e marca a tela atual', () => {
  show(vi.fn(), workspace, '/financeiro/analysis');
  for (const name of [
    'Minhas listas',
    'Resumo',
    'Lançamentos',
    'Planejamento',
    'Análises',
    'Patrimônio',
    'Contas',
    'Espaço compartilhado',
    'Dados e aplicativo',
  ])
    expect(screen.getByRole('link', { name })).toBeTruthy();
  for (const name of ['Categorias', 'Formas de pagamento'])
    expect(screen.getByRole('button', { name })).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Análises' }).className).toBe('active');
  expect(screen.getByRole('link', { name: 'Resumo' }).className).toBe('');
  expect(screen.getByText('ana@example.com')).toBeTruthy();
});

it('o cadastro abre pelo Financeiro e o menu fecha ao trocar de tela', () => {
  const onClose = vi.fn();
  show(onClose);
  fireEvent.click(screen.getByRole('button', { name: 'Categorias' }));
  expect(screen.getByTestId('where').textContent).toBe('/financeiro?cadastro=categories');
  expect(onClose).toHaveBeenCalled();
});

it('dentro do Financeiro o cadastro abre sobre a tela atual', () => {
  show(vi.fn(), workspace, '/financeiro/analysis');
  fireEvent.click(screen.getByRole('button', { name: 'Formas de pagamento' }));
  expect(screen.getByTestId('where').textContent).toBe('/financeiro/analysis?cadastro=methods');
});

it('fecha pelo botão, pelo Esc e pelo fundo', () => {
  const onClose = vi.fn();
  show(onClose);
  fireEvent.click(screen.getByRole('button', { name: 'Fechar menu' }));
  fireEvent(document.querySelector('dialog')!, new Event('cancel', { cancelable: true }));
  fireEvent.click(document.querySelector('dialog')!);
  expect(onClose).toHaveBeenCalledTimes(3);
});

it('sem espaços não mostra nada', () => {
  show(vi.fn(), null);
  expect(screen.queryByRole('navigation', { name: 'Menu do Vértice' })).toBeNull();
});
