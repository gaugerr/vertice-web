create or replace function workspace_private.purge_space(target uuid) returns void language plpgsql security invoker set search_path='' as $$
declare t text;pending text[];n int;pass int:=0;
begin
 -- Ordem das chaves estrangeiras varia por tabela: repete até não restar linha em nenhuma.
 loop
  pass:=pass+1;pending:='{}';
  for t in select c.table_name from information_schema.columns c join information_schema.tables x on x.table_schema=c.table_schema and x.table_name=c.table_name and x.table_type='BASE TABLE' where c.table_schema='public' and c.column_name='workspace_id' and c.table_name<>'workspace_heads' loop
   begin
    execute format('delete from public.%I where workspace_id=$1',t) using target;
   exception when foreign_key_violation then pending:=pending||t;
   end;
  end loop;
  exit when pending='{}';
  if pass>10 then raise exception 'purge_incomplete' using errcode='23503';end if;
 end loop;
 delete from workspace_private.operations where workspace_id=target;
 delete from workspace_private.changes where workspace_id=target;
 delete from workspace_private.invites where workspace_id=target;
 delete from workspace_private.members where workspace_id=target;
 delete from public.workspace_heads where workspace_id=target;
 delete from workspace_private.spaces where id=target;
end $$;
revoke all on function workspace_private.purge_space(uuid) from public,anon,authenticated;
grant execute on function workspace_private.purge_space(uuid) to service_role;
-- Encerrar o espaço compartilhado apaga o espaço e todos os dados dele (antes: status closed, linha do titular ficava ativa e o índice one_active_shared_space impedia criar outro).
-- Corpo copiado de 20261202130000_shared_owner_license_error.sql; só muda a ação close. Espaços já encerrados são apagados ao aplicar.
create or replace function workspace_private.workspace_command_ledger_base(p_actor uuid,p_action text,p_input jsonb default '{}'::jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare actor_email text;actor_name text;own_license boolean;w workspace_private.spaces;m workspace_private.members;i workspace_private.invites;source workspace_private.spaces;
 target uuid;op jsonb;opid uuid;hashed text;done workspace_private.operations;item jsonb;entity text;rid text;actual bigint;expected bigint;records jsonb:='[]';rowdata jsonb;changed jsonb:='[]';response jsonb;batch jsonb;all_batches jsonb;seen jsonb:='{}';cols text;newrevision bigint;previous bigint;selected text[];batches_count int;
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
     perform workspace_private.put_record(target,entity,rowdata->>'id',rowdata);changed:=changed||jsonb_build_array(jsonb_build_object('entity',entity,'id',rowdata->>'id'));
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
  for item in select value from jsonb_array_elements(op->'changes') loop
   if item->>'entity' in ('finance_payments','finance_goal_contributions') and not exists(select 1 from jsonb_array_elements(coalesce(op->'guards','[]')||(op->'changes')) g where g->>'entity'=case when item->>'entity'='finance_payments' then 'finance_entries' else 'finance_goals' end and g->>'id'=case when item->>'entity'='finance_payments' then item->'body'->>'entry_id' else item->'body'->>'goal_id' end) then raise exception 'parent_guard_required';end if;
  end loop;
  for item in select value from jsonb_array_elements(op->'changes') order by array_position(workspace_private.entity_names(),value->>'entity') loop
   entity:=item->>'entity';rid:=item->>'id';if seen ? (entity||'/'||rid) then raise exception 'duplicate_change';end if;seen:=seen||jsonb_build_object(entity||'/'||rid,true);
   perform workspace_private.put_record(target,entity,rid,item->'body');changed:=changed||jsonb_build_array(jsonb_build_object('entity',entity,'id',rid));
  end loop;
  for item in select value from jsonb_array_elements(coalesce(op->'guards','[]')) loop
   entity:=item->>'entity';rid:=item->>'id';if not seen ? (entity||'/'||rid) then
    execute format('update public.%I set updated_at=clock_timestamp() where workspace_id=$1 and id::text=$2',entity) using target,rid;
    changed:=changed||jsonb_build_array(jsonb_build_object('entity',entity,'id',rid));seen:=seen||jsonb_build_object(entity||'/'||rid,true);
   end if;
  end loop;
 end if;
 for item in select distinct value from jsonb_array_elements(changed) loop
  entity:=item->>'entity';rid:=item->>'id';execute format('select to_jsonb(t) from public.%I t where workspace_id=$1 and id::text=$2',entity) into rowdata using target,rid;
  records:=records||jsonb_build_array(jsonb_build_object('entity',entity,'id',rid,'body',rowdata));
 end loop;
 update workspace_private.spaces set revision=revision+1 where id=target returning revision into newrevision;
 update public.workspace_heads set revision=newrevision where workspace_id=target;
 response:=jsonb_build_object('revision',newrevision,'records',records);
 insert into workspace_private.changes values(target,newrevision,opid,records);
 insert into workspace_private.operations values(target,opid,p_actor,hashed,response);
 return response;
end $$;

-- Limpeza única dos espaços compartilhados já encerrados.
select workspace_private.purge_space(id) from workspace_private.spaces where kind='shared' and status='closed';
