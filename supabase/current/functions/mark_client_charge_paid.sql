-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- mark_client_charge_paid(p_charge uuid, p_reference text, p_paid_at timestamp with time zone)
CREATE OR REPLACE FUNCTION public.mark_client_charge_paid(p_charge uuid, p_reference text DEFAULT NULL::text, p_paid_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_c public.client_charges%rowtype;
begin
  if not (public.has_capability('finance.view') and public.has_capability('payover.pay')) then
    raise exception 'Marking a charge paid needs Mark a payover or refund paid (payover.pay).' using errcode = '42501';
  end if;
  select * into v_c from public.client_charges where id = p_charge;
  if not found then raise exception 'That charge no longer exists.' using errcode = 'P0002'; end if;
  if v_c.cancelled_at is not null then
    raise exception 'That charge was cancelled.' using errcode = '22023';
  end if;
  -- A CHARGE TAKEN OFF A PAYOVER IS ALREADY SETTLED, and recording a payment for it as well would
  -- have the client pay twice -- once in money and once in a payover they did not receive.
  if v_c.payover_run_id is not null then
    raise exception 'That charge comes off a payover, so the client does not pay it separately.'
      using errcode = '22023';
  end if;
  if v_c.paid_at is not null then return; end if;

  update public.client_charges
     set paid_at = coalesce(p_paid_at, public.raptor_now()),
         paid_reference = nullif(btrim(coalesce(p_reference, '')), '')
   where id = p_charge;
end $function$;
