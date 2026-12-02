-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- whatsapp_record_message(p_wa_message_id text, p_direction text, p_msisdn text, p_business_number text, p_body text, p_kind text, p_document_name text, p_at timestamp with time zone)
CREATE OR REPLACE FUNCTION public.whatsapp_record_message(p_wa_message_id text, p_direction text, p_msisdn text, p_business_number text, p_body text, p_kind text, p_document_name text, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_msisdn text := regexp_replace(coalesce(p_msisdn, ''), '\D', '', 'g');
  v_business text := nullif(regexp_replace(coalesce(p_business_number, ''), '\D', '', 'g'), '');
  v_clerk uuid;
  v_clerk_name text;
  v_account uuid;
  v_id uuid;
begin
  if p_wa_message_id is null or p_wa_message_id = '' or v_msisdn = '' then
    raise exception 'A WhatsApp message needs its id and a number.' using errcode = '22023';
  end if;
  select id into v_id from public.whatsapp_messages where wa_message_id = p_wa_message_id;
  if found then
    return jsonb_build_object('id', v_id, 'duplicate', true);
  end if;

  if v_business is not null then
    select p.id, p.name into v_clerk, v_clerk_name from public.profiles p
     where public.wa_number_key(p.whatsapp) = public.wa_number_key(v_business)
     order by (p.status = 'Active') desc, p.created_at limit 1;
  end if;
  v_account := public.whatsapp_match_account(v_msisdn, v_clerk);
  if v_clerk is null and v_account is not null then
    select p.id, p.name into v_clerk, v_clerk_name from public.debtor_accounts a
      join public.profiles p on p.id = a.assigned_to where a.id = v_account;
  end if;

  if p_direction = 'outbound' then
    update public.whatsapp_messages m
       set wa_message_id = p_wa_message_id, body = coalesce(nullif(p_body, ''), m.body),
           business_number = coalesce(v_business, m.business_number)
     where m.id = (
       select r.id from public.whatsapp_messages r
        where r.source = 'raptor' and r.wa_message_id is null
          and right(r.msisdn, 9) = public.wa_number_key(v_msisdn)
          and (v_clerk is null or r.clerk_id = v_clerk)
          and r.occurred_at between p_at - interval '15 minutes' and p_at + interval '2 minutes'
        order by r.occurred_at desc limit 1 for update skip locked)
     returning m.id, m.account_id into v_id, v_account;
    if found then
      return jsonb_build_object('id', v_id, 'account_id', v_account, 'clerk_id', v_clerk, 'adopted', true);
    end if;
  end if;

  insert into public.whatsapp_messages (account_id, direction, msisdn, body, kind, document_name, source,
    wa_message_id, business_number, clerk_id, clerk_name, status, occurred_at)
  values (v_account, p_direction, v_msisdn, coalesce(p_body, ''),
    case when p_kind in ('text', 'document', 'image', 'audio', 'video') then p_kind else 'other' end,
    p_document_name, case when p_direction = 'inbound' then 'debtor' else 'app' end,
    p_wa_message_id, v_business, v_clerk, v_clerk_name,
    case when p_direction = 'inbound' then 'received' else 'sent' end, coalesce(p_at, now()))
  on conflict (wa_message_id) do nothing
  returning id into v_id;
  if v_id is null then
    select id into v_id from public.whatsapp_messages where wa_message_id = p_wa_message_id;
    return jsonb_build_object('id', v_id, 'duplicate', true);
  end if;
  return jsonb_build_object('id', v_id, 'account_id', v_account, 'clerk_id', v_clerk);
end $function$;
