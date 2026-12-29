import type { ShoppingRepository } from '../domain/models/repository';
import { getClient } from './client';
import { accessConfig, workspaceConfig } from './config';
import type { Account } from './lease';

// Espaço sincronizado da conta: repositório de compras com cache local e fila offline.
export interface SpaceInfo {
  id: string;
  name: string;
  kind: 'personal' | 'shared';
  status: 'active' | 'closed';
  writable: boolean;
  role?: 'owner' | 'member';
}
export interface SyncInfo {
  label: string;
  lastSynced?: string;
  // Alterações pendentes em conflito: o usuário precisa baixar a cópia ou usar o servidor.
  needsReview: boolean;
}
export interface Member {
  user_id: string;
  name: string;
  display_name?: string | null;
  email: string;
  role: 'owner' | 'member';
}
export interface MemberDetails {
  members: Member[];
  pending: { email: string }[];
}
export interface AccountWorkspace {
  // Convidado sem espaço ainda: só consegue inspecionar e aceitar um convite (sem repositório nem cliente).
  inviteOnly?: boolean;
  repository: ShoppingRepository;
  actorEmail: string;
  // Operação do servidor de espaços (criar, convidar, aceitar, remover...). Exige conexão.
  request<T = unknown>(action: string, params?: object): Promise<T>;
  // Participantes do espaço compartilhado; sem rede, devolve a última cópia guardada.
  members(spaceId: string): Promise<MemberDetails | null>;
  // Copia os dados pessoais para o espaço compartilhado (repetir com o mesmo operationId não duplica).
  copyPersonal(sharedId: string, area: string, operationId: string): Promise<void>;
  // Estado do Financeiro do espaço atual, para o backup completo.
  financeState(): Promise<unknown>;
  // Substitui o Financeiro (guarda antes a cópia de segurança do Financeiro); sincroniza pela fila.
  restoreFinance(state: unknown): Promise<void>;
  // Cliente do espaço (módulo JS compartilhado); o Financeiro lê e grava por ele.
  client: unknown;
  spaceId: string;
  spaces(): SpaceInfo[];
  refreshSpaces(): Promise<SpaceInfo[]>;
  // Grava o envio pendente, guarda a escolha e recarrega o app no espaço escolhido.
  select(id: string): Promise<void>;
  sync(): Promise<SyncInfo>;
  onChange(fn: () => void): () => void;
  recoveryCopy(): Promise<unknown>;
  adoptServerVersion(): Promise<void>;
  close(): void;
}
interface Environment {
  mode: 'account';
  project: string;
  configured: true;
  actor: { uid: string; email: string; name: string; licensed: true };
  transport: unknown;
  // Preenchidos por openWorkspace (shared/workspaces/open.mjs).
  spaces?: SpaceInfo[];
  refreshSpaces?: () => Promise<SpaceInfo[]>;
}
interface Opened {
  shopping(): ShoppingRepository;
  space: { id: string };
  flush(): Promise<void>;
  status(): Promise<string>;
  pull(): Promise<void>;
  finance(): Promise<unknown>;
  onChange(fn: () => void): () => void;
  recovery(): Promise<unknown>;
  discardConflicts(): Promise<void>;
  db: { workspaceMeta: { get(key: string): Promise<{ value?: string } | undefined> } };
  stopSync?: () => void;
  close(): void;
}
export const workspaceProject = () =>
  `app_${new URL(accessConfig.url || 'https://local.invalid').hostname.split('.')[0]}`;
