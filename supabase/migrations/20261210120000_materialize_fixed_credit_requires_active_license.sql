-- materialize_fixed_credit gravava sem exigir espaço ativo nem licença ativa do titular (as outras escritas exigem).
-- Só acrescenta a checagem; corpo e permissões (service_role) inalterados. `create or replace` preserva os grants.
set local lock_timeout = '3s';
set local statement_timeout = '30s';
create or replace function workspace_private.materialize_fixed_credit(p_actor uuid, p_input jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare target uuid; opid uuid; w workspace_private.spaces; m workspace_private.members; done workspace_private.operations;
 hashed text; actor_email text; month date; body jsonb; dead boolean; inserted text; rowdata jsonb; newrevision bigint; response jsonb;
begin
 select lower(btrim(a.identity_data->>'email')) into actor_email from auth.identities a join auth.users u on u.id=a.user_id where a.user_id=p_actor and a.provider='google' and a.identity_data->>'email_verified'='true' and u.email_confirmed_at is not null limit 1;
 if actor_email is null then raise exception 'verified_identity_required' using errcode='28000';end if;
 perform set_config('vertice.actor',p_actor::text,true);
 target:=(p_input->>'workspace_id')::uuid; opid:=(p_input->>'operation_id')::uuid;
 select * into w from workspace_private.spaces where id=target for update;
 select * into m from workspace_private.members where workspace_id=target and user_id=p_actor and active;
 if w.id is null or m.user_id is null or (w.status='closed' and w.owner_user_id<>p_actor) then raise exception 'removed' using errcode='42501';end if;
 -- Mesma regra das demais escritas (workspace_command_ledger_base): espaço ativo e licença ativa do titular.
 if w.status<>'active' or not exists(select 1 from public.licenses where user_id=w.owner_user_id and status='active') then raise exception 'forbidden' using errcode='42501';end if;
 if (p_input->>'generation')::int is distinct from m.generation then raise exception 'generation' using errcode='42501';end if;
 hashed:=encode(sha256(convert_to(p_input::text,'UTF8')),'hex');
 select * into done from workspace_private.operations where workspace_id=target and id=opid;
 if found then if done.digest<>hashed or done.actor_id<>p_actor then raise exception 'operation_reused' using errcode='23505';end if;return done.result;end if;
 month:=to_date(p_input->>'competence_month','YYYY-MM');
 if coalesce(p_input->>'time_zone','')='' then raise exception 'time_zone_required' using errcode='22023';end if;
 -- competência corrente pelo fuso IANA do dispositivo (mesma convenção de data local do aplicativo)
 if month<>date_trunc('month',now() at time zone (p_input->>'time_zone'))::date then
  response:=jsonb_build_object('status','not_current');
 else
  body:=workspace_private.fixed_credit_row(target,p_input->>'account_id',month);
  if body is null then
   response:=jsonb_build_object('status','not_eligible');
  else
   select (deleted_at is not null) into dead from public.finance_entries where workspace_id=target and fixed_account_id=p_input->>'account_id' and competence_month=month;
   if found then
    response:=jsonb_build_object('status',case when dead then 'tombstoned' else 'exists' end);
   else
    insert into public.finance_entries(workspace_id,id,source,kind,name,competence_month,reference_date,planned_amount_cents,settlement_discount_cents,category_id,payment_method_id,observation,fixed_account_id,fixed_version_id,shopping_list_id,extra)
    select target,body->>'id','fixed','expense',x.name,x.competence_month,x.reference_date,x.planned_amount_cents,0,x.category_id,x.payment_method_id,x.observation,x.fixed_account_id,x.fixed_version_id,null,'{}'::jsonb
    from jsonb_to_record(body) x(name text,competence_month date,reference_date date,planned_amount_cents bigint,category_id text,payment_method_id text,observation text,fixed_account_id text,fixed_version_id text)
    on conflict do nothing returning id into inserted;
    if inserted is null then
     response:=jsonb_build_object('status','exists');
    else
     select to_jsonb(t) into rowdata from public.finance_entries t where t.workspace_id=target and t.id=inserted;
     newrevision:=workspace_private.publish_revision(target,opid,jsonb_build_array(jsonb_build_object('entity','finance_entries','id',inserted,'body',rowdata)));
     response:=jsonb_build_object('status','inserted','revision',newrevision,'records',jsonb_build_array(jsonb_build_object('entity','finance_entries','id',inserted,'body',rowdata)));
    end if;
   end if;
  end if;
 end if;
 insert into workspace_private.operations values(target,opid,p_actor,hashed,response);
 return response;
end $$;
