-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- record_account_change()
CREATE OR REPLACE FUNCTION public.record_account_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_old jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_new jsonb := case when tg_op in ('UPDATE', 'INSERT') then to_jsonb(new) end;
  v_row jsonb := coalesce(v_new, v_old);
  v_account uuid;
  v_changed jsonb;
begin
  if tg_table_name = 'account_director_companies' then
    select d.account_id into v_account from public.account_directors d where d.id = (v_row ->> 'director_id')::uuid;
  else
    v_account := (v_row ->> 'account_id')::uuid;
  end if;
  if tg_op = 'UPDATE' then
    select jsonb_object_agg(n.key, jsonb_build_object('from', v_old -> n.key, 'to', n.value)) into v_changed
      from jsonb_each(v_new) n
     where n.value is distinct from (v_old -> n.key) and n.key not in ('updated_at');
    if v_changed is null then return null; end if;
  else
    v_changed := jsonb_strip_nulls(v_row);
  end if;
  insert into public.account_record_changes (by_user, account_id, table_name, row_id, op, changed)
  values (auth.uid(), v_account, tg_table_name, (v_row ->> 'id')::uuid, lower(tg_op), v_changed);
  return null;
end;
$function$;
