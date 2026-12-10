// @vitest-environment node
import { test, expect, vi, afterEach } from 'vitest';
import {
  workspaceHandler,
  actionCategory,
  RATE_LIMITS,
  RATE_WINDOW_SECONDS,
  RATE_TIMEOUT_MS,
} from '../../supabase/functions/workspaces/handler.ts';

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});
const make = (over = {}) => {
  const calls = { limit: [], command: [], authenticate: 0 };
  const deps = {
    enabled: true,
    allowedOrigins: ['https://app.test'],
    authenticate: async () => (calls.authenticate++, { uid: 'u-1' }),
    command: async (actor, action) => (calls.command.push([actor, action]), { ok: true }),
    sign: async () => 'lease',
    randomToken: () => 'x'.repeat(64),
    hash: async (s) => 'h' + s.length,
    preview: async () => ({}),
    limit: async (...args) => (calls.limit.push(args), { allowed: true }),
    ...over,
  };
  return { deps, calls };
};
const call = (deps, action, input = {}, headers = {}) =>
  workspaceHandler(
    new Request('https://edge.test', {
      method: 'POST',
      headers: { origin: 'https://app.test', authorization: 'Bearer t', ...headers },
      body: JSON.stringify({ action, input }),
    }),
    deps,
  );

test('cada ação do serviço tem categoria, e os limites são os aprovados', () => {
  // Uma ação nova sem categoria ficaria sem limite: este teste lembra de classificá-la.
  const handled = [
    'list',
    'create',
    'invite',
    'inspect_invite',
    'accept',
    'members',
    'remove',
    'leave',
    'close',
    'revoke_invite',
    'access',
    'pull',
    'materialize_fixed_credit',
    'apply',
    'copy',
  ];
  expect(Object.keys(actionCategory).sort()).toEqual([...handled].sort());
  expect(RATE_LIMITS).toEqual({ read: 120, write: 60, manage: 10 });
  expect(RATE_WINDOW_SECONDS).toBe(60);
  expect(
    Object.fromEntries(
      [
        'list',
        'access',
        'pull',
        'members',
        'apply',
        'copy',
        'materialize_fixed_credit',
        'invite',
        'close',
      ].map((a) => [a, actionCategory[a]]),
    ),
  ).toEqual({
    list: 'read',
    access: 'read',
    pull: 'read',
    members: 'read',
    apply: 'write',
    copy: 'write',
    materialize_fixed_credit: 'write',
    invite: 'manage',
    close: 'manage',
  });
});

test('limite não atingido: a operação segue e o limitador recebe uid, categoria, máximo e janela', async () => {
  const { deps, calls } = make();
  const res = await call(deps, 'apply', { workspace_id: 'w', operation: {} });
  expect(res.status).toBe(200);
  expect(calls.limit).toEqual([['u-1', 'write', 60, 60]]);
  expect(calls.command).toEqual([['u-1', 'apply']]);
  await call(deps, 'list');
  await call(deps, 'close', { workspace_id: 'w' });
  expect(calls.limit.slice(1)).toEqual([
    ['u-1', 'read', 120, 60],
    ['u-1', 'manage', 10, 60],
  ]);
});

test('limite atingido: 429 rate_limited com Retry-After, sem executar a operação', async () => {
  const { deps, calls } = make({ limit: async () => ({ allowed: false, retry_after: 37 }) });
  const res = await call(deps, 'apply', { workspace_id: 'w', operation: {} });
  expect(res.status).toBe(429);
  expect(res.headers.get('retry-after')).toBe('37');
  expect(res.headers.get('access-control-expose-headers')).toBe('Retry-After');
  expect(res.headers.get('access-control-allow-origin')).toBe('https://app.test');
  const body = await res.json();
  expect(body).toMatchObject({ code: 'rate_limited', retryAfter: 37 });
  expect(calls.command).toEqual([]);
});

test('Retry-After nunca é menor que 1 nem inválido', async () => {
  for (const retry_after of [0, undefined, -5, 'x']) {
    const { deps } = make({ limit: async () => ({ allowed: false, retry_after }) });
    const res = await call(deps, 'pull', { workspace_id: 'w' });
    expect(res.status).toBe(429);
    expect(Number(res.headers.get('retry-after'))).toBeGreaterThanOrEqual(1);
  }
});

test('falha do contador: falha aberta, a operação executa e só o tipo do erro é registrado', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const { deps, calls } = make({
    limit: async () => {
      throw Object.assign(new Error('password=segredo uid=u-1 token=abc'), { code: '57P01' });
    },
  });
  const res = await call(
    deps,
    'apply',
    { workspace_id: 'w', operation: {} },
    { authorization: 'Bearer token-secreto' },
  );
  expect(res.status).toBe(200);
  expect(calls.command).toEqual([['u-1', 'apply']]);
  expect(log).toHaveBeenCalledWith('rate_limit_unavailable', '57P01');
  expect(JSON.stringify(log.mock.calls)).not.toMatch(/segredo|token|u-1/);
});

test('contador que não responde: falha aberta depois do tempo limite', async () => {
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const { deps, calls } = make({ limit: () => new Promise(() => {}) });
  const pending = call(deps, 'list');
  await vi.advanceTimersByTimeAsync(RATE_TIMEOUT_MS + 10);
  const res = await pending;
  expect(res.status).toBe(200);
  expect(calls.command).toEqual([['u-1', 'list']]);
});

test('resposta malformada do contador não bloqueia', async () => {
  for (const verdict of [null, undefined, {}, { allowed: 'sim' }]) {
    const { deps, calls } = make({ limit: async () => verdict });
    expect((await call(deps, 'list')).status).toBe(200);
    expect(calls.command).toHaveLength(1);
  }
});

test('sem sessão, origem errada ou pedido inválido não consomem cota', async () => {
  const { deps, calls } = make();
  const noToken = await workspaceHandler(
    new Request('https://edge.test', {
      method: 'POST',
      headers: { origin: 'https://app.test' },
      body: JSON.stringify({ action: 'list', input: {} }),
    }),
    deps,
  );
  expect(noToken.status).toBe(401);
  const wrongOrigin = await call(deps, 'list', {}, { origin: 'https://evil.test' });
  expect(wrongOrigin.status).toBe(403);
  expect((await call(deps, 'ação_inexistente')).status).toBe(400);
  expect(calls.limit).toEqual([]);
});

test('sem limitador configurado o serviço funciona como antes', async () => {
  const { deps, calls } = make({ limit: undefined });
  expect((await call(deps, 'list')).status).toBe(200);
  expect(calls.command).toHaveLength(1);
});
