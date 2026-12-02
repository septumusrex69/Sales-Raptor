-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- signing_open(p_token text)
CREATE OR REPLACE FUNCTION public.signing_open(p_token text)
 RETURNS TABLE(title text, body jsonb, signer_name text, state text, signed_at timestamp with time zone, signature_png text, initials_png text, signed_name text)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select r.title, r.body, r.signer_name, r.state, r.signed_at,
         r.signature_png, r.initials_png, r.signed_name
    from public.signing_requests r
   where r.token = p_token
     and (r.expires_at is null or r.expires_at > now())
$function$;
