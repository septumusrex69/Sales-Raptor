-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- trust_creditors_on_payment_out()
CREATE OR REPLACE FUNCTION public.trust_creditors_on_payment_out()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_company uuid;
begin
  if old.paid_at is null and new.paid_at is not null then
    select company_id into v_company from public.debtor_accounts where id = new.account_id;
    insert into public.trust_creditor_entries (
      party, company_id, account_id, amount, reason, payment_out_id)
    values ('debtor', v_company, new.account_id, -new.amount,
            'Refunded to ' || new.payable_to, new.id);
  end if;
  return new;
end $function$;
