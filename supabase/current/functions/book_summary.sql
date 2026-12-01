-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- book_summary(p_company uuid, p_book text)
CREATE OR REPLACE FUNCTION public.book_summary(p_company uuid DEFAULT NULL::uuid, p_book text DEFAULT NULL::text)
 RETURNS TABLE(accounts integer, capital numeric, outstanding numeric, clients integer, commission_drift integer)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select
    count(*)::integer,
    coalesce(sum(capital_handed_over), 0),
    coalesce(sum(capital_outstanding), 0),
    count(distinct company_id)::integer,
    count(*) filter (where commission_drift)::integer
  from public.debtor_accounts
  where (p_company is null or company_id = p_company)
    -- THE TILES FOLLOW THE BOOK. "Capital handed over R438 769" included R71 287 on KIS0007, an
    -- account paid in full -- a figure about money nobody is collecting, added into the one the
    -- floor reads as what there is to collect. Null is the whole book and is asked for explicitly.
    and (p_book is null or book = p_book);
$function$;
