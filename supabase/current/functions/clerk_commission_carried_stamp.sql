-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- clerk_commission_carried_stamp()
CREATE OR REPLACE FUNCTION public.clerk_commission_carried_stamp()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_orig record;
begin
  new.created_by := auth.uid();
  new.created_at := public.raptor_now();
  if new.reverses_id is not null then
    select * into v_orig from public.clerk_commission_carried where id = new.reverses_id;
    if v_orig.id is null or v_orig.reverses_id is not null then
      raise exception 'Only a carried-over entry can be reversed, and only once.' using errcode = '22023';
    end if;
    new.user_id := v_orig.user_id;
    new.company_id := v_orig.company_id;
    new.amount := -v_orig.amount;
    new.reason := btrim(new.reason);
  end if;
  return new;
end $function$;
