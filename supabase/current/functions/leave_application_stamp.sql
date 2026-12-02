-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- leave_application_stamp()
CREATE OR REPLACE FUNCTION public.leave_application_stamp()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  if new.user_id is distinct from auth.uid() then
    raise exception 'You apply for your own leave only.' using errcode = '42501';
  end if;
  new.status := 'pending';
  new.decided_by := null;
  new.decided_at := null;
  new.decline_reason := null;
  new.leave_record_id := null;
  new.mailed_at := null;
  new.decision_mailed_at := null;
  new.created_at := public.raptor_now();
  new.reason := nullif(btrim(coalesce(new.reason, '')), '');
  if exists (
    select 1 from public.leave_records r
     where r.user_id = new.user_id and r.entry = 'taken' and r.cancelled_at is null
       and r.starts_on <= new.ends_on and new.starts_on <= r.ends_on) then
    raise exception 'You already have leave recorded on some of those days.' using errcode = '23P01';
  end if;
  if exists (
    select 1 from public.leave_applications a
     where a.user_id = new.user_id and a.status = 'pending'
       and a.starts_on <= new.ends_on and new.starts_on <= a.ends_on) then
    raise exception 'You have already applied for some of those days.' using errcode = '23P01';
  end if;
  return new;
end $function$;
