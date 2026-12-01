-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- allocate_payment_on_insert()
CREATE OR REPLACE FUNCTION public.allocate_payment_on_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  /* allocate_payment decides for itself whether this one qualifies -- demo, reversed, before the
     cut-over. Deciding it twice is two places to change the rule. */
  perform public.allocate_payment(new.id);
  return new;
end $function$;
