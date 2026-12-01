-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- cancel_client_charge(p_charge uuid, p_reason text)
CREATE OR REPLACE FUNCTION public.cancel_client_charge(p_charge uuid, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_c public.client_charges%rowtype;
  v_status text;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if not (public.has_capability('finance.view') and public.has_capability('payover.approve')) then
    raise exception 'Cancelling a client charge needs Approve a payover run (payover.approve).' using errcode = '42501';
  end if;
  if v_reason is null then
    raise exception 'Say why it is being cancelled.' using errcode = '22023';
  end if;
  select * into v_c from public.client_charges where id = p_charge;
  if not found then raise exception 'That charge no longer exists.' using errcode = 'P0002'; end if;
  if v_c.cancelled_at is not null then return; end if;
  if v_c.paid_at is not null then
    raise exception 'That charge has been paid. A refund is a credit, not a cancellation.'
      using errcode = '22023';
  end if;
  -- ONCE IT HAS RIDDEN AN ISSUED PAYOVER IT IS ON AN INVOICE THE CLIENT HAS, so it is not
  -- cancelled -- the payover's own rule is that a correction is a line in the NEXT run.
  if v_c.payover_run_id is not null then
    select status into v_status from public.payover_runs where id = v_c.payover_run_id;
    if not public.payover_run_is_open(coalesce(v_status, 'paid')) then
      raise exception 'That charge is on a payover that has already gone out. Credit it in the next run instead.'
        using errcode = '22023';
    end if;
  end if;

  update public.client_charges
     set cancelled_at = public.raptor_now(), cancelled_reason = v_reason, payover_run_id = null
   where id = p_charge;
end $function$;
