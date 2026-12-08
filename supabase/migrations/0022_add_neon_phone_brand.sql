-- Add NEON to the supported phone-brand catalog.

alter table public.tickets drop constraint if exists tickets_phone_brand_check;
alter table public.tickets add constraint tickets_phone_brand_check check (
  phone_brand is null or phone_brand in ('TECNO','INFINIX','REDMI','VIVO','OPPO','VILLAON','LENIX','ITEL','SAMSUNG','ZTE','REALME','HONOR','NEON','OTHER')
);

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
  if v_brand is not null and v_brand not in ('TECNO','INFINIX','REDMI','VIVO','OPPO','VILLAON','LENIX','ITEL','SAMSUNG','ZTE','REALME','HONOR','NEON','OTHER') then raise exception 'INVALID_PHONE_BRAND'; end if;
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
