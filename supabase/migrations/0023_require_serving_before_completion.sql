-- Require a teller to start serving before a ticket can be completed.

create or replace function public.transition_ticket(
  p_ticket_id uuid,
  p_to_status public.ticket_status,
  p_reason text default null
)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_ticket public.tickets%rowtype;
  v_from public.ticket_status;
  v_now timestamptz := now();
begin
  select * into v_ticket from public.tickets where id = p_ticket_id for update;
  if not found then raise exception 'TICKET_NOT_FOUND'; end if;
  if public.current_app_role() = 'RISK-OFFICER' and p_to_status in ('CANCELLED') then raise exception 'NOT_AUTHORISED'; end if;
  if p_to_status = 'UNATTENDED' and v_ticket.call_count < 3 then raise exception 'THREE_CALLS_REQUIRED'; end if;
  if p_to_status = 'SERVING' and v_ticket.teller_id is distinct from auth.uid() then raise exception 'NOT_ASSIGNED_TELLER'; end if;
  if p_to_status = 'COMPLETED' and (v_ticket.status <> 'SERVING' or v_ticket.service_started_at is null) then raise exception 'SERVING_REQUIRED'; end if;

  v_from := v_ticket.status;
  update public.tickets
  set status = p_to_status,
      service_started_at = case when p_to_status = 'SERVING' and service_started_at is null then v_now else service_started_at end,
      service_completed_at = case when p_to_status in ('COMPLETED','UNATTENDED','CANCELLED') then coalesce(service_completed_at, v_now) else service_completed_at end,
      updated_at = v_now
  where id = p_ticket_id returning * into v_ticket;

  insert into public.ticket_history (ticket_id, from_status, to_status, event_type, actor_id, reason, metadata)
  values (p_ticket_id, v_from, p_to_status, 'STATUS_CHANGE', auth.uid(), p_reason,
          jsonb_build_object('service_started_at', v_ticket.service_started_at, 'service_completed_at', v_ticket.service_completed_at));
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, reason, previous_values, new_values)
  values (auth.uid(), 'TICKET_STATUS_CHANGED', 'ticket', p_ticket_id::text, p_reason,
          jsonb_build_object('status', v_from), jsonb_build_object('status', p_to_status, 'service_started_at', v_ticket.service_started_at, 'service_completed_at', v_ticket.service_completed_at));
  return to_jsonb(v_ticket);
end;
$$;

grant execute on function public.transition_ticket(uuid,public.ticket_status,text) to authenticated;
