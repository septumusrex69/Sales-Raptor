-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- cancel_client_arrangement(p_company uuid)
CREATE OR REPLACE FUNCTION public.cancel_client_arrangement(p_company uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not (public.has_capability('finance.view') and public.has_capability('business.view')) then
    raise exception 'Cancelling an arrangement needs both the trust and the business ticks.' using errcode = '42501';
  end if;
  update public.client_payment_arrangements set cancelled_at = public.raptor_now(), cancelled_by = auth.uid()
   where company_id = p_company and cancelled_at is null;
end $function$;
