-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-03 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- save_client_quote(p_quote uuid, p_company uuid, p_valid_until date, p_notes text, p_lines jsonb)
CREATE OR REPLACE FUNCTION public.save_client_quote(p_quote uuid, p_company uuid, p_valid_until date, p_notes text, p_lines jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_q public.client_quotes%rowtype;
  v_id uuid := p_quote;
  v_rate numeric;
  v_sub numeric := 0;
  v_line jsonb;
  v_pos integer := 0;
  v_desc text;
  v_qty numeric;
  v_price numeric;
begin
  if not public.has_capability('quotes.raise') then
    raise exception 'Quotes and invoices need Quote a client (quotes.raise).' using errcode = '42501';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'A quote needs at least one line.' using errcode = '22023';
  end if;
  select coalesce(max(vat_rate), 0) into v_rate from public.firm_settings;

  if v_id is null then
    if not exists (select 1 from public.companies where id = p_company) then
      raise exception 'No such client.' using errcode = 'P0002';
    end if;
    insert into public.client_quotes (company_id, quote_number, quoted_on, created_by)
    values (p_company, public.next_document_number('QUO'), public.raptor_today(), auth.uid())
    returning id into v_id;
  else
    select * into v_q from public.client_quotes where id = v_id for update;
    if not found then raise exception 'That quote no longer exists.' using errcode = 'P0002'; end if;
    if v_q.invoice_number is not null then
      raise exception '% has been invoiced as %. An invoice is not edited; cancel it and raise a new one.',
        v_q.quote_number, v_q.invoice_number using errcode = '22023';
    end if;
    delete from public.client_quote_lines where quote_id = v_id;
  end if;

  for v_line in select * from jsonb_array_elements(p_lines) loop
    v_pos := v_pos + 1;
    v_desc := nullif(btrim(coalesce(v_line->>'description', '')), '');
    v_qty := round(coalesce((v_line->>'quantity')::numeric, 0), 2);
    v_price := round(coalesce((v_line->>'unit_price')::numeric, -1), 2);
    if v_desc is null then raise exception 'Line % says nothing. Say what it is for.', v_pos using errcode = '22023'; end if;
    if v_qty <= 0 then raise exception 'Line % needs a quantity.', v_pos using errcode = '22023'; end if;
    if v_price < 0 then raise exception 'Line % needs a price.', v_pos using errcode = '22023'; end if;
    insert into public.client_quote_lines (quote_id, position, service_price_id, description, quantity, unit_price, line_total, kind)
    values (v_id, v_pos, nullif(v_line->>'service_price_id', '')::uuid, v_desc, v_qty, v_price, round(v_qty * v_price, 2),
            case when v_line->>'kind' = 'letter_of_demand' then 'letter_of_demand' else 'service' end);
    if v_line->>'kind' = 'letter_of_demand' and v_qty <> trunc(v_qty) then
      raise exception 'Line % is for letters of demand, so its quantity is a whole number of letters.', v_pos using errcode = '22023';
    end if;
    v_sub := v_sub + round(v_qty * v_price, 2);
  end loop;
  if v_sub <= 0 then
    raise exception 'A quote for nothing is not a quote. Put a price on a line.' using errcode = '22023';
  end if;

  update public.client_quotes
     set valid_until = p_valid_until, notes = nullif(btrim(coalesce(p_notes, '')), ''),
         vat_rate = v_rate, subtotal = v_sub, vat = round(v_sub * v_rate, 2),
         status = 'draft', accepted_at = null, cancelled_reason = null
   where id = v_id;
  return v_id;
end $function$;
