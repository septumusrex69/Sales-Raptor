-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-03 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- set_document_series(p_series text, p_prefix text, p_next integer, p_width integer)
CREATE OR REPLACE FUNCTION public.set_document_series(p_series text, p_prefix text, p_next integer, p_width integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_row public.document_numbers%rowtype;
  v_prefix text := coalesce(p_prefix, '');
  v_used boolean;
begin
  if not public.has_capability('business.view') then
    raise exception 'Setting the numbering needs See the firm''s own accounts (business.view).' using errcode = '42501';
  end if;
  select * into v_row from public.document_numbers where series = p_series for update;
  if not found then raise exception 'No number series called %.', p_series using errcode = 'P0002'; end if;
  if v_prefix ~ '\s$' or v_prefix ~ '^\s' then
    raise exception 'The prefix starts or ends with a space. Take it out.' using errcode = '22023';
  end if;
  if p_next is null or p_next < 1 then raise exception 'Say the next number, from 1.' using errcode = '22023'; end if;
  if p_width is null or p_width not between 1 and 10 then raise exception 'Say how many digits, from 1 to 10.' using errcode = '22023'; end if;
  -- NOT BACKWARDS INTO NUMBERS ALREADY ISSUED UNDER THE SAME PREFIX: those are on paper a client holds.
  if v_prefix = v_row.prefix and p_next <= v_row.last_number then
    raise exception '% has already been issued, so the next number cannot be lower than %.',
      v_row.prefix || lpad(v_row.last_number::text, v_row.width, '0'), v_row.last_number + 1 using errcode = '22023';
  end if;
  -- AND NOT ONTO A NUMBER THAT EXISTS, whatever the prefix: the unique keys would refuse it later, mid-issue.
  select exists (
    select 1 from public.client_quotes q
     where (p_series = 'INV' and q.invoice_number = v_prefix || lpad(p_next::text, p_width, '0'))
        or (p_series = 'QUO' and q.quote_number = v_prefix || lpad(p_next::text, p_width, '0'))) into v_used;
  if v_used then
    raise exception '% has already been used.', v_prefix || lpad(p_next::text, p_width, '0') using errcode = '22023';
  end if;
  update public.document_numbers set prefix = v_prefix, last_number = p_next - 1, width = p_width where series = p_series;
end $function$;
