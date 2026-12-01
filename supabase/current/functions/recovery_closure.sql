-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- recovery_closure(p_ended_as text, p_status text, p_write_off_reason text)
CREATE OR REPLACE FUNCTION public.recovery_closure(p_ended_as text, p_status text, p_write_off_reason text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select case
    when p_ended_as is not null then p_ended_as
    when coalesce(p_status, '') ~* 'withdr' or coalesce(p_write_off_reason, '') ~* 'withdr' then 'withdrawn'
    when coalesce(p_write_off_reason, '') ~* 'paid\s*in\s*full' then 'paid_up'
    when coalesce(p_write_off_reason, '') ~* '^\s*settled' then 'settled'
    else 'written_off'
  end
$function$;
