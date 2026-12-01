-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- signing_accept(p_token text, p_name text, p_agent text)
CREATE OR REPLACE FUNCTION public.signing_accept(p_token text, p_name text, p_agent text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_typed text := trim(coalesce(p_name, ''));
  v_rows integer;
begin
  update public.signing_requests r
     set state = 'signed',
         signed_at = now(),
         signed_name = coalesce(nullif(v_typed, ''), r.signer_name),
         signed_agent = left(coalesce(p_agent, ''), 400),
         body = r.body || jsonb_build_array(jsonb_build_object(
           'kind', 'paragraph',
           'spans', jsonb_build_array(jsonb_build_object('text',
             'Confirmed and accepted online'
             || coalesce(' by ' || nullif(coalesce(nullif(v_typed, ''), r.signer_name), ''), '')
             || coalesce(', from the link sent to ' || nullif(coalesce(r.sent_to, r.signer_email), ''), '')
             || ', on ' || to_char(now() at time zone 'Africa/Johannesburg', 'FMDD FMMonth YYYY "at" HH24:MI'), 'bold', true))))
   where r.token = p_token and r.state = 'sent' and r.mode = 'accept'
     and (r.expires_at is null or r.expires_at > now());
  get diagnostics v_rows = row_count;
  return v_rows > 0;
end;
$function$;
