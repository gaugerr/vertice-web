import { Brand } from './Brand';
// Espera sem layout para mostrar (entrada, espaço, convite): logo, linha de progresso e o passo atual.
export function Splash({ message, compact = false }: { message: string; compact?: boolean }) {
  return (
    <div className={compact ? 'splash splash-compact' : 'splash'} role="status">
      <Brand />
      <div className="splash-bar" aria-hidden="true" />
      <p>{message}</p>
    </div>
  );
}
