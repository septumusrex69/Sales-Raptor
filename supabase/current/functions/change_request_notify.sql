-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- change_request_notify()
CREATE OR REPLACE FUNCTION public.change_request_notify()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_who text;
  v_word text;
begin
  if tg_op = 'INSERT' then
    select coalesce(name, 'Somebody') into v_who from public.profiles where id = new.created_by;
    insert into public.notifications (user_id, type, message, link)
    select p.id, 'change_request.new',
           v_who || ' asked for a change (R-' || new.number
             || coalesce(', ' || new.department, '') || coalesce(' · ' || new.pane, '') || '): '
             || left(btrim(new.description), 90)
             || case when length(btrim(new.description)) > 90 then '…' else '' end,
           '/requests?r=' || new.number
      from public.profiles p
     where p.role = 'Administrator' and p.status = 'Active' and p.id <> new.created_by;
    return new;
  end if;
  new.updated_at := now();
  if new.status is distinct from old.status then
    new.decided_by := auth.uid();
    new.decided_at := now();
    new.closed_at := case when new.status in ('done', 'declined') then coalesce(old.closed_at, now()) else null end;
    if new.created_by is distinct from auth.uid() then
      v_word := case new.status when 'accepted' then 'was approved' when 'building' then 'is in development'
                                when 'done' then 'is released — please test it' when 'declined' then 'was declined: ' || coalesce(new.admin_note, '')
                                else 'is back to Submitted' end;
      insert into public.notifications (user_id, type, message, link)
      values (new.created_by, 'change_request.status', 'Your request R-' || new.number || ' ' || v_word, '/requests?r=' || new.number);
    end if;
  end if;
  return new;
end
$function$;
