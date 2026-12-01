-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- marketing_record_event(p_event_id text, p_resend_id text, p_type text, p_at timestamp with time zone, p_note text, p_count_click boolean)
CREATE OR REPLACE FUNCTION public.marketing_record_event(p_event_id text, p_resend_id text, p_type text, p_at timestamp with time zone, p_note text, p_count_click boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_send public.marketing_sends%rowtype;
  v_at timestamptz := coalesce(p_at, now());
begin
  select * into v_send from public.marketing_sends where resend_id = p_resend_id limit 1;
  insert into public.marketing_send_events (event_id, send_id, resend_id, type, occurred_at, note)
  values (p_event_id, v_send.id, p_resend_id, p_type, v_at, left(p_note, 500))
  on conflict (event_id) do nothing;
  if not found then
    return jsonb_build_object('status', 'duplicate');
  end if;
  if v_send.id is null then
    return jsonb_build_object('status', 'unknown');
  end if;
  update public.marketing_sends s set
    sent_at = case when p_type = 'email.sent' then coalesce(s.sent_at, v_at) else s.sent_at end,
    delivered_at = case when p_type in ('email.delivered', 'email.opened', 'email.clicked')
                        then least(coalesce(s.delivered_at, v_at), v_at) else s.delivered_at end,
    delayed_at = case when p_type = 'email.delivery_delayed' then coalesce(s.delayed_at, v_at) else s.delayed_at end,
    bounced_at = case when p_type = 'email.bounced' then coalesce(s.bounced_at, v_at) else s.bounced_at end,
    complained_at = case when p_type = 'email.complained' then coalesce(s.complained_at, v_at) else s.complained_at end,
    first_opened_at = case when p_type = 'email.opened' then least(coalesce(s.first_opened_at, v_at), v_at) else s.first_opened_at end,
    open_count = s.open_count + case when p_type = 'email.opened' then 1 else 0 end,
    first_clicked_at = case when p_type = 'email.clicked' and p_count_click
                            then least(coalesce(s.first_clicked_at, v_at), v_at) else s.first_clicked_at end,
    click_count = s.click_count + case when p_type = 'email.clicked' and p_count_click then 1 else 0 end,
    state = case when p_type = 'email.bounced' then 'bounced'
                 when p_type = 'email.complained' then 'complained' else s.state end,
    error = case when p_type in ('email.bounced', 'email.complained', 'email.delivery_delayed') then left(p_note, 500) else s.error end,
    updated_at = now()
  where s.id = v_send.id;
  return jsonb_build_object('status', 'recorded', 'send_id', v_send.id, 'campaign_id', v_send.campaign_id, 'email', v_send.email);
end $function$;
