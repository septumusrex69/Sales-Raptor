-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- restatement_preview(p_payment uuid)
CREATE OR REPLACE FUNCTION public.restatement_preview(p_payment uuid)
 RETURNS TABLE(payment_id uuid, received_on date, amount numeric, is_backdated boolean, invoiced_in text, old_interest numeric, new_interest numeric, old_costs numeric, new_costs numeric, old_capital numeric, new_capital numeric, old_commission numeric, new_commission numeric, old_to_client numeric, new_to_client numeric, old_excess numeric, new_excess numeric, interest_posted_before numeric, interest_posted_after numeric, imported_interest_after boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare c jsonb;
begin
  if not (public.may_approve_payment() and public.has_capability('finance.view')) then
    raise exception 'You are not allowed to look at payment restatements.' using errcode = '42501';
  end if;
  c := public.restatement_compute(p_payment);
  return query
  select (e ->> 'id')::uuid, (e ->> 'day')::date, (e ->> 'amount')::numeric, (e ->> 'id')::uuid = p_payment,
         c -> 'old' -> (e ->> 'id') ->> 'run',
         (c -> 'old' -> (e ->> 'id') ->> 'to_interest')::numeric, (c -> 'new' -> (e ->> 'id') ->> 'to_interest')::numeric,
         (c -> 'old' -> (e ->> 'id') ->> 'to_costs')::numeric, (c -> 'new' -> (e ->> 'id') ->> 'to_costs')::numeric,
         (c -> 'old' -> (e ->> 'id') ->> 'to_capital')::numeric, (c -> 'new' -> (e ->> 'id') ->> 'to_capital')::numeric,
         (c -> 'old' -> (e ->> 'id') ->> 'commission')::numeric + (c -> 'old' -> (e ->> 'id') ->> 'commission_vat')::numeric,
         (c -> 'new' -> (e ->> 'id') ->> 'commission')::numeric + (c -> 'new' -> (e ->> 'id') ->> 'commission_vat')::numeric,
         (c -> 'old' -> (e ->> 'id') ->> 'to_client')::numeric, (c -> 'new' -> (e ->> 'id') ->> 'to_client')::numeric,
         (c -> 'old' -> (e ->> 'id') ->> 'excess_credit')::numeric, (c -> 'new' -> (e ->> 'id') ->> 'excess_credit')::numeric,
         (c ->> 'rec_old')::numeric, (c ->> 'rec_new')::numeric, (c ->> 'imported')::boolean
    from jsonb_array_elements(c -> 'order') e;
end $function$;
