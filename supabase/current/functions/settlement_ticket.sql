-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- settlement_ticket()
CREATE OR REPLACE FUNCTION public.settlement_ticket()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_me text;
        v_debtor text;
        v_kind text;
begin
  if tg_op = 'INSERT' then
    perform public.raise_settlement_ticket(new.id);
    if new.status = 'proposed' then
      perform public.workflow_hold_account(new.account_id, 'settlement', null, new.id);
    end if;
    return new;
  end if;
  if new.status is not distinct from old.status then return new; end if;
  select name into v_me from public.profiles where id = auth.uid();
  update public.account_queries
     set status = 'closed', closed_at = public.raptor_now(), closed_by = auth.uid(), closed_by_name = v_me,
         updated_at = public.raptor_now()
   where settlement_id = new.id and status <> 'closed';
  if new.status in ('declined', 'withdrawn') then
    perform public.workflow_resume_account(new.account_id,
      case new.status when 'declined' then 'The client declined the settlement' else 'The settlement offer was withdrawn' end,
      'settlement');
  end if;
  if old.status = 'proposed' and new.status in ('approved', 'declined') then
    v_kind := case when new.status = 'declined' then 'settlement_declined'
                   when new.amount <> coalesce(new.offered_amount, new.amount) then 'settlement_countered'
                   else 'settlement_accepted' end;
    insert into public.workflow_runs (account_id, version_id, started_on, started_by)
    select new.account_id, v.id, public.raptor_today(), auth.uid()
      from public.workflow_versions v
     where v.state = 'active' and v.trigger_kind = v_kind
       and not exists (select 1 from public.workflow_runs r
                        where r.account_id = new.account_id and r.version_id = v.id and r.state = 'running');
    if new.proposed_by is not null and new.proposed_by is distinct from auth.uid() then
      select coalesce(nullif(btrim(concat_ws(' ', d.debtor_first_name, d.debtor_surname)), ''), d.case_number)
        into v_debtor from public.debtor_accounts d where d.id = new.account_id;
      insert into public.notifications (user_id, type, message, link)
      values (new.proposed_by, 'settlement.' || new.status,
        case when v_kind = 'settlement_declined'
          then 'The client declined the settlement on ' || coalesce(v_debtor, 'the account') || '. The debtor has been sent the letter.'
          when v_kind = 'settlement_countered'
          then 'The client made a counter offer on ' || coalesce(v_debtor, 'the account') || ': R'
               || to_char(new.amount, 'FM999999990.00') || ' by ' || to_char(new.expires_on, 'FMDD Mon YYYY')
               || '. The debtor has been sent the letter.'
          else 'The client approved the settlement on ' || coalesce(v_debtor, 'the account') || ': R'
               || to_char(new.amount, 'FM999999990.00') || ', to be paid in full by '
               || to_char(new.expires_on, 'FMDD Mon YYYY') || '. The debtor has been sent the letter.'
        end,
        '/accounts/' || new.account_id);
    end if;
  end if;
  return new;
end
$function$;
