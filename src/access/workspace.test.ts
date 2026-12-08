import { afterEach, describe, expect, it } from 'vitest';
// @ts-expect-error Módulo compartilhado em JavaScript, sem declaração de tipos.
import { DemoTransport, DEMO_ACTORS } from '../../shared/workspaces/demo.mjs';
import { VerticeDatabase } from '../data/database/database';
import { accountDatabaseName, guardRepository } from './account-repository';
import { openAccountWorkspace, type AccountWorkspace } from './workspace';

const opened: AccountWorkspace[] = [];
afterEach(() => opened.splice(0).forEach((w) => w.close()));
const input = { storeName: 'Mercado', date: '2026-12-06', description: '', budgetCents: null };

describe('espaço sincronizado da conta', () => {
  it('abre o espaço pessoal, grava pelo repositório de compras e respeita a licença local', async () => {
    const actor = DEMO_ACTORS[0];
    const transport = new DemoTransport(actor, { name: 'test-' + crypto.randomUUID() });
    const workspace = await openAccountWorkspace({ uid: actor.uid, email: actor.email }, transport);
    opened.push(workspace);

    const id = await workspace.repository.createListWithCategories(input);
    expect((await workspace.repository.getLists()).map((l) => l.id)).toContain(id);

    let allowed = true;
    const guarded = guardRepository(
      workspace.repository,
      () => allowed,
      () => allowed,
    );
    allowed = false;
    await expect(guarded.createListWithCategories(input)).rejects.toThrow('Reconecte');
    await expect(guarded.getLists()).rejects.toThrow('Reconecte');
    expect((await workspace.repository.getLists()).length).toBe(1);
  });

  it('expõe espaços, estado de sincronização e escolha do espaço', async () => {
    // O cache de espaços fica no localStorage, por usuário: limpa o do teste anterior.
    localStorage.clear();
    const actor = DEMO_ACTORS[0];
    const workspace = await openAccountWorkspace(
      { uid: actor.uid, email: actor.email },
      new DemoTransport(actor, { name: 'test-' + crypto.randomUUID() }),
    );
    opened.push(workspace);
    const spaces = await workspace.refreshSpaces();
    expect(spaces.find((s) => s.id === workspace.spaceId)?.kind).toBe('personal');
    expect(typeof (await workspace.sync()).label).toBe('string');
    expect((await workspace.sync()).needsReview).toBe(false);
  });

  it('cria o espaço compartilhado e copia os dados pessoais para ele', async () => {
    localStorage.clear();
    const actor = DEMO_ACTORS[0];
    const workspace = await openAccountWorkspace(
      { uid: actor.uid, email: actor.email },
      new DemoTransport(actor, { name: 'test-' + crypto.randomUUID() }),
    );
    opened.push(workspace);
    await workspace.repository.createListWithCategories(input);
    const shared = await workspace.request<{ id: string }>('create', {
      name: 'Casa',
      workspace_id: crypto.randomUUID(),
    });
    await workspace.refreshSpaces();
    await expect
      .poll(async () => (await workspace.sync()).label, { timeout: 3000 })
      .toBe('Sincronizado');
    await workspace.copyPersonal(shared.id, 'shopping', crypto.randomUUID());
    const details = await workspace.members(shared.id);
    expect(details?.members.map((m) => m.email)).toEqual([actor.email]);
  });

  it('sobe para o espaço as listas do banco local da conta, uma vez', async () => {
    localStorage.clear();
    const actor = DEMO_ACTORS[0];
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const source = new VerticeDatabase(accountDatabaseName('local', actor.uid));
    await source.lists.put({
      id,
      storeName: 'Feira',
      date: '2026-12-06',
      description: '',
      budgetCents: null,
      status: 'active',
      completedAt: null,
      purchaseDate: null,
      marketName: null,
      createdAt: now,
      updatedAt: now,
    });
    source.close();
    const workspace = await openAccountWorkspace(
      { uid: actor.uid, email: actor.email },
      new DemoTransport(actor, { name: 'test-' + crypto.randomUUID() }),
    );
    opened.push(workspace);
    expect((await workspace.repository.getLists()).map((l) => l.id)).toEqual([id]);
  });

  it('convidado sem licença só vê o convite; depois de aceitar abre o espaço compartilhado', async () => {
    localStorage.clear();
    const server = 'test-' + crypto.randomUUID();
    const [owner, guest] = [DEMO_ACTORS[0], DEMO_ACTORS[1]];
    const ownerSpace = await openAccountWorkspace(
      { uid: owner.uid, email: owner.email },
      new DemoTransport(owner, { name: server }),
    );
    opened.push(ownerSpace);
    const shared = await ownerSpace.request<{ id: string }>('create', {
      name: 'Casa',
      workspace_id: crypto.randomUUID(),
    });
    const { token } = await ownerSpace.request<{ token: string }>('invite', {
      workspace_id: shared.id,
      email: guest.email,
    });
    const account = { uid: guest.uid, email: guest.email };
    const open = () =>
      openAccountWorkspace(account, new DemoTransport(guest, { name: server }), { guest: true });

    const stub = await open();
    expect(stub.inviteOnly).toBe(true);
    expect(stub.spaces()).toEqual([]);
    await stub.request('accept', { token });

    const full = await open();
    opened.push(full);
    expect(full.inviteOnly).toBeUndefined();
    expect(full.spaces().map((s) => s.kind)).toEqual(['shared']);
    // Quem não é o convidado não aceita o convite.
    await expect(
      openAccountWorkspace(
        { uid: DEMO_ACTORS[2].uid, email: DEMO_ACTORS[2].email },
        new DemoTransport(DEMO_ACTORS[2], { name: server }),
        { guest: true },
      ).then((w) => w.request('accept', { token })),
    ).rejects.toThrow();
  });

  it('participante com licença própria também abre só o espaço compartilhado', async () => {
    localStorage.clear();
    const server = 'test-' + crypto.randomUUID();
    const [owner, guest] = [DEMO_ACTORS[0], DEMO_ACTORS[1]];
    const ownerSpace = await openAccountWorkspace(
      { uid: owner.uid, email: owner.email },
      new DemoTransport(owner, { name: server }),
    );
    opened.push(ownerSpace);
    const shared = await ownerSpace.request<{ id: string }>('create', {
      name: 'Casa',
      workspace_id: crypto.randomUUID(),
    });
    const { token } = await ownerSpace.request<{ token: string }>('invite', {
      workspace_id: shared.id,
      email: guest.email,
    });
    const demo = new DemoTransport(guest, { name: server });
    await demo.request('accept', { token });
    // A conta do participante também tem licença e espaço pessoal próprios.
    const personal = { id: crypto.randomUUID(), kind: 'personal', status: 'active', role: 'owner' };
    const licensed = new Proxy(demo, {
      get(target, key) {
        const value = Reflect.get(target, key, target);
        if (key !== 'request') return typeof value === 'function' ? value.bind(target) : value;
        return async (action: string, params: object) => {
          const result = await target.request(action, params);
          return action === 'list' ? [personal, ...result] : result;
        };
      },
    });
    const account = { uid: guest.uid, email: guest.email };
    // Cache antigo, gravado antes de ele virar participante, também não vale.
    const project = 'app_local';
    localStorage.setItem(`vertice_workspace_selection_${guest.uid}`, shared.id);
    localStorage.setItem(`vertice_spaces_${project}_${guest.uid}`, JSON.stringify([personal]));
    const workspace = await openAccountWorkspace(account, licensed);
    opened.push(workspace);
    expect(workspace.spaces().map((s) => s.kind)).toEqual(['shared']);
    expect((await workspace.refreshSpaces()).map((s) => s.kind)).toEqual(['shared']);
  });

  it('sem transporte e sem espaços habilitados, recusa abrir', async () => {
    await expect(
      openAccountWorkspace({ uid: crypto.randomUUID(), email: 'a@b.c' }),
    ).rejects.toThrow('Espaços não estão habilitados.');
  });
});
