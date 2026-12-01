-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- cancel_restatement(p_id uuid, p_reason text)
CREATE OR REPLACE FUNCTION public.cancel_restatement(p_id uuid, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not (public.has_capability('finance.view') and public.has_capability('payment.approve')) then
    raise exception 'Cancelling a correction needs the trust account and Approve a payment.' using errcode = '42501';
  end if;
  if length(btrim(coalesce(p_reason, ''))) < 5 then
    raise exception 'Say why the correction is being cancelled.' using errcode = '22023';
  end if;
  update public.payment_restatements
     set status = 'cancelled', cancelled_at = public.raptor_now(), cancelled_by = auth.uid(), cancel_reason = btrim(p_reason)
   where id = p_id and status = 'proposed';
  if not found then raise exception 'Only a correction still waiting for approval can be cancelled.' using errcode = '22023'; end if;
  insert into public.payment_restatement_events (restatement_id, at, by_id, action, detail)
  values (p_id, public.raptor_now(), auth.uid(), 'cancelled', jsonb_build_object('reason', btrim(p_reason)));
end $function$;
