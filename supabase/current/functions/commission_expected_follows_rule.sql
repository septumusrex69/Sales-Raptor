-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- commission_expected_follows_rule()
CREATE OR REPLACE FUNCTION public.commission_expected_follows_rule()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare v_banded boolean := jsonb_typeof(new.commission_bands) = 'array'
                            and jsonb_array_length(new.commission_bands) > 0;
begin
  if not v_banded and new.commission_rate is null then return new; end if;
  update public.debtor_accounts a
     set commission_rate_expected = x.rate,
         commission_rate_source = case when v_banded
           then coalesce(new.commission_bands_source, 'Sliding scale') else 'Client flat rate' end
    from (select d.id, case when v_banded
                 then public.commission_band_rate(new.commission_bands, d.capital_handed_over)
                 else new.commission_rate end as rate
            from public.debtor_accounts d where d.company_id = new.id) x
   where a.id = x.id
     and x.rate is not null
     and a.commission_rate_expected is distinct from x.rate;
  return new;
end
$function$;
