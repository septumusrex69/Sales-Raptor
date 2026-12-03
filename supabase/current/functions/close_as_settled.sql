-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- close_as_settled(p_id uuid)
CREATE OR REPLACE FUNCTION public.close_as_settled(p_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_s record;
begin
  select * into v_s from public.account_settlement(
    (select account_id from public.account_settlements where id = p_id)) where id = p_id;
  if not found then
    raise exception 'That offer is not the live one on its account.' using errcode = 'P0002';
  end if;
  if v_s.status <> 'approved' then
    raise exception 'Only an approved settlement can be paid.' using errcode = '22023';
  end if;
  if v_s.paid_toward < v_s.amount then
    raise exception 'R % of R % has reached the trust account. A part payment does not settle it.',
      to_char(v_s.paid_toward, 'FM999999990.00'), to_char(v_s.amount, 'FM999999990.00')
      using errcode = '22023';
  end if;
  update public.account_settlements
     set status = 'paid', closed_by = auth.uid(), closed_at = public.raptor_now(),
         closed_reason = 'Paid in full by ' || to_char(v_s.expires_on, 'DD Mon YYYY')
   where id = p_id;
  perform public.settle_account(v_s.account_id, 'settled',
    'Settlement of R' || to_char(v_s.amount, 'FM999999990.00') || ' paid, approved by the client ('
      || v_s.approval_evidence || ')');
end
$function$;
