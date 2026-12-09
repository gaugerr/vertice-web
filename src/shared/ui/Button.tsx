import { useState, type ButtonHTMLAttributes, type MouseEvent } from 'react';
type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> & {
  variant?: 'primary' | 'secondary' | 'danger' | 'icon';
  // Espera em andamento: desabilita e mostra o indicador neste botão (envios de formulário).
  pending?: boolean;
  // Se devolver uma Promise, o botão mostra o indicador até ela terminar.
  onClick?: (event: MouseEvent<HTMLButtonElement>) => unknown;
};
export function Button({
  variant = 'primary',
  className = '',
  type = 'button',
  pending = false,
  disabled,
  onClick,
  ...props
}: Props) {
  const [waiting, setWaiting] = useState(false);
  const busy = pending || waiting;
  async function click(event: MouseEvent<HTMLButtonElement>) {
    const result = onClick?.(event);
    if (!(result instanceof Promise)) return;
    setWaiting(true);
    try {
      await result;
    } catch {
      /* o erro é tratado por quem chamou; aqui só termina a espera */
    } finally {
      setWaiting(false);
    }
  }
  return (
    <button
      type={type}
      className={`button button-${variant} ${busy ? 'button-pending' : ''} ${className}`}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      onClick={onClick && ((event) => void click(event))}
      {...props}
    />
  );
}
