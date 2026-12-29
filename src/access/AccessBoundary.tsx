import {
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useRef,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { VerticeDatabase } from '../data/database/database';
import { RepositoryProvider, WorkspaceContext } from '../app/repository-context';
import { encodeFullBackup } from '../data/backup/full-backup';
import { guardedRepository, guardRepository, accountDatabaseName } from './account-repository';
import { openAccountWorkspace, type AccountWorkspace } from './workspace';
import { accessConfig, workspaceConfig } from './config';
import { useAccess } from './use-access';
import { accessController } from './controller';
import type { Account } from './lease';
import { AccessScreen } from './AccessScreen';
import { LogoutPrompt } from './LogoutPrompt';
import { waitForWrites } from '../data/database/writes';
import { downloadBackup, encodeBackup } from '../data/backup/backup';
import { DexieShoppingRepository } from '../data/repositories/dexie-shopping-repository';
import { inspectLegacy, migrateLegacy } from './legacy-migration';
import { Button } from '../shared/ui/Button';
import { Splash } from '../shared/ui/Splash';
import { InviteLanding } from './InviteLanding';
import { INVITE_TOKEN, autoAcceptPending } from './invite-preview';
export function AccessBoundary({ children }: { children: ReactNode }) {
  return (
    <>
      <AccountGate>{children}</AccountGate>
      <LogoutPrompt />
    </>
  );
}
function AccountGate({ children }: { children: ReactNode }) {
  const state = useAccess();
  const [kept, setMounted] = useState<Account | null>(null);
  // Saída explícita desmonta a conta: os dados não ficam na tela nem em consultas abertas.
  const mounted = state.loggedOut ? null : kept;
  useEffect(() => {
    if (state.loggedOut) setMounted(null);
    else if (!kept && state.phase === 'active' && state.account) setMounted(state.account);
  }, [kept, state]);
  // Convidado: sem licença própria, mas com Google válido, só entra em espaço compartilhado por convite.
  if (!mounted && workspaceConfig.enabled && state.phase === 'denied' && state.account)
    return (
      <WorkspaceTree
        key={`guest-${state.account.uid}`}
        guest
        account={state.account}
        allowed
        onDiscard={() => undefined}
      >
        {children}
      </WorkspaceTree>
    );
  const invite = new URLSearchParams(window.location.search).get('convite') ?? '';
  if (
    !mounted &&
    workspaceConfig.enabled &&
    state.phase === 'signedout' &&
    INVITE_TOKEN.test(invite)
  )
    return <InviteLanding token={invite} />;
  if (!mounted)
    return (
      <AccessScreen
        onExport={
          state.account && accessController.canExport(state.account.uid)
            ? () => exportAccount(state.account!)
            : undefined
        }
      />
    );
  const allowed = state.account?.uid === mounted.uid && state.phase === 'active';
  return (
    <AccountTree
      key={mounted.uid}
      account={mounted}
      allowed={allowed}
      onDiscard={() => {
        void waitForWrites().then(() => setMounted(null));
      }}
    >
      {children}
    </AccountTree>
  );
}
interface TreeProps {
  account: Account;
  guest?: boolean;
  allowed: boolean;
  children: ReactNode;
  onDiscard: () => void;
}
function AccountTree(props: TreeProps) {
  return workspaceConfig.enabled ? <WorkspaceTree {...props} /> : <LocalTree {...props} />;
}
// Conta com espaços sincronizados: abre o espaço (cache local + fila offline) e só então
// libera as telas. Sem cache, o primeiro acesso exige internet.
function WorkspaceTree({ account, guest, allowed, children, onDiscard }: TreeProps) {
  const project = new URL(accessConfig.url).hostname.split('.')[0];
  const scope = `${project}:${account.uid}`;
  const [workspace, setWorkspace] = useState<AccountWorkspace | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    let opened: AccountWorkspace | null = null;
    setError('');
    // Convidado cai na tela do convite: baixa o código dela enquanto o espaço abre.
    if (guest) void loadSharedSpace();
    openAccountWorkspace(account, undefined, { guest })
      .then((value) => {
        if (!live) return value.close();
        opened = value;
        setWorkspace(value);
      })
      .catch((e: unknown) => {
        if (live)
          setError(
            e instanceof Error && e.message
              ? e.message
              : 'Não foi possível abrir seu espaço. O primeiro acesso exige internet.',
          );
      });
    return () => {
      live = false;
      setWorkspace(null);
      void waitForWrites().then(() => opened?.close());
    };
  }, [account, guest, attempt]);
  const repository = useMemo(
    () =>
      workspace &&
      !workspace.inviteOnly &&
      guardRepository(
        workspace.repository,
        // Convidado não tem licença própria: quem limita é o servidor (licença do titular).
        () => guest || accessController.canUse(account.uid),
        () => guest || accessController.canUse(account.uid),
      ),
    [workspace, account.uid, guest],
  );
  async function exportCommitted() {
    if (!repository || !accessController.canExport(account.uid))
      throw new Error('Entre novamente com a mesma conta para exportar.');
    await waitForWrites();
    const snapshot = await repository.exportSnapshot();
    const finance = await workspace?.financeState();
    if (!accessController.canExport(account.uid))
      throw new Error('A conta mudou. Entre novamente para exportar.');
    const space = workspace?.spaces().find((s) => s.id === workspace.spaceId);
    downloadBackup(
      finance === undefined
        ? encodeBackup(snapshot)
        : await encodeFullBackup(
            { shopping: snapshot, finance },
            { kind: space?.kind ?? 'personal', name: space?.name ?? '' },
          ),
    );
  }
  return (
    <>
      <div inert={!allowed} aria-hidden={!allowed || undefined}>
        {workspace?.inviteOnly ? (
          <WorkspaceContext.Provider value={workspace}>
            <InviteOnlyShell />
          </WorkspaceContext.Provider>
        ) : repository ? (
          <WorkspaceContext.Provider value={workspace}>
            <RepositoryProvider value={repository} scope={scope}>
              {children}
            </RepositoryProvider>
          </WorkspaceContext.Provider>
        ) : error ? (
          <section className="access-card">
            <p role="alert">{error}</p>
            <Button onClick={() => setAttempt((n) => n + 1)}>Tentar novamente</Button>
          </section>
        ) : (
          <Splash message="Abrindo seu espaço…" />
        )}
      </div>
      {!allowed && (
        <BlockingOverlay>
          <AccessScreen
            frozen
            onDiscard={onDiscard}
            onExport={
              repository && accessController.canExport(account.uid) ? exportCommitted : undefined
            }
          />
        </BlockingOverlay>
      )}
    </>
  );
}
const loadSharedSpace = () => import('../features/workspace/pages/SharedSpacePage');
const SharedSpacePage = lazy(loadSharedSpace);
// Convidado sem espaço: só a tela do convite, sem listas nem Financeiro.
function InviteOnlyShell() {
  // Entrando direto depois do login: sem botão de sair nem tela de convite até o app recarregar no espaço.
  const [entering, setEntering] = useState(autoAcceptPending);
  return (
    <main id="main" className="main-content">
      <Suspense fallback={<Splash message="Conferindo o convite…" />}>
        <SharedSpacePage onEnteringEnd={() => setEntering(false)} />
      </Suspense>
      {!entering && (
        <Button variant="secondary" onClick={() => void accessController.logout()}>
          Sair da conta
        </Button>
      )}
    </main>
  );
}
function LocalTree({ account, allowed, children, onDiscard }: TreeProps) {
  const project = new URL(accessConfig.url).hostname.split('.')[0];
  const scope = `${project}:${account.uid}`;
  const db = useMemo(
    () => new VerticeDatabase(accountDatabaseName(project, account.uid)),
    [project, account.uid],
  );
  const repository = useMemo(
    () =>
      guardedRepository(
        db,
        () => accessController.canUse(account.uid),
        () => accessController.canUse(account.uid),
      ),
    [db, account.uid],
  );
  const [migration, setMigration] = useState<Awaited<ReturnType<typeof inspectLegacy>> | undefined>(
    undefined,
  );
  const [migrationError, setMigrationError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    void inspectLegacy(scope, db)
      .then((value) => {
        if (live) setMigration(value);
      })
      .catch(() => {
        if (live)
          setMigrationError('Não foi possível verificar os dados antigos. Tente novamente.');
      });
    return () => {
      live = false;
      void waitForWrites().then(() => db.close());
    };
  }, [db, scope]);
  async function transfer() {
    setBusy(true);
    setMigrationError('');
    try {
      await migrateLegacy(scope, db, () => accessController.canUse(account.uid));
      setMigration(null);
    } catch (error) {
      setMigrationError(error instanceof Error ? error.message : 'A transferência falhou.');
    } finally {
      setBusy(false);
    }
  }
  async function exportCommitted() {
    if (!accessController.canExport(account.uid))
      throw new Error('Entre novamente com a mesma conta para exportar.');
    await waitForWrites();
    if (!accessController.canExport(account.uid))
      throw new Error('A conta mudou. Entre novamente para exportar.');
    const snapshot = await new DexieShoppingRepository(db).exportSnapshot();
    if (!accessController.canExport(account.uid))
      throw new Error('A conta mudou. Entre novamente para exportar.');
    downloadBackup(encodeBackup(snapshot));
  }
  return (
    <RepositoryProvider value={repository} scope={scope}>
      <div inert={!allowed} aria-hidden={!allowed || undefined}>
        {migration === undefined ? (
          migrationError ? (
            <section className="access-card">
              <p role="alert">{migrationError}</p>
              <Button onClick={() => window.location.reload()}>Tentar novamente</Button>
            </section>
          ) : (
            <Splash message="Verificando suas listas…" />
          )
        ) : migration ? (
          <section className="access-card">
            <h1>Trazer suas listas para esta conta?</h1>
            <p>{migration.count} listas encontradas neste navegador.</p>
            <p>
              Conta de destino: <strong>{account.email}</strong>
            </p>
            <p>Os dados originais serão preservados.</p>
            {!migration.canImport && (
              <p>
                A conta já tem compras. A transferência automática não substitui esses dados. Use os
                backups para revisar suas cópias.
              </p>
            )}
            <div className="access-actions">
              <Button
                pending={busy}
                disabled={!migration.canImport}
                onClick={() => void transfer()}
              >
                {busy ? 'Transferindo…' : 'Confirmar transferência'}
              </Button>
              <Button
                variant="secondary"
                disabled={busy || migration.pending}
                onClick={() => setMigration(null)}
              >
                Agora não
              </Button>
            </div>
            {migrationError && <p role="alert">{migrationError}</p>}
          </section>
        ) : (
          children
        )}
      </div>
      {!allowed && (
        <BlockingOverlay>
          <AccessScreen
            frozen
            onDiscard={onDiscard}
            onExport={accessController.canExport(account.uid) ? exportCommitted : undefined}
          />
        </BlockingOverlay>
      )}
    </RepositoryProvider>
  );
}

function BlockingOverlay({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="access-overlay"
      aria-label="Vamos conferir seu acesso"
      onCancel={(e) => e.preventDefault()}
    >
      {children}
    </dialog>
  );
}

async function exportAccount(account: Account) {
  await waitForWrites();
  if (!accessController.canExport(account.uid))
    throw new Error('Entre novamente com a mesma conta para exportar.');
  const project = new URL(accessConfig.url).hostname.split('.')[0];
  const db = new VerticeDatabase(accountDatabaseName(project, account.uid));
  try {
    const snapshot = await new DexieShoppingRepository(db).exportSnapshot();
    if (!accessController.canExport(account.uid))
      throw new Error('A conta mudou. Entre novamente para exportar.');
    downloadBackup(encodeBackup(snapshot));
  } finally {
    db.close();
  }
}
