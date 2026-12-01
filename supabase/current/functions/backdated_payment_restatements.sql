-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- backdated_payment_restatements()
CREATE OR REPLACE FUNCTION public.backdated_payment_restatements()
 RETURNS TABLE(id uuid, payment_id uuid, account_id uuid, status text, blocked_reason text, figures jsonb, interest_correction numeric, capital_correction numeric, client_correction numeric, firm_correction numeric, proposed_at timestamp with time zone, proposed_by_name text, posted_at timestamp with time zone, posted_by_name text, cancelled_at timestamp with time zone, cancel_reason text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select r.id, r.payment_id, r.account_id, r.status, r.blocked_reason, r.figures,
         r.interest_correction, r.capital_correction, r.client_correction, r.firm_correction,
         r.proposed_at, (select p.name from public.profiles p where p.id = r.proposed_by),
         r.posted_at, (select p.name from public.profiles p where p.id = r.posted_by),
         r.cancelled_at, r.cancel_reason
    from public.payment_restatements r
   where public.has_capability('finance.view')
   order by r.proposed_at desc
$function$;
