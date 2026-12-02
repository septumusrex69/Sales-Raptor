-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- near_reference_accounts(p_tokens text[])
CREATE OR REPLACE FUNCTION public.near_reference_accounts(p_tokens text[])
 RETURNS TABLE(token text, account_id uuid, case_number text, account_number text, debtor text, client text, matched_on text, how text, rank integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  t text;
  n integer;
  i integer;
  d integer;
  v text;
  toks text[] := '{}';
  vars text[] := '{}';
  hows text[] := '{}';
  ranks integer[] := '{}';
  seen integer := 0;
begin
  if not public.has_capability('finance.view') then
    raise exception 'Suspense is for people with the trust account.' using errcode = '42501';
  end if;
  for t in select distinct upper(regexp_replace(x, '[^A-Za-z0-9]', '', 'g')) from unnest(coalesce(p_tokens, '{}'::text[])) x loop
    n := length(t);
    -- A reference is letters and digits with at least one digit, of a sensible length; a name is not tried.
    continue when n < 4 or n > 14 or t !~ '[0-9]' or t !~ '^[A-Z0-9]+$';
    seen := seen + 1;
    exit when seen > 400;
    toks := toks || t; vars := vars || t; hows := hows || 'same reference'::text; ranks := ranks || 0;
    for i in 1..n loop
      v := substr(t, 1, i - 1) || substr(t, i + 1);
      if length(v) >= 4 then toks := toks || t; vars := vars || v; hows := hows || 'one character too many'::text; ranks := ranks || 4; end if;
      if i < n and substr(t, i, 1) <> substr(t, i + 1, 1) then
        v := substr(t, 1, i - 1) || substr(t, i + 1, 1) || substr(t, i, 1) || substr(t, i + 2);
        toks := toks || t; vars := vars || v; hows := hows || 'two characters swapped'::text; ranks := ranks || 1;
      end if;
      if substr(t, i, 1) ~ '[0-9]' then
        for d in 0..9 loop
          continue when d::text = substr(t, i, 1);
          v := substr(t, 1, i - 1) || d::text || substr(t, i + 1);
          toks := toks || t; vars := vars || v; hows := hows || 'one digit different'::text; ranks := ranks || 2;
        end loop;
      end if;
    end loop;
    -- A digit left out: one put back at each place from the first digit on (a missing letter is not guessed).
    for i in greatest(1, coalesce(nullif(position(substring(t from '[0-9]') in t), 0), 1))..(n + 1) loop
      for d in 0..9 loop
        v := substr(t, 1, i - 1) || d::text || substr(t, i);
        toks := toks || t; vars := vars || v; hows := hows || 'one digit missing'::text; ranks := ranks || 3;
      end loop;
    end loop;
  end loop;

  return query
    with forms as (
      select * from unnest(toks, vars, hows, ranks) as f(token, variant, how, rank)
    ), hits as (
      select f.token, a.id as account_id, a.case_number, a.account_number,
             nullif(btrim(concat_ws(' ', a.debtor_first_name, a.debtor_surname)), '') as debtor,
             c.name as client,
             'case number'::text as matched_on, f.how, f.rank
        from forms f
        join public.debtor_accounts a on a.case_number = f.variant
        left join public.companies c on c.id = a.company_id
      union all
      select f.token, a.id, a.case_number, a.account_number,
             nullif(btrim(concat_ws(' ', a.debtor_first_name, a.debtor_surname)), ''),
             c.name, 'account number'::text, f.how, f.rank
        from forms f
        join public.debtor_accounts a on a.account_number = f.variant
        left join public.companies c on c.id = a.company_id
    )
    select distinct on (h.token, h.account_id) h.token, h.account_id, h.case_number, h.account_number, h.debtor, h.client,
           h.matched_on, h.how, h.rank
      from hits h
     order by h.token, h.account_id, h.rank, (h.matched_on = 'case number') desc;
end $function$;
