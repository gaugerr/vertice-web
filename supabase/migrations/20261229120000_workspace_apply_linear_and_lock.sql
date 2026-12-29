-- M5 fase 2 e M6.
-- M5: `apply`/`copy` cresciam de forma quadrática (acúmulo de jsonb, varreduras por registro e
-- information_schema em put_record). Mesmo contrato de entrada, saída e erros.
-- M6: o espaço passa a ser bloqueado antes do snapshot das regras de crédito e série.
-- `create or replace` preserva os privilégios já concedidos.
set local lock_timeout = '3s';

-- Os registros são procurados por `id::text`; nas tabelas de id uuid isso não usava a chave primária.
create index shopping_lists_id_text on public.shopping_lists(workspace_id,(id::text));
create index shopping_categories_id_text on public.shopping_categories(workspace_id,(id::text));
create index shopping_items_id_text on public.shopping_items(workspace_id,(id::text));
create index finance_budget_months_id_text on public.finance_budget_months(workspace_id,(id::text));
create index finance_entry_series on public.finance_entries(workspace_id,(extra->>'seriesId')) where deleted_at is null;

create or replace function workspace_private.put_record(target uuid,entity text,record_id text,body jsonb) returns void language plpgsql security invoker set search_path='' as $$
declare keys text[];cols text;expressions text;sets text;exists_row boolean;
begin
 if not(entity=any(workspace_private.entity_names())) then raise exception 'invalid_entity';end if;
 body:=body-'workspace_id'-'row_version'-'created_at'-'updated_at'-'created_by'-'updated_by'-'line_total_cents';
 body:=body||jsonb_build_object('id',record_id,'workspace_id',target);
 select array_agg(k order by k) into keys from jsonb_object_keys(body) k;
 -- pg_attribute direto: a view information_schema.columns custava ~2 ms por registro.
 if exists(select 1 from unnest(keys) k where not exists(select 1 from pg_catalog.pg_attribute a where a.attrelid=format('public.%I',entity)::regclass and a.attname=k and a.attnum>0 and not a.attisdropped and a.attgenerated='')) then raise exception 'invalid_field';end if;
 select string_agg(format('%I',k),','),string_agg(format('r.%I',k),','),string_agg(format('%I=r.%I',k,k),',') filter(where k not in ('id','workspace_id')) into cols,expressions,sets from unnest(keys) k;
 execute format('select exists(select 1 from public.%I where workspace_id=$1 and id::text=$2)',entity) into exists_row using target,record_id;
 -- Função no FROM: avaliada uma vez por registro (com `(r).coluna` era uma vez por coluna).
 if exists_row then execute format('update public.%I t set %s from jsonb_populate_record(null::public.%I,$1) r where t.workspace_id=$2 and t.id::text=$3',entity,sets,entity) using body,target,record_id;
 else execute format('insert into public.%I(%s) select %s from jsonb_populate_record(null::public.%I,$1) r',entity,cols,expressions,entity) using body;end if;
end $$;

