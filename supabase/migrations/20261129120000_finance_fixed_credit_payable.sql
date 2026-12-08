-- 20261129120000_finance_fixed_credit_payable.sql
-- Contas fixas com forma Crédito deixam de nascer reconhecidas: seguem o pagamento manual.
-- Substitui finance_post_check sem a recusa de pagamento em conta fixa de crédito.
-- Não altera dados existentes. Aplicar somente após confirmação do titular.

create or replace function workspace_private.finance_post_check(p_action text, p_input jsonb, op jsonb, pre jsonb)
returns void language plpgsql security invoker set search_path='' as $$
declare target uuid; touched text[]; series text[]; rid text; r record; sid text; n int; kind text; kinds int; forms int;
begin
 if p_action<>'apply' or op is null then return;end if;
 target:=(p_input->>'workspace_id')::uuid;
 select coalesce(array_agg(distinct v),'{}') into touched from (
   select x->>'id' v from jsonb_array_elements(coalesce(op->'changes','[]'::jsonb)) x where x->>'entity'='finance_entries'
   union
   select x->'body'->>'entry_id' v from jsonb_array_elements(coalesce(op->'changes','[]'::jsonb)) x where x->>'entity'='finance_payments'
 ) t where v is not null;
 foreach rid in array touched loop
  select * into r from public.finance_entries e where e.workspace_id=target and e.id=rid and e.deleted_at is null;
  continue when not found;
  if r.extra ? 'walletId' and r.payment_method_id='P4' then
   raise exception 'Crédito não movimenta carteira.' using errcode='23514';
  end if;
  if pre ? rid and pre->rid->>'seriesId' is not null and (pre->rid->>'credit')::boolean is distinct from (r.payment_method_id='P4') then
   raise exception 'A forma de pagamento de uma série não pode mudar entre crédito e as demais formas.' using errcode='23514';
  end if;
  if r.payment_method_id='P4' then
   if r.source='fixed' then
    null; -- conta fixa de crédito segue o pagamento manual, como as demais
   else
    if not exists(select 1 from public.finance_payments p where p.workspace_id=target and p.entry_id=rid and p.deleted_at is null and p.movement_type='payment') then
     raise exception 'Lançamento de crédito deve ser reconhecido.' using errcode='23514';
    end if;
    if exists(select 1 from public.finance_payments p where p.workspace_id=target and p.entry_id=rid and p.deleted_at is null and p.wallet_id is not null) then
     raise exception 'Crédito não movimenta carteira.' using errcode='23514';
    end if;
   end if;
  end if;
 end loop;
 select coalesce(array_agg(distinct v),'{}') into series from (
   select e.extra->>'seriesId' v from public.finance_entries e where e.workspace_id=target and e.id=any(touched) and e.extra ? 'seriesId'
   union
   select pre->i->>'seriesId' v from jsonb_object_keys(coalesce(pre,'{}'::jsonb)) i
   union
   select x->'body'->'extra'->>'seriesId' v from jsonb_array_elements(coalesce(op->'changes','[]'::jsonb)) x where x->>'entity'='finance_entries'
 ) t where v is not null;
 foreach sid in array series loop
  select count(*), count(distinct e.extra->>'seriesKind'), count(distinct (e.payment_method_id='P4')), min(e.extra->>'seriesKind')
   into n, kinds, forms, kind
   from public.finance_entries e where e.workspace_id=target and e.deleted_at is null and e.extra->>'seriesId'=sid;
  continue when n=0;
  if exists(select 1 from public.finance_entries e where e.workspace_id=target and e.deleted_at is null and e.extra->>'seriesId'=sid and coalesce(e.extra->>'seriesKind','') not in ('repeat','installments')) then
   raise exception 'Série inválida.' using errcode='23514';
  end if;
  if kinds>1 then raise exception 'Série com tipos misturados.' using errcode='23514';end if;
  if forms>1 then raise exception 'A forma de pagamento de uma série não pode mudar entre crédito e as demais formas.' using errcode='23514';end if;
  if exists(select 1 from public.finance_entries e where e.workspace_id=target and e.deleted_at is null and e.extra->>'seriesId'=sid and left(e.id,length(sid)+1)<>sid||':') then
   raise exception 'Identificador de série inconsistente.' using errcode='23514';
  end if;
  if kind='installments' then
   if exists(select 1 from public.finance_entries e where e.workspace_id=target and e.deleted_at is null and e.extra->>'seriesId'=sid
       and ((e.extra->>'seriesCount')::int<>n or (e.extra->>'seriesIndex')::int not between 1 and n)) then
    raise exception 'Sequência de parcelas inconsistente.' using errcode='23514';
   end if;
   if (select count(distinct (e.extra->>'seriesIndex')::int) from public.finance_entries e where e.workspace_id=target and e.deleted_at is null and e.extra->>'seriesId'=sid)<>n then
    raise exception 'Sequência de parcelas inconsistente.' using errcode='23514';
   end if;
  else
   if (select count(distinct e.extra->>'seriesCount') from public.finance_entries e where e.workspace_id=target and e.deleted_at is null and e.extra->>'seriesId'=sid)<>1 then
    raise exception 'Posições de repetição inconsistentes.' using errcode='23514';
   end if;
   if exists(select 1 from public.finance_entries e where e.workspace_id=target and e.deleted_at is null and e.extra->>'seriesId'=sid
       and (e.extra->>'seriesIndex')::int not between 1 and (e.extra->>'seriesCount')::int) then
    raise exception 'Posições de repetição inconsistentes.' using errcode='23514';
   end if;
   -- Lacunas são permitidas em repetição (regra do domínio); só posições duplicadas são recusadas abaixo.
   if (select count(distinct (e.extra->>'seriesIndex')::int) from public.finance_entries e where e.workspace_id=target and e.deleted_at is null and e.extra->>'seriesId'=sid)<>n then
    raise exception 'Posições de repetição inconsistentes.' using errcode='23514';
   end if;
  end if;
 end loop;
end $$;
