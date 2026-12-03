-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- reject_payments(p_payments uuid[], p_reason text, p_not_a_receipt boolean)
CREATE OR REPLACE FUNCTION public.reject_payments(p_payments uuid[], p_reason text, p_not_a_receipt boolean DEFAULT false)
 RETURNS TABLE(rejected integer, skipped integer, problems text[])
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_id uuid;
  v_problems text[] := array[]::text[];
begin
  if not public.may_approve_payment() then
    raise exception 'You are not allowed to reject payments.' using errcode = '42501';
  end if;
  rejected := 0; skipped := 0;
  foreach v_id in array coalesce(p_payments, array[]::uuid[]) loop
    begin
      perform public.reject_payment(v_id, p_reason, p_not_a_receipt);
      rejected := rejected + 1;
    exception when others then
      skipped := skipped + 1;
      v_problems := array_append(v_problems, sqlerrm);
    end;
  end loop;
  problems := v_problems;
  return next;
end $function$;
