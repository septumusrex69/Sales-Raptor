-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- account_query_stage_log()
CREATE OR REPLACE FUNCTION public.account_query_stage_log()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if tg_op = 'INSERT' or new.stage is distinct from old.stage or new.status is distinct from old.status then
    insert into public.account_query_stages (query_id, stage, status, at)
    values (new.id, new.stage, new.status,
            case when tg_op = 'INSERT' then coalesce(new.raised_at, public.raptor_now()) else public.raptor_now() end);
  end if;
  return new;
end $function$;
