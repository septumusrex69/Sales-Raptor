-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-03 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- client_quotes_list(p_company uuid)
CREATE OR REPLACE FUNCTION public.client_quotes_list(p_company uuid)
 RETURNS TABLE(id uuid, quote_number text, status text, quoted_on date, valid_until date, notes text, vat_rate numeric, subtotal numeric, vat numeric, invoice_number text, invoiced_on date, cancelled_reason text, paid numeric, paid_at timestamp with time zone, lines jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select q.id, q.quote_number, q.status, q.quoted_on, q.valid_until, q.notes,
         q.vat_rate, q.subtotal, q.vat, q.invoice_number, q.invoiced_on, q.cancelled_reason,
         case when q.charge_id is null then 0
              when c.paid_at is not null then round(c.amount + c.vat, 2)
              else public.client_charge_paid(q.charge_id) end,
         c.paid_at,
         coalesce((select jsonb_agg(jsonb_build_object(
                     'service_price_id', l.service_price_id, 'description', l.description,
                     'quantity', l.quantity, 'unit_price', l.unit_price, 'line_total', l.line_total, 'kind', l.kind)
                     order by l.position)
                     from public.client_quote_lines l where l.quote_id = q.id), '[]'::jsonb)
    from public.client_quotes q
    left join public.client_charges c on c.id = q.charge_id
   where q.company_id = p_company and public.has_capability('quotes.raise')
   order by q.created_at desc
$function$;
