-- Pré-visualização do convite antes do login: só o que a tela de convite mostra (espaço, quem convidou, e-mail convidado).
-- Mesmas recusas do inspect_invite; a Edge Function chama com service_role e o token (256 bits) é o segredo.
create or replace function public.workspace_invite_preview(p_token_hash text) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare i workspace_private.invites;w workspace_private.spaces;
begin
 if p_token_hash is null or p_token_hash!~'^[a-f0-9]{64}$' then raise exception 'invalid_invite' using errcode='42501';end if;
 select * into i from workspace_private.invites where token_hash=p_token_hash;
 if not found then raise exception 'invalid_invite' using errcode='42501';end if;
 select * into w from workspace_private.spaces where id=i.workspace_id;
 if i.used_at is not null or i.revoked_at is not null or i.expires_at<=clock_timestamp() or w.status<>'active' then raise exception 'invalid_invite' using errcode='42501';end if;
 if not exists(select 1 from public.licenses where user_id=w.owner_user_id and status='active') then raise exception 'owner_license_inactive' using errcode='42501';end if;
 return jsonb_build_object('name',w.name,'owner',(select display_name from workspace_private.members where workspace_id=w.id and role='owner'),'email',i.email);
end $$;
revoke all on function public.workspace_invite_preview(text) from public,anon,authenticated;
grant execute on function public.workspace_invite_preview(text) to service_role;
