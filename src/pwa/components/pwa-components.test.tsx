import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const pwa = {
  state: {
    online: true,
    offlineReady: true,
    updateReady: false,
    installReady: false,
    failed: false,
  },
  applyUpdate: vi.fn(async () => {}),
  installApp: vi.fn(async () => {}),
};
vi.mock('../registration', () => ({
  subscribePwa: () => () => {},
  getPwaState: () => pwa.state,
  applyUpdate: () => pwa.applyUpdate(),
  installApp: () => pwa.installApp(),
}));

const { PwaStatus } = await import('./PwaStatus');
const { InstallButton } = await import('./InstallButton');

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  pwa.state = {
    online: true,
    offlineReady: true,
    updateReady: false,
    installReady: false,
    failed: false,
  };
});

describe('PwaStatus', () => {
  it('mostra offline e oferece atualização só quando há nova versão', () => {
    pwa.state = { ...pwa.state, online: false, updateReady: true };
    render(<PwaStatus />);
    expect(screen.getByRole('status').textContent).toMatch(/^Offline/);
    expect(screen.getByRole('button', { name: /Atualizar/ })).toBeTruthy();
  });

  it('não mostra botão de atualização sem nova versão', () => {
    render(<PwaStatus />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('exibe o erro quando a atualização falha', async () => {
    pwa.state = { ...pwa.state, updateReady: true };
    pwa.applyUpdate.mockRejectedValueOnce(new Error('falhou'));
    render(<PwaStatus />);
    fireEvent.click(screen.getByRole('button', { name: /Atualizar/ }));
    expect((await screen.findByRole('alert')).textContent).toContain('falhou');
  });
});

describe('InstallButton', () => {
  it('fica oculto sem prompt de instalação', () => {
    const { container } = render(<InstallButton />);
    expect(container.textContent).toBe('');
  });

  it('instala e orienta o usuário se o prompt falhar', async () => {
    pwa.state = { ...pwa.state, installReady: true };
    pwa.installApp.mockRejectedValueOnce(new Error('x'));
    render(<InstallButton />);
    fireEvent.click(screen.getByRole('button', { name: /Instalar/ }));
    await waitFor(() => expect(screen.getByText(/menu do navegador/)).toBeTruthy());
  });
});
