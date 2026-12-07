import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { WorkspaceContext } from '../app/repository-context';
import { WorkspaceStatus } from './WorkspaceStatus';
import type { AccountWorkspace, SpaceInfo, SyncInfo } from './workspace';

const space = (id: string, kind: SpaceInfo['kind'], status: SpaceInfo['status'] = 'active') =>
  ({ id, name: id, kind, status, writable: true }) satisfies SpaceInfo;

function fake(spaces: SpaceInfo[], sync: SyncInfo, spaceId = 'p') {
  const workspace = {
    spaceId,
    spaces: () => spaces,
    refreshSpaces: async () => spaces,
    select: vi.fn(async () => {}),
    sync: async () => sync,
    onChange: () => () => {},
    recoveryCopy: vi.fn(async () => ({})),
    adoptServerVersion: vi.fn(async () => {}),
  } as unknown as AccountWorkspace;
  render(
    <WorkspaceContext.Provider value={workspace}>
      <WorkspaceStatus />
    </WorkspaceContext.Provider>,
  );
  return workspace;
}
afterEach(cleanup);

describe('estado do espaço no cabeçalho', () => {
  it('não aparece fora do modo com espaços', () => {
    const { container } = render(<WorkspaceStatus />);
    expect(container.innerHTML).toBe('');
  });

  it('com um só espaço mostra apenas o estado da sincronização', async () => {
    fake([space('p', 'personal')], { label: 'Sincronizado', needsReview: false });
    await screen.findByRole('button', { name: 'Sincronização: Sincronizado' });
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('lease vencida no compartilhado: explica e oferece o espaço pessoal', async () => {
    const workspace = fake(
      [space('p', 'personal'), space('s', 'shared')],
      { label: 'Reconecte para validar', needsReview: false },
      's',
    );
    fireEvent.click(await screen.findByRole('button', { name: /Sincronização/ }));
    expect((await screen.findByText(/a cada 24 horas/)).textContent).toContain('guardados');
    fireEvent.click(screen.getByRole('button', { name: 'Ir para o espaço pessoal' }));
    await waitFor(() => expect(workspace.select).toHaveBeenCalledWith('p'));
  });

  it('troca de espaço pelo seletor', async () => {
    const workspace = fake([space('p', 'personal'), space('s', 'shared')], {
      label: 'Sincronizado',
      needsReview: false,
    });
    const select = await screen.findByRole('combobox', { name: 'Espaço' });
    fireEvent.change(select, { target: { value: 's' } });
    await waitFor(() => expect(workspace.select).toHaveBeenCalledWith('s'));
  });

  it('não troca de espaço com formulário do Financeiro aberto', async () => {
    const root = document.body.appendChild(document.createElement('div'));
    root.className = 'finance-root';
    root.innerHTML = '<dialog open></dialog>';
    const workspace = fake([space('p', 'personal'), space('s', 'shared')], {
      label: 'Sincronizado',
      needsReview: false,
    });
    fireEvent.change(await screen.findByRole('combobox', { name: 'Espaço' }), {
      target: { value: 's' },
    });
    expect((await screen.findByRole('alert')).textContent).toContain('Salve ou feche');
    expect(workspace.select).not.toHaveBeenCalled();
    root.remove();
  });

  it('oferece revisar alterações em conflito e só descarta depois de confirmar', async () => {
    const workspace = fake([space('p', 'personal')], {
      label: 'Precisa de atenção',
      needsReview: true,
    });
    fireEvent.click(await screen.findByRole('button', { name: /Sincronização/ }));
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
    fireEvent.click(await screen.findByRole('button', { name: 'Usar versão atual' }));
    expect(workspace.adoptServerVersion).not.toHaveBeenCalled();
    confirmSpy.mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Usar versão atual' }));
    await waitFor(() => expect(workspace.adoptServerVersion).toHaveBeenCalled());
  });
});
