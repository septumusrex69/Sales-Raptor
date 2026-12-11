-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- signing_mandate_rules()
CREATE OR REPLACE FUNCTION public.signing_mandate_rules()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_role text;
  v_company uuid;
begin
  if auth.uid() is null or new.mandate is null then return new; end if;
  if tg_op = 'UPDATE' and new.mandate is not distinct from old.mandate
     and new.deal_id is not distinct from old.deal_id and new.lead_id is not distinct from old.lead_id then
    return new;
  end if;
  v_role := current_user_role();
  if v_role = 'Administrator' then return new; end if;
  if v_role is null or v_role not in ('Sales Representative', 'Sales Manager', 'Liaison', 'Liaison Manager') then
    raise exception 'Only the sales team, a liaison or an Administrator sends a mandate.';
  end if;
  select coalesce(d.company_id, l.company_id) into v_company
    from (select 1) one
    left join public.deals d on d.id = new.deal_id
    left join public.leads l on l.id = new.lead_id;
  if v_company is not null and exists (
       select 1 from public.companies c where c.id = v_company and c.mandate_signed_at is not null) then
    raise exception 'This client has already signed a mandate. A new one changes their commission, so only an Administrator sends it.';
  end if;
  return new;
end;
$function$;
