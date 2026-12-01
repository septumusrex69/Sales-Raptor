-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- sales_list_set_probability(p_value text, p_probability integer)
CREATE OR REPLACE FUNCTION public.sales_list_set_probability(p_value text, p_probability integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.sales_list_editor() then
    raise exception 'Only an Administrator or the Sales Manager changes this list.' using errcode = '42501';
  end if;
  if p_probability is null or p_probability not between 0 and 100 then raise exception 'A chance from 0 to 100.'; end if;
  update public.sales_list_items set probability = p_probability, updated_at = public.raptor_now(), updated_by = auth.uid()
   where list = 'deal_stage' and value = p_value and removed_at is null and not built_in;
  if not found then raise exception 'Only a stage the firm added has its own chance of closing.'; end if;
end $function$;
