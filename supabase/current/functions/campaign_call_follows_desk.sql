-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- campaign_call_follows_desk()
CREATE OR REPLACE FUNCTION public.campaign_call_follows_desk()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_old public.diary_entries%rowtype;
  v_new uuid;
  v_name text;
begin
  if new.assigned_to is not distinct from old.assigned_to then
    return new;
  end if;
  select d.* into v_old
    from public.diary_entries d
    join public.campaigns c on c.id = d.campaign_id
   where d.account_id = new.id and d.state = 'open' and d.kind = 'campaign'
     and c.call_kind = 'work'
   for update of d;
  if not found or v_old.owner_id is not distinct from new.assigned_to then
    return new;
  end if;

  if new.assigned_to is null then
    update public.diary_entries
       set state = 'cancelled',
           outcome = coalesce(outcome, 'Taken off the diary: the account was left on nobody''s desk mid-campaign')
     where id = v_old.id;
    return new;
  end if;

  select nullif(btrim(p.name), '') into v_name from public.profiles p where p.id = new.assigned_to;
  update public.diary_entries
     set state = 'moved', moved_at = public.raptor_now(), moved_by = auth.uid(),
         moved_reason = 'Account reallocated to ' || coalesce(v_name, 'another collector')
   where id = v_old.id;
  insert into public.diary_entries
    (account_id, owner_id, due_on, kind, rank, campaign_id, source, reason, created_by, created_by_name)
  values
    (v_old.account_id, new.assigned_to, v_old.due_on, v_old.kind, v_old.rank, v_old.campaign_id,
     v_old.source, v_old.reason, v_old.created_by, v_old.created_by_name)
  returning id into v_new;
  update public.diary_entries set moved_to = v_new where id = v_old.id;
  return new;
end $function$;
