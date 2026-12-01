-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- sales_list_remove(p_list text, p_value text, p_move_to text)
CREATE OR REPLACE FUNCTION public.sales_list_remove(p_list text, p_value text, p_move_to text DEFAULT NULL::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  item public.sales_list_items;
  used bigint;
begin
  if not public.sales_list_editor() then
    raise exception 'Only an Administrator or the Sales Manager changes this list.' using errcode = '42501';
  end if;
  select * into item from public.sales_list_items where list = p_list and value = p_value and removed_at is null for update;
  if not found then raise exception '"%" is not on the list.', p_value; end if;
  if item.built_in then raise exception '"%" is built in: Raptor itself uses it by name, so it stays.', p_value; end if;
  select coalesce(sum(u.uses), 0) into used from public.sales_list_usage(p_list) u where u.value = p_value;
  if used > 0 and p_move_to is null then
    raise exception '% still use "%": choose where to move them first.', used, p_value using errcode = 'P0001', hint = 'move_to';
  end if;
  if p_move_to is not null then
    if p_move_to = p_value or not exists (select 1 from public.sales_list_items where list = p_list and value = p_move_to and removed_at is null) then
      raise exception 'Move them to a value still on the list.';
    end if;
    if p_list = 'deal_stage' and p_move_to in ('Won', 'Rejected') then
      raise exception 'Deals are moved to an open stage; winning or rejecting a deal is done on the deal.';
    end if;
  end if;
  update public.sales_list_items set removed_at = public.raptor_now(), updated_at = public.raptor_now(), updated_by = auth.uid()
   where list = p_list and value = p_value;
  if used > 0 then return public.sales_list_move_rows(p_list, p_value, p_move_to); end if;
  return 0;
end $function$;
