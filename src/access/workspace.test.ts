import { afterEach, describe, expect, it } from 'vitest';
// @ts-expect-error Módulo compartilhado em JavaScript, sem declaração de tipos.
import { DemoTransport, DEMO_ACTORS } from '../../shared/workspaces/demo.mjs';
import { guardRepository } from './account-repository';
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

  it('sem transporte e sem espaços habilitados, recusa abrir', async () => {
    await expect(
      openAccountWorkspace({ uid: crypto.randomUUID(), email: 'a@b.c' }),
    ).rejects.toThrow('Espaços não estão habilitados.');
  });
});
