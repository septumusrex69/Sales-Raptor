-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- sales_list_move_rows(p_list text, p_from text, p_to text)
CREATE OR REPLACE FUNCTION public.sales_list_move_rows(p_list text, p_from text, p_to text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  n integer := 0;
  k integer;
begin
  if p_list = 'deal_stage' then
    update public.deals set stage = p_to where stage = p_from;
    get diagnostics k = row_count; n := n + k;
  elsif p_list = 'lead_source' then
    update public.leads set source = p_to where source = p_from;
    get diagnostics k = row_count; n := n + k;
    update public.deals set source = p_to where source = p_from;
    get diagnostics k = row_count; n := n + k;
    update public.marketing_campaigns c
       set audience = jsonb_set(c.audience, '{sources}',
             (select coalesce(jsonb_agg(distinct case when s = p_from then p_to else s end), '[]'::jsonb)
                from jsonb_array_elements_text(c.audience -> 'sources') s))
     where c.status = 'draft' and c.audience ->> 'kind' = 'leads_by'
       and jsonb_typeof(c.audience -> 'sources') = 'array' and c.audience -> 'sources' ? p_from;
  elsif p_list = 'rejection_reason' then
    update public.leads set rejection_reason = p_to where rejection_reason = p_from;
    get diagnostics k = row_count; n := n + k;
    update public.deals set rejection_reason = p_to where rejection_reason = p_from;
    get diagnostics k = row_count; n := n + k;
  end if;
  return n;
end $function$;
