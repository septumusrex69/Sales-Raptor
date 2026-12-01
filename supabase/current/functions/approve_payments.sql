-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- approve_payments(p_payments uuid[])
CREATE OR REPLACE FUNCTION public.approve_payments(p_payments uuid[])
 RETURNS TABLE(approved integer, skipped integer, problems text[])
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_id uuid;
  v_problems text[] := array[]::text[];
begin
  if not public.may_approve_payment() then
    raise exception 'You are not allowed to approve payments.' using errcode = '42501';
  end if;
  approved := 0; skipped := 0;
  /* OLDEST FIRST (S18): a debtor's payments split in the order they were made, not the order they
     were ticked. Ids that are not payments keep their place at the end and fail as before. */
  for v_id in
    select x.id from unnest(coalesce(p_payments, array[]::uuid[])) with ordinality x(id, n)
      left join public.account_payments p on p.id = x.id
     order by p.received_at nulls last, p.created_at nulls last, p.id nulls last, x.n
  loop
    begin
      perform public.approve_payment(v_id);
      approved := approved + 1;
    exception when others then
      skipped := skipped + 1;
      v_problems := array_append(v_problems, sqlerrm);
    end;
  end loop;
  problems := v_problems;
  return next;
end $function$;
