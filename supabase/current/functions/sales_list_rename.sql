-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- sales_list_rename(p_list text, p_old text, p_new text)
CREATE OR REPLACE FUNCTION public.sales_list_rename(p_list text, p_old text, p_new text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v text := btrim(coalesce(p_new, ''));
  item public.sales_list_items;
begin
  if not public.sales_list_editor() then
    raise exception 'Only an Administrator or the Sales Manager changes this list.' using errcode = '42501';
  end if;
  select * into item from public.sales_list_items where list = p_list and value = p_old and removed_at is null for update;
  if not found then raise exception '"%" is not on the list.', p_old; end if;
  if item.built_in then raise exception '"%" is built in: Raptor itself uses it by name, so it keeps its name.', p_old; end if;
  if length(v) = 0 or length(v) > 60 then raise exception 'Give it a name of 1 to 60 characters.'; end if;
  if v = p_old then return 0; end if;
  if exists (select 1 from public.sales_list_items where list = p_list and lower(value) = lower(v) and value <> p_old) then
    raise exception '"%" is already on the list (or was, and can be added back).', v;
  end if;
  update public.sales_list_items set value = v, updated_at = public.raptor_now(), updated_by = auth.uid()
   where list = p_list and value = p_old;
  return public.sales_list_move_rows(p_list, p_old, v);
end $function$;
