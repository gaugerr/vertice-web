// @vitest-environment node
import 'fake-indexeddb/auto';
import { test, expect, vi, afterEach } from 'vitest';
import { generateKeyPair, exportJWK, SignJWT } from 'jose';
import { postgresFixture } from './postgres-fixture.mjs';
import { workspaceHandler } from '../../supabase/functions/workspaces/handler.ts';
import { HttpWorkspaceTransport } from './http.mjs';
import { WorkspaceClient, WorkspaceError } from './core.mjs';
import { DEMO_ACTORS } from './demo.mjs';
import { saveCatalog, saveGoal } from '../../previews/controle-financeiro/finance-domain.mjs';

const SP = 'America/Sao_Paulo';
const cleanup = [];
afterEach(async () => {
  vi.unstubAllGlobals();
  for (const fn of cleanup.splice(0).reverse()) await fn();
});

async function world() {
  const backend = postgresFixture(process.env.POSTGRES_CONTAINER);
  cleanup.push(() => backend.close());
  const { privateKey, publicKey } = await generateKeyPair('ES256');
  const deps = {
    enabled: true,
    allowedOrigins: ['https://app.test'],
    authenticate: async (token) =>
      DEMO_ACTORS.slice(0, 2).some((a) => a.uid === token) ? { uid: token } : null,
    command: backend.command,
    randomToken: () =>
      crypto.randomUUID().replaceAll('-', '') + crypto.randomUUID().replaceAll('-', ''),
    hash: async (s) =>
      Array.from(
        new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))),
        (n) => n.toString(16).padStart(2, '0'),
      ).join(''),
    sign: async (uid, origin, a) =>
      new SignJWT({
        workspaceId: a.workspace_id,
        kind: a.kind,
        generation: a.generation,
        writable: a.writable,
      })
        .setProtectedHeader({ alg: 'ES256', typ: 'JWT', kid: 'vertice-workspace-v1' })
        .setSubject(uid)
        .setIssuer('test')
        .setAudience(origin)
        .setIssuedAt()
        .setExpirationTime('24h')
        .sign(privateKey),
  };
  vi.stubGlobal('fetch', async (url, options) =>
    workspaceHandler(
      new Request(url, { ...options, headers: { ...options.headers, origin: 'https://app.test' } }),
      deps,
    ),
  );
  const transports = await Promise.all(
    DEMO_ACTORS.slice(0, 2).map(
      async (actor) =>
        new HttpWorkspaceTransport({
          client: {
            auth: {
              getSession: async () => ({
                data: { session: { access_token: actor.uid, user: { id: actor.uid } } },
              }),
            },
          },
          endpoint: 'https://edge.test',
          publicKey: await exportJWK(publicKey),
          issuer: 'test',
          audience: 'https://app.test',
        }),
    ),
  );
  const [owner, guest] = transports;
  await owner.request('list');
  const shared = await owner.request('create', { name: 'Nossa casa' });
  const invite = await owner.request('invite', {
    workspace_id: shared.id,
    email: DEMO_ACTORS[1].email,
  });
  await guest.request('accept', { token: invite.token });
  const clients = [];
  for (let i = 0; i < 2; i++) {
    const space = (await transports[i].request('list')).find((s) => s.id === shared.id);
    clients.push(
      await new WorkspaceClient({
        project: 'pg17',
        actor: DEMO_ACTORS[i],
        space,
        transport: transports[i],
        timeZone: SP,
      }).initialize(),
    );
  }
  cleanup.push(() => Promise.all(clients.map((c) => c.close())));
  const [a, b] = clients;
  const count = async (sql) => Number(backend.query(sql));
  const cur = backend.query(`select to_char(now() at time zone '${SP}','YYYY-MM')`);
  return { backend, owner, guest, a, b, space: shared, count, cur, deviceSpace: a.space };
}

const ops = (client) => client.db.workspaceOutbox.orderBy('createdAt').toArray();

test.skipIf(!process.env.POSTGRES_CONTAINER)(
  'PostgreSQL: categoria e forma de pagamento repetidas em dois aparelhos não travam a fila nem perdem dados',
  async () => {
    const w = await world();
    // Dois aparelhos sincronizados; depois o segundo fica sem rede enquanto os dois cadastram os mesmos nomes.
    await w.a.commitFinance((s) => saveGoal(s, { id: 'base', name: 'Base', target: 1000 }));
    await w.a.flush();
    await w.b.pull();
    let offline = true;
    const original = w.b.transport.request;
    w.b.transport.request = (action, input) =>
      offline
        ? Promise.reject(new WorkspaceError('network', 'Sem conexão.'))
        : original.call(w.b.transport, action, input);
    await w.a.commitFinance((s) =>
      saveCatalog(s, 'categories', { id: 'cat-a', name: 'Pets do casal', type: 'expense' }),
    );
    await w.a.commitFinance((s) =>
      saveCatalog(s, 'methods', { id: 'pm-a', name: 'Cartão do casal' }),
    );
    await w.a.flush();
    await w.b.commitFinance((s) =>
      saveCatalog(s, 'categories', { id: 'cat-b', name: 'Pets do casal', type: 'expense' }),
    );
    await w.b.commitFinance((s) =>
      saveCatalog(s, 'methods', { id: 'pm-b', name: 'Cartão do casal' }),
    );
    await w.b.commitFinance((s) => saveGoal(s, { id: 'meta-b', name: 'Reserva B', target: 5000 }));
    expect((await ops(w.b)).map((o) => o.status)).toEqual(['pending', 'pending', 'pending']);

    offline = false;
    await w.b.flush();
    // O servidor recusou os dois nomes repetidos (índice único), mas aceitou a meta que veio depois.
    expect((await ops(w.b)).map((o) => o.status)).toEqual(['quarantined', 'quarantined']);
    expect((await ops(w.b)).every((o) => o.rejected.code === 'validation')).toBe(true);
    const named = (table, name) =>
      w.count(
        `select count(*) from public.${table} where workspace_id='${w.space.id}' and name='${name}' and deleted_at is null`,
      );
    expect(await named('finance_categories', 'Pets do casal')).toBe(1);
    expect(await named('finance_payment_methods', 'Cartão do casal')).toBe(1);
    expect(
      await w.count(
        `select count(*) from public.finance_goals where id='meta-b' and deleted_at is null`,
      ),
    ).toBe(1);
    expect(await w.b.status()).toBe('Precisa de atenção');
    // Nada se perdeu no aparelho recusado, e a cópia de recuperação guarda as duas operações.
    const local = await w.b.finance();
    expect(local.categories.some((c) => c.id === 'cat-b')).toBe(true);
    expect(local.methods.some((m) => m.id === 'pm-b')).toBe(true);
    const recovery = JSON.stringify(await w.b.recovery());
    expect(recovery).toContain('cat-b');
    expect(recovery).toContain('pm-b');

    // Adotar a versão do servidor libera o aparelho: passa a usar os cadastros do outro e volta a gravar.
    await w.b.discardConflicts();
    const adopted = await w.b.finance();
    expect(adopted.categories.some((c) => c.id === 'cat-a')).toBe(true);
    expect(adopted.categories.some((c) => c.id === 'cat-b')).toBe(false);
    await w.b.commitFinance((s) => saveGoal(s, { id: 'meta-c', name: 'Depois', target: 100 }));
    await w.b.flush();
    expect(
      await w.count(
        `select count(*) from public.finance_goals where id='meta-c' and deleted_at is null`,
      ),
    ).toBe(1);
    expect(await ops(w.b)).toEqual([]);
  },
);
