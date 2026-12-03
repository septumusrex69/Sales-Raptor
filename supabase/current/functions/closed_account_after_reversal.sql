-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- closed_account_after_reversal(p_account uuid, p_put_back boolean, p_reason text)
CREATE OR REPLACE FUNCTION public.closed_account_after_reversal(p_account uuid, p_put_back boolean, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_a public.debtor_accounts%rowtype;
  v_why text := nullif(btrim(coalesce(p_reason, '')), '');
  v_me text;
  v_was text;
  v_withdrawn integer := 0;
  v_removed integer := 0;
  v_default numeric;
  v_liaison uuid;
  v_client text;
begin
  if not public.has_capability('payment.reverse') then
    raise exception 'You are not allowed to reverse a payment.' using errcode = '42501';
  end if;
  if p_put_back is null then
    raise exception 'Say whether the account goes back or remains closed.' using errcode = '22023';
  end if;
  if v_why is null then
    raise exception 'Say why.' using errcode = '22023';
  end if;
  select * into v_a from public.debtor_accounts where id = p_account for update;
  if not found then raise exception 'That account no longer exists.' using errcode = 'P0002'; end if;
  if v_a.ended_as is null or v_a.ended_as not in ('paid_up', 'settled') then
    raise exception 'That account is not closed as paid up or settled.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.account_payments p
                  where p.account_id = p_account and p.reversed_at is not null
                    and (v_a.ended_at is null or p.reversed_at >= v_a.ended_at)) then
    raise exception 'No payment on this account has been reversed since it was closed.' using errcode = '22023';
  end if;

  select nullif(btrim(name), '') into v_me from public.profiles where id = auth.uid();
  v_was := case v_a.ended_as when 'paid_up' then 'paid up' else 'settled' end
    || coalesce(' on ' || to_char(v_a.ended_on, 'DD Mon YYYY'), '');

  if p_put_back then
    update public.debtor_accounts
       set ended_as = null, ended_on = null, ended_reason = null, ended_note = null, ended_by = null, ended_at = null,
           status = case when status ~* '^(written.off|closed)' then 'Active: Re-opened' else status end
     where id = p_account;
    /* THE PAID-UP LETTER MUST NOT GO: it tells the debtor nothing is owing. Every run still pending is stopped. */
    perform public.stop_workflows_on_close(p_account, 'A payment was reversed and the account was put back - ' || v_why);
    /* AND THE LISTING STANDS (Raptor H22, 3 Dec). Closing as paid up or settled raised "Remove the credit bureau
       listing" (bureau_removal_task), because the firm had no claim left. It has one again: taking the listing off
       now would tell the bureaus the debt was paid. A task nobody has done yet is withdrawn with the reason; one
       already DONE cannot be undone from here, so the note says so and a person lists it again. */
    with gone as (
      update public.tasks t
         set status = 'Cancelled', cancelled_at = public.raptor_now(),
             cancel_reason = 'A payment was reversed and the account was put back. The debt is not paid, so the listing stands.'
       where t.company_id = v_a.company_id and t.related_to_label = v_a.case_number
         and t.title like 'Remove the credit bureau listing on %'
         and t.status in ('Not Started', 'In Progress')
      returning 1)
    select count(*)::integer into v_withdrawn from gone;
    select count(*)::integer into v_removed from public.tasks t
     where t.company_id = v_a.company_id and t.related_to_label = v_a.case_number
       and t.title like 'Remove the credit bureau listing on %'
       and t.status = 'Completed' and (v_a.ended_at is null or t.completed_at >= v_a.ended_at);
    /* A SETTLEMENT WHOSE PAYMENT BOUNCED IS A PAYMENT DEFAULT (Stephan, 3 Dec): "A settlement whose payment bounced
       should read payment default, and it should be back ... the client needs to be informed: there was a
       settlement, the proposal was offered, he defaulted on the settlement." The account was closed as settled
       because the settlement was paid; it is not paid any more, so the offer is closed as defaulted -- not put
       back to approved, which would let a collector quote a figure the debtor has already failed to pay -- and
       the full balance is owing again. Somebody is given the job of telling the client: the liaison, or whoever
       put the account back where the client has none. The email itself is written from the Settlement card. */
    if v_a.ended_as = 'settled' then
      with d as (
        update public.account_settlements s
           set status = 'defaulted', closed_by = auth.uid(), closed_at = public.raptor_now(),
               closed_reason = 'Payment default: a payment towards it was reversed (' || v_why || ')'
         where s.account_id = p_account and s.status = 'paid'
        returning s.amount)
      select max(amount) into v_default from d;
      if v_default is not null then
        select c.name, p.id into v_client, v_liaison
          from public.companies c left join public.profiles p on p.name = c.liaison
         where c.id = v_a.company_id;
        insert into public.tasks (title, type, status, priority, owner_id, due_date, company_id, related_to_label)
        values ('Tell ' || coalesce(v_client, 'the client') || ' the settlement on ' || coalesce(v_a.case_number, 'this account')
                  || ' was not honoured - payment default',
                'Admin', 'Not Started', 'High', coalesce(v_liaison, auth.uid()), public.raptor_today() + 1,
                v_a.company_id, coalesce(v_a.case_number, 'Account'));
      end if;
    end if;
    insert into public.account_notes (account_id, body, source, author_name, created_by)
    values (p_account,
      'Put back by ' || coalesce(v_me, 'finance') || ' after a payment was reversed: ' || v_why
        || '. It had been closed as ' || v_was || '. It is on nobody''s desk until it is given out.'
        || case when v_default is not null then ' The settlement of R' || to_char(v_default, 'FM999999990.00')
             || ' is a payment default: the full balance is owing again and the client is to be told.' else '' end
        || case when v_withdrawn > 0 then ' The task to remove the credit bureau listing was withdrawn: the listing stands.' else '' end
        || case when v_removed > 0 then ' The credit bureau listing was ALREADY REMOVED after the close: it has to be listed again by hand.' else '' end,
      'system', v_me, auth.uid());
  else
    insert into public.account_notes (account_id, body, source, author_name, created_by)
    values (p_account,
      'A payment was reversed and ' || coalesce(v_me, 'finance') || ' left the account closed as ' || v_was
        || ': ' || v_why || '.',
      'system', v_me, auth.uid());
  end if;
end $function$;
