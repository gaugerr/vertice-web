// Limpeza do cache de espaços no "Sair". Módulo carregado sob demanda pelo controlador.
import Dexie from 'dexie';
// @ts-expect-error Módulo compartilhado em JavaScript, sem declaração de tipos.
import { WorkspaceClient, workspaceDatabase } from '../../shared/workspaces/core.mjs';
// @ts-expect-error Módulo compartilhado em JavaScript, sem declaração de tipos.
import { HttpWorkspaceTransport } from '../../shared/workspaces/http.mjs';
import { getClient } from './client';
import { accessConfig, workspaceConfig } from './config';
import { workspaceProject } from './workspace';

// 'unsent': alteração não enviada. 'copies': tudo enviado, mas há cópia de segurança só local.
export type LocalOnly = 'unsent' | 'copies' | null;
const SYNC_MS = 5000;
const WIPE_MS = 4000;

async function within<T>(ms: number, task: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      task,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Tempo esgotado.')), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

// Só os bancos de espaços desta conta; nunca `vertice_web` nem `vertice_web_<projeto>_<uid>`.
async function spaceIds(uid: string) {
  const prefix = `vertice_space_${workspaceProject()}_${uid}_`;
  return (await Dexie.getDatabaseNames())
    .filter((name) => name.startsWith(prefix))
    .map((name) => name.slice(prefix.length));
}

const openSpace = (uid: string, space: string) => workspaceDatabase(workspaceProject(), uid, space);

async function localOnly(db: ReturnType<typeof openSpace>): Promise<LocalOnly> {
  if (await db.workspaceOutbox.count()) return 'unsent';
  const meta: { key: string; value?: { operations?: unknown[] } }[] =
    await db.workspaceMeta.toArray();
  if (meta.some((m) => m.key.startsWith('recovery-epoch-') && m.value?.operations?.length))
    return 'unsent';
  return meta.some((m) => m.key === 'recovery' || m.key === 'finance-before-restore')
    ? 'copies'
    : null;
}

function httpTransport() {
  return new HttpWorkspaceTransport({
    client: getClient(),
    endpoint: workspaceConfig.endpoint,
    publicKey: workspaceConfig.publicKey,
    issuer: accessConfig.url,
    audience: window.location.origin,
  });
}

// Uma tentativa de envio por espaço com fila pendente, com um prazo único para todos.
async function syncOnce(uid: string, ids: string[], transport?: unknown) {
  let spaces: { id: string }[] = [];
  try {
    spaces = JSON.parse(
      localStorage.getItem(`vertice_spaces_${workspaceProject()}_${uid}`) ?? '[]',
    );
  } catch {
    return;
  }
  const clients: { close(): void }[] = [];
  const sends = spaces
    .filter((space) => ids.includes(space.id))
    .map(async (space) => {
      const client = new WorkspaceClient({
        project: workspaceProject(),
        actor: { uid },
        space,
        transport: transport ?? httpTransport(),
      });
      clients.push(client);
      if (await client.db.workspaceOutbox.where('status').equals('pending').count())
        await client.flush();
    });
  try {
    await within(SYNC_MS, Promise.all(sends));
  } catch {
    /* o que não saiu continua na fila e é conferido em seguida */
  } finally {
    for (const client of clients) client.close();
  }
}

async function scan(uid: string, ids: string[]): Promise<LocalOnly> {
  let found: LocalOnly = null;
  for (const id of ids) {
    const db = openSpace(uid, id);
    try {
      const kind = await within(WIPE_MS, localOnly(db));
      if (kind === 'unsent') return kind;
      found ??= kind;
    } catch {
      return 'unsent'; // sem conseguir ler, não há como garantir que foi enviado
    } finally {
      db.close();
    }
  }
  return found;
}

export async function inspectAccountCache(uid: string, transport?: unknown): Promise<LocalOnly> {
  const ids = await spaceIds(uid);
  const found = await scan(uid, ids);
  if (found !== 'unsent' || !navigator.onLine) return found;
  await syncOnce(uid, ids, transport);
  return scan(uid, ids);
}

export async function wipeAccountCache(uid: string, discardCopies = false): Promise<void> {
  const deletions: Promise<void>[] = [];
  let kept = false;
  for (const id of await spaceIds(uid)) {
    const db = openSpace(uid, id);
    try {
      // Conferência e limpeza na mesma transação: outra aba não enfileira entre as duas, e os
      // dados já saem mesmo que a exclusão do banco fique bloqueada.
      const cleared = await within<boolean>(
        WIPE_MS,
        db.transaction('rw', db.tables, async () => {
          const kind = await localOnly(db);
          if (kind === 'unsent' || (kind && !discardCopies)) return false;
          await Promise.all(db.tables.map((table: Dexie.Table) => table.clear()));
          return true;
        }),
      );
      if (cleared) deletions.push(Dexie.delete(db.name));
      else kept = true;
    } catch {
      kept = true;
    } finally {
      db.close();
    }
  }
  if (!kept) {
    const project = workspaceProject();
    for (const key of Object.keys(localStorage))
      if (
        key === `vertice_spaces_${project}_${uid}` ||
        key.startsWith(`vertice_members_${project}_${uid}_`)
      )
        localStorage.removeItem(key);
  }
  await within(WIPE_MS, Promise.all(deletions));
}
