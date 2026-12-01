-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- global_search(p_q text, p_limit integer)
CREATE OR REPLACE FUNCTION public.global_search(p_q text, p_limit integer DEFAULT 8)
 RETURNS TABLE(kind text, id uuid, label text, sub text, path text)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
declare
  v_q text := lower(btrim(coalesce(p_q, '')));
  v_esc text;
  v_like text;
  v_name text;
  v_digits text;
  v_n bigint;
begin
  if length(v_q) < 2 then return; end if;
  p_limit := least(greatest(coalesce(p_limit, 8), 1), 25);

  if v_q ~ '^t-?\d{4,}$' then
    v_n := regexp_replace(v_q, '\D', '', 'g')::bigint;
    return query
      select 'ticket'::text, q.id, 'T-' || q.ticket_no,
             coalesce(nullif(btrim(concat_ws(' ', a.debtor_first_name, a.debtor_surname)), ''), 'A handover sheet')
               || coalesce(' · ' || a.account_number, ''),
             '/queries/' || q.id
        from public.account_queries q left join public.debtor_accounts a on a.id = q.account_id
       where q.ticket_no = v_n;
  end if;
  if v_q ~ '^r-?\d{1,6}$' then
    v_n := regexp_replace(v_q, '\D', '', 'g')::bigint;
    return query
      select 'request'::text, r.id, 'R-' || r.number, coalesce(r.review_title, left(r.description, 80)),
             '/requests?r=' || r.number
        from public.change_requests r where r.number = v_n;
  end if;
  if length(v_q) < 3 then return; end if;

  v_esc := replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_');
  v_like := '%' || v_esc || '%';
  v_name := '%' || regexp_replace(v_esc, '\s+', '%', 'g') || '%';
  v_digits := regexp_replace(v_q, '\D', '', 'g');

  return query
    select 'account'::text, a.id,
           coalesce(nullif(btrim(concat_ws(' ', a.debtor_first_name, a.debtor_surname)), ''), a.account_number, 'Debtor'),
           concat_ws(' · ', a.case_number, nullif(a.account_number, a.case_number), c.name),
           '/accounts/' || a.id
      from public.debtor_accounts a
      left join public.companies c on c.id = a.company_id
     where public.debtor_search_key(a.case_number, a.account_number, a.client_reference, a.legacy_reference,
             a.swordfish_reference, a.debtor_id_number, a.contact_search) like v_like
        or (length(v_digits) >= 6 and v_digits <> v_q
            and public.debtor_search_key(a.case_number, a.account_number, a.client_reference, a.legacy_reference,
                  a.swordfish_reference, a.debtor_id_number, a.contact_search) like '%' || v_digits || '%')
        or public.debtor_name_key(a.debtor_first_name, a.debtor_surname) like v_name
     order by
       case when v_q in (lower(a.case_number), lower(a.account_number), lower(a.client_reference),
                         lower(a.legacy_reference), lower(a.debtor_id_number)) then 0
            when lower(a.case_number) like v_esc || '%' or lower(a.account_number) like v_esc || '%'
              or lower(a.client_reference) like v_esc || '%' then 1
            else 2 end,
       a.debtor_surname nulls last, a.debtor_first_name nulls last
     limit p_limit;
end $function$;
