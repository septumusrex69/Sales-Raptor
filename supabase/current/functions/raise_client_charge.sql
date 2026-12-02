-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- raise_client_charge(p_company uuid, p_kind text, p_description text, p_amount numeric, p_vat numeric, p_settlement text, p_account uuid, p_raised_on date)
CREATE OR REPLACE FUNCTION public.raise_client_charge(p_company uuid, p_kind text, p_description text, p_amount numeric, p_vat numeric DEFAULT 0, p_settlement text DEFAULT 'set_off'::text, p_account uuid DEFAULT NULL::uuid, p_raised_on date DEFAULT NULL::date)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_id uuid;
  v_what text := nullif(btrim(coalesce(p_description, '')), '');
begin
  /* S20 review: a charge set off changes what a payover pays -- payover.approve, with finance. */
  if not (public.has_capability('finance.view') and public.has_capability('payover.approve')) then
    raise exception 'Raising a client charge needs Approve a payover run (payover.approve).' using errcode = '42501';
  end if;
  if v_what is null then
    raise exception 'Say what the client is being charged for.' using errcode = '22023';
  end if;
  if coalesce(p_amount, 0) <= 0 then
    raise exception 'A charge is an amount the client owes, so it has to be more than nothing.'
      using errcode = '22023';
  end if;

  insert into public.client_charges (
    company_id, account_id, kind, description, amount, vat, settlement, raised_by, raised_on)
  values (
    p_company, p_account, p_kind, v_what, round(p_amount, 2), round(coalesce(p_vat, 0), 2),
    p_settlement, auth.uid(),
    coalesce(p_raised_on, public.raptor_today()))
  returning id into v_id;
  return v_id;
end $function$;
