-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- sales_list_reorder(p_list text, p_values text[])
CREATE OR REPLACE FUNCTION public.sales_list_reorder(p_list text, p_values text[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  want text[];
begin
  if not public.sales_list_editor() then
    raise exception 'Only an Administrator or the Sales Manager changes this list.' using errcode = '42501';
  end if;
  select coalesce(array_agg(value order by value), '{}') into want from public.sales_list_items
   where list = p_list and removed_at is null and position < 1000;
  if (select coalesce(array_agg(v order by v), '{}') from unnest(p_values) v) is distinct from want then
    raise exception 'The list has changed since it was opened: open it again.';
  end if;
  update public.sales_list_items i set position = o.n - 1, updated_at = public.raptor_now(), updated_by = auth.uid()
    from unnest(p_values) with ordinality o(v, n)
   where i.list = p_list and i.value = o.v;
end $function$;
