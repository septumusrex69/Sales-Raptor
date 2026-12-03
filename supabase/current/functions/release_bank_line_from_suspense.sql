-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- release_bank_line_from_suspense(p_line uuid)
CREATE OR REPLACE FUNCTION public.release_bank_line_from_suspense(p_line uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.may_approve_payment() then
    raise exception 'You are not allowed to move a receipt out of suspense.' using errcode = '42501';
  end if;
  update public.bank_statement_lines
     set suspended_at = null, suspended_by = null, suspended_by_name = null, suspense_note = null
   where id = p_line and status = 'unallocated';
end $function$;
