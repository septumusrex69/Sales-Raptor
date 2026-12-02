-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- diary_priority(kind text)
CREATE OR REPLACE FUNCTION public.diary_priority(kind text)
 RETURNS smallint
 LANGUAGE sql
 IMMUTABLE STRICT
AS $function$
  select case kind
    when 'campaign'        then 5
    when 'promise_broken'  then 10
    when 'new_account'     then 20
    when 'promise_due'     then 30
    when 'callback'        then 40
    when 'dispute_chase'   then 50
    when 'no_contact'      then 55
    when 'trace'           then 60
    else 70
  end::smallint
$function$;
