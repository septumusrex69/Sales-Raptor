-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- workflow_exit_on_promise()
CREATE OR REPLACE FUNCTION public.workflow_exit_on_promise()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  /*
   * ONLY A LIVE PROMISE HOLDS. A promise recorded as already broken or cancelled is history being
   * captured, not an undertaking that should stop anything -- which is also how a seed or an
   * import of past arrangements stays harmless.
   */
  if new.status = 'open' then
    /* workflow_hold_account is the one that knows "once per run, ever": a second promise finds
       the run has already been held by one and leaves it running. */
    perform public.workflow_hold_account(
      new.account_id, 'promise', 'A promise to pay was made', new.id);
  end if;
  return new;
end $function$;
