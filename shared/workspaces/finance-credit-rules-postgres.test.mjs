// @vitest-environment node
import { test, expect, afterEach } from 'vitest';
import { postgresFixture } from './postgres-fixture.mjs';

// Regras de crédito, séries e contas fixas validadas no servidor (migração 20261128000000).
const uid = '11111111-1111-4111-8111-111111111111';
const SP = 'America/Sao_Paulo';

const cleanup = [];
afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn();
});

async function setup() {
  const backend = postgresFixture(process.env.POSTGRES_CONTAINER);
  cleanup.push(() => backend.close());
  const space = (await backend.command(uid, 'list', {}))[0];
  const cur = backend.query(`select to_char(now() at time zone '${SP}','YYYY-MM')`);
  const next = backend.query(
    `select to_char((now() at time zone '${SP}') + interval '1 month','YYYY-MM')`,
  );
  const apply = (changes, ledger = 2) =>
    backend.command(uid, 'apply', {
      workspace_id: space.id,
      operation: {
        id: crypto.randomUUID(),
        generation: space.generation,
        ...(ledger ? { ledger_version: ledger } : {}),
        changes,
      },
    });
  const state = () =>
    backend.query(
      `select (select count(*) from public.finance_entries where deleted_at is null)||'/'||(select count(*) from public.finance_entries where deleted_at is not null)||'/'||(select count(*) from public.finance_payments)`,
    );
  // categoria e formas de pagamento exigidas pelas chaves estrangeiras
  await apply([
    {
      entity: 'finance_categories',
      id: 'D01',
      expected_version: 0,
      body: {
        id: 'D01',
        name: 'Geral',
        kind: 'expense',
        color: null,
        icon: null,
        archived_at: null,
        is_archived: false,
      },
    },
    ...['P1', 'P4'].map((id) => ({
      entity: 'finance_payment_methods',
      id,
      expected_version: 0,
      body: { name: id, is_archived: false },
    })),
  ]);
  return { backend, space, cur, next, apply, state };
}

const entry = (id, { pm = 'P1', amount = 1000, date, extra, source = 'manual', ...rest } = {}) => ({
  entity: 'finance_entries',
  id,
  expected_version: 0,
  body: {
    id,
    source,
    kind: 'expense',
    name: id,
    competence_month: date.slice(0, 7) + '-01',
    reference_date: date,
    planned_amount_cents: amount,
    settlement_discount_cents: 0,
    category_id: 'D01',
    payment_method_id: pm,
    observation: '',
    fixed_account_id: null,
    fixed_version_id: null,
    shopping_list_id: null,
    ...(extra ? { extra } : {}),
    ...rest,
  },
});

const pay = (entryId, { wallet, amount = 1000, date } = {}) => ({
  entity: 'finance_payments',
  id: entryId + ':confirm',
  expected_version: 0,
  body: {
    ...(wallet ? { wallet_id: wallet } : {}),
    entry_id: entryId,
    payment_date: date,
    movement_type: 'payment',
    amount_cents: amount,
    observation: '',
    sequence_no: 0,
  },
});

test.skipIf(!process.env.POSTGRES_CONTAINER)(
  'PostgreSQL: crédito comum sem pagamento reconhecido é recusado sem gravação',
  async () => {
    const t = await setup();
    const before = t.state();
    await expect(t.apply([entry('c1', { pm: 'P4', date: `${t.cur}-05` })])).rejects.toThrow(
      'Lançamento de crédito deve ser reconhecido.',
    );
    expect(t.state()).toBe(before);
  },
);

test.skipIf(!process.env.POSTGRES_CONTAINER)(
  'PostgreSQL: crédito reconhecido sem carteira é aceito; carteira no crédito é recusada',
  async () => {
    const t = await setup();
    const date = `${t.cur}-05`;
    await t.apply([
      {
        entity: 'finance_wallets',
        id: 'w-x',
        expected_version: 0,
        body: {
          name: 'Conta',
          opening_balance_cents: 0,
          opening_date: `${t.cur}-01`,
          is_archived: false,
        },
      },
      entry('c2', { pm: 'P4', date }),
      pay('c2', { date }),
    ]);
    expect(t.state()).toBe('1/0/1');
    await expect(
      t.apply([entry('c3', { pm: 'P4', date }), pay('c3', { wallet: 'w-x', date })]),
    ).rejects.toThrow('Crédito não movimenta carteira.');
    await expect(
      t.apply([entry('c4', { pm: 'P4', date, extra: { walletId: 'w-x' } }), pay('c4', { date })]),
    ).rejects.toThrow('Crédito não movimenta carteira.');
    expect(t.state()).toBe('1/0/1');
  },
);

