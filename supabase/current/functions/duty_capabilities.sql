-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- duty_capabilities(p_duty text)
CREATE OR REPLACE FUNCTION public.duty_capabilities(p_duty text)
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select array(
    select c from unnest(case p_duty
      when 'reassign_accounts' then array['book.hand_out']::text[]
      when 'load_handovers' then array['handover.upload']::text[]
      when 'transfer_calls' then array[]::text[]
      else array[]::text[] end) c
    where c = any(public.duty_grantable()))
$function$;
