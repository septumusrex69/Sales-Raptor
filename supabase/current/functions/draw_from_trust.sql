-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- draw_from_trust(p_amount numeric, p_reference text, p_company uuid)
CREATE OR REPLACE FUNCTION public.draw_from_trust(p_amount numeric, p_reference text, p_company uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_id uuid;
  v_held numeric;
  v_drawable numeric;
  v_ref text := nullif(btrim(coalesce(p_reference, '')), '');
begin
  -- BOTH TICKS. A drawing is made from the business side and moves trust money, so it needs the
  -- business workspace AND the trust account -- the firm's ruling of 7 Oct 2026.
  if not (public.has_capability('finance.view') and public.has_capability('business.view')) then
    raise exception 'Drawing from the trust account needs both the trust and the business ticks.'
      using errcode = '42501';
  end if;
  if coalesce(p_amount, 0) <= 0 then
    raise exception 'A drawing is an amount, so it has to be more than nothing.' using errcode = '22023';
  end if;
  if v_ref is null then
    raise exception 'Say which transfer this is.' using errcode = '22023';
  end if;

  -- THE FIRM DRAWS ONLY WHAT IS ITS OWN AND WHOSE CLIENT HAS BEEN PAID (10 Oct) -- see
  -- firm_trust_split. Drawing more is a trust shortfall, refused here rather than found at a
  -- reconciliation three weeks later.
  /* ONE DRAWING AT A TIME (Raptor H22, finance review). Two measured at the same moment each fitted inside what the
     firm may draw and together did not: a trust shortfall made of two honest transfers. */
  perform pg_advisory_xact_lock(hashtextextended('trust_drawing', 0));
  select s.held, s.drawable into v_held, v_drawable from public.firm_trust_split(p_company) s;
  if p_amount > coalesce(v_drawable, 0) then
    if p_amount <= coalesce(v_held, 0) then
      /* Below nil when a receipt whose share was already drawn is reversed: the firm owes that back
         first, so it may draw nothing -- said as nothing, not as a minus. */
      raise exception 'The firm may draw % now. The rest of its % in trust waits until the clients it came from have been paid.',
        case when coalesce(v_drawable, 0) > 0 then 'R ' || to_char(v_drawable, 'FM999999990.00') else 'nothing' end,
        'R ' || to_char(v_held, 'FM999999990.00')
        using errcode = '22023';
    end if;
    raise exception 'The firm has % in trust and this would draw %. Drawing more than is earned is a trust shortfall.',
      to_char(coalesce(v_held, 0), 'FM999999990.00'), to_char(p_amount, 'FM999999990.00')
      using errcode = '22023';
  end if;

  insert into public.trust_creditor_entries (party, company_id, amount, reason, created_by)
  values ('firm', p_company, -round(p_amount, 2),
          'Drawn to the business account - ' || v_ref, auth.uid())
  returning id into v_id;
  return v_id;
end $function$;
