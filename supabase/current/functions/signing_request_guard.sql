-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- signing_request_guard()
CREATE OR REPLACE FUNCTION public.signing_request_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_open constant text[] := array['lead_id', 'deal_id', 'mandate', 'filled'];
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.state is distinct from 'sent'
       or new.signed_at is not null or new.signature_png is not null or new.initials_png is not null
       or new.signed_name is not null or new.signed_ip is not null or new.signed_agent is not null
       or new.declined_reason is not null or new.fee_charged_at is not null or new.copy_sent_at is not null then
      raise exception 'A document is sent out unsigned. Only the person it was sent to signs it.'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if old.state is distinct from 'sent' then
    raise exception 'That document has been answered. It is a record now and cannot be changed.'
      using errcode = '42501';
  end if;
  if (to_jsonb(new) - v_open) is distinct from (to_jsonb(old) - v_open) then
    raise exception 'A document that has been sent out cannot be changed. Send a new one.'
      using errcode = '42501';
  end if;
  -- THE TERMS ARE ATTACHED ONCE, straight after the request is made. Changed later they would be
  -- terms the signer never saw, applied to the client the moment they sign.
  if old.mandate is not null or old.lead_id is not null or old.deal_id is not null then
    raise exception 'The terms on that document are already set. Send a new one.'
      using errcode = '42501';
  end if;
  return new;
end $function$;