create or replace function workspace_private.workspace_command_ledger_base(p_actor uuid,p_action text,p_input jsonb default '{}'::jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare actor_email text;actor_name text;own_license boolean;w workspace_private.spaces;m workspace_private.members;i workspace_private.invites;source workspace_private.spaces;
 target uuid;op jsonb;opid uuid;hashed text;done workspace_private.operations;item jsonb;entity text;rid text;actual bigint;expected bigint;records jsonb[]:='{}';rowdata jsonb;changed jsonb[]:='{}';dup boolean;response jsonb;batch jsonb;all_batches jsonb;cols text;newrevision bigint;previous bigint;selected text[];batches_count int;
begin
 select lower(btrim(a.identity_data->>'email')),coalesce(nullif(a.identity_data->>'full_name',''),split_part(a.identity_data->>'email','@',1)) into actor_email,actor_name from auth.identities a join auth.users u on u.id=a.user_id where a.user_id=p_actor and a.provider='google' and a.identity_data->>'email_verified'='true' and u.email_confirmed_at is not null limit 1;
 if actor_email is null then raise exception 'verified_identity_required' using errcode='28000';end if;
 perform set_config('vertice.actor',p_actor::text,true);
 select exists(select 1 from public.licenses where user_id=p_actor and status='active') into own_license;
 if p_action='list' then
  perform pg_advisory_xact_lock(hashtextextended(p_actor::text,41));
  if own_license and not exists(select 1 from workspace_private.spaces where owner_user_id=p_actor and kind='personal') then
   insert into workspace_private.spaces(kind,name,owner_user_id) values('personal','Meu espaço',p_actor) returning * into w;
   insert into workspace_private.members values(w.id,p_actor,'personal','owner',true,1,actor_name,actor_email);insert into public.workspace_heads values(w.id,0);
  end if;
  return coalesce((select jsonb_agg(to_jsonb(s)||jsonb_build_object('role',a.role,'generation',a.generation,'writable',s.status='active' and exists(select 1 from public.licenses l where l.user_id=s.owner_user_id and l.status='active'))) from workspace_private.spaces s join workspace_private.members a on a.workspace_id=s.id where a.user_id=p_actor and a.active and (s.status='active' or s.owner_user_id=p_actor)),'[]');
 end if;
 if p_action='create' then
  if not own_license then raise exception 'forbidden' using errcode='42501';end if;
  perform pg_advisory_xact_lock(hashtextextended(p_actor::text,41));
  if p_input->>'workspace_id' is not null then select * into w from workspace_private.spaces where id=(p_input->>'workspace_id')::uuid and kind='shared' and owner_user_id=p_actor and status='active';if found then return to_jsonb(w);end if;end if;
  if exists(select 1 from workspace_private.members mm join workspace_private.spaces sp on sp.id=mm.workspace_id where mm.user_id=p_actor and mm.kind='shared' and mm.active and sp.status='active') then raise exception 'already_shared' using errcode='23505';end if;
  insert into workspace_private.spaces(id,kind,name,owner_user_id) values(coalesce((p_input->>'workspace_id')::uuid,gen_random_uuid()),'shared',btrim(p_input->>'name'),p_actor) returning * into w;
  insert into workspace_private.members values(w.id,p_actor,'shared','owner',true,1,actor_name,actor_email);insert into public.workspace_heads values(w.id,0);return to_jsonb(w);
 end if;
 if p_action in ('accept','inspect_invite') then
  if p_action='accept' then perform pg_advisory_xact_lock(hashtextextended(p_actor::text,41));end if;
  select * into i from workspace_private.invites where token_hash=p_input->>'token_hash';
  if not found then raise exception 'invalid_invite' using errcode='42501';end if;
  select * into w from workspace_private.spaces where id=i.workspace_id for update;
  select * into i from workspace_private.invites where id=i.id for update;
  if i.used_at is not null or i.revoked_at is not null or i.expires_at<=clock_timestamp() or w.status<>'active' then raise exception 'invalid_invite' using errcode='42501';end if;
  if i.email<>actor_email then raise exception 'wrong_account' using errcode='42501';end if;
  if not exists(select 1 from public.licenses where user_id=w.owner_user_id and status='active') then raise exception 'owner_license_inactive' using errcode='42501';end if;
  if p_action='inspect_invite' then return jsonb_build_object('workspace_id',w.id,'name',w.name,'owner',(select display_name from workspace_private.members where workspace_id=w.id and role='owner'),'email',i.email);end if;
  if exists(select 1 from workspace_private.members mm join workspace_private.spaces sp on sp.id=mm.workspace_id where mm.user_id=p_actor and mm.kind='shared' and mm.active and sp.status='active') then raise exception 'already_shared' using errcode='23505';end if;
  if (select count(*) from workspace_private.members where workspace_id=w.id and active)>=2 then raise exception 'full' using errcode='23505';end if;
  insert into workspace_private.members values(w.id,p_actor,'shared','member',true,1,actor_name,actor_email) on conflict(workspace_id,user_id) do update set active=true,generation=workspace_private.members.generation+1;
  update workspace_private.invites set used_at=clock_timestamp() where id=i.id;
  return jsonb_build_object('workspace_id',w.id);
 end if;
 target:=(p_input->>'workspace_id')::uuid;
 select * into w from workspace_private.spaces where id=target for update;
 select * into m from workspace_private.members where workspace_id=target and user_id=p_actor and active;
 if w.id is null or m.user_id is null or (w.status='closed' and w.owner_user_id<>p_actor) then raise exception 'removed' using errcode='42501';end if;
 if p_action='access' then return jsonb_build_object('member',true,'uid',p_actor,'workspace_id',w.id,'kind',w.kind,'generation',m.generation,'writable',w.status='active' and exists(select 1 from public.licenses where user_id=w.owner_user_id and status='active'),'expiresAt',(extract(epoch from clock_timestamp())*1000)::bigint+case when w.kind='shared' then 86400000 else 604800000 end);end if;
 if p_action='members' then return jsonb_build_object('members',(select jsonb_agg(to_jsonb(a)) from workspace_private.members a where workspace_id=target and active),'pending',coalesce((select jsonb_agg(jsonb_build_object('email',email,'expiresAt',(extract(epoch from expires_at)*1000)::bigint)) from workspace_private.invites where workspace_id=target and used_at is null and revoked_at is null and expires_at>now()),'[]'));end if;
 if p_action in ('remove','close','revoke_invite','invite') and w.owner_user_id<>p_actor then raise exception 'forbidden' using errcode='42501';end if;
 if p_action in ('remove','leave','close','revoke_invite') then
  if p_action='leave' and m.role='owner' then raise exception 'owner_cannot_leave' using errcode='23514';end if;
  if p_action='remove' and (p_input->>'user_id')::uuid=w.owner_user_id then raise exception 'cannot_remove_owner' using errcode='23514';end if;
  update workspace_private.invites set revoked_at=clock_timestamp() where workspace_id=target and used_at is null;
  if p_action='remove' then update workspace_private.members set active=false,generation=generation+1 where workspace_id=target and user_id=(p_input->>'user_id')::uuid and active;
  elsif p_action='leave' then update workspace_private.members set active=false,generation=generation+1 where workspace_id=target and user_id=p_actor;
  elsif p_action='close' then perform workspace_private.purge_space(target);end if;
  return jsonb_build_object('ok',true);
 end if;
 if p_action='pull' then
  previous:=coalesce((p_input->>'cursor')::bigint,0);
  select coalesce(jsonb_agg(jsonb_build_object('revision',c.revision,'operation_id',c.operation_id,'records',c.records) order by c.revision),'[]'),count(*) into all_batches,batches_count from (select * from workspace_private.changes where workspace_id=target and revision>previous order by revision limit 100) c;
  newrevision:=case when batches_count=0 then w.revision else (all_batches->(batches_count-1)->>'revision')::bigint end;
  return jsonb_build_object('revision',newrevision,'batches',all_batches,'records','[]'::jsonb,'more',newrevision<w.revision);
 end if;
 if w.status<>'active' or not exists(select 1 from public.licenses where user_id=w.owner_user_id and status='active') then raise exception 'forbidden' using errcode='42501';end if;
 if p_action='invite' then
  if w.kind<>'shared' or (select count(*) from workspace_private.members where workspace_id=target and active)>=2 then raise exception 'full' using errcode='23505';end if;
  if lower(btrim(p_input->>'email'))=actor_email then raise exception 'invalid_email' using errcode='23514';end if;
  update workspace_private.invites set revoked_at=clock_timestamp() where workspace_id=target and used_at is null;
  insert into workspace_private.invites(workspace_id,email,token_hash) values(target,lower(btrim(p_input->>'email')),p_input->>'token_hash') returning * into i;
  return jsonb_build_object('email',i.email,'expiresAt',(extract(epoch from i.expires_at)*1000)::bigint);
 end if;
 if p_action not in ('apply','copy') then raise exception 'invalid_action';end if;
 op:=case when p_action='apply' then p_input->'operation' else p_input end;opid:=case when p_action='apply' then (op->>'id')::uuid else (op->>'operation_id')::uuid end;
 if p_action='apply' and (op->>'generation')::int is distinct from m.generation then raise exception 'generation' using errcode='42501';end if;
 hashed:=encode(sha256(convert_to(op::text,'UTF8')),'hex');select * into done from workspace_private.operations where workspace_id=target and id=opid;
 if found then if done.digest<>hashed or done.actor_id<>p_actor then raise exception 'operation_reused' using errcode='23505';end if;return done.result;end if;
 if p_action='copy' then
  if w.owner_user_id<>p_actor then raise exception 'forbidden' using errcode='42501';end if;
  select * into source from workspace_private.spaces where id=(op->>'source_id')::uuid and kind='personal' and owner_user_id=p_actor for update;
  if not found then raise exception 'invalid_source';end if;
  if op->>'area' not in ('shopping','finance','both') then raise exception 'invalid_area';end if;
  foreach entity in array workspace_private.entity_names() loop
   execute format('select count(*) from public.%I where workspace_id=$1 and deleted_at is null',entity) into actual using target;
   if actual>0 then raise exception 'not_empty' using errcode='23505';end if;
  end loop;
  foreach entity in array workspace_private.entity_names() loop
   if op->>'area'='both' or (op->>'area'='shopping' and entity like 'shopping_%') or (op->>'area'='finance' and entity like 'finance_%') then
    for rowdata in execute format('select to_jsonb(t) from public.%I t where workspace_id=$1 and deleted_at is null',entity) using source.id loop
     perform workspace_private.put_record(target,entity,rowdata->>'id',rowdata);changed:=changed||jsonb_build_object('entity',entity,'id',rowdata->>'id');
    end loop;
   end if;
  end loop;
 else
  if (op->>'generation')::int is distinct from m.generation then raise exception 'generation' using errcode='42501';end if;
  if jsonb_typeof(op->'changes')<>'array' or jsonb_array_length(op->'changes')>5000 or jsonb_array_length(op->'changes')=0 then raise exception 'invalid_changes';end if;
  for item in select value from jsonb_array_elements((op->'changes')||coalesce(op->'guards','[]')) loop
   entity:=item->>'entity';rid:=item->>'id';expected:=(item->>'expected_version')::bigint;
   if not(entity=any(workspace_private.entity_names())) or expected is null then raise exception 'invalid_entity';end if;
   execute format('select row_version from public.%I where workspace_id=$1 and id::text=$2',entity) into actual using target,rid;
   if coalesce(actual,0)<>expected then raise exception 'conflict' using errcode='40001';end if;
  end loop;
  -- Sem acumular jsonb em laço (custo quadrático): conferências e listas são feitas em conjunto.
  if exists(
   select 1 from (select case when c.value->>'entity'='finance_payments' then 'finance_entries' else 'finance_goals' end as entity,
                  case when c.value->>'entity'='finance_payments' then c.value->'body'->>'entry_id' else c.value->'body'->>'goal_id' end as id
                  from jsonb_array_elements(op->'changes') c where c.value->>'entity' in ('finance_payments','finance_goal_contributions')) parent
   where not exists(select 1 from jsonb_array_elements(coalesce(op->'guards','[]')||(op->'changes')) g where g.value->>'entity'=parent.entity and g.value->>'id'=parent.id)
  ) then raise exception 'parent_guard_required';end if;
  for item,dup in select c.value,row_number() over(partition by c.value->>'entity',c.value->>'id' order by c.ordinality)>1 from jsonb_array_elements(op->'changes') with ordinality c order by array_position(workspace_private.entity_names(),c.value->>'entity') loop
   entity:=item->>'entity';rid:=item->>'id';
   if rid is null then raise exception 'argument 1: key must not be null' using errcode='22023';end if;
   if dup then raise exception 'duplicate_change';end if;
   perform workspace_private.put_record(target,entity,rid,item->'body');changed:=changed||jsonb_build_object('entity',entity,'id',rid);
  end loop;
  -- Guardas que não são alterações: tocadas uma vez cada, na ordem recebida.
  for item in select jsonb_build_object('entity',g.value->>'entity','id',g.value->>'id') from jsonb_array_elements(coalesce(op->'guards','[]')) with ordinality g
   left join (select distinct c.value->>'entity' as entity,c.value->>'id' as id from jsonb_array_elements(op->'changes') c) c on c.entity=g.value->>'entity' and c.id=g.value->>'id'
   where c.id is null and g.value->>'id' is not null group by g.value->>'entity',g.value->>'id' order by min(g.ordinality) loop
   entity:=item->>'entity';rid:=item->>'id';
   execute format('update public.%I set updated_at=clock_timestamp() where workspace_id=$1 and id::text=$2',entity) using target,rid;
   changed:=changed||jsonb_build_object('entity',entity,'id',rid);
  end loop;
 end if;
 for item in select distinct value from jsonb_array_elements(to_jsonb(changed)) loop
  entity:=item->>'entity';rid:=item->>'id';execute format('select to_jsonb(t) from public.%I t where workspace_id=$1 and id::text=$2',entity) into rowdata using target,rid;
  records:=records||jsonb_build_object('entity',entity,'id',rid,'body',rowdata);
 end loop;
 update workspace_private.spaces set revision=revision+1 where id=target returning revision into newrevision;
 update public.workspace_heads set revision=newrevision where workspace_id=target;
 response:=jsonb_build_object('revision',newrevision,'records',to_jsonb(records));
 insert into workspace_private.changes values(target,newrevision,opid,to_jsonb(records));
 insert into workspace_private.operations values(target,opid,p_actor,hashed,response);
 return response;
end $$;

create or replace function public.workspace_command(p_actor uuid,p_action text,p_input jsonb default '{}'::jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare result jsonb; target uuid; op jsonb; e record; pre jsonb; entry_ids text[]; wallet_ids text[];
begin
 if p_action='materialize_fixed_credit' then return workspace_private.materialize_fixed_credit(p_actor,p_input);end if;
 if p_action in ('apply','copy') then
  -- M6: bloqueia o espaço (só para membro ativo) antes de ler qualquer estado; mesma ordem do ledger_base.
  perform 1 from workspace_private.spaces s join workspace_private.members m on m.workspace_id=s.id and m.user_id=p_actor and m.active
   where s.id=(p_input->>'workspace_id')::uuid for update of s;
  op:=case when p_action='apply' then p_input->'operation' else p_input end;
  if coalesce(op->>'ledger_version','')<>'2' and (
   exists(select 1 from jsonb_array_elements(coalesce(op->'changes','[]')) x where x->>'entity' in ('finance_wallets','finance_moves') or (x->'body'->'extra') <> '{}'::jsonb)
   or exists(select 1 from jsonb_array_elements(coalesce(op->'changes','[]')) x join public.finance_entries ent on ent.workspace_id=(p_input->>'workspace_id')::uuid and ent.id=case when x->>'entity'='finance_entries' then x->>'id' when x->>'entity'='finance_payments' then x->'body'->>'entry_id' end where ent.extra<>'{}'::jsonb)
   or (p_action='copy' and exists(select 1 from public.finance_wallets where workspace_id=(p_input->>'source_id')::uuid and deleted_at is null))
  ) then raise exception 'client_update_required' using errcode='23514';end if;
 end if;
 pre:=workspace_private.finance_pre_snapshot(p_action,p_input);
 result:=workspace_private.workspace_command_ledger_base(p_actor,p_action,p_input);
 if p_action not in ('apply','copy') then return result;end if;
 if p_action='apply' and not exists(select 1 from jsonb_array_elements(coalesce(op->'changes','[]')) x where x->>'entity' like 'finance_%') then return result;end if;
 target:=(p_input->>'workspace_id')::uuid;
 perform workspace_private.finance_post_check(p_action,p_input,op,pre);
 -- Every reference is scoped to the same workspace, including JSON metadata.
 select coalesce(array_agg(case when x->>'entity'='finance_entries' then x->>'id' else x->'body'->>'entry_id' end) filter(where x->>'entity' in ('finance_entries','finance_payments')),'{}'),
        coalesce(array_agg(x->>'id') filter(where x->>'entity'='finance_wallets'),'{}')
  into entry_ids,wallet_ids from jsonb_array_elements(coalesce(op->'changes','[]')) x;
 for e in select r.* from public.finance_entries r where r.workspace_id=target and r.deleted_at is null and (p_action='copy'
   or r.id in (select unnest(entry_ids)) or r.extra->>'walletId' in (select unnest(wallet_ids))) loop
  if exists(select 1 from jsonb_object_keys(e.extra) k where k not in ('walletId','seriesId','seriesKind','seriesIndex','seriesCount')) then raise exception 'Unknown entry metadata' using errcode='23514';end if;
  if e.extra ? 'walletId' and not exists(select 1 from public.finance_wallets where workspace_id=target and id=e.extra->>'walletId' and deleted_at is null) then raise exception 'Invalid wallet reference' using errcode='23503';end if;
  if e.extra ? 'seriesId' and (coalesce(e.extra->>'seriesKind','') not in ('repeat','installments') or (e.extra->>'seriesIndex')::int not between 1 and (e.extra->>'seriesCount')::int or (e.extra->>'seriesCount')::int not between 2 and 120) then raise exception 'Invalid installment series' using errcode='23514';end if;
 end loop;
 if exists(select 1 from public.finance_moves m join public.finance_wallets w on w.workspace_id=m.workspace_id and w.id=m.from_wallet_id where m.workspace_id=target and m.deleted_at is null and (w.deleted_at is not null or m.movement_date<w.opening_date)) then raise exception 'Invalid movement date or wallet' using errcode='23514';end if;
 if p_action='apply' then result:=workspace_private.finance_fixed_end_sweep(p_actor,p_input,result);end if;
 return result;
end $$;

create or replace function workspace_private.finance_post_check(p_action text, p_input jsonb, op jsonb, pre jsonb)
returns void language plpgsql security invoker set search_path='' as $$
declare target uuid; touched text[]; series text[]; rid text; r record; sid text; n int; kind text; kinds int; forms int; g record;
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
 -- Uma leitura só para todas as séries: consultar série a série era quadrático.
 for g in select e.extra->>'seriesId' as sid,count(*) as n,count(distinct e.extra->>'seriesKind') as kinds,count(distinct (e.payment_method_id='P4')) as forms,min(e.extra->>'seriesKind') as kind,
   bool_or(coalesce(e.extra->>'seriesKind','') not in ('repeat','installments')) as bad_kind,
   bool_or(left(e.id,length(e.extra->>'seriesId')+1)<>(e.extra->>'seriesId')||':') as bad_id,array_agg(e.extra) as extras
   from public.finance_entries e where e.workspace_id=target and e.deleted_at is null and e.extra->>'seriesId' in (select unnest(series))
   group by 1 order by 1 loop
  sid:=g.sid;n:=g.n;kinds:=g.kinds;forms:=g.forms;kind:=g.kind;
  if g.bad_kind then
   raise exception 'Série inválida.' using errcode='23514';
  end if;
  if kinds>1 then raise exception 'Série com tipos misturados.' using errcode='23514';end if;
  if forms>1 then raise exception 'A forma de pagamento de uma série não pode mudar entre crédito e as demais formas.' using errcode='23514';end if;
  if g.bad_id then
   raise exception 'Identificador de série inconsistente.' using errcode='23514';
  end if;
  if kind='installments' then
   if exists(select 1 from unnest(g.extras) e(extra) where ((e.extra->>'seriesCount')::int<>n or (e.extra->>'seriesIndex')::int not between 1 and n)) then
    raise exception 'Sequência de parcelas inconsistente.' using errcode='23514';
   end if;
   if (select count(distinct (e.extra->>'seriesIndex')::int) from unnest(g.extras) e(extra))<>n then
    raise exception 'Sequência de parcelas inconsistente.' using errcode='23514';
   end if;
  else
   if (select count(distinct e.extra->>'seriesCount') from unnest(g.extras) e(extra))<>1 then
    raise exception 'Posições de repetição inconsistentes.' using errcode='23514';
   end if;
   if exists(select 1 from unnest(g.extras) e(extra) where (e.extra->>'seriesIndex')::int not between 1 and (e.extra->>'seriesCount')::int) then
    raise exception 'Posições de repetição inconsistentes.' using errcode='23514';
   end if;
   -- Lacunas são permitidas em repetição (regra do domínio); só posições duplicadas são recusadas abaixo.
   if (select count(distinct (e.extra->>'seriesIndex')::int) from unnest(g.extras) e(extra))<>n then
    raise exception 'Posições de repetição inconsistentes.' using errcode='23514';
   end if;
  end if;
 end loop;
end $$;
