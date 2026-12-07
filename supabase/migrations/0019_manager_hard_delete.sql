-- ONFON manager hard delete controls.
-- Only explicitly selected operational records may be permanently deleted.
-- Ticket history and audit logs are intentionally immutable.

create or replace function public.manager_hard_delete(
  p_entity_type text,
  p_entity_id text,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_before jsonb;
  v_entity_type text := lower(trim(coalesce(p_entity_type, '')));
  v_entity_id text := trim(coalesce(p_entity_id, ''));
  v_reason text := trim(coalesce(p_reason, ''));
begin
  if public.current_app_role() <> 'RISK-MANAGER' then
    raise exception 'NOT_AUTHORISED';
  end if;

  if v_entity_id = '' or v_reason = '' then
    raise exception 'DELETE_REASON_REQUIRED';
  end if;

  -- These are the only records that the UI may permanently remove.
  -- Deleting a ticket deliberately cascades its operational assignments,
  -- print jobs, and ticket history, while the audit trail below remains.
  case v_entity_type
    when 'ticket' then
      select to_jsonb(t) into v_before
      from public.tickets t
      where t.id = v_entity_id::uuid;
      if v_before is null then raise exception 'RECORD_NOT_FOUND'; end if;
      delete from public.tickets where id = v_entity_id::uuid;

    when 'print_job' then
      select to_jsonb(p) into v_before
      from public.print_jobs p
      where p.id = v_entity_id::uuid;
      if v_before is null then raise exception 'RECORD_NOT_FOUND'; end if;
      delete from public.print_jobs where id = v_entity_id::uuid;

    when 'teller_assignment' then
      select to_jsonb(a) into v_before
      from public.teller_assignments a
      where a.id = v_entity_id::bigint;
      if v_before is null then raise exception 'RECORD_NOT_FOUND'; end if;
      delete from public.teller_assignments where id = v_entity_id::bigint;

    when 'system_setting' then
      select to_jsonb(s) into v_before
      from public.system_settings s
      where s.key = v_entity_id;
      if v_before is null then raise exception 'RECORD_NOT_FOUND'; end if;
      delete from public.system_settings where key = v_entity_id;

    else
      raise exception 'HARD_DELETE_NOT_ALLOWED';
  end case;

  insert into public.audit_logs (
    actor_id, action, entity_type, entity_id, reason, previous_values, new_values
  ) values (
    auth.uid(), 'MANAGER_HARD_DELETE', v_entity_type, v_entity_id, v_reason,
    v_before, jsonb_build_object('deleted', true)
  );

  return jsonb_build_object(
    'deleted', true,
    'entity_type', v_entity_type,
    'entity_id', v_entity_id,
    'deleted_at', now()
  );
exception
  when invalid_text_representation then
    raise exception 'INVALID_RECORD_ID';
end;
$$;

grant execute on function public.manager_hard_delete(text, text, text) to authenticated;
