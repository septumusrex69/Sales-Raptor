-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- finance_held(p_role text, p_grants text[], p_revokes text[], p_department uuid)
CREATE OR REPLACE FUNCTION public.finance_held(p_role text, p_grants text[], p_revokes text[], p_department uuid)
 RETURNS text[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(array_agg(c order by c), array[]::text[])
    from unnest(public.finance_capabilities()) c
   where (c = any(public.role_capabilities(p_role))
          or c = any(coalesce(p_grants, array[]::text[]))
          or exists (select 1 from public.departments d, unnest(d.duties) as u(duty)
                      where d.id = p_department and c = any(public.duty_capabilities(u.duty))))
     and not (c = any(coalesce(p_revokes, array[]::text[])))
$function$;
