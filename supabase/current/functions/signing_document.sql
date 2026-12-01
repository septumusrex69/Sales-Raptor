-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- signing_document(p_token text)
CREATE OR REPLACE FUNCTION public.signing_document(p_token text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select to_jsonb(x) from (
    select r.title, r.body, r.page_setup, r.blanks, r.filled, r.signer_name, r.state, r.signed_at,
           r.signature_png, r.initials_png, r.signed_name, r.mode
      from public.signing_requests r
     where r.token = p_token and (r.expires_at is null or r.expires_at > now())
  ) x;
$function$;
