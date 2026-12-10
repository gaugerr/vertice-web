// @vitest-environment node
import 'fake-indexeddb/auto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { test, expect, vi, afterEach } from 'vitest';
import { generateKeyPair, exportJWK, SignJWT } from 'jose';
import { postgresFixture } from './postgres-fixture.mjs';
import { workspaceHandler } from '../../supabase/functions/workspaces/handler.ts';
import { HttpWorkspaceTransport } from './http.mjs';
import { WorkspaceClient } from './core.mjs';
import { DEMO_ACTORS } from './demo.mjs';
import { saveGoal } from '../../previews/controle-financeiro/finance-domain.mjs';

const SP = 'America/Sao_Paulo';
const cleanup = [];
afterEach(async () => {
  vi.unstubAllGlobals();
  for (const fn of cleanup.splice(0).reverse()) await fn();
});

const state = { max: 1000 };
async function world() {
  state.max = 1000;
  const backend = postgresFixture(process.env.POSTGRES_CONTAINER);
  cleanup.push(() => backend.close());
  const { privateKey, publicKey } = await generateKeyPair('ES256');
  const deps = {
    enabled: true,
    allowedOrigins: ['https://app.test'],
    authenticate: async (token) =>
      DEMO_ACTORS.slice(0, 2).some((a) => a.uid === token) ? { uid: token } : null,
    command: backend.command,
    // O máximo do teste é pequeno (o handler passa o real); a janela é longa para não virar no meio da sequência.
    limit: async (actor, bucket) => backend.limit(actor, bucket, state.max, 3600),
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

const run = promisify(execFile);
const ops = (client) => client.db.workspaceOutbox.orderBy('createdAt').toArray();
const shiftWindow = (w) =>
  w.backend.query('update workspace_private.rate_limits set window_start=window_start-3600');

test.skipIf(!process.env.POSTGRES_CONTAINER)(
  'PostgreSQL: chamadas simultâneas respeitam o máximo exato (contador atômico)',
  async () => {
    const w = await world();
    const db = w.backend.query('select current_database()');
    const actor = DEMO_ACTORS[0].uid;
    const call = () =>
      run('docker', [
        '--host=unix:///var/run/docker.sock',
        'exec',
        process.env.POSTGRES_CONTAINER,
        'psql',
        '-X',
        '-q',
        '-t',
        '-A',
        '-U',
        'postgres',
        '-d',
        db,
        '-c',
        `set role service_role; select public.workspace_rate_limit('${actor}','concorrente',15,3600)`,
      ]).then(({ stdout }) => JSON.parse(stdout.trim().split('\n').pop()).allowed);
    // 40 sessões do banco ao mesmo tempo disputam 15 vagas.
    const results = await Promise.all(Array.from({ length: 40 }, call));
    expect(results.filter(Boolean)).toHaveLength(15);
    expect(results.filter((ok) => !ok)).toHaveLength(25);
    expect(
      w.backend.query(`select hits from workspace_private.rate_limits where bucket='concorrente'`),
    ).toBe('15');
  },
  60000,
);

test.skipIf(!process.env.POSTGRES_CONTAINER)(
  'PostgreSQL: serviço devolve 429 com Retry-After ao exceder e volta ao normal na janela seguinte',
  async () => {
    const w = await world();
    // Zera o que a montagem do cenário já consumiu.
    w.backend.query('delete from workspace_private.rate_limits');
    state.max = 3;
    for (let i = 0; i < 3; i++) await w.owner.request('list');
    const over = await fetch('https://edge.test', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer ' + DEMO_ACTORS[0].uid,
      },
      body: JSON.stringify({ action: 'list', input: {} }),
    });
    expect(over.status).toBe(429);
    expect(Number(over.headers.get('retry-after'))).toBeGreaterThanOrEqual(1);
    expect((await over.json()).code).toBe('rate_limited');
    // O cliente recebe o código e o trata como falha temporária.
    await expect(w.owner.request('list')).rejects.toMatchObject({ code: 'rate_limited' });
    // Outro usuário e outra categoria não são afetados.
    expect((await w.guest.request('list')).length).toBeGreaterThan(0);
    await shiftWindow(w);
    expect((await w.owner.request('list')).length).toBeGreaterThan(0);
  },
  60000,
);

test.skipIf(!process.env.POSTGRES_CONTAINER)(
  'PostgreSQL: fila limitada fica pendente, sem quarentena, e sai quando a janela reinicia',
  async () => {
    const w = await world();
    await w.a.commitFinance((s) => saveGoal(s, { id: 'base', name: 'Base', target: 1000 }));
    await w.a.flush();
    await w.b.pull();
    // O aparelho B já gastou a cota de escrita deste período: as gravações dele ficam à espera.
    w.backend.query('delete from workspace_private.rate_limits');
    state.max = 1;
    w.backend.query(
      `insert into workspace_private.rate_limits(actor,bucket,window_start,hits) values('${DEMO_ACTORS[1].uid}','write',(extract(epoch from now())::bigint/3600)*3600,1) on conflict do nothing`,
    );
    await w.b.commitFinance((s) => saveGoal(s, { id: 'g1', name: 'Um', target: 1000 }));
    await w.b.commitFinance((s) => saveGoal(s, { id: 'g2', name: 'Dois', target: 1000 }));
    await w.b.flush();
    const waiting = await ops(w.b);
    expect(waiting.map((o) => o.status)).toEqual(['pending', 'pending']);
    expect(waiting.every((o) => o.rejected === undefined)).toBe(true);
    expect(await w.b.status()).not.toBe('Precisa de atenção');
    expect(await w.count(`select count(*) from public.finance_goals where id in ('g1','g2')`)).toBe(
      0,
    );
    await shiftWindow(w);
    state.max = 1000;
    await w.b.flush();
    expect(await ops(w.b)).toEqual([]);
    expect(await w.count(`select count(*) from public.finance_goals where id in ('g1','g2')`)).toBe(
      2,
    );
  },
  60000,
);
