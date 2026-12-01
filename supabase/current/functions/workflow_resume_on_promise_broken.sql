-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- workflow_resume_on_promise_broken()
CREATE OR REPLACE FUNCTION public.workflow_resume_on_promise_broken()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_version uuid;
begin
  if new.status = 'broken' and coalesce(old.status, '') <> 'broken' then
    /* 'promise' ONLY: a broken promise says nothing about a dispute the firm has still to answer. */
    perform public.workflow_resume_account(new.account_id, 'promise_broken', 'promise');

    v_version := public.section_129_version();
    if v_version is not null
       and not exists (
         select 1 from public.workflow_runs r
           join public.workflow_versions rv on rv.id = r.version_id
          where r.account_id = new.account_id
            and rv.workflow_id = (select workflow_id from public.workflow_versions where id = v_version))
       and not exists (
         select 1 from public.promises_to_pay p
          where p.account_id = new.account_id and p.id <> new.id and p.status in ('open', 'defaulted'))
       and not exists (
         select 1 from public.account_queries q
          where q.account_id = new.account_id and q.kind = 'dispute' and q.status <> 'closed')
       and exists (
         select 1 from public.debtor_accounts a where a.id = new.account_id and a.ended_as is null)
    then
      insert into public.workflow_runs (account_id, version_id, started_on, started_by)
      values (new.account_id, v_version, public.raptor_today(), new.resolved_by);
    end if;
  end if;
  return new;
end $function$;
