import Dexie from 'dexie';
import { WorkspaceClient, WorkspaceFinanceStore } from './core.mjs';
import { DemoTransport, DEMO_ACTORS } from './demo.mjs';
import { financeRows, shoppingRows, changesBetween } from './mapping.mjs';
import { FinanceStore as LegacyFinanceStore } from '../../previews/controle-financeiro/finance-store.mjs';
import { VerticeDatabase } from '../../src/data/database/database.ts';
import { DexieShoppingRepository } from '../../src/data/repositories/dexie-shopping-repository.ts';
import { importAccountShopping } from './local-import.mjs';
import { openWorkspace, selectionKey } from './open.mjs';
export { WorkspaceClient, WorkspaceFinanceStore, DEMO_ACTORS };
export { HttpWorkspaceTransport } from './http.mjs';
export { verifyWorkspaceLease } from './lease.mjs';
export const demoActor = () =>
  DEMO_ACTORS.find((a) => a.uid === sessionStorage.getItem('vertice_demo_actor')) ?? DEMO_ACTORS[0];
export { selectionKey };
export const demoTransport = () =>
  new DemoTransport(demoActor(), {
    online: () =>
      navigator.onLine &&
      localStorage.getItem('vertice_demo_offline_' + demoActor().uid) !== 'true',
  });
let currentPromise;
let environmentPromise;
export function workspaceEnvironment() {
  return (environmentPromise ??= (async () => {
    let staged = location.pathname.startsWith('/staging/');
    try {
      staged ||= window.parent.location.pathname.startsWith('/staging/');
    } catch {
      /* Cross-origin embedding does not grant access. */
    }
    if (staged) return (await import('./real.mjs')).stagingEnvironment();
    return {
      mode: 'demo',
      project: 'couple_preview',
      configured: true,
      actor: demoActor(),
      transport: demoTransport(),
    };
  })());
}
async function initialize() {
  const environment = await workspaceEnvironment();
  return openWorkspace(environment, {
    preferCache: environment.mode === 'staging',
    beforeStart: async (client) => {
      if (
        environment.mode === 'demo' &&
        client.space.kind === 'personal' &&
        environment.actor.uid === DEMO_ACTORS[0].uid &&
        !(await client.db.workspaceMeta.get('legacy-preview-import'))
      ) {
        const legacy = new LegacyFinanceStore(localStorage).load();
        let shopping = { lists: [], categories: [], items: [] };
        if (await Dexie.exists('vertice_shopping_navigation_preview_v1')) {
          const old = new VerticeDatabase('vertice_shopping_navigation_preview_v1');
          shopping = await new DexieShoppingRepository(old).exportSnapshot();
          old.close();
        }
        await client.db.transaction(
          'rw',
          client.db.lists,
          client.db.categories,
          client.db.items,
          client.db.migrations,
          client.db.workspaceRecords,
          client.db.workspaceOutbox,
          client.db.workspaceMeta,
          client.db.workspaceConflicts,
          async () => {
            if (await client.db.workspaceMeta.get('legacy-preview-import')) return;
            const existing = await client.db.workspaceRecords.count();
            if (!existing) {
              await client.enqueue(
                changesBetween([], financeRows(legacy).concat(shoppingRows(shopping))),
              );
              await client.materializeShopping();
              await client.db.workspaceMeta.put({
                key: 'finance-revision',
                value: legacy.revision,
              });
            }
            await client.db.workspaceMeta.put({ key: 'legacy-preview-import', value: true });
          },
        );
      }
    },
    afterSync: async (client) => {
      if (environment.mode === 'staging' && client.space.kind === 'personal') {
        // Refresh identity and remote records before examining legacy local data.
        if (client.syncError) throw client.syncError;
        await importAccountShopping(client, environment);
        await client.flush();
      }
    },
  });
}
export function openPreviewWorkspace() {
  return (currentPromise ??= initialize().catch((e) => {
    currentPromise = undefined;
    throw e;
  }));
}
