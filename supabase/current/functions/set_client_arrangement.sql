-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- set_client_arrangement(p_company uuid, p_instalment numeric, p_first_due date, p_instalments integer, p_note text)
CREATE OR REPLACE FUNCTION public.set_client_arrangement(p_company uuid, p_instalment numeric, p_first_due date, p_instalments integer, p_note text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_id uuid; v_owed numeric;
begin
  if not (public.has_capability('finance.view') and public.has_capability('business.view')) then
    raise exception 'Setting up an arrangement needs both the trust and the business ticks.' using errcode = '42501';
  end if;
  if coalesce(p_instalment, 0) <= 0 or coalesce(p_instalments, 0) < 1 or p_first_due is null then
    raise exception 'Say how much each payment is, how many there are, and when the first is due.' using errcode = '22023';
  end if;
  select coalesce(sum(remaining), 0) into v_owed from public.client_owed_items(p_company);
  if v_owed <= 0 then
    raise exception 'This client owes the firm nothing, so there is nothing to arrange.' using errcode = '22023';
  end if;
  update public.client_payment_arrangements set cancelled_at = public.raptor_now(), cancelled_by = auth.uid()
   where company_id = p_company and cancelled_at is null;
  insert into public.client_payment_arrangements (company_id, instalment, first_due, instalments, note, created_by, created_at)
  values (p_company, round(p_instalment, 2), p_first_due, p_instalments, nullif(btrim(coalesce(p_note, '')), ''), auth.uid(), public.raptor_now())
  returning id into v_id;
  return v_id;
end $function$;
