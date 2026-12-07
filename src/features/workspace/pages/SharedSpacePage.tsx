import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useWorkspace } from '../../../app/repository-context';
import { accessController } from '../../../access/controller';
import type { AccountWorkspace, MemberDetails, SpaceInfo } from '../../../access/workspace';
import { Button } from '../../../shared/ui/Button';
import { errorMessage } from '../../../shared/lib/errors';

type Space = SpaceInfo & { role?: 'owner' | 'member' };
interface Invite {
  name: string;
  owner: string;
}
const COPY_AREAS = [
  ['both', 'Compras e financeiro'],
  ['shopping', 'Só as compras'],
  ['finance', 'Só o financeiro'],
] as const;
const inviteLink = (token: string) => `${location.origin}/espaco?convite=${token}`;

export default function SharedSpacePage() {
  const workspace = useWorkspace();
  if (!workspace)
    return (
      <section className="workspace-page">
        <h1>Espaço compartilhado</h1>
        <p>Entre com sua conta para usar espaços compartilhados.</p>
      </section>
    );
  return <SharedSpace workspace={workspace} />;
}

function SharedSpace({ workspace }: { workspace: AccountWorkspace }) {
  const [params] = useSearchParams();
  const token = params.get('convite');
  const [spaces, setSpaces] = useState<Space[]>(workspace.spaces() as Space[]);
  const [details, setDetails] = useState<MemberDetails | null>(null);
  const [link, setLink] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [invite, setInvite] = useState<Invite | null>(null);
  const [inviteError, setInviteError] = useState('');
  // Mesmos ids ao repetir a confirmação: o servidor reaproveita o espaço e a cópia.
  const createId = useRef(crypto.randomUUID());
  const operationId = useRef(crypto.randomUUID());

  const personal = spaces.find((s) => s.kind === 'personal');
  const shared = spaces.find((s) => s.kind === 'shared' && s.status === 'active');
  const archives = spaces.filter((s) => s.kind === 'shared' && s.status === 'closed');
  const isOwner = shared?.role === 'owner';

  const load = useCallback(async () => {
    let list = workspace.spaces() as Space[];
    try {
      list = (await workspace.refreshSpaces()) as Space[];
    } catch {
      /* Offline: usa a última lista guardada. */
    }
    setSpaces(list);
    const active = list.find((s) => s.kind === 'shared' && s.status === 'active');
    setDetails(active ? await workspace.members(active.id) : null);
  }, [workspace]);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (!token) return;
    workspace
      .request<Invite>('inspect_invite', { token })
      .then(setInvite)
      .catch((error: unknown) => setInviteError(errorMessage(error)));
  }, [workspace, token]);

  async function run(action: () => Promise<void>, done?: string) {
    setBusy(true);
    setMessage('');
    try {
      await action();
      if (done) setMessage(done);
    } catch (error) {
      setMessage(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }
  const reloadAfter = async (action: () => Promise<unknown>) => {
    await action();
    await workspace.select(personal?.id ?? '');
  };

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get('name')).trim();
    const email = String(form.get('email')).trim();
    const area = String(form.get('copyArea'));
    void run(async () => {
      // Valida antes de criar: senão o espaço existe mesmo com convite inválido.
      if (!name) throw new Error('Informe um nome para o espaço.');
      if (email.toLowerCase() === workspace.actorEmail.toLowerCase())
        throw new Error('Use o e-mail Google de outra pessoa para o convite.');
      const created = await workspace.request<{ id: string }>('create', {
        name,
        workspace_id: createId.current,
      });
      // Se a cópia falhar, confirmar de novo reaproveita o mesmo espaço e a mesma cópia.
      if (area !== 'none') await workspace.copyPersonal(created.id, area, operationId.current);
      const result = await workspace.request<{ token: string }>('invite', {
        workspace_id: created.id,
        email,
      });
      setLink(inviteLink(result.token));
      await load();
      setMessage(
        area === 'none'
          ? 'Espaço criado vazio. Compartilhe o convite com a outra pessoa.'
          : 'Espaço criado com seus dados. Compartilhe o convite com a outra pessoa.',
      );
    });
  }
  function sendInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get('email')).trim();
    void run(async () => {
      const result = await workspace.request<{ token: string }>('invite', {
        workspace_id: shared!.id,
        email,
      });
      setLink(inviteLink(result.token));
      await load();
      setMessage('Convite válido por sete dias. O link só pode ser aceito pela conta convidada.');
    });
  }
  function copyData(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const area = String(new FormData(event.currentTarget).get('copyArea'));
    void run(async () => {
      await workspace.copyPersonal(shared!.id, area, operationId.current);
      operationId.current = crypto.randomUUID();
    }, 'Dados copiados para o espaço compartilhado.');
  }
  function accept() {
    void run(async () => {
      const result = await workspace.request<{ workspace_id: string }>('accept', { token });
      // O endereço sem o convite evita aceitar de novo depois de recarregar.
      history.replaceState(null, '', '/');
      await workspace.select(result.workspace_id);
    });
  }
  async function share() {
    if (navigator.share)
      await navigator.share({
        title: 'Vértice · Espaço compartilhado',
        text: 'Convite para compartilhar compras e financeiro',
        url: link,
      });
    else {
      await navigator.clipboard.writeText(link);
      setMessage('Link copiado para compartilhar.');
    }
  }
  const sure = (text: string) => window.confirm(text);

  return (
    <section className="workspace-page" aria-labelledby="space-title">
      <h1 id="space-title">Espaço compartilhado</h1>
      <p>Seu login pessoal continua separado do espaço compartilhado.</p>
      {message && <p role="status">{message}</p>}

      {token && (
        <div className="workspace-card">
          {invite ? (
            <>
              <h2>Entrar em {invite.name}</h2>
              <p>
                {invite.owner} convidou você para compartilhar listas e todo o financeiro de{' '}
                <strong>{invite.name}</strong>. Você está usando {workspace.actorEmail}.
              </p>
              <Button disabled={busy} onClick={accept}>
                Entrar no espaço
              </Button>
            </>
          ) : inviteError ? (
            <>
              <h2>Convite para espaço compartilhado</h2>
              <p role="alert">{inviteError}</p>
              <p>Conta atual: {workspace.actorEmail}</p>
              <Button variant="secondary" onClick={() => void accessController.logout()}>
                Trocar conta Google
              </Button>
            </>
          ) : (
            <p>Verificando o convite…</p>
          )}
        </div>
      )}

      {!shared ? (
        personal?.writable ? (
          <form className="workspace-card" onSubmit={create}>
            <h2>Criar espaço compartilhado</h2>
            <label>
              Nome do espaço
              <input name="name" defaultValue="Espaço compartilhado" required maxLength={60} />
            </label>
            <label>
              E-mail Google do convidado
              <input name="email" type="email" required />
            </label>
            <label>
              Seus dados pessoais
              <select name="copyArea" defaultValue="none">
                <option value="none">Não levar agora</option>
                {COPY_AREAS.map(([value, label]) => (
                  <option key={value} value={value}>
                    {`Levar: ${label.toLowerCase()}`}
                  </option>
                ))}
              </select>
            </label>
            <p className="field-help">
              A cópia é independente: mudanças depois dela não se propagam, nos dois sentidos. Só é
              possível copiar para um espaço vazio.
            </p>
            <Button type="submit" disabled={busy}>
              Criar espaço e convite
            </Button>
          </form>
        ) : (
          <p>
            Use o link recebido da outra pessoa para entrar no espaço compartilhado. Para ter seu
            espaço pessoal, entre com a conta Google vinculada à sua compra.
          </p>
        )
      ) : (
        <div className="workspace-card">
          <h2>{shared.name}</h2>
          <p>Compras e todo o financeiro deste espaço são visíveis para os dois.</p>
          {!details ? (
            <p>Atualizando participantes…</p>
          ) : (
            <ul className="workspace-members">
              {details.members.map((member) => (
                <li key={member.user_id}>
                  <span>
                    <strong>{member.display_name ?? member.name}</strong>
                    <small>
                      {member.role === 'owner' ? 'Titular' : 'Participante'} · {member.email}
                    </small>
                  </span>
                  {isOwner && member.role !== 'owner' && (
                    <Button
                      variant="secondary"
                      disabled={busy}
                      onClick={() =>
                        sure(
                          'Remover esta pessoa? Os registros ficam no espaço. Um aparelho offline pode manter a autorização por até 24 horas; cópias exportadas não podem ser recolhidas.',
                        ) &&
                        void run(async () => {
                          await workspace.request('remove', {
                            workspace_id: shared.id,
                            user_id: member.user_id,
                          });
                          await load();
                        })
                      }
                    >
                      Remover
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {isOwner && details && (
            <>
              {details.members.length < 2 && (
                <form onSubmit={sendInvite}>
                  <label>
                    E-mail Google do convidado
                    <input
                      name="email"
                      type="email"
                      required
                      defaultValue={details.pending[0]?.email ?? ''}
                    />
                  </label>
                  <Button type="submit" variant="secondary" disabled={busy}>
                    {details.pending.length ? 'Gerar novo convite' : 'Gerar convite'}
                  </Button>
                  {details.pending.length > 0 && (
                    <Button
                      variant="secondary"
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          await workspace.request('revoke_invite', { workspace_id: shared.id });
                          setLink('');
                          await load();
                        }, 'Convite cancelado.')
                      }
                    >
                      Cancelar convite
                    </Button>
                  )}
                </form>
              )}
              {link && (
                <div>
                  <label>
                    Link do convite
                    <input readOnly value={link} />
                  </label>
                  <Button onClick={() => void run(share)}>Compartilhar convite</Button>
                  <Button
                    variant="secondary"
                    onClick={() =>
                      void run(() => navigator.clipboard.writeText(link), 'Link copiado.')
                    }
                  >
                    Copiar link
                  </Button>
                </div>
              )}
              <form onSubmit={copyData}>
                <label>
                  Copiar meus dados para o espaço
                  <select name="copyArea" defaultValue="both">
                    {COPY_AREAS.map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <p className="field-help">Só é possível copiar para um espaço vazio.</p>
                <Button type="submit" variant="secondary" disabled={busy}>
                  Copiar dados
                </Button>
              </form>
              <Button
                variant="danger"
                disabled={busy}
                onClick={() =>
                  sure(
                    'Encerrar o espaço compartilhado? O convidado perderá o acesso, e o titular manterá consulta e exportação dos registros. Um aparelho offline pode manter a autorização por até 24 horas.',
                  ) &&
                  void run(() =>
                    reloadAfter(() => workspace.request('close', { workspace_id: shared.id })),
                  )
                }
              >
                Encerrar espaço compartilhado
              </Button>
            </>
          )}
          {!isOwner && (
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() =>
                sure(
                  'Sair do espaço? Os registros continuam com o titular. Não será criada uma cópia pessoal.',
                ) &&
                void run(() =>
                  reloadAfter(() => workspace.request('leave', { workspace_id: shared.id })),
                )
              }
            >
              Sair do espaço
            </Button>
          )}
        </div>
      )}

      {archives.length > 0 && (
        <details>
          <summary>Espaços encerrados</summary>
          {archives.map((space) => (
            <Button
              key={space.id}
              variant="secondary"
              onClick={() => void run(() => workspace.select(space.id))}
            >
              {space.name} · consultar e exportar
            </Button>
          ))}
        </details>
      )}
    </section>
  );
}
