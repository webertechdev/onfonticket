-- ONFON teller service details and personalized work tracking.

alter table public.tickets add column if not exists device_imei text;
alter table public.tickets add column if not exists phone_brand text;
alter table public.tickets add column if not exists teller_comments text;
alter table public.tickets add column if not exists service_started_at timestamptz;
alter table public.tickets add column if not exists service_completed_at timestamptz;
alter table public.tickets add column if not exists details_updated_at timestamptz;
alter table public.tickets add column if not exists details_updated_by uuid references auth.users(id);

alter table public.teller_assignments add column if not exists device_imei text;
alter table public.teller_assignments add column if not exists phone_brand text;
alter table public.teller_assignments add column if not exists teller_comments text;
alter table public.teller_assignments add column if not exists service_started_at timestamptz;
alter table public.teller_assignments add column if not exists service_completed_at timestamptz;

alter table public.tickets add constraint tickets_phone_brand_check check (
  phone_brand is null or phone_brand in ('TECNO','INFINIX','REDMI','VIVO','OPPO','VILLAON','LENIX','ITEL','SAMSUNG','ZTE','REALME','HONOR','OTHER')
);
alter table public.tickets add constraint tickets_device_imei_check check (
  device_imei is null or device_imei ~ '^[0-9A-Za-z /-]{4,32}$'
);

create index if not exists tickets_teller_history_idx on public.tickets (teller_id, business_date, registered_at desc);

create or replace function public.sync_teller_assignment_details()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  update public.teller_assignments
  set device_imei = new.device_imei,
      phone_brand = new.phone_brand,
      teller_comments = new.teller_comments,
      service_started_at = new.service_started_at,
      service_completed_at = new.service_completed_at
  where ticket_id = new.id and released_at is null;
  return new;
end;
$$;

drop trigger if exists tickets_sync_assignment_details on public.tickets;
create trigger tickets_sync_assignment_details
after update of device_imei, phone_brand, teller_comments, service_started_at, service_completed_at on public.tickets
for each row execute function public.sync_teller_assignment_details();

create or replace function public.update_ticket_service_details(
  p_ticket_id uuid,
  p_device_imei text,
  p_phone_brand text,
  p_teller_comments text
)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare
  v_ticket public.tickets%rowtype;
  v_before jsonb;
  v_after jsonb;
  v_imei text := nullif(btrim(p_device_imei), '');
  v_brand text := nullif(upper(btrim(p_phone_brand)), '');
  v_comments text := nullif(btrim(p_teller_comments), '');
  v_can_edit boolean;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if public.current_app_role() not in ('RISK-MANAGER','RISK-OFFICER') then raise exception 'NOT_AUTHORISED'; end if;
  if v_brand is not null and v_brand not in ('TECNO','INFINIX','REDMI','VIVO','OPPO','VILLAON','LENIX','ITEL','SAMSUNG','ZTE','REALME','HONOR','OTHER') then raise exception 'INVALID_PHONE_BRAND'; end if;
  if v_imei is not null and v_imei !~ '^[0-9A-Za-z /-]{4,32}$' then raise exception 'INVALID_IMEI'; end if;

  select * into v_ticket from public.tickets where id = p_ticket_id for update;
  if not found then raise exception 'TICKET_NOT_FOUND'; end if;
  v_can_edit := public.current_app_role() = 'RISK-MANAGER'
    or (v_ticket.teller_id = auth.uid() and v_ticket.status <> 'COMPLETED');
  if not v_can_edit then raise exception 'DETAIL_EDIT_NOT_ALLOWED'; end if;

  v_before := jsonb_build_object('device_imei', v_ticket.device_imei, 'phone_brand', v_ticket.phone_brand, 'teller_comments', v_ticket.teller_comments);
  update public.tickets
  set device_imei = v_imei,
      phone_brand = v_brand,
      teller_comments = v_comments,
      details_updated_at = now(),
      details_updated_by = auth.uid(),
      updated_at = now()
  where id = p_ticket_id
  returning * into v_ticket;
  v_after := jsonb_build_object('device_imei', v_ticket.device_imei, 'phone_brand', v_ticket.phone_brand, 'teller_comments', v_ticket.teller_comments);

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, previous_values, new_values)
  values (auth.uid(), 'TICKET_SERVICE_DETAILS_UPDATED', 'ticket', p_ticket_id::text, v_before, v_after);
  insert into public.ticket_history (ticket_id, from_status, to_status, event_type, actor_id, metadata)
  values (p_ticket_id, v_ticket.status, v_ticket.status, 'SERVICE_DETAILS_UPDATED', auth.uid(), v_after);
  return to_jsonb(v_ticket);
end;
$$;

grant execute on function public.update_ticket_service_details(uuid,text,text,text) to authenticated;

create or replace function public.transition_ticket(
  p_ticket_id uuid,
  p_to_status public.ticket_status,
  p_reason text default null
)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare v_ticket public.tickets%rowtype; v_from public.ticket_status; v_now timestamptz := now();
begin
  select * into v_ticket from public.tickets where id = p_ticket_id for update;
  if not found then raise exception 'TICKET_NOT_FOUND'; end if;
  if public.current_app_role() = 'RISK-OFFICER' and p_to_status in ('CANCELLED') then raise exception 'NOT_AUTHORISED'; end if;
  if p_to_status = 'UNATTENDED' and v_ticket.call_count < 3 then raise exception 'THREE_CALLS_REQUIRED'; end if;
  if p_to_status = 'SERVING' and v_ticket.teller_id is distinct from auth.uid() then raise exception 'NOT_ASSIGNED_TELLER'; end if;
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
