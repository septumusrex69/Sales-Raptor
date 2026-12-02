-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- propose_client_code(p_name text, p_self uuid)
CREATE OR REPLACE FUNCTION public.propose_client_code(p_name text, p_self uuid DEFAULT NULL::uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
declare
  w text[];
  v_stem text;
  v_try text;
  n integer;
begin
  select coalesce(array_agg(x order by ord), '{}') into w
    from regexp_split_to_table(regexp_replace(coalesce(p_name, ''), '\(.*?\)', ' ', 'g'), '[^A-Za-z0-9]+') with ordinality as t(x, ord)
   where x <> '' and lower(x) <> all (array['the', 'and', 'of', 'for', 'a', 'pty', 'ltd', 'limited', 'inc', 'cc', 'rf', 'sa']);
  if cardinality(w) = 0 then return null; end if;
  v_stem := case
    when cardinality(w) >= 3 then left(w[1], 1) || left(w[2], 1) || left(w[3], 1)
    when cardinality(w) = 2 then left(w[1], 2) || left(w[2], 1)
    else left(w[1], 3) end;
  v_stem := regexp_replace(upper(v_stem), '[^A-Z0-9]', '', 'g');
  if v_stem = '' then return null; end if;
  for n in 1..99 loop
    v_try := case when n = 1 then v_stem else v_stem || n end;
    if not exists (select 1 from public.companies
                    where upper(btrim(code)) = v_try and (p_self is null or id <> p_self)) then
      return v_try;
    end if;
  end loop;
  return null;
end;
$function$;
