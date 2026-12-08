import { afterEach, beforeEach, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
// @ts-expect-error Módulo compartilhado em JavaScript, sem declaração de tipos.
import { DemoTransport, DEMO_ACTORS } from '../../../../shared/workspaces/demo.mjs';
// @ts-expect-error Módulo compartilhado em JavaScript, sem declaração de tipos.
import { emptyState } from '../../../../previews/controle-financeiro/finance-domain.mjs';
import { RepositoryProvider, WorkspaceContext } from '../../../app/repository-context';
import { openAccountWorkspace, type AccountWorkspace } from '../../../access/workspace';
import { encodeFullBackup } from '../../../data/backup/full-backup';
import { BackupPanel } from './BackupPanel';

let workspace: AccountWorkspace;
beforeEach(async () => {
  localStorage.clear();
  const actor = DEMO_ACTORS[0];
  workspace = await openAccountWorkspace(
    { uid: actor.uid, email: actor.email },
    new DemoTransport(actor, { name: 'test-' + crypto.randomUUID() }),
  );
});
afterEach(() => {
  cleanup();
  workspace.close();
});
const show = (w: AccountWorkspace) =>
  render(
    <WorkspaceContext.Provider value={w}>
      <RepositoryProvider value={w.repository} scope="t">
        <BackupPanel />
      </RepositoryProvider>
    </WorkspaceContext.Provider>,
  );
// O File do jsdom não tem text().
const upload = (text: string) =>
  fireEvent.change(screen.getByLabelText('Arquivo de backup'), {
    target: { files: [Object.assign(new File([text], 'backup.json'), { text: async () => text })] },
  });

it('restaura compras e Financeiro de um backup completo', async () => {
  const now = new Date().toISOString();
  const list = {
    id: crypto.randomUUID(),
    storeName: 'Feira',
    date: '2026-12-06',
    description: '',
    budgetCents: null,
    status: 'active' as const,
    completedAt: null,
    purchaseDate: null,
    marketName: null,
    createdAt: now,
    updatedAt: now,
  };
  const finance = { ...emptyState(), revision: 0 };
  const text = await encodeFullBackup(
    { shopping: { lists: [list], categories: [], items: [] }, finance },
    { kind: 'personal', name: 'Pessoal' },
  );
  show(workspace);
  upload(text);
  fireEvent.click(await screen.findByRole('button', { name: 'Substituir e restaurar' }));
  await screen.findByText('Backup restaurado.');
  expect((await workspace.repository.getLists()).map((l) => l.id)).toEqual([list.id]);
  expect(await workspace.financeState()).toMatchObject({ entries: [] });
});

it('só o titular restaura em espaço compartilhado', async () => {
  const member = {
    ...workspace,
    spaceId: 's',
    spaces: () => [
      { id: 's', name: 'Casa', kind: 'shared', status: 'active', writable: true, role: 'member' },
    ],
  } as unknown as AccountWorkspace;
  show(member);
  upload('{}');
  await waitFor(() =>
    expect(screen.getByRole('alert').textContent).toContain('Só o titular do espaço'),
  );
});
