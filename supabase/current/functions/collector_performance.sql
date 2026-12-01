-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- collector_performance(p_from timestamp with time zone, p_to timestamp with time zone)
CREATE OR REPLACE FUNCTION public.collector_performance(p_from timestamp with time zone, p_to timestamp with time zone)
 RETURNS TABLE(user_id uuid, in_play_accounts integer, in_play_value numeric, collected numeric, payments integer, calls integer, calls_answered integer, emails_sent integer, sms_sent integer, notes_written integer, promises_made integer, promises_kept integer, promises_broken integer, accounts_touched integer, traces_pulled integer, trace_leads integer, traces_worked integer, traces_verified integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with book as (
    select assigned_to as uid,
           count(*) filter (where status ilike 'Active%')::integer as in_play,
           coalesce(sum(capital_outstanding) filter (where status ilike 'Active%'), 0) as value
      from public.debtor_accounts
     where assigned_to is not null
     group by assigned_to
  ),
  paid as (
    select h.user_id as uid,
           coalesce(sum(p.amount), 0) as collected,
           count(*)::integer as payments
      from public.account_payments p
      cross join lateral (
        select dh.user_id
          from public.account_desk_history dh
         where dh.account_id = p.account_id
           and dh.effective_from <= p.received_at
         order by dh.effective_from desc
         limit 1
      ) h
     where p.reversed_at is null
       and public.payment_counts_at(p) >= p_from and public.payment_counts_at(p) < p_to and p.source not in ('moved', 'correction') and p.rejected_at is null and not p.is_demo
       and h.user_id is not null
     group by h.user_id
  ),
  rang as (
    select placed_by as uid,
           count(*)::integer as calls,
           count(*) filter (where answered_at is not null)::integer as answered
      from public.account_calls
     where placed_by is not null and placed_at >= p_from and placed_at < p_to
     group by placed_by
  ),
  mailed as (
    select sent_by as uid, count(*)::integer as emails
      from public.account_emails
     where sent_by is not null and direction = 'out'
       and occurred_at >= p_from and occurred_at < p_to
     group by sent_by
  ),
  texted as (
    select created_by as uid, count(*)::integer as sms
      from public.sms_messages
     where created_by is not null and account_id is not null and direction = 'outbound'
       and created_at >= p_from and created_at < p_to
     group by created_by
  ),
  wrote as (
    select created_by as uid, count(*)::integer as notes
      from public.account_notes
     where created_by is not null and source = 'manual'
       and created_at >= p_from and created_at < p_to
     group by created_by
  ),
  promised as (
    select created_by as uid,
           count(*)::integer as made,
           count(*) filter (where status = 'kept')::integer as kept,
           count(*) filter (where status = 'broken')::integer as broken
      from public.promises_to_pay
     where created_by is not null
       and created_at >= p_from and created_at < p_to
     group by created_by
  ),
  touched as (
    select uid, count(distinct account_id)::integer as accounts
      from (
        select placed_by as uid, account_id from public.account_calls
         where placed_by is not null and placed_at >= p_from and placed_at < p_to
        union all
        select sent_by, account_id from public.account_emails
         where sent_by is not null and direction = 'out'
           and occurred_at >= p_from and occurred_at < p_to
        union all
        select created_by, account_id from public.account_notes
         where created_by is not null and source = 'manual'
           and created_at >= p_from and created_at < p_to
      ) t
     group by uid
  ),
  traced as (
    select t.pulled_by as uid,
           count(distinct t.id)::integer as traces,
           count(i.id)::integer as leads
      from public.account_traces t
      left join public.account_trace_items i on i.trace_id = t.id
     where t.pulled_by is not null
       and t.created_at >= p_from and t.created_at < p_to
     group by t.pulled_by
  ),
  trace_work as (
    select outcome_by as uid,
           count(*)::integer as worked,
           count(*) filter (where outcome = 'verified')::integer as verified
      from public.account_trace_items
     where outcome_by is not null
       and outcome_at >= p_from and outcome_at < p_to
     group by outcome_by
  )
  select
    pr.id, coalesce(b.in_play, 0), coalesce(b.value, 0),
    coalesce(pd.collected, 0), coalesce(pd.payments, 0),
    coalesce(r.calls, 0), coalesce(r.answered, 0),
    coalesce(m.emails, 0), coalesce(tx.sms, 0), coalesce(w.notes, 0),
    coalesce(pm.made, 0), coalesce(pm.kept, 0), coalesce(pm.broken, 0),
    coalesce(tc.accounts, 0),
    coalesce(tr.traces, 0), coalesce(tr.leads, 0),
    coalesce(tw.worked, 0), coalesce(tw.verified, 0)
  from public.profiles pr
  left join book b on b.uid = pr.id
  left join paid pd on pd.uid = pr.id
  left join rang r on r.uid = pr.id
  left join mailed m on m.uid = pr.id
  left join texted tx on tx.uid = pr.id
  left join wrote w on w.uid = pr.id
  left join promised pm on pm.uid = pr.id
  left join touched tc on tc.uid = pr.id
  left join traced tr on tr.uid = pr.id
  left join trace_work tw on tw.uid = pr.id
  where pr.collector_grade is not null or b.in_play > 0 or pd.payments > 0
  union all
  select null::uuid, 0, 0::numeric, coalesce(sum(p.amount), 0), count(*)::integer,
         0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0
    from public.account_payments p
    left join lateral (
      select dh.user_id
        from public.account_desk_history dh
       where dh.account_id = p.account_id
         and dh.effective_from <= p.received_at
       order by dh.effective_from desc
       limit 1
    ) h on true
   where p.reversed_at is null
     and public.payment_counts_at(p) >= p_from and public.payment_counts_at(p) < p_to and p.source not in ('moved', 'correction') and p.rejected_at is null and not p.is_demo
     and h.user_id is null
  having count(*) > 0;
$function$;
