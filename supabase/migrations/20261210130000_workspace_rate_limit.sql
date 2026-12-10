-- Limite de requisições por usuário nas Edge Functions de espaços (M3 da auditoria).
-- Contador por (usuário, categoria, janela) em tabela sem log (UNLOGGED: pode ser perdida num crash sem
-- consequência) e função atômica que só incrementa enquanto estiver abaixo do máximo. Aditiva: não altera Auth,
-- licenças, Cakto, espaços nem dados financeiros. Só `service_role` acessa.
set local lock_timeout = '3s';
set local statement_timeout = '30s';
create unlogged table workspace_private.rate_limits (
  actor uuid not null,
  bucket text not null check (length(bucket) between 1 and 40),
  window_start bigint not null,
  hits integer not null check (hits > 0),
  primary key (actor, bucket, window_start)
);
create index rate_limits_window on workspace_private.rate_limits (window_start);
alter table workspace_private.rate_limits enable row level security;
revoke all on workspace_private.rate_limits from public, anon, authenticated;
grant all on workspace_private.rate_limits to service_role;

create function workspace_private.rate_limit_purge(p_older_than_seconds integer default 3600)
returns bigint language plpgsql security invoker set search_path = '' as $$
declare removed bigint;
begin
  delete from workspace_private.rate_limits
  where window_start < extract(epoch from clock_timestamp())::bigint - p_older_than_seconds;
  get diagnostics removed = row_count;
  return removed;
end $$;

-- Conta uma requisição. Ao atingir o máximo, não escreve mais nada (o `where` do upsert impede o incremento) e
-- devolve quanto falta para a janela reiniciar. Duas chamadas simultâneas disputam a mesma linha e se serializam.
create function public.workspace_rate_limit(
  p_actor uuid, p_bucket text, p_max integer, p_window_seconds integer default 60
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare now_s bigint; start_s bigint; n integer;
begin
  if p_actor is null or p_bucket is null or length(p_bucket) not between 1 and 40
     or p_max is null or p_max not between 1 and 100000
     or p_window_seconds is null or p_window_seconds not between 1 and 3600 then
    raise exception 'invalid_rate_limit' using errcode = '22023';
  end if;
  now_s := extract(epoch from clock_timestamp())::bigint;
  start_s := now_s - (now_s % p_window_seconds);
  insert into workspace_private.rate_limits as r (actor, bucket, window_start, hits)
  values (p_actor, p_bucket, start_s, 1)
  on conflict (actor, bucket, window_start) do update set hits = r.hits + 1 where r.hits < p_max
  returning r.hits into n;
  -- Limpeza de janelas antigas, de vez em quando, sem depender de agendador.
  if random() < 0.01 then perform workspace_private.rate_limit_purge(); end if;
  if n is null then
    return jsonb_build_object('allowed', false, 'retry_after', greatest(1, start_s + p_window_seconds - now_s));
  end if;
  return jsonb_build_object('allowed', true, 'hits', n, 'retry_after', 0);
end $$;
revoke all on function workspace_private.rate_limit_purge(integer) from public, anon, authenticated;
revoke all on function public.workspace_rate_limit(uuid, text, integer, integer) from public, anon, authenticated;
grant execute on function workspace_private.rate_limit_purge(integer) to service_role;
grant execute on function public.workspace_rate_limit(uuid, text, integer, integer) to service_role;
