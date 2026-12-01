-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- workflow_start_on_promise()
CREATE OR REPLACE FUNCTION public.workflow_start_on_promise()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  /* Only a live one. A promise recorded already kept or already broken is history being written
     down -- an import, a correction -- and history does not send anybody an email. */
  if new.status <> 'open' then
    return new;
  end if;

  insert into public.workflow_runs (account_id, version_id, started_on, started_by)
  select new.account_id, v.id, public.raptor_today(), new.created_by
    from public.workflow_versions v
   where v.state = 'active'
     and v.trigger_kind = 'promise_due'
     and not exists (
       select 1 from public.workflow_runs r
        where r.account_id = new.account_id
          and r.version_id = v.id
          and r.state in ('running', 'held')
     );

  return new;
end $function$;
