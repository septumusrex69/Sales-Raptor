-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-03 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- claim_demand_letter(p_company uuid, p_debtor text, p_reference text)
CREATE OR REPLACE FUNCTION public.claim_demand_letter(p_company uuid, p_debtor text, p_reference text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_debtor text := nullif(btrim(coalesce(p_debtor, '')), '');
  v_ref text := nullif(btrim(coalesce(p_reference, '')), '');
  v_id uuid;
  v_left integer;
  v_name text;
begin
  if not public.has_capability('client.view') then
    raise exception 'Sending a letter of demand needs Look at a client (client.view).' using errcode = '42501';
  end if;
  if v_debtor is null or v_ref is null then
    raise exception 'The letter needs the debtor and the payment reference before it goes out.' using errcode = '22023';
  end if;
  select name into v_name from public.companies where id = p_company for update;
  if not found then raise exception 'No such client.' using errcode = 'P0002'; end if;
  select id into v_id from public.demand_letter_claims
   where company_id = p_company and lower(btrim(debtor)) = lower(v_debtor) and lower(btrim(reference)) = lower(v_ref);
  if v_id is not null then return v_id; end if;
  select available into v_left from public.demand_letters_paid(p_company);
  if coalesce(v_left, 0) <= 0 then
    raise exception '% has no paid letter of demand left. Invoice it on the client (a line marked as letters of demand), record the payment, and the letter can go out.', v_name
      using errcode = '22023';
  end if;
  insert into public.demand_letter_claims (company_id, debtor, reference, claimed_by)
  values (p_company, v_debtor, v_ref, auth.uid()) returning id into v_id;
  return v_id;
end $function$;
