// @vitest-environment node
import { spawn } from 'node:child_process';
import { test, expect } from 'vitest';
import { postgresFixture } from './postgres-fixture.mjs';

const container = process.env.POSTGRES_CONTAINER;
const uid = '11111111-1111-4111-8111-111111111111';
const migration = '20261229120000';
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const change = (entity, key, body, expected_version = 0) => ({
  entity,
  id: key,
  body,
  expected_version,
});
const guard = (entity, key, expected_version) => ({ entity, id: key, expected_version });
const catalog = [
  change('finance_categories', 'D01', { name: 'Moradia', kind: 'expense' }),
  change('finance_payment_methods', 'P2', { name: 'Pix' }),
  change('finance_payment_methods', 'P4', { name: 'Crédito' }),
];
const entry = (key, extra, method = 'P2') =>
  change('finance_entries', key, {
    source: 'manual',
    kind: 'expense',
    name: key,
    competence_month: '2026-11-01',
    reference_date: '2026-11-09',
    planned_amount_cents: 10000,
    category_id: 'D01',
    payment_method_id: method,
    ...(extra && { extra }),
  });
const series = (sid, index, extra = {}, method = 'P2') =>
  entry(
    `${sid}:${index}`,
    { seriesId: sid, seriesKind: 'installments', seriesIndex: index, seriesCount: 2, ...extra },
    method,
  );
const payment = (key, entryId) =>
  change('finance_payments', key, {
    entry_id: entryId,
    payment_date: '2026-11-09',
    amount_cents: 100,
  });
const operation = (changes, guards = [], opid = crypto.randomUUID()) => ({
  id: opid,
  generation: 1,
  ledger_version: '2',
  changes,
  guards,
});
const apply = (db, space, op) => db.command(uid, 'apply', { workspace_id: space, operation: op });

// Mesmo roteiro nos dois bancos; devolve respostas, erros e estado final sem horários.
async function scenario(db) {
  const personal = (await db.command(uid, 'list', {}))[0].id;
  const shared = id(1);
  await db.command(uid, 'create', { name: 'Casa', workspace_id: shared });
  const log = [];
  const run = async (label, call) => {
    try {
      log.push([label, await call()]);
    } catch (error) {
      log.push([label, error.code, error.message.match(/ERROR:\s+(.*)/)?.[1]]);
    }
  };
  const [list, cat, item] = [id(10), id(11), id(12)];
  const first = operation(
    [
      payment('p1', 'e1'),
      ...catalog,
      entry('e1'),
      entry('e2'),
      series('s', 1),
      series('s', 2),
      change('shopping_items', item, {
        shopping_list_id: list,
        category_id: cat,
        name: 'Arroz',
        unit_price: '5.00',
        quantity: '2',
        unit: 'un',
        is_purchased: true,
      }),
      change('shopping_lists', list, { store_name: 'Mercado', reference_date: '2026-11-09' }),
      change('shopping_categories', cat, { shopping_list_id: list, title: 'Secos', position: 0 }),
    ],
    [],
    id(100),
  );
  await run('cria', () => apply(db, personal, first));
  await run('replay', () => apply(db, personal, first));
  await run('id reutilizado', () => apply(db, personal, { ...first, changes: catalog }));
  const invalid = {
    duplicata: [[entry('d'), entry('d')]],
    'campo antes da duplicata': [
      [change('finance_categories', 'x', { nope: 1 }), entry('d'), entry('d')],
    ],
    'id nulo': [[{ ...entry('n'), id: null }]],
    'campo gerado': [[change('finance_categories', 'x', { row_version_: 1 })]],
    'entidade inválida': [[change('nada', 'x', {})]],
    'sem guarda do pai': [[payment('p2', 'e2')]],
    conflito: [[entry('e1')]],
    'série de tipos misturados': [[series('m', 1), series('m', 2, { seriesKind: 'repeat' })]],
    'série inválida': [[series('k', 1, { seriesKind: 'x', seriesCount: 'z' })]],
    'série com formas misturadas': [
      [series('f', 1), series('f', 2, {}, 'P4'), payment('pf', 'f:2')],
    ],
    'identificador de série': [[{ ...series('i', 1), id: 'outro' }, series('i', 2)]],
    'parcelas incompletas': [[series('q', 1)]],
    'repetição duplicada': [
      [
        series('r', 1, { seriesKind: 'repeat' }),
        { ...series('r', 1, { seriesKind: 'repeat' }), id: 'r:b' },
      ],
    ],
    'duas séries ruins': [[series('b', 1), series('a', 1, { seriesKind: 'x' })]],
  };
  for (const [label, [changes, guards]] of Object.entries(invalid))
    await run(label, () => apply(db, personal, operation(changes, guards)));
  await run('guardas repetidas', () =>
    apply(
      db,
      personal,
      operation(
        [payment('p2', 'e2'), entry('e3')],
        [
          guard('finance_entries', 'e2', 1),
          guard('finance_entries', 'e2', 1),
          guard('finance_entries', 'e3', 0),
        ],
        id(101),
      ),
    ),
  );
  await run('atualiza', () =>
    apply(db, personal, operation([{ ...entry('e1'), expected_version: 1 }], [], id(102))),
  );
  await run('copia', () =>
    db.command(uid, 'copy', {
      workspace_id: shared,
      source_id: personal,
      area: 'both',
      operation_id: id(103),
      ledger_version: '2',
    }),
  );
  await run('pull', () => db.command(uid, 'pull', { workspace_id: shared, cursor: 0 }));
  const tables = db.query('select unnest(workspace_private.entity_names())').split('\n');
  for (const table of tables)
    log.push([
      table,
      db.query(
        `select coalesce(jsonb_agg(to_jsonb(t) order by workspace_id=${`'${shared}'`},id::text),'[]') from public.${table} t`,
      ),
    ]);
  return JSON.stringify(log)
    .replaceAll(personal, 'pessoal')
    .replace(/\d{4}-\d\d-\d\dT[\d:.]+\+00:00/g, 'quando');
}

