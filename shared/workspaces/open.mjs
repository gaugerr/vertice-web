import { WorkspaceClient, WorkspaceError } from './core.mjs';
export const selectionKey = (uid) => 'vertice_workspace_selection_' + uid;
// Abre o espaço escolhido da conta: lista de espaços em cache, cliente, sincronização inicial.
// `beforeStart` e `afterSync` deixam a demonstração e a preview acrescentarem passos próprios.
export async function openWorkspace(
  environment,
  { preferCache = false, beforeStart, afterSync } = {},
) {
  if (!environment.configured)
    throw Error('Não foi possível conectar sua conta. Tente novamente em instantes.');
  if (!environment.actor) throw Error('Entre com Google para abrir ou aceitar um espaço.');
  const { actor, transport } = environment;
  const spacesKey = `vertice_spaces_${environment.project}_${actor.uid}`;
  const cachedSpaces = () => {
    try {
      return JSON.parse(
        localStorage.getItem(spacesKey) ??
          localStorage.getItem('vertice_demo_spaces_' + actor.uid) ??
          '[]',
      );
    } catch {
      return [];
    }
  };
  environment.spaces = cachedSpaces();
  environment.refreshSpaces = async () => {
    if (environment.verifyIdentity) await environment.verifyIdentity();
    environment.spaces = await transport.request('list');
    localStorage.setItem(spacesKey, JSON.stringify(environment.spaces));
    return environment.spaces;
  };
  let spaces = environment.spaces;
  const chosen = localStorage.getItem(selectionKey(actor.uid));
  if (!spaces.length) spaces = await environment.refreshSpaces();
  // Espaço escolhido que o cache não conhece (convite aceito agora): atualiza a lista; sem rede, segue com o cache.
  else if (chosen && !spaces.some((s) => s.id === chosen))
    spaces = await environment.refreshSpaces().catch(() => spaces);
  const space = spaces.find((s) => s.id === chosen) ?? spaces.find((s) => s.status === 'active');
  if (!space) throw Error('Aceite um convite para abrir um espaço compartilhado.');
  localStorage.setItem(selectionKey(actor.uid), space.id);
  const client = await new WorkspaceClient({
    project: environment.project,
    actor,
    space,
    transport,
  }).initialize({ preferCache });
  await beforeStart?.(client);
  if (typeof window !== 'undefined')
    window.addEventListener(
      'vertice:workspace-auth-invalid',
      () => void client.authenticationFailed(),
    );
  client.stopSync = client.start();
  void (async () => {
    try {
      const current = (await environment.refreshSpaces()).find((s) => s.id === client.space.id);
      if (!current) throw new WorkspaceError('removed', 'Você não participa mais deste espaço.');
      if (current.generation !== client.space.generation)
        throw new WorkspaceError('removed', 'Sua participação mudou. Reabra o espaço.');
      Object.assign(client.space, current);
      await client.flush();
      await afterSync?.(client);
    } catch (error) {
      client.syncError = error;
      if (error.code === 'unauthorized') await client.authenticationFailed();
      if (error.code === 'removed') {
        await client.db.workspaceMeta.put({
          key: 'revoked',
          value: true,
          generation: client.space.generation,
        });
        await client.db.workspaceOutbox
          .filter((o) => o.generation === client.space.generation)
          .modify({ status: 'quarantined' });
      }
    } finally {
      client.syncingBootstrap = false;
      client.notify();
    }
  })();
  return client;
}
