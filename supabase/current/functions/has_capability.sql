-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- has_capability(p_capability text)
CREATE OR REPLACE FUNCTION public.has_capability(p_capability text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select p_capability = any(public.all_capabilities())
     and exists (
       select 1 from public.profiles p
        where p.id = auth.uid()
          and (
            p_capability = any(public.role_capabilities(p.role))
            or p_capability = any(coalesce(p.grants, array[]::text[]))
            or exists (
              select 1 from public.departments d, unnest(d.duties) as u(duty)
               where d.id = p.department_id
                 and p_capability = any(public.duty_capabilities(u.duty)))
          )
          -- LAST, so it beats the template, the grant and the duty alike.
          and not (p_capability = any(coalesce(p.revokes, array[]::text[])))
     )
$function$;
