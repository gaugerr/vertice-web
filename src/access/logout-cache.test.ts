import { afterEach, describe, expect, it, vi } from 'vitest';
import Dexie from 'dexie';
// @ts-expect-error Módulo compartilhado em JavaScript, sem declaração de tipos.
import { WorkspaceClient, workspaceDatabase } from '../../shared/workspaces/core.mjs';
// @ts-expect-error Módulo compartilhado em JavaScript, sem declaração de tipos.
import { DemoTransport, DEMO_ACTORS } from '../../shared/workspaces/demo.mjs';
import { VerticeDatabase } from '../data/database/database';
import { inspectAccountCache, wipeAccountCache } from './logout-cache';
import { workspaceProject } from './workspace';

const uid = 'conta-a';
const project = workspaceProject();
const spaceName = (account: string, space: string) =>
  `vertice_space_${project}_${account}_${space}`;
const exists = async (name: string) => (await Dexie.getDatabaseNames()).includes(name);

async function seed(account: string, space: string, extra?: { outbox?: string; meta?: string }) {
  const db = workspaceDatabase(project, account, space);
  await db.workspaceRecords.put({ key: 'r', entity: 'finance_entries', body: {} });
  await db.workspaceMeta.put({ key: 'access', value: { member: true } });
  if (extra?.outbox)
    await db.workspaceOutbox.put({ id: 'op', status: extra.outbox, createdAt: 1, changes: [] });
  if (extra?.meta)
    await db.workspaceMeta.put({ key: extra.meta, value: { operations: [{ id: 'op' }] } });
  db.close();
}

afterEach(async () => {
  vi.restoreAllMocks();
  for (const name of await Dexie.getDatabaseNames()) await Dexie.delete(name);
  localStorage.clear();
});

describe('limpeza do cache ao sair', () => {
  it('apaga os espaços sincronizados da conta e preserva legado e outras contas', async () => {
    await seed(uid, 'pessoal');
    await seed(uid, 'casa');
    await seed('conta-b', 'pessoal', { outbox: 'pending' });
    const legacy = ['vertice_web', `vertice_web_local_${uid}`];
    for (const name of legacy) {
      const db = new VerticeDatabase(name);
      await db.open();
      db.close();
    }
    localStorage.setItem(`vertice_spaces_${project}_${uid}`, '[]');
    localStorage.setItem(`vertice_members_${project}_${uid}_casa`, '{}');
    localStorage.setItem(`vertice_spaces_${project}_conta-b`, '[]');

    expect(await inspectAccountCache(uid)).toBeNull();
    await wipeAccountCache(uid);

    expect(await exists(spaceName(uid, 'pessoal'))).toBe(false);
    expect(await exists(spaceName(uid, 'casa'))).toBe(false);
    expect(await exists(spaceName('conta-b', 'pessoal'))).toBe(true);
    for (const name of legacy) expect(await exists(name)).toBe(true);
    expect(Object.keys(localStorage)).toEqual([`vertice_spaces_${project}_conta-b`]);
  });

  it.each([
    ['pendente', { outbox: 'pending' }],
    ['em conflito', { outbox: 'conflict' }],
    ['em quarentena', { outbox: 'quarantined' }],
    ['de participação anterior', { meta: 'recovery-epoch-1' }],
  ])('não apaga operação %s', async (_, extra) => {
    await seed(uid, 'casa', extra);
    localStorage.setItem(`vertice_spaces_${project}_${uid}`, '[]');
    expect(await inspectAccountCache(uid)).toBe('unsent');
    await wipeAccountCache(uid, true);
    expect(await exists(spaceName(uid, 'casa'))).toBe(true);
    const db = workspaceDatabase(project, uid, 'casa');
    expect(await db.workspaceRecords.count()).toBe(1);
    db.close();
    expect(localStorage.getItem(`vertice_spaces_${project}_${uid}`)).toBe('[]');
  });

  it('cópia de segurança só local exige escolha para ser apagada', async () => {
    await seed(uid, 'casa', { meta: 'finance-before-restore' });
    expect(await inspectAccountCache(uid)).toBe('copies');
    await wipeAccountCache(uid);
    expect(await exists(spaceName(uid, 'casa'))).toBe(true);
    await wipeAccountCache(uid, true);
    expect(await exists(spaceName(uid, 'casa'))).toBe(false);
  });

  it('com rede envia o pendente antes de apagar; sem rede mantém', async () => {
    const actor = DEMO_ACTORS[0];
    let online = true;
    const transport = new DemoTransport(actor, { name: 'logout', online: () => online });
    const space = (await transport.request('list'))[0];
    localStorage.setItem(`vertice_spaces_${project}_${actor.uid}`, JSON.stringify([space]));
    const client = await new WorkspaceClient({ project, actor, space, transport }).initialize();
    online = false;
    await client.shopping().createListWithCategories({
      storeName: 'Feira',
      date: '2026-12-29',
      description: '',
      budgetCents: null,
    });
    await client.running;
    client.close();

    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    expect(await inspectAccountCache(actor.uid, transport)).toBe('unsent');

    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    online = true;
    expect(await inspectAccountCache(actor.uid, transport)).toBeNull();
    await wipeAccountCache(actor.uid);
    expect(await exists(spaceName(actor.uid, space.id))).toBe(false);
    transport.close?.();
  });

  it('encerra a conexão de outra aba sem recriar o banco', async () => {
    await seed(uid, 'casa');
    const other = new WorkspaceClient({
      project,
      actor: { uid },
      space: { id: 'casa' },
      transport: {},
    });
    await other.db.open();
    await wipeAccountCache(uid);
    await expect(other.db.workspaceRecords.count()).rejects.toThrow();
    expect(other.stopped).toBe(true);
    expect(await exists(spaceName(uid, 'casa'))).toBe(false);
  });

  it('exclusão bloqueada não trava e os dados já saem', async () => {
    await seed(uid, 'casa');
    const blocker = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open(spaceName(uid, 'casa'));
      request.onsuccess = () => resolve(request.result);
    });
    await expect(wipeAccountCache(uid)).rejects.toThrow('Tempo esgotado');
    const rows = await new Promise<number>((resolve) => {
      const request = blocker
        .transaction('workspaceRecords')
        .objectStore('workspaceRecords')
        .count();
      request.onsuccess = () => resolve(request.result);
    });
    expect(rows).toBe(0);
    blocker.close();
  }, 10000);
});
