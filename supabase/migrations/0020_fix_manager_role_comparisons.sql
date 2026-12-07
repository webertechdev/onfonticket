-- Fix manager staff RPCs where roles.name is public.app_role but the
-- previous implementation compared it directly with text variables.

create or replace function public.manager_update_staff_profile(
  p_profile_id uuid,
  p_full_name text,
  p_counter_name text,
  p_service_mode text,
  p_is_active boolean,
  p_role public.app_role
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_current_role public.app_role;
  v_current_active boolean;
  v_archived_at timestamptz;
  v_before jsonb;
  v_after jsonb;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if public.current_app_role() is distinct from 'RISK-MANAGER'::public.app_role then raise exception 'NOT_AUTHORISED'; end if;
  if p_profile_id is null then raise exception 'INVALID_PROFILE'; end if;
  if nullif(btrim(p_full_name), '') is null then raise exception 'FULL_NAME_REQUIRED'; end if;
  if p_service_mode is null or p_service_mode not in ('ALL SERVICES', 'repair', 'customer-care', 'miniloan') then raise exception 'INVALID_SERVICE_MODE'; end if;
  if p_is_active is null or p_role is null then raise exception 'INVALID_PROFILE_DETAILS'; end if;

  perform pg_advisory_xact_lock(hashtext('onfon_staff_account_management'));

  select r.name, p.is_active, p.archived_at,
         jsonb_build_object('full_name', p.full_name, 'counter_name', p.counter_name,
           'service_mode', p.service_mode, 'is_active', p.is_active,
           'role_id', p.role_id, 'archived_at', p.archived_at)
    into v_current_role, v_current_active, v_archived_at, v_before
  from public.profiles p
  join public.roles r on r.id = p.role_id
  where p.id = p_profile_id
  for update of p;

  if v_before is null then raise exception 'PROFILE_NOT_FOUND'; end if;
  if v_archived_at is not null then raise exception 'PROFILE_ARCHIVED'; end if;
  if p_is_active is distinct from v_current_active or p_role is distinct from v_current_role then
    raise exception 'USE_ACCOUNT_MANAGEMENT_ACTION';
  end if;

  update public.profiles
  set full_name = btrim(p_full_name),
      counter_name = nullif(btrim(coalesce(p_counter_name, '')), ''),
      service_mode = p_service_mode,
      updated_at = now()
  where id = p_profile_id;

  select jsonb_build_object('full_name', full_name, 'counter_name', counter_name,
    'service_mode', service_mode, 'is_active', is_active, 'role_id', role_id,
    'archived_at', archived_at)
    into v_after
  from public.profiles where id = p_profile_id;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, previous_values, new_values)
  values (auth.uid(), 'STAFF_PROFILE_UPDATED', 'PROFILE', p_profile_id::text, v_before, v_after);
end;
$$;

grant execute on function public.manager_update_staff_profile(uuid,text,text,text,boolean,public.app_role) to authenticated;

create or replace function public.manager_manage_staff_account(
  p_profile_id uuid,
  p_action text,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_before jsonb;
  v_after jsonb;
  v_role_name public.app_role;
  v_is_active boolean;
  v_archived_at timestamptz;
  v_manager_count integer;
  v_target_role_id uuid;
  v_new_role public.app_role;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if public.current_app_role() is distinct from 'RISK-MANAGER'::public.app_role then raise exception 'NOT_AUTHORISED'; end if;
  if p_profile_id is null then raise exception 'INVALID_PROFILE'; end if;
  if p_action is null or p_action not in ('suspend', 'reactivate', 'archive', 'promote', 'demote') then raise exception 'INVALID_ACTION'; end if;
  if nullif(btrim(p_reason), '') is null then raise exception 'REASON_REQUIRED'; end if;

  perform pg_advisory_xact_lock(hashtext('onfon_staff_account_management'));

  select r.name, p.is_active, p.archived_at,
         jsonb_build_object('full_name', p.full_name, 'role', r.name,
           'is_active', p.is_active, 'archived_at', p.archived_at,
           'archived_reason', p.archived_reason)
    into v_role_name, v_is_active, v_archived_at, v_before
  from public.profiles p
  join public.roles r on r.id = p.role_id
  where p.id = p_profile_id
  for update of p;

  if v_before is null then raise exception 'PROFILE_NOT_FOUND'; end if;
  if v_archived_at is not null then raise exception 'PROFILE_ARCHIVED'; end if;
  if p_action = 'reactivate' and v_is_active then raise exception 'PROFILE_ALREADY_ACTIVE'; end if;
  if p_action in ('suspend', 'archive') and not v_is_active then raise exception 'PROFILE_ALREADY_INACTIVE'; end if;
  if p_action = 'promote' and v_role_name = 'RISK-MANAGER'::public.app_role then raise exception 'ALREADY_RISK_MANAGER'; end if;
  if p_action = 'demote' and v_role_name = 'RISK-OFFICER'::public.app_role then raise exception 'ALREADY_RISK_OFFICER'; end if;

  if v_role_name = 'RISK-MANAGER'::public.app_role and p_action in ('suspend', 'archive', 'demote') then
    select count(*) into v_manager_count
    from public.profiles p join public.roles r on r.id = p.role_id
    where r.name = 'RISK-MANAGER'::public.app_role and p.is_active = true and p.archived_at is null;
    if v_manager_count <= 1 then raise exception 'LAST_ACTIVE_MANAGER'; end if;
  end if;

  if p_action in ('promote', 'demote') then
    v_new_role := case when p_action = 'promote' then 'RISK-MANAGER'::public.app_role else 'RISK-OFFICER'::public.app_role end;
    select id into v_target_role_id from public.roles where name = v_new_role;
    if v_target_role_id is null then raise exception 'ROLE_NOT_FOUND'; end if;
    update public.profiles set role_id = v_target_role_id, updated_at = now() where id = p_profile_id;
  elsif p_action = 'suspend' then
    update public.profiles set is_active = false, updated_at = now() where id = p_profile_id;
  elsif p_action = 'reactivate' then
    update public.profiles set is_active = true, updated_at = now() where id = p_profile_id;
  elsif p_action = 'archive' then
    update public.profiles set is_active = false, archived_at = now(), archived_reason = btrim(p_reason), updated_at = now() where id = p_profile_id;
  end if;

  select jsonb_build_object('full_name', p.full_name, 'role', r.name,
    'is_active', p.is_active, 'archived_at', p.archived_at,
    'archived_reason', p.archived_reason)
    into v_after
  from public.profiles p join public.roles r on r.id = p.role_id
  where p.id = p_profile_id;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, reason, previous_values, new_values)
  values (auth.uid(), 'STAFF_ACCOUNT_' || upper(p_action), 'PROFILE', p_profile_id::text,
    btrim(p_reason), v_before, v_after);
end;
$$;

grant execute on function public.manager_manage_staff_account(uuid,text,text) to authenticated;