test.skipIf(!container)(
  'PostgreSQL: apply e copy devolvem o mesmo que a versão anterior, erros inclusive',
  async () => {
    const old = postgresFixture(container, { before: migration });
    const current = postgresFixture(container);
    try {
      const expected = await scenario(old);
      expect(await scenario(current)).toBe(expected);
      const steps = Object.fromEntries(JSON.parse(expected).map(([k, ...v]) => [k, v]));
      expect(steps.replay).toEqual(steps.cria);
      expect(steps.duplicata[0]).toBe('P0001');
      expect(steps.duplicata[1]).toContain('duplicate_change');
      expect(steps.copia[0].records.length).toBeGreaterThan(10);
      // Tudo ou nada: nenhuma operação recusada deixou registro.
      expect(steps.finance_entries[0]).not.toContain('"id": "d"');
    } finally {
      old.close();
      current.close();
    }
  },
  120_000,
);

test.skipIf(!container)(
  'PostgreSQL: 5.000 alterações (o pior caso, parcelas) não crescem de forma quadrática',
  async () => {
    const db = postgresFixture(container);
    try {
      const space = (await db.command(uid, 'list', {}))[0].id;
      const changes = [...catalog];
      for (let i = 0; changes.length < 4999; i++)
        changes.push(series(`s${i}`, 1), series(`s${i}`, 2));
      const started = Date.now();
      const result = await apply(db, space, operation(changes));
      // Teto folgado: ~7 s no container; a versão quadrática passava de 100 s.
      expect(Date.now() - started).toBeLessThan(45_000);
      expect(result.records).toHaveLength(changes.length);
    } finally {
      db.close();
    }
  },
  120_000,
);

// Sessão real separada que aplica e segura a transação aberta por alguns segundos.
function holding(db, space, op) {
  const child = spawn('docker', [
    '--host=unix:///var/run/docker.sock',
    'exec',
    '-i',
    container,
    ...['psql', '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', db.database],
  ]);
  const input = JSON.stringify({ workspace_id: space, operation: op });
  child.stdin.end(`begin;set local role service_role;
    select public.workspace_command('${uid}','apply','${input}');
    select pg_sleep(3);commit;`);
  return new Promise((resolve) => child.on('close', resolve));
}

test.skipIf(!container)(
  'PostgreSQL: a regra de série vale mesmo com a outra gravação ainda em andamento (M6)',
  async () => {
    const db = postgresFixture(container);
    try {
      const space = (await db.command(uid, 'list', {}))[0].id;
      await apply(db, space, operation(catalog));
      const make = (method) => [series('c', 1, {}, method), series('c', 2, {}, method)];
      const committed = holding(
        db,
        space,
        operation([...make('P4'), payment('a', 'c:1'), payment('b', 'c:2')]),
      );
      const sleeping = `select count(*) from pg_stat_activity where datname=current_database() and wait_event='PgSleep'`;
      while (db.query(sleeping) === '0') await new Promise((r) => setTimeout(r, 50));
      // A segunda sessão tira a série do crédito enquanto a primeira não confirmou.
      const changes = make('P2').map((c) => ({ ...c, expected_version: 1 }));
      await expect(apply(db, space, operation(changes))).rejects.toMatchObject({ code: '23514' });
      expect(await committed).toBe(0);
    } finally {
      db.close();
    }
  },
  60_000,
);
