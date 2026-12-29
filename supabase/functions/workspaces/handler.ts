export interface WorkspaceDependencies {
  enabled: boolean;
  allowedOrigins: string[];
  authenticate: (token: string) => Promise<{ uid: string } | null>;
  command: (actor: string, action: string, input: Record<string, unknown>) => Promise<unknown>;
  sign: (actor: string, origin: string, access: Record<string, unknown>) => Promise<string>;
  randomToken: () => string;
  hash: (raw: string) => Promise<string>;
  preview: (tokenHash: string) => Promise<unknown>;
  // Limite por usuário e categoria de ação (contador atômico no Postgres). Opcional: sem ele não há limite.
  limit?: (
    actor: string,
    bucket: string,
    max: number,
    windowSeconds: number,
  ) => Promise<{ allowed: boolean; retry_after?: number }>;
}
// Limite de requisições por usuário autenticado (UID), por categoria, em janelas fixas de um minuto.
// Leitura tem folga para o `pull` encadeado de históricos grandes.
export const RATE_WINDOW_SECONDS = 60;
export const RATE_LIMITS = { read: 120, write: 60, manage: 10 } as const;
export const RATE_TIMEOUT_MS = 1500;
export const actionCategory: Record<string, keyof typeof RATE_LIMITS> = {
  list: 'read',
  access: 'read',
  pull: 'read',
  members: 'read',
  apply: 'write',
  copy: 'write',
  materialize_fixed_credit: 'write',
  create: 'manage',
  invite: 'manage',
  inspect_invite: 'manage',
  accept: 'manage',
  remove: 'manage',
  leave: 'manage',
  close: 'manage',
  revoke_invite: 'manage',
};
const actions = new Set([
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
]);
const codes: Record<string, [number, string]> = {
  client_update_required: [
    409,
    'Atualize a página para continuar com os novos recursos financeiros. Seus dados foram preservados.',
  ],
  removed: [403, 'Você não participa mais deste espaço.'],
  forbidden: [403, 'Este espaço está disponível somente para consulta.'],
  owner_license_inactive: [
    403,
    'O titular deste espaço está sem licença ativa. Peça para ele renovar e tente de novo.',
  ],
  generation: [403, 'Sua participação mudou. Reabra o espaço.'],
  wrong_account: [403, 'Entre com a conta Google convidada.'],
  invalid_invite: [410, 'Este convite expirou ou foi cancelado.'],
  full: [409, 'O espaço já tem duas pessoas.'],
  already_shared: [409, 'Você já participa de um espaço compartilhado.'],
  not_empty: [409, 'O espaço já tem dados. A cópia não substitui registros.'],
  conflict: [409, 'Outra pessoa alterou este registro. Revise antes de salvar.'],
};
// Regras do servidor que recusam a operação sem SQLSTATE próprio (`raise exception 'x'`): são recusas
// definitivas, não falhas de rede, e o cliente não deve reenviá-las para sempre.
const ruleErrors = new Set([
  'invalid_entity',
  'invalid_field',
  'invalid_changes',
  'duplicate_change',
  'parent_guard_required',
  'invalid_action',
  'invalid_source',
  'invalid_area',
]);
const HEAVY_CHANGES = 100;

