import type { ShoppingRepository } from '../domain/models/repository';
import { getClient } from './client';
import { accessConfig, workspaceConfig } from './config';
import type { Account } from './lease';

// Espaço sincronizado da conta: repositório de compras com cache local e fila offline.
export interface AccountWorkspace {
  repository: ShoppingRepository;
  // Cliente do espaço (módulo JS compartilhado); o Financeiro lê e grava por ele.
  client: unknown;
  close(): void;
}
interface Environment {
  mode: 'account';
  project: string;
  configured: true;
  actor: { uid: string; email: string; name: string; licensed: true };
  transport: unknown;
}
interface Opened {
  shopping(): ShoppingRepository;
  stopSync?: () => void;
  close(): void;
}
export async function openAccountWorkspace(
  account: Account,
  // Só os testes injetam o transporte; em produção usa a sessão do acesso.
  transport?: unknown,
): Promise<AccountWorkspace> {
  if (!workspaceConfig.enabled && !transport) throw new Error('Espaços não estão habilitados.');
  const [{ openWorkspace }, { HttpWorkspaceTransport }] = await Promise.all([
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
    close() {
      client.stopSync?.();
      client.close();
    },
  };
}
