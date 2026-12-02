-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- bring_forward_client_balances(p_source text, p_month date, p_cut_over date, p_rows jsonb)
CREATE OR REPLACE FUNCTION public.bring_forward_client_balances(p_source text, p_month date, p_cut_over date, p_rows jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_source text := nullif(btrim(coalesce(p_source, '')), '');
  v_label text;
  v_row jsonb;
  v_company uuid;
  v_amount numeric;
  v_ref text;
  v_added integer := 0;
  v_skipped integer := 0;
  v_owed numeric := 0;
  v_credited numeric := 0;
begin
  if public.current_user_role() is distinct from 'Administrator'
     or not public.has_capability('finance.view') then
    raise exception 'Bringing balances forward is for an Administrator with the trust tick.'
      using errcode = '42501';
  end if;
  if v_source is null then
    raise exception 'Say which file the balances come from.' using errcode = '22023';
  end if;
  if p_month is null then
    raise exception 'Say which month of the sheet is being brought forward.' using errcode = '22023';
  end if;
  if p_cut_over is null then
    raise exception 'Say the cut-over date the balances are brought forward on.' using errcode = '22023';
  end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'There is nothing to bring forward.' using errcode = '22023';
  end if;
  /* ONE BALANCE A CLIENT. Two rows matched to one client is a question for a person (two figures,
     or a wrong match), never a sum taken here. */
  if (select count(*) <> count(distinct x->>'company_id') from jsonb_array_elements(p_rows) x) then
    raise exception 'A client appears on more than one row. Bring forward one balance a client.'
      using errcode = '22023';
  end if;

  v_label := 'Balance brought forward from Swordfish (' || to_char(p_month, 'FMMonth YYYY') || ')';
  /* Two presses at once must not both find nothing there and both write. */
  perform pg_advisory_xact_lock(hashtext('bring_forward_client_balances'));

  for v_row in select * from jsonb_array_elements(p_rows) loop
    v_company := nullif(v_row->>'company_id', '')::uuid;
    v_amount := round((v_row->>'amount')::numeric, 2);
    v_ref := nullif(btrim(coalesce(v_row->>'row_ref', '')), '');
    if v_ref is null then
      raise exception 'Every balance needs the cell it came from.' using errcode = '22023';
    end if;
    if v_company is null or not exists (select 1 from public.companies where id = v_company) then
      raise exception 'The client for % is not in Raptor.', v_ref using errcode = 'P0002';
    end if;
    if v_amount is null or v_amount = 0 then
      raise exception '% has nothing to bring forward.', v_ref using errcode = '22023';
    end if;
    if exists (select 1 from public.client_charges c
                where c.company_id = v_company and c.kind = 'brought_forward'
                  and c.cancelled_at is null) then
      v_skipped := v_skipped + 1;
      continue;
    end if;
    insert into public.client_charges (
      company_id, kind, description, amount, vat, settlement, raised_by, raised_on,
      source_file, source_ref)
    values (
      v_company, 'brought_forward', v_label, v_amount, 0, 'set_off', auth.uid(), p_cut_over,
      v_source, v_ref);
    v_added := v_added + 1;
    if v_amount > 0 then v_owed := v_owed + v_amount;
    else v_credited := v_credited - v_amount; end if;
  end loop;

  return jsonb_build_object('added', v_added, 'skipped', v_skipped,
                            'owed', v_owed, 'credited', v_credited);
end $function$;