export async function openAccountWorkspace(
  account: Account,
  // Só os testes injetam o transporte; em produção usa a sessão do acesso.
  transport?: unknown,
  // Convidado sem licença própria: só abre espaço compartilhado, nunca o pessoal.
  options: { guest?: boolean } = {},
): Promise<AccountWorkspace> {
  if (!workspaceConfig.enabled && !transport) throw new Error('Espaços não estão habilitados.');
  const [{ openWorkspace, selectionKey }, { HttpWorkspaceTransport }] = await Promise.all([
    // @ts-expect-error Módulo compartilhado em JavaScript, sem declaração de tipos.
    import('../../shared/workspaces/open.mjs'),
    // @ts-expect-error Módulo compartilhado em JavaScript, sem declaração de tipos.
    import('../../shared/workspaces/http.mjs'),
  ]);
  const environment: Environment = {
    mode: 'account',
    project: workspaceProject(),
    configured: true,
    actor: { uid: account.uid, email: account.email, name: account.email, licensed: true },
    transport:
      transport ??
      new HttpWorkspaceTransport({
        client: getClient(),
        endpoint: workspaceConfig.endpoint,
        publicKey: workspaceConfig.publicKey,
        issuer: accessConfig.url,
        audience: window.location.origin,
      }),
  };
  const transportRequest = (action: string, params: object = {}) =>
    (environment.transport as { request(a: string, p: object): Promise<unknown> }).request(
      action,
      params,
    );
  // Sem espaço compartilhado, o convidado só vê a tela de convite (aceitar já recarrega no espaço).
  const inviteOnly = (): AccountWorkspace =>
    ({
      inviteOnly: true,
      actorEmail: account.email,
      request: (action: string, params?: object) => transportRequest(action, params),
      spaces: () => [],
      refreshSpaces: async () =>
        ((await environment.refreshSpaces?.()) ?? []).filter((s) => s.kind === 'shared'),
      members: async () => null,
      select: async (id: string) => {
        localStorage.setItem(selectionKey(account.uid), id);
        location.reload();
      },
      close() {},
    }) as unknown as AccountWorkspace;
  // Convidado (sem licença ou participante de um espaço de outra pessoa) só vê o espaço compartilhado:
  // nunca o pessoal, nem a opção de criar outro.
  const guestView = (list: SpaceInfo[]) =>
    options.guest ||
    list.some((s) => s.kind === 'shared' && s.role === 'member' && s.status === 'active')
      ? list.filter((s) => s.kind === 'shared')
      : list;
  // O cache de espaços pode ter sido gravado antes de a conta virar participante: refiltra.
  const cacheKey = `vertice_spaces_${environment.project}_${account.uid}`;
  try {
    const cached = JSON.parse(localStorage.getItem(cacheKey) ?? 'null') as SpaceInfo[] | null;
    if (cached) localStorage.setItem(cacheKey, JSON.stringify(guestView(cached)));
  } catch {
    localStorage.removeItem(cacheKey);
  }
  const base = environment.transport as { request(a: string, p: object): Promise<unknown> };
  environment.transport = new Proxy(base, {
    get(target, key) {
      const value = Reflect.get(target, key, target);
      if (key !== 'request') return typeof value === 'function' ? value.bind(target) : value;
      return async (action: string, params: object) => {
        const result = await target.request(action, params);
        return action === 'list' ? guestView(result as SpaceInfo[]) : result;
      };
    },
  });
  // preferCache: depois do primeiro acesso, abre sem rede com o cache do espaço.
  let client: Opened;
  try {
    client = await openWorkspace(environment, { preferCache: true });
  } catch (error) {
    if (options.guest && error instanceof Error && error.message.includes('Aceite um convite'))
      return inviteOnly();
    throw error;
  }
  // Listas do banco local da conta (antes dos espaços) sobem uma vez, com recibo por lista.
  // Sem o primeiro download ainda, tenta de novo no próximo acesso.
  // @ts-expect-error Módulo compartilhado em JavaScript, sem declaração de tipos.
  const { importAccountShopping } = await import('../../shared/workspaces/local-import.mjs');
  await importAccountShopping(client, {
    ...environment,
    sourceProject: new URL(accessConfig.url || 'https://local.invalid').hostname.split('.')[0],
  }).catch(() => undefined);
  return {
    actorEmail: account.email,
    request: (action, params) => transportRequest(action, params) as Promise<never>,
    async members(spaceId) {
      const key = `vertice_members_${environment.project}_${account.uid}_${spaceId}`;
      try {
        const value = await transportRequest('members', { workspace_id: spaceId });
        localStorage.setItem(key, JSON.stringify(value));
        return value as MemberDetails;
      } catch {
        try {
          return JSON.parse(localStorage.getItem(key) ?? 'null') as MemberDetails | null;
        } catch {
          return null;
        }
      }
    },
    async copyPersonal(sharedId, area, operationId) {
      const source = (environment.spaces ?? []).find((s) => s.kind === 'personal');
      if (!source) throw new Error('Origem indisponível.');
      let sourceClient: Opened = client;
      if (client.space.id !== source.id) {
        const { WorkspaceClient } = await import(
          // @ts-expect-error Módulo compartilhado em JavaScript, sem declaração de tipos.
          '../../shared/workspaces/core.mjs'
        );
        sourceClient = await new WorkspaceClient({
          project: environment.project,
          actor: environment.actor,
          space: source,
          transport: environment.transport,
        }).initialize();
      }
      try {
        await sourceClient.flush();
        if ((await sourceClient.status()) !== 'Sincronizado')
          throw new Error('Sincronize seus dados pessoais antes de copiar.');
        await transportRequest('copy', {
          workspace_id: sharedId,
          source_id: source.id,
          area,
          ledger_version: 2,
          operation_id: operationId,
        });
      } finally {
        if (sourceClient !== client) sourceClient.close();
      }
      if (client.space.id === sharedId) await client.pull();
    },
    financeState: () => client.finance(),
    async restoreFinance(state) {
      // @ts-expect-error Módulo compartilhado em JavaScript, sem declaração de tipos.
      const { WorkspaceFinanceStore } = await import('../../shared/workspaces/core.mjs');
      const store = new WorkspaceFinanceStore(client);
      await store.load();
      await store.restore(state);
    },
    repository: client.shopping(),
    client,
    spaceId: client.space.id,
    spaces: () => environment.spaces ?? [],
    refreshSpaces: async () => (await environment.refreshSpaces?.()) ?? [],
    async select(id) {
      // O envio pendente fica na fila local: trocar de espaço não pode depender de rede nem de acesso válido.
      await client.flush().catch(() => undefined);
      localStorage.setItem(selectionKey(account.uid), id);
      location.reload();
    },
    async sync() {
      const label = await client.status();
      return {
        label,
        lastSynced: (await client.db.workspaceMeta.get('last-synced'))?.value,
        needsReview: label === 'Precisa de atenção',
      };
    },
    onChange: (fn) => client.onChange(fn),
    recoveryCopy: () => client.recovery(),
    adoptServerVersion: () => client.discardConflicts(),
    close() {
      client.stopSync?.();
      client.close();
    },
  };
}
