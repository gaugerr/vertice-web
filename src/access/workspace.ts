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
}
export interface SyncInfo {
  label: string;
  lastSynced?: string;
  // Alterações pendentes em conflito: o usuário precisa baixar a cópia ou usar o servidor.
  needsReview: boolean;
}
export interface AccountWorkspace {
  repository: ShoppingRepository;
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
  onChange(fn: () => void): () => void;
  recovery(): Promise<unknown>;
  discardConflicts(): Promise<void>;
  db: { workspaceMeta: { get(key: string): Promise<{ value?: string } | undefined> } };
  stopSync?: () => void;
  close(): void;
}
export async function openAccountWorkspace(
  account: Account,
  // Só os testes injetam o transporte; em produção usa a sessão do acesso.
  transport?: unknown,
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
    project: `app_${new URL(accessConfig.url || 'https://local.invalid').hostname.split('.')[0]}`,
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
  // preferCache: depois do primeiro acesso, abre sem rede com o cache do espaço.
  const client: Opened = await openWorkspace(environment, { preferCache: true });
  return {
    repository: client.shopping(),
    client,
    spaceId: client.space.id,
    spaces: () => environment.spaces ?? [],
    refreshSpaces: async () => (await environment.refreshSpaces?.()) ?? [],
    async select(id) {
      await client.flush();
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
