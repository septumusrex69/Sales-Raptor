-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-03 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- cancel_client_invoice(p_quote uuid, p_reason text)
CREATE OR REPLACE FUNCTION public.cancel_client_invoice(p_quote uuid, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_q public.client_quotes%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if not public.has_capability('business.view') then
    raise exception 'Quotes and invoices need See the firm''s own accounts (business.view).' using errcode = '42501';
  end if;
  if v_reason is null then raise exception 'Say why it is being cancelled.' using errcode = '22023'; end if;
  select * into v_q from public.client_quotes where id = p_quote for update;
  if not found then raise exception 'That invoice no longer exists.' using errcode = 'P0002'; end if;
  if v_q.status = 'cancelled' then return; end if;
  if v_q.invoice_number is null or v_q.charge_id is null then
    raise exception '% is not an invoice yet.', v_q.quote_number using errcode = '22023';
  end if;
  if exists (select 1 from public.client_charges c where c.id = v_q.charge_id and c.paid_at is not null)
     or public.client_charge_paid(v_q.charge_id) > 0 then
    raise exception '% has been paid, in whole or in part. A refund is a credit, not a cancellation.',
      v_q.invoice_number using errcode = '22023';
  end if;
  update public.client_charges
     set cancelled_at = public.raptor_now(), cancelled_reason = v_reason
   where id = v_q.charge_id and cancelled_at is null;
  update public.client_quotes set status = 'cancelled', cancelled_reason = v_reason where id = p_quote;
end $function$;
