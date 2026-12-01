-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- sales_list_add(p_list text, p_value text, p_probability integer)
CREATE OR REPLACE FUNCTION public.sales_list_add(p_list text, p_value text, p_probability integer DEFAULT NULL::integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v text := btrim(coalesce(p_value, ''));
  hit public.sales_list_items;
  pos integer;
begin
  if not public.sales_list_editor() then
    raise exception 'Only an Administrator or the Sales Manager changes this list.' using errcode = '42501';
  end if;
  if p_list not in ('deal_stage', 'lead_source', 'rejection_reason') then raise exception 'No such list.'; end if;
  if length(v) = 0 or length(v) > 60 then raise exception 'Give it a name of 1 to 60 characters.'; end if;
  if p_probability is not null and (p_list <> 'deal_stage' or p_probability not between 0 and 100) then
    raise exception 'A chance of closing is a deal stage''s, from 0 to 100.';
  end if;
  select * into hit from public.sales_list_items where list = p_list and lower(value) = lower(v) limit 1;
  if found and hit.removed_at is null then raise exception '"%" is already on the list.', hit.value; end if;
  select coalesce(max(position), -1) + 1 into pos from public.sales_list_items
   where list = p_list and removed_at is null and position < 1000;
  if hit.value is not null then
    update public.sales_list_items
       set removed_at = null, position = pos, probability = case when p_list = 'deal_stage' then coalesce(p_probability, probability, 40) end,
           updated_at = public.raptor_now(), updated_by = auth.uid()
     where list = p_list and value = hit.value;
  else
    insert into public.sales_list_items (list, value, position, probability, updated_by)
    values (p_list, v, pos, case when p_list = 'deal_stage' then coalesce(p_probability, 40) end, auth.uid());
  end if;
end $function$;
