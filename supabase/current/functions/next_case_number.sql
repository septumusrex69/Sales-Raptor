-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- next_case_number(p_company uuid, p_wanted text)
CREATE OR REPLACE FUNCTION public.next_case_number(p_company uuid, p_wanted text DEFAULT NULL::text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_code text := public.account_reference_code(p_company);
  v_wanted text := upper(btrim(coalesce(p_wanted, '')));
  v_width integer;
  v_max bigint;
  v_try text;
begin
  -- Codes are letters and digits starting with a letter (clientCode.ts), so the code is safe inside a pattern.
  if v_code is null or v_code !~ '^[A-Z][A-Z0-9]{1,7}$' then
    raise exception 'This client has no code, and an account''s case number is built on it. Give the client a code first (the client''s page, Edit).'
      using errcode = '23514';
  end if;
  perform pg_advisory_xact_lock(hashtext('raptor.case_number.' || v_code));
  -- THE NUMBER THE HANDOVER ALREADY GAVE IT, where it is in the series and nobody has it.
  if v_wanted ~ ('^' || v_code || '[0-9]+$')
     and not exists (select 1 from public.debtor_accounts x where upper(x.case_number) = v_wanted) then
    return v_wanted;
  end if;
  select max(length(x.case_number) - length(v_code)), max(substr(x.case_number, length(v_code) + 1)::numeric)
    into v_width, v_max
    from public.debtor_accounts x
   where upper(x.case_number) ~ ('^' || v_code || '[0-9]+$');
  v_width := coalesce(v_width, 4);
  v_max := coalesce(v_max, 0);
  loop
    v_max := v_max + 1;
    -- greatest(): lpad CUTS a longer string, so a series past its width grows a digit rather than wrapping.
    v_try := v_code || lpad(v_max::text, greatest(v_width, length(v_max::text)), '0');
    exit when not exists (select 1 from public.debtor_accounts x where upper(x.case_number) = v_try);
  end loop;
  return v_try;
end $function$;
