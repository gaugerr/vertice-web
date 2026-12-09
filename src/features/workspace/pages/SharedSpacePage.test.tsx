import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
// @ts-expect-error Módulo compartilhado em JavaScript, sem declaração de tipos.
import { DemoTransport, DEMO_ACTORS } from '../../../../shared/workspaces/demo.mjs';
import { WorkspaceContext } from '../../../app/repository-context';
import { openAccountWorkspace, type AccountWorkspace } from '../../../access/workspace';
import SharedSpacePage from './SharedSpacePage';

const opened: AccountWorkspace[] = [];
let server = '';
beforeEach(() => {
  localStorage.clear();
  server = 'test-' + crypto.randomUUID();
});
afterEach(() => {
  cleanup();
  opened.splice(0).forEach((w) => w.close());
});
async function open(index: number) {
  const actor = DEMO_ACTORS[index];
  const workspace = await openAccountWorkspace(
    { uid: actor.uid, email: actor.email },
    new DemoTransport(actor, { name: server }),
  );
  opened.push(workspace);
  return { ...workspace, select: vi.fn(async () => {}) } as AccountWorkspace;
}
// Convidado sem licença: ainda não tem espaço, só pode inspecionar e aceitar o convite.
function guestWorkspace(index: number) {
  const actor = DEMO_ACTORS[index];
  const transport = new DemoTransport(actor, { name: server });
  return {
    actorEmail: actor.email,
    request: (action: string, params: object) => transport.request(action, params),
    spaces: () => [],
    refreshSpaces: async () => [],
    members: async () => null,
    select: vi.fn(async () => {}),
  } as unknown as AccountWorkspace;
}
const show = (workspace: AccountWorkspace, url = '/espaco') =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <WorkspaceContext.Provider value={workspace}>
        <SharedSpacePage />
      </WorkspaceContext.Provider>
    </MemoryRouter>,
  );

it('o titular cria o espaço, gera o convite e a outra conta o aceita', async () => {
  const owner = await open(0);
  show(owner);
  fireEvent.change(await screen.findByLabelText('E-mail Google do convidado'), {
    target: { value: DEMO_ACTORS[2].email },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Criar espaço e convite' }));
  const link = (await screen.findByLabelText<HTMLInputElement>('Link do convite')).value;
  expect(link).toMatch(/\/espaco\?convite=[0-9a-f]{64}$/);
  expect(await screen.findByText(/Titular · titular@exemplo.test/)).toBeTruthy();
  cleanup();

  const guest = guestWorkspace(2);
  show(guest, new URL(link).pathname + new URL(link).search);
  fireEvent.click(await screen.findByRole('button', { name: 'Entrar no espaço' }));
  await waitFor(() => expect(guest.select).toHaveBeenCalled());
});

it('quem veio da tela do convite entra direto depois do login, sem clicar de novo', async () => {
  const owner = await open(0);
  show(owner);
  fireEvent.change(await screen.findByLabelText('E-mail Google do convidado'), {
    target: { value: DEMO_ACTORS[2].email },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Criar espaço e convite' }));
  const link = (await screen.findByLabelText<HTMLInputElement>('Link do convite')).value;
  cleanup();
  const url = new URL(link);
  sessionStorage.setItem('vertice:invite:auto', url.searchParams.get('convite')!);
  const guest = guestWorkspace(2);
  show(guest, url.pathname + url.search);
  await waitFor(() => expect(guest.select).toHaveBeenCalled());
  expect(sessionStorage.getItem('vertice:invite:auto')).toBeNull();
  // Até recarregar no espaço, o cartão do convite não pisca de volta.
  expect(screen.queryByRole('button', { name: 'Entrar no espaço' })).toBeNull();
});

it('se a entrada direta falha, o erro aparece em vez de ficar carregando', async () => {
  sessionStorage.setItem('vertice:invite:auto', 'invalido');
  show(guestWorkspace(2), '/espaco?convite=invalido');
  expect(await screen.findByRole('button', { name: 'Trocar conta Google' })).toBeTruthy();
});

it('recusa convidar o próprio e-mail antes de criar o espaço', async () => {
  const owner = await open(0);
  const request = vi.spyOn(owner, 'request');
  show(owner);
  fireEvent.change(await screen.findByLabelText('E-mail Google do convidado'), {
    target: { value: DEMO_ACTORS[0].email.toUpperCase() },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Criar espaço e convite' }));
  expect((await screen.findByText(/e-mail Google de outra pessoa/)).textContent).toBeTruthy();
  expect(request).not.toHaveBeenCalledWith('create', expect.anything());
});

it('convite inválido mostra o erro e oferece trocar de conta', async () => {
  const guest = guestWorkspace(2);
  show(guest, '/espaco?convite=invalido');
  expect(await screen.findByRole('button', { name: 'Trocar conta Google' })).toBeTruthy();
  expect(screen.getByRole('alert')).toBeTruthy();
});
