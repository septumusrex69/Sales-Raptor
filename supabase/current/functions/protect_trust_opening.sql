-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- protect_trust_opening()
CREATE OR REPLACE FUNCTION public.protect_trust_opening()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  if (new.trust_opening_balance, new.trust_opening_date) is distinct from (old.trust_opening_balance, old.trust_opening_date)
     and coalesce(current_setting('raptor.trust_opening', true), '') <> 'on' then
    new.trust_opening_balance := old.trust_opening_balance;
    new.trust_opening_date := old.trust_opening_date;
  end if;
  return new;
end;
$function$;
