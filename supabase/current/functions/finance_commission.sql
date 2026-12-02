-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- finance_commission(p_amount numeric, p_rate numeric, p_bands jsonb, p_cumulative_before numeric)
CREATE OR REPLACE FUNCTION public.finance_commission(p_amount numeric, p_rate numeric, p_bands jsonb, p_cumulative_before numeric)
 RETURNS numeric
 LANGUAGE plpgsql
 IMMUTABLE
AS $function$
declare
  v_total numeric := 0;
  v_lo numeric := 0;
  v_hi numeric;
  v_rate numeric;
  v_amount numeric := greatest(coalesce(p_amount, 0), 0);
  v_from numeric := greatest(coalesce(p_cumulative_before, 0), 0);
  b jsonb;
begin
  if v_amount = 0 then return 0; end if;

  if p_bands is null then
    if p_rate is null then return null; end if;
    return round(v_amount * p_rate, 2);
  end if;

  /* IN THE ORDER THE MANDATE WRITES THEM. jsonb keeps array order, and `with ordinality` is what
     keeps it here -- a band list read out of order prices the top slice at the bottom rate. */
  for b in select e from jsonb_array_elements(p_bands) with ordinality t(e, n) order by t.n loop
    v_rate := (b->>'rate')::numeric;
    v_hi := case when b->>'upTo' is null then null else (b->>'upTo')::numeric end;
    /* The slice of [cumulative, cumulative + amount] that falls inside this band. */
    v_total := v_total + greatest(
      0,
      least(v_from + v_amount, coalesce(v_hi, v_from + v_amount)) - greatest(v_from, v_lo)
    ) * v_rate;
    v_lo := v_hi;
    exit when v_hi is null;
  end loop;

  /* ROUNDED ONCE, AT THE END, so a payment crossing a boundary is not rounded twice -- the firm's
     decision 5 is per LINE, and a line is a payment, not a band. */
  return round(v_total, 2);
end $function$;
