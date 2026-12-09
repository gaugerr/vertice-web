import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { InviteLanding } from './InviteLanding';

const mocks = vi.hoisted(() => ({ preview: vi.fn(), signIn: vi.fn() }));
vi.mock('./invite-preview', () => ({
  previewInvite: mocks.preview,
  AUTO_ACCEPT_KEY: 'vertice:invite:auto',
}));
vi.mock('./client', () => ({ signIn: mocks.signIn }));
beforeEach(() => vi.clearAllMocks());

it('mostra o convite e entra com o e-mail convidado', async () => {
  mocks.preview.mockResolvedValue({ name: 'Casa', owner: 'Ana', email: 'bia@exemplo.com' });
  mocks.signIn.mockResolvedValue(undefined);
  render(<InviteLanding token={'a'.repeat(64)} />);
  expect(await screen.findByRole('heading', { name: 'Convite para Casa' })).toBeTruthy();
  expect(screen.getByText('bia@exemplo.com')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Entrar com o Google' }));
  expect(mocks.signIn).toHaveBeenCalledWith({ loginHint: 'bia@exemplo.com' });
  expect(sessionStorage.getItem('vertice:invite:auto')).toBe('a'.repeat(64));
});

it('convite inválido mostra o motivo e não oferece login', async () => {
  mocks.preview.mockRejectedValue(new Error('Este convite expirou ou foi cancelado.'));
  render(<InviteLanding token={'a'.repeat(64)} />);
  expect((await screen.findByRole('alert')).textContent).toContain('expirou');
  expect(screen.queryByRole('button')).toBeNull();
});
