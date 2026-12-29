import { Button } from '../shared/ui/Button';
import { Dialog } from '../shared/ui/Dialog';
import { accessController } from './controller';
import { useAccess } from './use-access';

// Aparece quando o "Sair" encontra dados que só existem neste aparelho.
export function LogoutPrompt() {
  const { logoutPrompt: prompt, account, busy } = useAccess();
  if (!prompt || prompt.uid !== account?.uid) return null;
  const cancel = () => accessController.cancelLogout();
  return (
    <Dialog title="Sair da conta" onClose={cancel} busy={busy}>
      <p>
        {prompt.kind === 'unsent'
          ? 'Há alterações que ainda não foram enviadas e só existem neste aparelho. Para enviá-las, cancele, conecte à internet e revise o que estiver pendente.'
          : 'Tudo foi enviado, mas há uma cópia de segurança do Financeiro ou de uma revisão que só existe neste aparelho.'}
      </p>
      <div className="access-actions">
        <Button variant="secondary" disabled={busy} onClick={cancel}>
          Cancelar
        </Button>
        {prompt.kind === 'copies' && (
          <Button
            variant="danger"
            disabled={busy}
            onClick={() => accessController.logout('discard-copies')}
          >
            Sair e apagar a cópia
          </Button>
        )}
        <Button disabled={busy} onClick={() => accessController.logout('keep')}>
          Sair mantendo os dados
        </Button>
      </div>
    </Dialog>
  );
}
