import { useEffect, useState } from 'react';
import { Brand } from '../shared/ui/Brand';
import { Button } from '../shared/ui/Button';
import { Splash } from '../shared/ui/Splash';
import { signIn } from './client';
import { AUTO_ACCEPT_KEY, previewInvite, type InvitePreview } from './invite-preview';
// Primeira tela de quem abre um convite sem estar logado: o convite e o e-mail a usar, em vez do login genérico.
export function InviteLanding({ token }: { token: string }) {
  const [invite, setInvite] = useState<InvitePreview | null>(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    previewInvite(token, abort.signal)
      .then(setInvite)
      .catch((e: unknown) => {
        if (!abort.signal.aborted)
          setError(
            e instanceof Error && e.message ? e.message : 'Não foi possível abrir o convite.',
          );
      });
    return () => abort.abort();
  }, [token]);
  async function enter() {
    if (!invite) return;
    setPending(true);
    setError('');
    try {
      sessionStorage.setItem(AUTO_ACCEPT_KEY, token);
      // Indo ao Google: o botão segue ocupado até a página trocar.
      if (await signIn({ loginHint: invite.email })) return;
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'Tente novamente.');
    }
    sessionStorage.removeItem(AUTO_ACCEPT_KEY);
    setPending(false);
  }
  if (!invite && !error) return <Splash message="Conferindo o convite…" />;
  return (
    <section className="access-card" aria-labelledby="invite-title">
      <div className="access-brand">
        <Brand />
      </div>
      {invite ? (
        <>
          <h1 id="invite-title">Convite para {invite.name}</h1>
          <p>
            {invite.owner} convidou você para compartilhar listas e todo o financeiro de{' '}
            <strong>{invite.name}</strong>.
          </p>
          <p>
            Entre com o Google usando <strong className="account-email">{invite.email}</strong>.
          </p>
        </>
      ) : (
        <h1 id="invite-title">Convite para espaço compartilhado</h1>
      )}
      {error && <p role="alert">{error}</p>}
      {invite && (
        <div className="access-actions">
          <Button pending={pending} onClick={() => void enter()}>
            {pending ? 'Abrindo o Google…' : 'Entrar com o Google'}
          </Button>
        </div>
      )}
    </section>
  );
}
