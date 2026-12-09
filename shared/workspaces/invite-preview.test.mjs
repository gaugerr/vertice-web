// @vitest-environment node
import { test, expect } from 'vitest';
import { workspaceHandler } from '../../supabase/functions/workspaces/handler.ts';

const token = 'a'.repeat(64);
const deps = (preview) => ({
  enabled: true,
  allowedOrigins: ['https://app.test'],
  authenticate: async () => null,
  command: async () => {
    throw Error('não deve chamar');
  },
  sign: async () => '',
  randomToken: () => token,
  hash: async (s) => 'h' + s.length,
  preview,
});
const call = (body, d) =>
  workspaceHandler(
    new Request('https://edge.test', {
      method: 'POST',
      headers: { origin: 'https://app.test' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    d,
  );

test('convite visto sem sessão devolve só os dados da tela de convite', async () => {
  const seen = [];
  const res = await call(
    { action: 'preview_invite', input: { token } },
    deps(async (hash) => (seen.push(hash), { name: 'Casa', owner: 'Ana', email: 'b@x.test' })),
  );
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ name: 'Casa', owner: 'Ana', email: 'b@x.test' });
  expect(seen).toEqual(['h64']);
});

test('sem sessão só vale preview_invite, com token no formato certo', async () => {
  const never = deps(async () => {
    throw Error('não deve chamar');
  });
  expect((await call({ action: 'list', input: {} }, never)).status).toBe(401);
  expect((await call('não é json', never)).status).toBe(401);
  expect((await call('{"action":"preview_invite","input":{"token":"x"}}', never)).status).toBe(410);
  expect((await call({ action: 'preview_invite', input: {} }, never)).status).toBe(410);
});

test('convite inválido ou sem licença do titular vira o mesmo erro do aceite', async () => {
  for (const [message, status] of [
    ['invalid_invite', 410],
    ['owner_license_inactive', 403],
  ]) {
    const res = await call(
      { action: 'preview_invite', input: { token } },
      deps(async () => {
        throw Object.assign(Error(message), { code: '42501' });
      }),
    );
    expect(res.status).toBe(status);
    expect((await res.json()).code).toBe(message);
  }
});
