-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- workflow_exit_on_dispute()
CREATE OR REPLACE FUNCTION public.workflow_exit_on_dispute()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  /*
   * IN WRITING, OR IT DOES NOTHING. The firm drew this line and then closed the one gap in it
   * themselves: asked about a debtor ringing to ask for a document the firm has not got, "they
   * also have to put that in writing to request that. Then that will be a valid dispute. Because
   * they might dispute something that's not on the documentation provided."
   *
   * So a written request for papers IS a dispute, and there is one rule rather than two.
   */
  if new.kind = 'dispute' and new.in_writing then
    perform public.workflow_hold_account(
      new.account_id, 'dispute', 'A dispute was raised in writing', new.id);
  end if;
  return new;
end $function$;
