import { VerticeDatabase } from '../../src/data/database/database.ts';
import Dexie from 'dexie';
import { DexieShoppingRepository } from '../../src/data/repositories/dexie-shopping-repository.ts';
import {
  financeRows,
  readFinance,
  shoppingRows,
  readShopping,
  changesBetween,
  keyOf,
  isLegacyCardRecord,
} from './mapping.mjs';
import { validateState } from '../../previews/controle-financeiro/finance-domain.mjs';
import { applyShoppingToFinance } from './shopping-finance.mjs';
export const OFFLINE_MS = 86400000;
export class WorkspaceError extends Error {
  constructor(code, message, detail) {
    super(message);
    this.code = code;
    this.detail = detail;
  }
}
export function workspaceDatabase(project, uid, workspace) {
  for (const value of [project, uid, workspace])
    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(value)) throw Error('Escopo inválido.');
  const db = new VerticeDatabase(`vertice_space_${project}_${uid}_${workspace}`);
  db.version(6).stores({
    workspaceRecords: 'key,entity',
    workspaceOutbox: 'id,status,createdAt',
    workspaceMeta: 'key',
    workspaceConflicts: 'id',
  });
  for (const name of ['workspaceRecords', 'workspaceOutbox', 'workspaceMeta', 'workspaceConflicts'])
    db[name] = db.table(name);
  return db;
}
const dataTables = (db) => [
  db.lists,
  db.categories,
  db.items,
  db.migrations,
  db.workspaceRecords,
  db.workspaceOutbox,
  db.workspaceMeta,
  db.workspaceConflicts,
];
const IDLE_REFRESH_MS = 60000;
// Códigos de recusa permanente do servidor (ver `workspaceHandler`). Rede, 5xx e `client_update_required`
// são temporários: a operação continua `pending` e a fila espera.
const REJECTED = new Set(['validation', 'invalid_request', 'too_large']);
export class WorkspaceClient {
  constructor({
    project,
    actor,
    space,
    transport,
    clock = () => Date.now(),
    timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone,
  }) {
    this.actor = actor;
    this.timeZone = timeZone;
    this.space = space;
    this.transport = transport;
    this.clock = clock;
    this.db = workspaceDatabase(project, actor.uid, space.id);
    // Exclusão do cache ("Sair" em qualquer aba): encerra de vez, sem reabrir um banco vazio.
    // `false` impede o tratamento padrão do Dexie, que fecha mas reabre na próxima consulta.
    this.db.on('versionchange', (event) => {
      if (event.newVersion) return;
      this.close();
      return false;
    });
    this.repository = new DexieShoppingRepository(this.db);
    this.listeners = new Set();
    this.running = null;
    this.stopped = false;
  }
  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  notify() {
    for (const fn of this.listeners) fn();
  }
  async initialize({ preferCache = false } = {}) {
    await this.db.open();
    if (preferCache && (await this.db.workspaceMeta.get('snapshot-ready'))?.value) {
      try {
        await this.assertRead();
        this.fromCache = true;
        this.syncingBootstrap = true;
        await this.db.workspaceMeta.put({
          key: 'high-water',
          value: Math.max(
            this.clock(),
            (await this.db.workspaceMeta.get('high-water'))?.value ?? 0,
          ),
        });
        return this;
      } catch {
        /* Revalidate online. */
      }
    }
    try {
      await this.refresh();
    } catch (error) {
      if (!(await this.db.workspaceMeta.get('snapshot-ready'))?.value) throw error;
      await this.assertRead();
      this.fromCache = true;
    }
    return this;
  }
  async cachedAccess() {
    let access = (await this.db.workspaceMeta.get('access'))?.value;
    if (access && this.transport.verifyCached)
      access = await Dexie.waitFor(
        this.transport.verifyCached(access, {
          uid: this.actor.uid,
          workspaceId: this.space.id,
          generation: this.space.generation,
          now: this.clock(),
        }),
      );
    const water = (await this.db.workspaceMeta.get('high-water'))?.value ?? 0;
    if (
      !access?.member ||
      access.generation !== this.space.generation ||
      this.clock() + 60000 < water ||
      Math.max(this.clock(), water) >= access.expiresAt
    )
      throw new WorkspaceError(
        'access_expired',
        'Reconecte para validar seu acesso. Seus dados continuam preservados.',
      );
    return access;
  }
  async authenticationFailed() {
    await this.db.workspaceMeta.put({ key: 'auth-required', value: true });
    this.notify();
  }
  async refresh() {
    try {
      const access = await this.transport.request('access', { workspace_id: this.space.id });
      if (!access.member)
        throw new WorkspaceError('removed', 'Você não participa mais deste espaço.');
      if (access.generation !== this.space.generation)
        throw new WorkspaceError('removed', 'Sua participação mudou. Reabra o espaço.');
      const previous = (await this.db.workspaceMeta.get('access'))?.value;
      if (previous && previous.generation !== access.generation) {
        await this.db.transaction('rw', dataTables(this.db), async () => {
          await this.db.workspaceMeta.put({
            key: 'recovery-epoch-' + previous.generation,
            value: {
              operations: await this.db.workspaceOutbox.toArray(),
              records: await this.db.workspaceRecords.toArray(),
              at: this.clock(),
            },
          });
          await this.db.workspaceOutbox.clear();
          await this.db.workspaceRecords.clear();
          await this.db.workspaceMeta.delete('snapshot-ready');
          await this.db.workspaceMeta.delete('last-synced');
          await this.db.workspaceConflicts.clear();
          await this.db.workspaceMeta.put({ key: 'cursor', value: 0 });
          const rev = (await this.db.workspaceMeta.get('finance-revision'))?.value ?? 0;
          await this.db.workspaceMeta.put({ key: 'finance-revision', value: rev + 1 });
        });
      }
      await this.db.workspaceMeta.put({ key: 'access', value: access });
      await this.db.workspaceMeta.put({ key: 'auth-required', value: false });
      await this.db.workspaceMeta.put({
        key: 'revoked',
        value: false,
        generation: this.space.generation,
      });
      await this.pull();
    } catch (e) {
      if (['removed', 'forbidden'].includes(e.code)) {
        if (e.code === 'removed') await this.wipeRemovedSpace();
        await this.db.workspaceMeta.put({
          key: 'revoked',
          value: true,
          generation: this.space.generation,
        });
        await this.db.workspaceOutbox
          .filter((o) => o.generation === this.space.generation)
          .modify({ status: 'quarantined' });
        this.notify();
        throw e;
      }
      if (e.code === 'unauthorized') await this.authenticationFailed();
      throw e;
    }
    this.notify();
  }
  async assertWrite() {
    try {
      await this.assertRead();
    } catch (error) {
      if (error.code === 'access_expired') throw new WorkspaceError('read_only', error.message);
      throw error;
    }
    let a = (await this.db.workspaceMeta.get('access'))?.value;
    if (a && this.transport.verifyCached)
      a = await Dexie.waitFor(
        this.transport.verifyCached(a, {
          uid: this.actor.uid,
          workspaceId: this.space.id,
          generation: this.space.generation,
          now: this.clock(),
        }),
      );
    const r = await this.db.workspaceMeta.get('revoked'),
      water = (await this.db.workspaceMeta.get('high-water'))?.value ?? 0,
      now = this.clock();
    if (
      (r?.value && (!r.generation || r.generation === this.space.generation)) ||
      !a?.writable ||
      a.generation !== this.space.generation ||
      now + 60000 < water ||
      Math.max(now, water) >= a.expiresAt
    )
      throw new WorkspaceError('read_only', 'Reconecte e valide o acesso antes de editar.');
    await this.db.workspaceMeta.put({ key: 'high-water', value: Math.max(now, water) });
  }
  async pull() {
    const cursor = (await this.db.workspaceMeta.get('cursor'))?.value ?? 0;
    const data = await this.transport.request('pull', { workspace_id: this.space.id, cursor });
    await this.db.transaction('rw', dataTables(this.db), async () => {
      let financialChanged = false,
        shoppingChanged = false;
      for (const batch of data.batches?.length ? data.batches : [{ records: data.records }]) {
        const own = batch.operation_id && (await this.db.workspaceOutbox.get(batch.operation_id));
        if (own) {
          await this.ack(own, batch);
          shoppingChanged ||= batch.records.some((r) => r.entity.startsWith('shopping_'));
          continue;
        }
        const pending = await this.db.workspaceOutbox.toArray(),
          conflicting = new Set(
            pending.flatMap((o) => o.changes.map((c) => keyOf(c.entity, c.id))),
          );
        const keys = batch.records.map((r) => keyOf(r.entity, r.id)),
          currents = await this.db.workspaceRecords.bulkGet(keys);
        for (const [index, record] of batch.records.entries()) {
          const key = keys[index],
            current = currents[index];
          if (
            record.entity.startsWith('finance_') &&
            Number(record.body.row_version) !== Number(current?.confirmedVersion ?? 0)
          )
            financialChanged = true;
          if (
            conflicting.has(key) &&
            current &&
            Number(record.body.row_version) !== Number(current.confirmedVersion ?? 0)
          ) {
            await this.db.workspaceConflicts.put({
              id: key,
              remote: record,
              local: current,
              kind: 'remote',
              createdAt: this.clock(),
            });
            for (const op of pending)
              if (op.changes.some((c) => keyOf(c.entity, c.id) === key)) {
                op.status = 'conflict';
                await this.db.workspaceOutbox.put(op);
              }
            continue;
          }
          if (
            !conflicting.has(key) &&
            record.entity.startsWith('shopping_') &&
            Number(record.body.row_version) !== Number(current?.confirmedVersion ?? 0)
          )
            shoppingChanged = true;
          if (!conflicting.has(key))
            await this.db.workspaceRecords.put({
              ...record,
              key,
              confirmedVersion: Number(record.body.row_version),
            });
        }
      }
      if (financialChanged) {
        const v = (await this.db.workspaceMeta.get('finance-revision'))?.value ?? 0;
        await this.db.workspaceMeta.put({ key: 'finance-revision', value: v + 1 });
      }
      await this.db.workspaceMeta.put({ key: 'cursor', value: data.revision });
      if (shoppingChanged) await this.materializeShopping();
    });
    this.notify();
    if (data.more) return this.pull();
    await this.db.workspaceMeta.put({ key: 'snapshot-ready', value: true });
  }
  async ack(op, response) {
    await this.db.workspaceOutbox.delete(op.id);
    const rest = await this.db.workspaceOutbox.toArray();
    for (const record of response.records) {
      const key = keyOf(record.entity, record.id),
        version = Number(record.body.row_version),
        later = rest.filter((o) => o.changes.some((c) => keyOf(c.entity, c.id) === key));
      if (!later.length)
        await this.db.workspaceRecords.put({ ...record, key, confirmedVersion: version });
      else {
        await this.db.workspaceRecords.update(key, { confirmedVersion: version });
        for (const next of later)
          if (next.depends.includes(op.id)) {
            for (const c of next.changes)
              if (keyOf(c.entity, c.id) === key) c.expected_version = version;
            await this.db.workspaceOutbox.put(next);
          }
      }
      for (const next of rest)
        if (next.depends.includes(op.id)) {
          for (const g of next.guards)
            if (keyOf(g.entity, g.id) === key) g.expected_version = version;
          await this.db.workspaceOutbox.put(next);
        }
    }
  }
  async financeFromShopping(beforeLists, snapshot, completedId) {
    const records = await this.db.workspaceRecords.where('entity').startsWith('finance_').toArray();
    const state = readFinance(records);
    if (!applyShoppingToFinance(state, beforeLists, snapshot, completedId)) return [];
    return changesBetween(
      records.filter((r) => !isLegacyCardRecord(r)),
      financeRows(state),
    );
  }
  async bumpFinanceRevision() {
    const v = (await this.db.workspaceMeta.get('finance-revision'))?.value ?? 0;
    await this.db.workspaceMeta.put({ key: 'finance-revision', value: v + 1 });
  }
  async materializeShopping() {
    const snapshot = readShopping(await this.db.workspaceRecords.toArray());
    await this.db.items.clear();
    await this.db.categories.clear();
    await this.db.lists.clear();
    if (snapshot.lists.length) await this.db.lists.bulkPut(snapshot.lists);
    if (snapshot.categories.length) await this.db.categories.bulkPut(snapshot.categories);
    if (snapshot.items.length) await this.db.items.bulkPut(snapshot.items);
  }
  async enqueue(changes) {
    if (!changes.length) return;
    if (
      changes.length > 5000 ||
      new TextEncoder().encode(JSON.stringify(changes)).length > 5 * 1024 * 1024
    )
      throw new WorkspaceError(
        'too_large',
        'Este conjunto é grande demais para sincronizar de uma vez. Seus dados anteriores foram preservados.',
      );
    const operations = await this.db.workspaceOutbox.toArray();
    if (operations.some((o) => o.status === 'conflict' || o.status === 'quarantined'))
      throw new WorkspaceError('conflict', 'Revise as alterações pendentes antes de continuar.');
    const op = {
      id: crypto.randomUUID(),
      ledger_version: 2,
      createdAt: this.clock(),
      status: 'pending',
      generation: this.space.generation,
      depends: operations.map((o) => o.id),
      changes,
      guards: [],
    };
    for (const c of changes) {
      const existing = await this.db.workspaceRecords.get(keyOf(c.entity, c.id));
      c.expected_version = existing?.confirmedVersion ?? 0;
      if (['finance_payments', 'finance_goal_contributions'].includes(c.entity)) {
        const entity = c.entity === 'finance_payments' ? 'finance_entries' : 'finance_goals',
          id = c.body.entry_id ?? c.body.goal_id,
          p = await this.db.workspaceRecords.get(keyOf(entity, id));
        if (p && !op.guards.some((g) => g.entity === entity && g.id === id))
          op.guards.push({ entity, id, expected_version: p.confirmedVersion ?? 0 });
      }
      await this.db.workspaceRecords.put({
        ...c,
        key: keyOf(c.entity, c.id),
        body: { ...c.body, deleted_at: c.body.deleted_at ?? null },
        confirmedVersion: existing?.confirmedVersion ?? 0,
      });
    }
    await this.db.workspaceOutbox.put(op);
  }
  async finance() {
    await this.assertRead();
    const s = readFinance(await this.db.workspaceRecords.toArray());
    s.revision = (await this.db.workspaceMeta.get('finance-revision'))?.value ?? 0;
    return s;
  }
  async commitFinance(change, expectedRevision, baseline) {
    let state;
    await this.db.transaction('rw', dataTables(this.db), async () => {
      await this.assertWrite();
      const financeRecords = await this.db.workspaceRecords
        .where('entity')
        .startsWith('finance_')
        .toArray();
      state = readFinance(financeRecords);
      state.revision = (await this.db.workspaceMeta.get('finance-revision'))?.value ?? 0;
      const before = financeRecords.filter((r) => !isLegacyCardRecord(r));
      if (expectedRevision !== undefined && state.revision !== expectedRevision && !baseline)
        throw new WorkspaceError(
          'conflict',
          'O financeiro mudou. Atualize a tela antes de salvar.',
        );
      if (baseline && state.revision !== expectedRevision) {
        const original = readFinance(baseline),
          wanted = structuredClone(original);
        change(wanted);
        validateState(wanted);
        const intended = changesBetween(baseline, financeRows(wanted));
        const originalMap = new Map(financeRows(original).map((r) => [keyOf(r.entity, r.id), r]));
        const currentMap = new Map(financeRows(state).map((r) => [keyOf(r.entity, r.id), r]));
        const merged = new Map(before.map((r) => [keyOf(r.entity, r.id), r]));
        for (const c of intended) {
          const key = keyOf(c.entity, c.id),
            old = originalMap.get(key),
            current = currentMap.get(key);
          const same = old && current && changesBetween([old], [current]).length === 0;
          const seeded =
            !old &&
            current &&
            ['finance_categories', 'finance_payment_methods'].includes(c.entity) &&
            changesBetween([current], [c]).length === 0;
          if ((old && !same) || (!old && current && !seeded))
            throw new WorkspaceError(
              'conflict',
              'Este registro foi alterado. Atualize a tela e revise antes de salvar.',
            );
          if (['finance_payments', 'finance_goal_contributions'].includes(c.entity)) {
            const entity = c.entity === 'finance_payments' ? 'finance_entries' : 'finance_goals',
              id = c.body.entry_id ?? c.body.goal_id;
            const prior = baseline.find((r) => r.entity === entity && r.id === id),
              latest = before.find((r) => r.entity === entity && r.id === id);
            if ((prior?.confirmedVersion ?? 0) !== (latest?.confirmedVersion ?? 0))
              throw new WorkspaceError(
                'conflict',
                'O total desta conta ou meta mudou. Confira os valores atuais antes de registrar.',
              );
          }
          if (!seeded)
            merged.set(key, { ...c, body: { ...c.body, deleted_at: c.body.deleted_at ?? null } });
        }
        const revision = state.revision;
        state = readFinance([...merged.values()]);
        state.revision = revision;
      } else change(state);
      validateState(state);
      const changes = changesBetween(before, financeRows(state));
      await this.enqueue(changes);
      state.revision++;
      await this.db.workspaceMeta.put({ key: 'finance-revision', value: state.revision });
    });
    this.notify();
    void this.flush();
    return state;
  }
  shopping() {
    const target = this.repository,
      reads = new Set([
        'getCompletedItemSuggestions',
        'getCompletedPriceReferences',
        'getLists',
        'getListSummaries',
        'getList',
        'getListReview',
        'getCategories',
        'getCategory',
        'getItemsForList',
        'getItemsForCategory',
        'exportSnapshot',
      ]);
    return new Proxy(target, {
      get: (repo, key) => {
        const fn = repo[key];
        if (typeof fn !== 'function') return fn;
        if (reads.has(key))
          return async (...args) => {
            await this.assertRead();
            return fn.apply(repo, args);
          };
        return async (...args) => {
          let result;
          await this.db.transaction('rw', dataTables(this.db), async () => {
            await this.assertWrite();
            const before = (await this.db.workspaceRecords.toArray()).filter((r) =>
              r.entity.startsWith('shopping_'),
            );
            result = await fn.apply(repo, args);
            const snapshot = await repo.exportSnapshot();
            const changes = changesBetween(before, shoppingRows(snapshot));
            // Finalizar, reabrir ou excluir uma lista atualiza o financeiro na mesma operação.
            const finance = await this.financeFromShopping(
              readShopping(before).lists,
              snapshot,
              key === 'completeList' ? args[0] : null,
            );
            await this.enqueue(changes.concat(finance));
            if (finance.length) await this.bumpFinanceRevision();
          });
          this.notify();
          void this.flush();
          return result;
        };
      },
    });
  }
  async assertRead() {
    if ((await this.db.workspaceMeta.get('auth-required'))?.value)
      throw new WorkspaceError('unauthorized', 'Entre novamente com sua conta Google.');
    const r = await this.db.workspaceMeta.get('revoked'),
      a = (await this.db.workspaceMeta.get('access'))?.value;
    if (
      (r?.value && (!r.generation || r.generation === this.space.generation)) ||
      (a && a.generation !== this.space.generation)
    )
      throw new WorkspaceError(
        'removed',
        'Seu acesso a este espaço foi removido. Suas alterações pendentes continuam preservadas.',
      );
    await this.cachedAccess();
  }
  async flush({ periodic = false } = {}) {
    if (this.running || this.stopped) return this.running;
    this.syncError = null;
    this.running = this.sendPending({ periodic }).finally(() => {
      this.running = null;
      this.notify();
    });
    this.notify();
    return this.running;
  }
  async sendPending({ periodic = false } = {}) {
    try {
      // Ciclo automático sem nada pendente: só atualiza a cada IDLE_REFRESH_MS.
      // Ações explícitas (foco, volta da conexão, escrita) sempre verificam.
      const idle = !(await this.db.workspaceOutbox.where('status').equals('pending').first());
      if (periodic && idle && this.clock() - (this.lastRefreshAt ?? -Infinity) < IDLE_REFRESH_MS)
        return;
      await this.refresh();
      this.lastRefreshAt = this.clock();
      for (;;) {
        const [op] = await this.db.workspaceOutbox
          .where('status')
          .equals('pending')
          .sortBy('createdAt');
        if (!op) break;
        let response;
        try {
          response = await this.transport.request('apply', {
            workspace_id: this.space.id,
            operation: op,
          });
        } catch (e) {
          // Recusa definitiva (o servidor leu a operação e ela nunca será aceita): só esta operação vai
          // para a quarentena, com os dados locais preservados, e as seguintes continuam saindo.
          if (REJECTED.has(e.code)) {
            const rejected = { code: e.code, message: e.message, at: this.clock() };
            await this.db.workspaceOutbox.update(op.id, { status: 'quarantined', rejected });
            await this.db.workspaceConflicts.put({
              id: op.id,
              operation: { ...op, status: 'quarantined', rejected },
              kind: 'rejected',
              detail: e.detail,
            });
            this.syncError = e;
            continue;
          }
          if (e.code === 'conflict') {
            await this.db.workspaceOutbox.update(op.id, { status: 'conflict' });
            await this.db.workspaceConflicts.put({
              id: op.id,
              operation: op,
              kind: 'write',
              detail: e.detail,
            });
          }
          if (['removed', 'forbidden', 'generation'].includes(e.code)) {
            if (e.code === 'removed') await this.wipeRemovedSpace();
            await this.db.workspaceOutbox
              .filter((o) => o.generation === this.space.generation)
              .modify({ status: 'quarantined' });
            await this.db.workspaceMeta.put({
              key: 'revoked',
              value: true,
              generation: this.space.generation,
            });
          }
          this.syncError = e;
          if (e.code === 'unauthorized') await this.authenticationFailed();
          break;
        }
        await this.db.transaction('rw', dataTables(this.db), async () => {
          await this.ack(op, response);
          if (response.records.some((r) => r.entity.startsWith('shopping_')))
            await this.materializeShopping();
        });
      }
      if (!(await this.db.workspaceOutbox.count())) {
        await this.pull();
        await this.db.workspaceMeta.put({ key: 'last-synced', value: this.clock() });
      }
    } catch (error) {
      this.syncError = error;
      if (error.code === 'unauthorized') await this.authenticationFailed();
    }
  }
  async status() {
    const ops = await this.db.workspaceOutbox.toArray();
    if (ops.some((o) => ['conflict', 'quarantined'].includes(o.status)))
      return 'Precisa de atenção';
    if ((await this.db.workspaceMeta.get('auth-required'))?.value) return 'Entre novamente';
    try {
      await this.assertRead();
    } catch {
      return 'Reconecte para validar';
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'Sem conexão';
    if (ops.length) return 'Pendente de envio';
    if (this.syncError) return 'Não foi possível atualizar';
    if (this.running || this.syncingBootstrap) return 'Atualizando…';
    if (!(await this.db.workspaceMeta.get('last-synced'))?.value) return 'Atualizando…';
    return 'Sincronizado';
  }
  async discardConflicts() {
    const conflicts = await this.db.workspaceOutbox.toArray();
    const local = await this.db.workspaceRecords.toArray();
    await this.db.transaction('rw', dataTables(this.db), async () => {
      await this.db.workspaceMeta.put({
        key: 'recovery',
        value: { operations: conflicts, records: local, at: this.clock() },
      });
      await this.db.workspaceOutbox.clear();
      await this.db.workspaceConflicts.clear();
      await this.db.workspaceRecords.clear();
      await this.db.workspaceMeta.delete('snapshot-ready');
      await this.db.workspaceMeta.delete('last-synced');
      await this.db.workspaceMeta.put({ key: 'cursor', value: 0 });
    });
    await this.pull();
  }
  // Participação removida (não titular): apaga os registros do espaço neste aparelho.
  // Mantém a fila de alterações pendentes, que é a cópia de recuperação.
  async wipeRemovedSpace() {
    if (this.space.role === 'owner') return;
    await this.db.transaction('rw', dataTables(this.db), async () => {
      for (const table of [
        this.db.lists,
        this.db.categories,
        this.db.items,
        this.db.workspaceRecords,
        this.db.workspaceConflicts,
      ])
        await table.clear();
      await this.db.workspaceMeta
        .filter((m) => m.key === 'recovery' || m.key.startsWith('recovery-epoch-'))
        .delete();
      await this.db.workspaceMeta.delete('snapshot-ready');
      await this.db.workspaceMeta.delete('last-synced');
    });
  }
  async recovery() {
    const previous = (await this.db.workspaceMeta.get('recovery'))?.value;
    const current = {
      operations: await this.db.workspaceOutbox.toArray(),
      records: await this.db.workspaceRecords.toArray(),
    };
    const priorEpochs = (await this.db.workspaceMeta.toArray())
      .filter((r) => r.key.startsWith('recovery-epoch-'))
      .map((r) => r.value);
    const r = await this.db.workspaceMeta.get('revoked');
    // Participação removida: exporta só as alterações pendentes, nunca os registros do espaço.
    if (r?.value && (!r.generation || r.generation === this.space.generation))
      return {
        operations: (previous ?? current).operations,
        priorEpochs: priorEpochs.map((e) => ({ operations: e.operations, at: e.at })),
      };
    return { ...(previous ?? current), priorEpochs };
  }
  start() {
    const tick = () => void this.flush();
    const unsubscribe = this.transport.subscribe?.(this.space.id, tick);
    const timer = setInterval(() => {
      if (typeof document === 'undefined' || !document.hidden) void this.flush({ periodic: true });
    }, 15000);
    if (typeof window !== 'undefined') {
      window.addEventListener('online', tick);
      window.addEventListener('focus', tick);
    }
    return () => {
      this.stopped = true;
      clearInterval(timer);
      unsubscribe?.();
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', tick);
        window.removeEventListener('focus', tick);
      }
    };
  }
  close() {
    this.stopped = true;
    this.db.close();
  }
}
export class WorkspaceFinanceStore {
  constructor(client) {
    this.client = client;
    this.state = null;
  }
  async load() {
    await this.client.db.transaction(
      'r',
      this.client.db.workspaceRecords,
      this.client.db.workspaceMeta,
      async () => {
        this.state = await this.client.finance();
        this.baseline = (await this.client.db.workspaceRecords.toArray()).filter(
          (r) => r.entity.startsWith('finance_') && !isLegacyCardRecord(r),
        );
      },
    );
    return this.state;
  }
  async commit(change) {
    await this.client.commitFinance(change, this.state?.revision, this.baseline);
    return this.load();
  }
  async restore(imported) {
    validateState(imported);
    const backup = await this.client.finance();
    await this.client.commitFinance(
      (s) => {
        const revision = s.revision;
        for (const key of Object.keys(s)) delete s[key];
        Object.assign(s, structuredClone(imported), { revision });
      },
      this.state?.revision,
      undefined,
    );
    // Só depois do commit: uma restauração recusada não pode sobrescrever a cópia anterior boa.
    await this.client.db.workspaceMeta.put({ key: 'finance-before-restore', value: backup });
    return this.load();
  }
}
