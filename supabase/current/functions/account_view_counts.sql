-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- account_view_counts(p_user uuid, p_company uuid, p_quiet_days integer)
CREATE OR REPLACE FUNCTION public.account_view_counts(p_user uuid DEFAULT NULL::uuid, p_company uuid DEFAULT NULL::uuid, p_quiet_days integer DEFAULT 30)
 RETURNS TABLE(whole_book integer, active integer, on_hold integer, closed integer, my_desk integer, unallocated integer, adrift integer, broken_promises integer, promises_due integer, gone_quiet integer)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select
    count(*)::integer,
    count(*) filter (where book = 'active')::integer,
    count(*) filter (where book = 'on_hold')::integer,
    count(*) filter (where book = 'closed')::integer,
    /*
     * EVERY SHORTCUT LOOKS INSIDE ACTIVE AND NOWHERE ELSE. The firm: "A frozen or closed account
     * must never appear in a collector's queue or a dialler campaign." These counted the whole
     * table, so "Gone quiet 19" included accounts that were paid up, written off or frozen --
     * work nobody may do, counted as work waiting. It matches the call-script hard stops.
     */
    count(*) filter (where book = 'active' and p_user is not null and assigned_to = p_user)::integer,
    count(*) filter (where book = 'active' and assigned_to is null)::integer,
    count(*) filter (where book = 'active' and diary_date is null)::integer,
    /*
     * BUCKET, not sub-status, and deliberately. Swordfish files 40 accounts under 'Failed PTPs'
     * while only 3 carry sub-status 'Payment Default' -- 13 of them still say 'Promise To Pay',
     * which is a live promise that the old system had already flagged as broken.
     */
    count(*) filter (where book = 'active' and bucket = 'Failed PTPs')::integer,
    count(*) filter (where book = 'active' and sub_status = 'Promise To Pay')::integer,
    -- A null counts: an account never worked at all is the quietest in the book.
    count(*) filter (
      where book = 'active'
        and (last_action_at < (public.raptor_today() - p_quiet_days) or last_action_at is null)
    )::integer
  from public.debtor_accounts
  where p_company is null or company_id = p_company;
$function$;
