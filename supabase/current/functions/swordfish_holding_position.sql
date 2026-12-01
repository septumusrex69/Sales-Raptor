-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- swordfish_holding_position()
CREATE OR REPLACE FUNCTION public.swordfish_holding_position()
 RETURNS TABLE(amount numeric, reason text, set_at timestamp with time zone, set_by_name text, as_at date, paid_out numeric, payovers numeric, drawings numeric, lines integer, left_over numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select x.amount, s.reason, s.set_at, p.name, x.as_at, x.paid_out, x.payovers, x.drawings, x.lines, x.left_over
    from public.swordfish_holding_figures() x
    join public.swordfish_holding s on s.id
    left join public.profiles p on p.id = s.set_by
   where public.has_capability('finance.view')
$function$;
