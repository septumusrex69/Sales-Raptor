-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- account_settlement(p_account uuid)
CREATE OR REPLACE FUNCTION public.account_settlement(p_account uuid)
 RETURNS TABLE(id uuid, account_id uuid, amount numeric, balance_at_offer numeric, balance_as_at date, saving numeric, status text, state text, expires_on date, proposed_by uuid, proposed_at timestamp with time zone, proposal_note text, approved_by uuid, approved_at timestamp with time zone, approval_evidence text, closed_by uuid, closed_at timestamp with time zone, closed_reason text, paid_toward numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select s.id, s.account_id, s.amount, s.balance_at_offer, s.balance_as_at,
         s.balance_at_offer - s.amount,
         s.status,
         case when s.status = 'approved' and s.expires_on < public.settlement_today()
              then 'lapsed' else s.status end,
         s.expires_on, s.proposed_by, s.proposed_at, s.proposal_note,
         s.approved_by, s.approved_at, s.approval_evidence,
         s.closed_by, s.closed_at, s.closed_reason,
         coalesce((
           select sum(p.amount) from public.account_payments p
            where p.account_id = s.account_id
              and p.approved_at is not null
              and p.reversed_at is null and p.rejected_at is null and p.suspended_at is null
              and (p.received_at at time zone 'Africa/Johannesburg')::date
                  between (s.proposed_at at time zone 'Africa/Johannesburg')::date
                      and coalesce(s.expires_on, public.settlement_today())
         ), 0)
    from public.account_settlements s
   where s.account_id = p_account
   order by (s.status in ('proposed', 'approved')) desc, s.proposed_at desc
   limit 1
$function$;
