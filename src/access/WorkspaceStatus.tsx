import { useEffect, useState } from 'react';
import { Check, RefreshCw, TriangleAlert, WifiOff } from 'lucide-react';
import { useWorkspace } from '../app/repository-context';
import { hasUnsavedChanges } from '../shared/lib/drafts';
import { hasPendingWrites } from '../data/database/writes';
import { Button } from '../shared/ui/Button';
import { errorMessage } from '../shared/lib/errors';
import type { SpaceInfo, SyncInfo } from './workspace';

const icons = { synced: Check, syncing: RefreshCw, offline: WifiOff, attention: TriangleAlert };
const kindOf = (label: string) =>
  label === 'Sincronizado'
    ? 'synced'
    : label.startsWith('Atualizando')
      ? 'syncing'
      : label === 'Sem conexão'
        ? 'offline'
        : 'attention';

// O que cada estado de acesso significa para quem usa; os dados continuam no aparelho.
const hints: Record<string, string> = {
  'Reconecte para validar':
    'Seu acesso a este espaço precisa ser validado com internet (no espaço compartilhado, a cada 24 horas). Seus dados continuam guardados neste aparelho.',
  'Entre novamente': 'Sua sessão expirou. Entre de novo para voltar a sincronizar.',
};

// Seletor de espaço (pessoal/compartilhado) e estado da sincronização, no cabeçalho do app.
// `selectOnly`: só o seletor de espaço (usado na gaveta do celular; o estado fica no cabeçalho).
export function WorkspaceStatus({ selectOnly = false }: { selectOnly?: boolean }) {
  const workspace = useWorkspace();
  const [spaces, setSpaces] = useState<SpaceInfo[]>(() => workspace?.spaces() ?? []);
  const [sync, setSync] = useState<SyncInfo | null>(null);
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    if (!workspace) return;
    let live = true;
    const update = () =>
      workspace
        .sync()
        .then((info) => live && setSync(info))
        .catch(() => {});
    const refresh = () => {
      workspace
        .refreshSpaces()
        .then((list) => live && setSpaces(list))
        .catch(() => {});
      void update();
    };
    refresh();
    const off = workspace.onChange(() => void update());
    const timer = setInterval(refresh, 30_000);
    window.addEventListener('online', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      live = false;
      off();
      clearInterval(timer);
      window.removeEventListener('online', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [workspace]);
  if (!workspace) return null;

  const options = spaces.filter((s) => s.status === 'active' || s.id === workspace.spaceId);
  const personal =
    workspace.spaceId !== spaces.find((s) => s.kind === 'personal')?.id
      ? spaces.find((s) => s.kind === 'personal')
      : undefined;
  const kind = sync ? kindOf(sync.label) : 'syncing';
  const Icon = icons[kind];

  async function choose(id: string) {
    if (
      hasUnsavedChanges() ||
      hasPendingWrites() ||
      document.querySelector('.finance-root dialog[open]')
    )
      return setMessage('Salve ou feche o formulário antes de trocar de espaço.');
    setMessage('');
    try {
      await workspace!.select(id);
    } catch (error) {
      setMessage(errorMessage(error));
    }
  }
  async function download() {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(await workspace!.recoveryCopy(), null, 2)], {
        type: 'application/json',
      }),
    );
    const link = Object.assign(document.createElement('a'), {
      href: url,
      download: 'vertice-alteracoes-pendentes.json',
    });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function adoptServer() {
    if (
      !confirm(
        'Usar os dados atuais do servidor? Sua versão pendente será preservada em uma cópia de recuperação neste aparelho.',
      )
    )
      return;
    try {
      await workspace!.adoptServerVersion();
      setSync(await workspace!.sync());
    } catch (error) {
      setMessage(errorMessage(error));
    }
  }

  return (
    <div className="workspace-status">
      {options.length > 1 && (
        <select
          aria-label="Espaço"
          value={workspace.spaceId}
          onChange={(event) => void choose(event.target.value)}
        >
          {options.map((space) => (
            <option key={space.id} value={space.id}>
              {space.name}
              {space.status === 'closed' ? ' · encerrado' : ''}
            </option>
          ))}
        </select>
      )}
      {!selectOnly && (
        <button
          type="button"
          className="workspace-sync"
          data-state={kind}
          aria-expanded={open}
          aria-label={`Sincronização: ${sync?.label ?? 'verificando'}`}
          title={sync?.label}
          onClick={() => setOpen(!open)}
        >
          <Icon size={18} aria-hidden="true" />
        </button>
      )}
      {(open || message) && (
        <div className="workspace-panel" role="status">
          {open && (
            <>
              <strong>{sync?.label ?? 'Verificando…'}</strong>
              <small>
                {sync?.lastSynced
                  ? `Última sincronização completa: ${new Date(sync.lastSynced).toLocaleString('pt-BR')}`
                  : 'Aguardando a primeira sincronização completa'}
              </small>
              {sync && hints[sync.label] && <p>{hints[sync.label]}</p>}
              {sync?.label === 'Reconecte para validar' && personal && (
                <Button variant="secondary" onClick={() => void choose(personal.id)}>
                  Ir para o espaço pessoal
                </Button>
              )}
              {sync?.needsReview && (
                <>
                  <p>
                    Outra pessoa alterou os mesmos registros, ou sua participação mudou. Baixe uma
                    cópia antes de usar a versão atual do servidor.
                  </p>
                  <Button variant="secondary" onClick={() => void download()}>
                    Baixar minhas alterações
                  </Button>
                  <Button variant="secondary" onClick={() => void adoptServer()}>
                    Usar versão atual
                  </Button>
                </>
              )}
            </>
          )}
          {message && <p role="alert">{message}</p>}
        </div>
      )}
    </div>
  );
}
