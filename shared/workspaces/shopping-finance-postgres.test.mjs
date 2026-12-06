// @vitest-environment node
import { test, expect, afterEach } from 'vitest';
import { postgresFixture } from './postgres-fixture.mjs';

// O servidor aceita o lançamento "shopping:<id>" já pago, sem carteira e sem forma de pagamento.
const uid = '11111111-1111-4111-8111-111111111111';
const cleanup = [];
afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn();
});

test.skipIf(!process.env.POSTGRES_CONTAINER)(
  'PostgreSQL: lançamento de compra pago, sem forma de pagamento, é aceito',
  async () => {
    const backend = postgresFixture(process.env.POSTGRES_CONTAINER);
    cleanup.push(() => backend.close());
    const space = (await backend.command(uid, 'list', {}))[0];
    const apply = (changes) =>
      backend.command(uid, 'apply', {
        workspace_id: space.id,
        operation: {
          id: crypto.randomUUID(),
          generation: space.generation,
          ledger_version: 2,
          changes,
        },
      });
    await apply([
      {
        entity: 'finance_categories',
        id: 'D03',
        expected_version: 0,
        body: {
          id: 'D03',
          name: 'Mercado',
          kind: 'expense',
          color: null,
          icon: null,
          is_archived: false,
        },
      },
      {
        entity: 'finance_entries',
        id: 'shopping:l1',
        expected_version: 0,
        body: {
          id: 'shopping:l1',
          source: 'manual',
          kind: 'expense',
          name: 'Mercado do bairro',
          competence_month: '2026-12-01',
          reference_date: '2026-12-06',
          planned_amount_cents: 2469,
          settlement_discount_cents: 0,
          category_id: 'D03',
          payment_method_id: null,
          observation: '',
          fixed_account_id: null,
          fixed_version_id: null,
          shopping_list_id: null,
        },
      },
      {
        entity: 'finance_payments',
        id: 'shopping:l1:confirm',
        expected_version: 0,
        body: {
          entry_id: 'shopping:l1',
          payment_date: '2026-12-06',
          movement_type: 'payment',
          amount_cents: 2469,
          observation: '',
          sequence_no: 0,
        },
      },
    ]);
    expect(backend.query(`select count(*) from public.finance_payments`)).toBe('1');
  },
);
