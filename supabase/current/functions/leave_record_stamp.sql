-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- leave_record_stamp()
CREATE OR REPLACE FUNCTION public.leave_record_stamp()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.created_at := public.raptor_now();
    new.cancelled_at := null;
    new.cancelled_by := null;
    new.cancel_reason := null;
    if new.entry = 'taken' and exists (
      select 1 from public.leave_records r
       where r.user_id = new.user_id and r.entry = 'taken' and r.cancelled_at is null
         and r.starts_on <= new.ends_on and new.starts_on <= r.ends_on) then
      raise exception 'There is already leave recorded on some of those days.' using errcode = '23P01';
    end if;
    if new.entry = 'adjustment' then
      new.note := btrim(new.note);
    end if;
    return new;
  end if;
  if old.cancelled_at is not null then
    raise exception 'That leave is already cancelled.' using errcode = '22023';
  end if;
  if old.entry = 'adjustment' then
    raise exception 'An adjustment is not cancelled: add another adjustment the other way, with a reason.' using errcode = '22023';
  end if;
  if (new.user_id, new.kind, new.entry, new.starts_on, new.ends_on, new.start_half, new.end_half, new.days,
      new.note, new.created_by, new.created_at, new.application_id)
     is distinct from
     (old.user_id, old.kind, old.entry, old.starts_on, old.ends_on, old.start_half, old.end_half, old.days,
      old.note, old.created_by, old.created_at, old.application_id) then
    raise exception 'Leave is not edited: cancel it, with a reason, and record it again.' using errcode = '22023';
  end if;
  if length(btrim(coalesce(new.cancel_reason, ''))) < 3 then
    raise exception 'Say why the leave is cancelled.' using errcode = '22023';
  end if;
  new.cancel_reason := btrim(new.cancel_reason);
  new.cancelled_at := public.raptor_now();
  new.cancelled_by := auth.uid();
  return new;
end $function$;
