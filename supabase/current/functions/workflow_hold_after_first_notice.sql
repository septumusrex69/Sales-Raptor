-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- workflow_hold_after_first_notice()
CREATE OR REPLACE FUNCTION public.workflow_hold_after_first_notice()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_run public.workflow_runs%rowtype;
  v_promise uuid;
begin
  if new.state not in ('sent', 'failed', 'skipped') or old.state in ('sent', 'failed', 'skipped') then
    return new;
  end if;
  select * into v_run from public.workflow_runs where id = new.run_id;
  if v_run.state <> 'running' then return new; end if;
  if not exists (select 1 from public.workflow_nodes n where n.version_id = v_run.version_id and n.statutory) then
    return new;
  end if;
  if exists (select 1 from public.workflow_run_steps s
              where s.run_id = new.run_id and s.id <> new.id
                and s.state in ('pending', 'held') and s.due_on <= new.due_on) then
    return new;
  end if;
  select p.id into v_promise from public.promises_to_pay p
   where p.account_id = v_run.account_id and p.status in ('open', 'defaulted')
   order by p.created_at desc limit 1;
  if v_promise is null then return new; end if;
  perform public.workflow_hold_account(v_run.account_id, 'promise', 'A promise to pay was made', v_promise);
  return new;
end $function$;
