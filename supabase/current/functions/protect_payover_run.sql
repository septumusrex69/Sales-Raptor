-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- protect_payover_run()
CREATE OR REPLACE FUNCTION public.protect_payover_run()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  if tg_op = 'DELETE' then
    if old.status = 'void' then return old; end if;
    if public.is_staging_database()
       and coalesce(current_setting('raptor.reset_run', true), '') = old.id::text then
      return old;
    end if;
    if not public.payover_run_is_open(old.status) then
      raise exception 'Payover run % is %; an invoice is not deleted.', old.invoice_number, old.status;
    end if;
    return old;
  end if;

  if public.payover_run_is_open(old.status) then return new; end if;

  if public.payover_run_is_open(new.status) then
    raise exception 'Payover run % has been %; it cannot go back to being a working document.',
      old.invoice_number, old.status;
  end if;

  -- charges_set_off IS IN THIS TUPLE, and it had to be the moment a client charge could ride a
  -- run. It is one of the invoice's own figures -- the firm's "withdrawal fee subtracted from
  -- payover" -- so a charge attached to a run that has gone out would change what the client was
  -- told they were being paid, silently, which is the whole thing this tuple exists to stop.
  if (new.company_id, new.period_start, new.period_end, new.invoice_number,
      new.trust_capital, new.trust_commission, new.due_to_client,
      new.ptc_received, new.ptc_fees_taken, new.ptc_capital, new.ptc_commission, new.due_to_bf,
      new.commission_vat, new.carried_in, new.charges_set_off, new.net_payover)
     is distinct from
     (old.company_id, old.period_start, old.period_end, old.invoice_number,
      old.trust_capital, old.trust_commission, old.due_to_client,
      old.ptc_received, old.ptc_fees_taken, old.ptc_capital, old.ptc_commission, old.due_to_bf,
      old.commission_vat, old.carried_in, old.charges_set_off, old.net_payover) then
    raise exception 'Payover run % is %; its figures are an issued invoice. A correction is a negative line in the next run.',
      old.invoice_number, old.status;
  end if;
  return new;
end $function$;
