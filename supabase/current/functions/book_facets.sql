-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- book_facets(p_company uuid, p_book text)
CREATE OR REPLACE FUNCTION public.book_facets(p_company uuid DEFAULT NULL::uuid, p_book text DEFAULT NULL::text)
 RETURNS TABLE(kind text, value text, accounts integer)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select 'sub_status'::text, sub_status, count(*)::integer
    from public.debtor_accounts
   where sub_status is not null and sub_status <> ''
     and (p_company is null or company_id = p_company)
     and (p_book is null or book = p_book)
   group by 1, 2
  union all
  select 'bucket'::text, bucket, count(*)::integer
    from public.debtor_accounts
   where bucket is not null and bucket <> ''
     and (p_company is null or company_id = p_company)
     and (p_book is null or book = p_book)
   group by 1, 2
  order by 1, 3 desc, 2;
$function$;
