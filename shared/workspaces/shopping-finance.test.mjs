// @vitest-environment node
import 'fake-indexeddb/auto';
import { test, expect, afterEach } from 'vitest';
import { WorkspaceClient } from './core.mjs';
import { DemoTransport, DEMO_ACTORS } from './demo.mjs';

const resources = [];
afterEach(async () => {
  for (const r of resources.splice(0).reverse()) await r.close?.();
});

async function setup() {
  const transport = new DemoTransport(DEMO_ACTORS[0], { name: 'test-' + crypto.randomUUID() });
  resources.push(transport);
  const space = (await transport.request('list'))[0];
  const client = new WorkspaceClient({ project: 'test', actor: DEMO_ACTORS[0], space, transport });
  resources.push(client);
  await client.initialize();
  return client;
}

// Lista com um item comprado: 2 × 12,345 = 2469 centavos (arredondado por item).
async function purchasedList(client, purchased = true) {
  const shopping = client.shopping();
  const list = await shopping.createListWithCategories({
    storeName: 'Mercado do bairro',
    date: '2026-12-05',
    description: '',
    budgetCents: null,
  });
  const [category] = await shopping.getCategories(list);
  const item = await shopping.addItem(list, category.id, 'Arroz');
  await shopping.updateItem(item, {
    name: 'Arroz',
    unitPrice: '12.345',
    quantity: '2',
    unit: 'un',
    brand: null,
    packageContent: null,
  });
  if (purchased) await shopping.setPurchased(item, true);
  return list;
}
const complete = async (client, list) =>
  client
    .shopping()
    .completeList(
      list,
      { purchaseDate: '2026-12-06', marketName: null },
      (await client.shopping().getListReview(list)).revision,
    );
const entryOf = async (client, list) =>
  (await client.finance()).entries.find((e) => e.id === `shopping:${list}`);

test('finalizar a lista cria um lançamento de Mercado já pago, uma única vez', async () => {
  const client = await setup();
  const list = await purchasedList(client);
  await complete(client, list);
  expect(await entryOf(client, list)).toMatchObject({
    name: 'Mercado do bairro',
    type: 'expense',
    date: '2026-12-06',
    amount: 2469,
    categoryId: 'D03',
    paid: true,
  });
  const state = await client.finance();
  expect(state.entries.filter((e) => e.id === `shopping:${list}`)).toHaveLength(1);
  await client.flush();
  expect(await client.status()).toBe('Sincronizado');
});

test('reabrir a lista remove o lançamento e finalizar de novo o recria', async () => {
  const client = await setup();
  const list = await purchasedList(client);
  await complete(client, list);
  await client.shopping().reopenList(list);
  expect(await entryOf(client, list)).toBeUndefined();
  await complete(client, list);
  expect(await entryOf(client, list)).toMatchObject({ amount: 2469, paid: true });
});

test('lista finalizada e excluída remove o lançamento; lista aberta não cria nada', async () => {
  const client = await setup();
  const open = await purchasedList(client);
  expect((await client.finance()).entries).toEqual([]);
  const list = await purchasedList(client);
  await complete(client, list);
  expect(await entryOf(client, list)).toBeDefined();
  await client.shopping().deleteListCascade(list);
  expect(await entryOf(client, list)).toBeUndefined();
  expect(await client.shopping().getList(open)).toBeDefined();
});
