-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- change_request_edit(p_number integer, p_description text)
CREATE OR REPLACE FUNCTION public.change_request_edit(p_number integer, p_description text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  r public.change_requests;
  v_new text := btrim(coalesce(p_description, ''));
  v_who text;
begin
  select * into r from public.change_requests where number = p_number;
  if not found then raise exception 'There is no request R-%.', p_number using errcode = '22023'; end if;
  if auth.uid() is distinct from r.created_by and coalesce(public.current_user_role(), '') <> 'Administrator' then
    raise exception 'Only the person who sent R-%, or an Administrator, may correct it.', p_number using errcode = '42501';
  end if;
  if r.status not in ('new', 'accepted') then
    raise exception 'Claude has started on R-% (or it is finished), so its words are the record now. Add a comment instead.', p_number using errcode = '22023';
  end if;
  if v_new = '' then raise exception 'A request needs words.' using errcode = '22023'; end if;
  if v_new = btrim(r.description) then return; end if;
  update public.change_requests set description = v_new, updated_at = public.raptor_now() where id = r.id;
  insert into public.change_request_events (request_id, kind, body, by_id)
  values (r.id, 'edited', r.description, auth.uid());

  -- S15: AND THE SENDER HEARS OF IT, with the new words, when it was not they who changed them.
  if r.created_by is not null and r.created_by is distinct from auth.uid() then
    select coalesce(name, 'Somebody') into v_who from public.profiles where id = auth.uid();
    insert into public.notifications (user_id, type, message, link)
    values (r.created_by, 'change_request.edited',
            coalesce(v_who, 'Somebody') || ' reworded your request R-' || r.number || '. It now reads: '
              || left(v_new, 160) || case when length(v_new) > 160 then '…' else '' end,
            '/requests?r=' || r.number);
  end if;
end $function$;
