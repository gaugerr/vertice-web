import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { AccessBoundary } from './AccessBoundary';
import type { AccessState } from './controller';

const account = { uid: '83ec6841-7434-4dde-bd1d-490d35519d87', email: 'guest@example.com' };
const mocks = vi.hoisted(() => ({ open: vi.fn(), phase: 'denied' as AccessState['phase'] }));
vi.mock('./InviteLanding', () => ({ InviteLanding: () => <p>tela do convite</p> }));
vi.mock('./config', () => ({
  accessConfig: { url: 'https://test.supabase.co', enforced: true },
  accessConfigured: true,
  workspaceConfig: { enabled: true },
}));
vi.mock('./use-access', () => ({
  useAccess: (): AccessState => ({
    phase: mocks.phase,
    account: mocks.phase === 'signedout' ? null : account,
    lease: null,
    message: '',
    busy: false,
    adminUid: null,
  }),
}));
vi.mock('./controller', () => ({
  accessController: { canUse: () => false, canExport: () => false, logout: vi.fn() },
}));
vi.mock('./workspace', () => ({ openAccountWorkspace: mocks.open }));

it('convidado sem licença vê só o convite, não o app', async () => {
  mocks.open.mockResolvedValue({
    inviteOnly: true,
    actorEmail: account.email,
    spaces: () => [],
    refreshSpaces: async () => [],
    members: async () => null,
    select: vi.fn(),
    close: vi.fn(),
    request: async () => ({ workspace_id: 's', name: 'Casa', owner: 'Ana', email: account.email }),
  });
  render(
    <MemoryRouter initialEntries={['/espaco?convite=abc']}>
      <AccessBoundary>
        <p>app inteiro</p>
      </AccessBoundary>
    </MemoryRouter>,
  );
  expect(await screen.findByRole('button', { name: 'Entrar no espaço' })).toBeTruthy();
  expect(mocks.open).toHaveBeenCalledWith(account, undefined, { guest: true });
  expect(screen.queryByText('app inteiro')).toBeNull();
});

it('quem abre o convite sem login vê a tela do convite, não o login genérico', () => {
  mocks.phase = 'signedout';
  render(
    <MemoryRouter>
      <AccessBoundary>
        <p>app inteiro</p>
      </AccessBoundary>
    </MemoryRouter>,
  );
  // O token vem da URL real (window.location), não do MemoryRouter.
  expect(screen.queryByText('tela do convite')).toBeNull();
  window.history.pushState(null, '', '/espaco?convite=' + 'a'.repeat(64));
  render(
    <MemoryRouter>
      <AccessBoundary>
        <p>app inteiro</p>
      </AccessBoundary>
    </MemoryRouter>,
  );
  expect(screen.getByText('tela do convite')).toBeTruthy();
  window.history.pushState(null, '', '/');
  mocks.phase = 'denied';
});
