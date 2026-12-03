-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-03 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- issue_client_invoice(p_quote uuid)
CREATE OR REPLACE FUNCTION public.issue_client_invoice(p_quote uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_q public.client_quotes%rowtype;
  v_number text;
  v_charge uuid;
  v_what text;
begin
  if not public.has_capability('business.view') then
    raise exception 'Quotes and invoices need See the firm''s own accounts (business.view).' using errcode = '42501';
  end if;
  select * into v_q from public.client_quotes where id = p_quote for update;
  if not found then raise exception 'That quote no longer exists.' using errcode = 'P0002'; end if;
  if v_q.invoice_number is not null then
    raise exception '% has already been invoiced as %.', v_q.quote_number, v_q.invoice_number using errcode = '22023';
  end if;
  if v_q.status in ('declined', 'cancelled') then
    raise exception '% was %. Reopen it before invoicing it.', v_q.quote_number, v_q.status using errcode = '22023';
  end if;
  if v_q.subtotal <= 0 then
    raise exception 'There is nothing on % to invoice.', v_q.quote_number using errcode = '22023';
  end if;

  select string_agg(description, '; ' order by position) into v_what
    from public.client_quote_lines where quote_id = p_quote;
  v_number := public.next_document_number('INV');
  insert into public.client_charges (
    company_id, kind, description, amount, vat, settlement, invoice_number, raised_by, raised_on)
  values (v_q.company_id, 'service', left(v_what, 500), v_q.subtotal, v_q.vat, 'invoice', v_number,
          auth.uid(), public.raptor_today())
  returning id into v_charge;

  update public.client_quotes
     set status = 'invoiced', invoice_number = v_number, invoiced_on = public.raptor_today(),
         charge_id = v_charge, accepted_at = coalesce(accepted_at, public.raptor_now())
   where id = p_quote;
  return v_number;
end $function$;
