import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it } from 'vitest';
import { Button } from './Button';

it('onClick que devolve Promise mostra a espera só enquanto roda', async () => {
  let finish = () => {};
  render(
    <Button onClick={() => new Promise<void>((resolve) => (finish = resolve))}>Salvar</Button>,
  );
  const button = screen.getByRole('button', { name: 'Salvar' });
  fireEvent.click(button);
  await waitFor(() => expect(button.getAttribute('aria-busy')).toBe('true'));
  expect((button as HTMLButtonElement).disabled).toBe(true);
  finish();
  await waitFor(() => expect(button.getAttribute('aria-busy')).toBeNull());
  expect((button as HTMLButtonElement).disabled).toBe(false);
});

it('onClick síncrono não muda o botão e pending desabilita e marca ocupado', () => {
  const calls: number[] = [];
  const { rerender } = render(<Button onClick={() => calls.push(1)}>Ok</Button>);
  fireEvent.click(screen.getByRole('button', { name: 'Ok' }));
  expect(calls).toHaveLength(1);
  expect(screen.getByRole('button').getAttribute('aria-busy')).toBeNull();
  rerender(<Button pending>Ok</Button>);
  expect((screen.getByRole('button') as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByRole('button').getAttribute('aria-busy')).toBe('true');
});
