-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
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
    insert into public.account_notes (account_id, body, source, author_name, created_by)
    values (p_account,
      'Put back by ' || coalesce(v_me, 'finance') || ' after a payment was reversed: ' || v_why
        || '. It had been closed as ' || v_was || '. It is on nobody''s desk until it is given out.',
      'system', v_me, auth.uid());
  else
    insert into public.account_notes (account_id, body, source, author_name, created_by)
    values (p_account,
      'A payment was reversed and ' || coalesce(v_me, 'finance') || ' left the account closed as ' || v_was
        || ': ' || v_why || '.',
      'system', v_me, auth.uid());
  end if;
end $function$;
