-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- set_payment_banking(p_kind text, p_id uuid, p_holder text, p_bank text, p_branch text, p_account text)
CREATE OR REPLACE FUNCTION public.set_payment_banking(p_kind text, p_id uuid, p_holder text, p_bank text, p_branch text, p_account text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_holder text := nullif(btrim(coalesce(p_holder, '')), '');
  v_bank text := nullif(btrim(coalesce(p_bank, '')), '');
  v_branch text := regexp_replace(coalesce(p_branch, ''), '\s', '', 'g');
  v_account text := regexp_replace(coalesce(p_account, ''), '\s', '', 'g');
begin
  if not public.has_capability('finance.view') then
    raise exception 'Banking details for a payment out of trust need the trust tick.' using errcode = '42501';
  end if;
  if v_holder is null or v_bank is null then
    raise exception 'Say whose account it is and at which bank.' using errcode = '22023';
  end if;
  if v_branch !~ '^[0-9]{6}$' then
    raise exception 'A branch code is six digits.' using errcode = '22023';
  end if;
  if v_account !~ '^[0-9]{6,16}$' then
    raise exception 'An account number is digits only, 6 to 16 of them.' using errcode = '22023';
  end if;
  if p_kind = 'payover' then
    update public.companies set bank_account_holder = v_holder, bank_name = v_bank,
           bank_branch_code = v_branch, bank_account_number = v_account
     where id = (select company_id from public.payover_runs where id = p_id);
  elsif p_kind = 'refund' then
    update public.trust_payments_out set bank_account_holder = v_holder, bank_name = v_bank,
           bank_branch_code = v_branch, bank_account_number = v_account
     where id = p_id and paid_at is null and cancelled_at is null;
  else
    raise exception 'Banking details are kept for a client''s payover or a debtor''s refund.' using errcode = '22023';
  end if;
  if not found then raise exception 'That payment is not waiting to be paid.' using errcode = 'P0002'; end if;
end $function$;
