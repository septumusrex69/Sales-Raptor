-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- discard_import_batch_part(p_batch uuid, p_limit integer)
CREATE OR REPLACE FUNCTION public.discard_import_batch_part(p_batch uuid, p_limit integer DEFAULT 200)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_accounts int;
  v_remaining int;
  v_batches int := 0;
  v_clients int := 0;
begin
  -- The same three guards as discard_import_batch, word for word: who may, which run, and never money already split.
  if public.current_user_role() is distinct from 'Administrator' or not public.has_capability('finance.view') then
    raise exception 'Only an Administrator with the trust account can take an import back out.' using errcode = '42501';
  end if;
  if p_batch is null then
    raise exception 'Which import? No batch id was given.' using errcode = '22023';
  end if;
  if exists (select 1 from public.payment_allocations a
               join public.debtor_accounts d on d.id = a.account_id
              where d.import_batch_id = p_batch)
     or exists (select 1 from public.trust_creditor_entries t
                  join public.debtor_accounts d on d.id = t.account_id
                 where d.import_batch_id = p_batch) then
    raise exception 'Money on this import has already been split or put in trust, so it cannot simply be taken out. Ask an administrator.'
      using errcode = '22023';
  end if;

  delete from public.debtor_accounts
   where id in (select id from public.debtor_accounts where import_batch_id = p_batch
                 limit greatest(1, least(coalesce(p_limit, 200), 1000)));
  get diagnostics v_accounts = row_count;
  select count(*) into v_remaining from public.debtor_accounts where import_batch_id = p_batch;

  -- ONLY ONCE NO ACCOUNT IS LEFT: a batch or a client taken out from under accounts still standing would either
  -- be refused or take them with it, and the run is not "taken back out" until it all is.
  if v_remaining = 0 then
    delete from public.handovers where import_batch_id = p_batch;
    get diagnostics v_batches = row_count;
    delete from public.companies where import_batch_id = p_batch;
    get diagnostics v_clients = row_count;
    update public.swordfish_import_runs set discarded_at = now()
     where id = p_batch and discarded_at is null;
  end if;

  return jsonb_build_object('accounts', v_accounts, 'remaining', v_remaining, 'batches', v_batches, 'clients', v_clients);
end $function$;
