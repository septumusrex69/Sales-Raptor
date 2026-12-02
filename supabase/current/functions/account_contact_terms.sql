-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- account_contact_terms(p_account uuid)
CREATE OR REPLACE FUNCTION public.account_contact_terms(p_account uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select nullif(string_agg(t, ' '), '')
    from (
      select distinct f.t from (
        select lower(btrim(c.value)) as raw, c.kind, regexp_replace(c.value, '\D', '', 'g') as d
          from public.account_contacts c
         where c.account_id = p_account and c.kind in ('mobile', 'phone', 'work', 'email', 'other')
      ) v
      cross join lateral (values
        (v.raw),
        (case when v.kind <> 'email' and length(v.d) >= 6 then v.d end),
        (case when v.kind <> 'email' and v.d like '27%' and length(v.d) = 11 then '0' || substr(v.d, 3) end),
        (case when v.kind <> 'email' and v.d like '0%' and length(v.d) = 10 then '27' || substr(v.d, 2) end)
      ) f(t)
      where f.t is not null and f.t <> ''
    ) terms
$function$;
