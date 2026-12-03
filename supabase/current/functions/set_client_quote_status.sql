-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-03 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- set_client_quote_status(p_quote uuid, p_status text)
CREATE OR REPLACE FUNCTION public.set_client_quote_status(p_quote uuid, p_status text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_q public.client_quotes%rowtype;
begin
  if not public.has_capability('business.view') then
    raise exception 'Quotes and invoices need See the firm''s own accounts (business.view).' using errcode = '42501';
  end if;
  if p_status not in ('draft', 'sent', 'accepted', 'declined', 'cancelled') then
    raise exception 'A quote can be a draft, sent, accepted, declined or cancelled.' using errcode = '22023';
  end if;
  select * into v_q from public.client_quotes where id = p_quote for update;
  if not found then raise exception 'That quote no longer exists.' using errcode = 'P0002'; end if;
  if v_q.invoice_number is not null then
    raise exception '% has been invoiced as %, so the quote is closed.', v_q.quote_number, v_q.invoice_number
      using errcode = '22023';
  end if;
  update public.client_quotes
     set status = p_status,
         accepted_at = case when p_status = 'accepted' then coalesce(accepted_at, public.raptor_now()) else null end
   where id = p_quote;
end $function$;
