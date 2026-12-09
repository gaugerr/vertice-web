import { CircleAlert, ShoppingBasket } from 'lucide-react';
import { BackLink } from './BackLink';
import { errorMessage } from '../lib/errors';
import { Button } from './Button';
import { Splash } from './Splash';

export function ErrorMessage({ message }: { message: string }) {
  return message ? (
    <p role="alert" className="error-message">
      <CircleAlert size={17} aria-hidden="true" />
      {message}
    </p>
  ) : null;
}
export function Loading() {
  return <Splash message="Abrindo seus dados…" compact />;
}
export function QueryError({ error }: { error: unknown }) {
  return (
    <div className="state-panel">
      <CircleAlert size={32} aria-hidden="true" />
      <h2>Não foi possível abrir os dados</h2>
      <p>{errorMessage(error)}</p>
      <p>Use o navegador atualizado e permita o armazenamento, fora do modo privado.</p>
      <Button onClick={() => window.location.reload()}>Tentar novamente</Button>
    </div>
  );
}
export function Missing({ label = 'Esta lista não está mais disponível.' }: { label?: string }) {
  return (
    <div className="state-panel">
      <ShoppingBasket size={36} aria-hidden="true" />
      <h2>{label}</h2>
      <BackLink to="/">Voltar às listas</BackLink>
    </div>
  );
}
