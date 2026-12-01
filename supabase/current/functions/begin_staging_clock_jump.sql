-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- begin_staging_clock_jump(p_to date, p_reason text)
CREATE OR REPLACE FUNCTION public.begin_staging_clock_jump(p_to date, p_reason text DEFAULT NULL::text)
 RETURNS date
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_from date := public.raptor_today();
begin
  perform public.staging_clock_guard();
  if p_to is null then
    raise exception 'Say which date to jump to.' using errcode = '22023';
  end if;
  if p_to <= v_from then
    raise exception 'The staging clock only goes forward (it is on %). To start again earlier, clear staging.',
      to_char(v_from, 'DD Mon YYYY') using errcode = '22023';
  end if;
  insert into public.finance_setting_changes (setting, old_value, new_value, reason, changed_by)
  values ('staging_clock', to_char(v_from, 'YYYY-MM-DD'), to_char(p_to, 'YYYY-MM-DD'),
          coalesce(nullif(btrim(coalesce(p_reason, '')), ''), 'Staging clock jump'), auth.uid());
  return v_from;
end $function$;
