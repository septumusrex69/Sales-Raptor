-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- client_book_totals(p_book text)
CREATE OR REPLACE FUNCTION public.client_book_totals(p_book text DEFAULT NULL::text)
 RETURNS TABLE(company_id uuid, accounts integer, capital numeric, outstanding numeric, paid numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  /*
   * WHAT THE CLIENT ACTUALLY HAS, NOT WHAT THE REGISTER SAYS THEY HAVE.
   *
   * THE FIRM, after the first test import: "The Accounts, Handover Amount and Payments to Date
   * columns read the figures typed into the client register. The real Meridian test client showed
   * 277 accounts while it held 6. Summit Fitness showed '-' while it had 5."
   *
   * companies.account_count / handover_amount / payments_to_date are what Swordfish's own summary
   * said at the moment of import. They are worth keeping and worth labelling as that; they are not
   * the book. Counted here from the accounts themselves, in the database, because a clients list
   * that loads the book to count it stops working the month it matters.
   */
  select d.company_id,
         count(*)::integer,
         coalesce(sum(d.capital_handed_over), 0),
         coalesce(sum(d.capital_outstanding), 0),
         coalesce(sum((select sum(p.amount) from public.account_payments p
                        where p.account_id = d.id and p.reversed_at is null and p.source <> 'moved')), 0)
    from public.debtor_accounts d
   where p_book is null or d.book = p_book
   group by d.company_id;
$function$;