export async function workspaceHandler(
  req: Request,
  deps: WorkspaceDependencies,
): Promise<Response> {
  const origin = req.headers.get('origin') ?? '';
  const headers = {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    Vary: 'Origin',
    ...(deps.allowedOrigins.includes(origin) ? { 'Access-Control-Allow-Origin': origin } : {}),
    'Access-Control-Allow-Headers': 'authorization,content-type,apikey,x-client-info',
    'Access-Control-Allow-Methods': 'POST,OPTIONS',
    'Access-Control-Expose-Headers': 'Retry-After',
  };
  const reply = (status: number, body: unknown, extra: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), { status, headers: { ...headers, ...extra } });
  if (!deps.enabled) return reply(404, { error: 'Recurso ainda não ativado.' });
  if (!deps.allowedOrigins.includes(origin)) return reply(403, { error: 'Origem não permitida.' });
  if (req.method === 'OPTIONS') return reply(200, { ok: true });
  if (req.method !== 'POST') return reply(405, { error: 'Use POST.' });
  let heavy = false;
  try {
    if (Number(req.headers.get('content-length') ?? 0) > 6 * 1024 * 1024)
      return reply(413, { code: 'too_large', error: 'Operação muito grande.' });
    const token = req.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1];
    if (!token) {
      // Único pedido aceito sem sessão: ver o convite antes do login (token de 256 bits é o segredo).
      const text = await req.text();
      let peek: { action?: unknown; input?: { token?: unknown } } | null = null;
      try {
        peek = text.length > 2048 ? null : JSON.parse(text);
      } catch {
        /* corpo inválido: cai no 401 */
      }
      if (peek?.action !== 'preview_invite')
        return reply(401, { code: 'unauthorized', error: 'Entre com sua conta Google.' });
      const raw = peek.input?.token;
      if (typeof raw !== 'string' || !/^[a-f0-9]{64}$/.test(raw))
        return reply(410, { code: 'invalid_invite', error: 'Convite inválido.' });
      return reply(200, await deps.preview(await deps.hash(raw)));
    }
    const actor = await deps.authenticate(token);
    if (!actor)
      return reply(401, {
        code: 'unauthorized',
        error: 'Entre novamente com uma conta Google verificada.',
      });
    const raw = await req.text();
    if (new TextEncoder().encode(raw).length > 6 * 1024 * 1024)
      return reply(413, { code: 'too_large', error: 'Operação muito grande.' });
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return reply(400, { code: 'invalid_request', error: 'Solicitação inválida.' });
    }
    const action = body.action;
    if (
      !actions.has(action) ||
      !body.input ||
      typeof body.input !== 'object' ||
      Array.isArray(body.input)
    )
      return reply(400, { code: 'invalid_request', error: 'Solicitação inválida.' });
    const input = { ...body.input };
    delete input.actor;
    delete input.user_id_claim;
    heavy = action === 'copy' || Number(input.operation?.changes?.length) > HEAVY_CHANGES;
    const bucket = actionCategory[action];
    if (deps.limit && bucket) {
      // Falha aberta: o limitador nunca pode derrubar uma operação legítima (o app funciona offline-first).
      let verdict: { allowed: boolean; retry_after?: number } | undefined;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        verdict = await Promise.race([
          deps.limit(actor.uid, bucket, RATE_LIMITS[bucket], RATE_WINDOW_SECONDS),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error('timeout')), RATE_TIMEOUT_MS);
          }),
        ]);
      } catch (e) {
        // Só o tipo do erro: nada de UID, token, corpo ou mensagem do banco.
        console.error('rate_limit_unavailable', (e as { code?: string }).code ?? 'unknown');
      } finally {
        clearTimeout(timer);
      }
      if (verdict && verdict.allowed === false) {
        const retryAfter = Math.max(
          1,
          Math.ceil(Number(verdict.retry_after) || RATE_WINDOW_SECONDS),
        );
        return reply(
          429,
          {
            code: 'rate_limited',
            error: 'Muitas solicitações em pouco tempo. Aguarde um instante e tente de novo.',
            retryAfter,
          },
          { 'Retry-After': String(retryAfter) },
        );
      }
    }
    let inviteToken: string | undefined;
    if (action === 'invite') {
      const email = String(input.email ?? '')
        .trim()
        .toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254)
        return reply(400, { error: 'Informe o e-mail Google da outra pessoa.' });
      input.email = email;
      inviteToken = deps.randomToken();
      input.token_hash = await deps.hash(inviteToken);
    }
    if (action === 'accept' || action === 'inspect_invite') {
      if (typeof input.token !== 'string' || !/^[a-f0-9]{64}$/.test(input.token))
        return reply(410, { code: 'invalid_invite', error: 'Convite inválido.' });
      input.token_hash = await deps.hash(input.token);
      delete input.token;
    }
    const result = await deps.command(actor.uid, action, input);
    if (action === 'access') {
      const access = result as Record<string, unknown>;
      return reply(200, {
        generation: access.generation,
        kind: access.kind,
        lease: await deps.sign(actor.uid, origin, access),
      });
    }
    return reply(200, inviteToken ? { ...(result as object), token: inviteToken } : result);
  } catch (e) {
    const error = e as { message?: string; code?: string };
    const code =
      Object.keys(codes).find((c) => error.message === c) ??
      (error.code === '40001' ? 'conflict' : undefined);
    if (code) {
      const [status, message] = codes[code];
      return reply(status, { code, error: message });
    }
    if (
      ruleErrors.has(error.message ?? '') ||
      ['23514', '23503', '23505', '22P02', '22003', '22023'].includes(error.code ?? '')
    )
      return reply(422, {
        code: 'validation',
        error: 'Os dados não puderam ser salvos. Revise os valores e vínculos.',
      });
    // 57014 = statement_timeout. Numa operação grande, reenviar só repetiria o custo: vai para a quarentena
    // do cliente, com os dados locais preservados. Numa pequena é lentidão passageira: segue como 503.
    if (error.code === '57014' && heavy)
      return reply(413, {
        code: 'too_large',
        error:
          'Esta operação demorou demais no servidor. Seus dados locais foram preservados; divida a alteração em partes menores.',
      });
    return reply(503, {
      code: 'network',
      error:
        'Não foi possível verificar ou sincronizar o espaço. Seus dados locais foram preservados.',
    });
  }
}
