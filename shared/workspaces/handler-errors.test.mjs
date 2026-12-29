// @vitest-environment node
import { test, expect } from 'vitest';
import { workspaceHandler } from '../../supabase/functions/workspaces/handler.ts';

const deps = (command) => ({
  enabled: true,
  allowedOrigins: ['https://app.test'],
  authenticate: async () => ({ uid: 'u' }),
  command,
  sign: async () => '',
  randomToken: () => 'x',
  hash: async (s) => s,
  preview: async () => ({}),
});
const call = (body, command, headers = {}) =>
  workspaceHandler(
    new Request('https://edge.test', {
      method: 'POST',
      headers: { origin: 'https://app.test', authorization: 'Bearer t', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    deps(command),
  );
const apply = { action: 'apply', input: { workspace_id: 'w', operation: {} } };
const failWith = (error) => async () => {
  throw error;
};

test.each([
  ['violação de unicidade (nome repetido)', { code: '23505', message: 'duplicate key' }],
  ['regra do banco (23514)', { code: '23514', message: 'check' }],
  ['vínculo inexistente (23503)', { code: '23503', message: 'fk' }],
  ['valor inválido (22P02)', { code: '22P02', message: 'syntax' }],
  ['regra sem SQLSTATE: invalid_changes', { message: 'invalid_changes' }],
  ['regra sem SQLSTATE: invalid_field', { message: 'invalid_field' }],
  ['regra sem SQLSTATE: parent_guard_required', { message: 'parent_guard_required' }],
  ['regra sem SQLSTATE: duplicate_change', { message: 'duplicate_change' }],
])('recusa definitiva vira 422 "validation": %s', async (_name, error) => {
  const res = await call(apply, failWith(error));
  expect(res.status).toBe(422);
  expect((await res.json()).code).toBe('validation');
});

test('conflito de versão, acesso e falhas desconhecidas mantêm seus códigos', async () => {
  const conflict = await call(apply, failWith({ code: '40001', message: 'x' }));
  expect([conflict.status, (await conflict.json()).code]).toEqual([409, 'conflict']);
  const forbidden = await call(apply, failWith({ code: '42501', message: 'forbidden' }));
  expect([forbidden.status, (await forbidden.json()).code]).toEqual([403, 'forbidden']);
  // Falha sem relação com a operação (rede, banco fora do ar): temporária, nunca "validation".
  const down = await call(apply, failWith(new Error('fetch failed')));
  expect([down.status, (await down.json()).code]).toEqual([503, 'network']);
});

test('estouro de tempo (57014) é recusa definitiva só em operação grande; na pequena é temporário', async () => {
  const timeout = failWith({ code: '57014', message: 'canceling statement' });
  const big = { action: 'apply', input: { operation: { changes: Array(101).fill({}) } } };
  for (const body of [big, { action: 'copy', input: {} }]) {
    const res = await call(body, timeout);
    expect([res.status, (await res.json()).code]).toEqual([413, 'too_large']);
  }
  const small = await call(apply, timeout);
  expect([small.status, (await small.json()).code]).toEqual([503, 'network']);
});

test('pedido malformado ou grande demais traz código próprio, para o cliente não reenviar', async () => {
  const bad = await call('{', async () => ({}));
  expect([bad.status, (await bad.json()).code]).toEqual([400, 'invalid_request']);
  const noInput = await call({ action: 'apply' }, async () => ({}));
  expect([noInput.status, (await noInput.json()).code]).toEqual([400, 'invalid_request']);
  const big = await call(apply, async () => ({}), {
    'content-length': String(7 * 1024 * 1024),
  });
  expect([big.status, (await big.json()).code]).toEqual([413, 'too_large']);
});
