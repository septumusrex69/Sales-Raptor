-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-03 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- next_document_number(p_series text)
CREATE OR REPLACE FUNCTION public.next_document_number(p_series text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_n integer; v_prefix text; v_width integer;
begin
  update public.document_numbers set last_number = last_number + 1
   where series = p_series returning last_number, prefix, width into v_n, v_prefix, v_width;
  if v_n is null then raise exception 'No number series called %.', p_series using errcode = 'P0002'; end if;
  return v_prefix || lpad(v_n::text, greatest(v_width, length(v_n::text)), '0');
end $function$;