test.skipIf(!process.env.POSTGRES_CONTAINER)(
  'PostgreSQL: parcelas e repetições válidas são aceitas; inconsistências são recusadas',
  async () => {
    const t = await setup();
    const date = `${t.cur}-05`;
    const ser = (sid, kind, count, idx, pm = 'P1') =>
      entry(`${sid}:${idx}`, {
        pm,
        date,
        extra: { seriesId: sid, seriesKind: kind, seriesIndex: idx, seriesCount: count },
      });

    await t.apply([1, 2, 3].map((i) => ser('p', 'installments', 3, i)));
    expect(t.state()).toBe('3/0/0');

    // repetição com lacuna é permitida
    await t.apply([ser('n', 'repeat', 3, 1), ser('n', 'repeat', 3, 3)]);
    expect(t.state()).toBe('5/0/0');

    // contagem divergente das parcelas
    await expect(
      t.apply([ser('q', 'installments', 3, 1), ser('q', 'installments', 3, 2)]),
    ).rejects.toThrow('Sequência de parcelas inconsistente.');
    // tipos misturados
    await expect(
      t.apply([ser('m', 'installments', 2, 1), ser('m', 'repeat', 2, 2)]),
    ).rejects.toThrow('Série com tipos misturados.');
    // forma de pagamento misturada (crédito e não crédito)
    await expect(
      t.apply([
        ser('f', 'installments', 2, 1, 'P4'),
        pay('f:1', { date }),
        ser('f', 'installments', 2, 2, 'P1'),
      ]),
    ).rejects.toThrow('A forma de pagamento de uma série não pode mudar');
    // identificador fora do prefixo da série
    await expect(
      t.apply([
        entry('zz', {
          date,
          extra: { seriesId: 'g', seriesKind: 'installments', seriesIndex: 1, seriesCount: 2 },
        }),
        ser('g', 'installments', 2, 2),
      ]),
    ).rejects.toThrow('Identificador de série inconsistente.');
    // posição duplicada em repetição
    await expect(
      t.apply([
        entry('n:2', {
          date,
          extra: { seriesId: 'n', seriesKind: 'repeat', seriesIndex: 3, seriesCount: 3 },
        }),
      ]),
    ).rejects.toThrow('Posições de repetição inconsistentes.');
    expect(t.state()).toBe('5/0/0');
  },
);

test.skipIf(!process.env.POSTGRES_CONTAINER)(
  'PostgreSQL: cliente sem ledger_version 2 não grava metadados de série',
  async () => {
    const t = await setup();
    await expect(
      t.apply(
        [
          entry('v1', {
            date: `${t.cur}-05`,
            extra: { seriesId: 'v', seriesKind: 'repeat', seriesIndex: 1, seriesCount: 2 },
          }),
        ],
        0,
      ),
    ).rejects.toThrow('client_update_required');
    expect(t.state()).toBe('0/0/0');
  },
);

async function fixedCreditAccount(t, id, { endMonth = null } = {}) {
  return [
    {
      entity: 'finance_fixed_accounts',
      id,
      expected_version: 0,
      body: { name: id, start_month: `${t.cur}-01`, end_month: endMonth, observation: '' },
    },
    {
      entity: 'finance_fixed_versions',
      id: `${id}:v:${t.cur}`,
      expected_version: 0,
      body: {
        fixed_account_id: id,
        effective_month: `${t.cur}-01`,
        amount_cents: 8990,
        due_day: 15,
        category_id: 'D01',
        payment_method_id: 'P4',
      },
    },
  ];
}

test.skipIf(!process.env.POSTGRES_CONTAINER)(
  'PostgreSQL: materialização cria uma vez, é idempotente por operação e aceita pagamento manual',
  async () => {
    const t = await setup();
    await t.apply(await fixedCreditAccount(t, 'academia'));
    const input = (over = {}) => ({
      workspace_id: t.space.id,
      operation_id: crypto.randomUUID(),
      generation: t.space.generation,
      account_id: 'academia',
      competence_month: t.cur,
      time_zone: SP,
      ...over,
    });
    const run = (i) => t.backend.command(uid, 'materialize_fixed_credit', i);

    const first = input();
    expect((await run(first)).status).toBe('inserted');
    expect((await run(input())).status).toBe('exists');
    expect(
      t.backend.query(
        `select count(*) from public.finance_entries where fixed_account_id='academia'`,
      ),
    ).toBe('1');

    // mesma operação, mesmo conteúdo: devolve o resultado gravado
    expect(await run(first)).toEqual(await run(first));
    // mesma operação, conteúdo diferente: recusado
    await expect(run({ ...first, account_id: 'outra' })).rejects.toThrow('operation_reused');

    // crédito fixo segue o pagamento manual (migração 20261129120000)
    // o cliente envia a guarda do lançamento pai já gravado
    const parent = `academia:${t.cur}`;
    await t.backend.command(uid, 'apply', {
      workspace_id: t.space.id,
      operation: {
        id: crypto.randomUUID(),
        generation: t.space.generation,
        ledger_version: 2,
        guards: [{ entity: 'finance_entries', id: parent, expected_version: 1 }],
        changes: [pay(parent, { date: `${t.cur}-05` })],
      },
    });
    expect(t.state()).toBe('1/0/1');
  },
);

test.skipIf(!process.env.POSTGRES_CONTAINER)(
  'PostgreSQL: encerramento remove só crédito fixo posterior sem pagamento ou ajuste',
  async () => {
    const t = await setup();
    // crédito fixo de competência futura, ligado à conta 'enc'
    const future = (extra = {}) =>
      entry(`enc:${t.next}`, {
        pm: 'P4',
        date: `${t.next}-15`,
        source: 'fixed',
        amount: 8990,
        ...extra,
      });
    const withLink = (c) => ({
      ...c,
      body: { ...c.body, fixed_account_id: 'enc', fixed_version_id: `enc:v:${t.cur}` },
    });
    const [acc, ver] = await fixedCreditAccount(t, 'enc', { endMonth: `${t.cur}-01` });

    // ajuste local no crédito futuro: encerramento recusado e nada gravado
    await expect(
      t.apply([acc, ver, withLink(future({ local_override_cents: 500 }))]),
    ).rejects.toThrow('Crédito posterior ao término tem pagamento ou ajuste');
    expect(t.state()).toBe('0/0/0');

    // sem ajuste: o crédito futuro é removido (soft delete) pelo encerramento
    await t.apply([acc, ver, withLink(future())]);
    expect(t.state()).toBe('0/1/0');
  },
);
