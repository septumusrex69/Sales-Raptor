-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- finance_split(p_payment numeric, p_interest numeric, p_costs numeric, p_capital numeric, p_vat numeric, p_fee_rate numeric, p_fee_cap_excl numeric)
CREATE OR REPLACE FUNCTION public.finance_split(p_payment numeric, p_interest numeric, p_costs numeric, p_capital numeric, p_vat numeric, p_fee_rate numeric, p_fee_cap_excl numeric)
 RETURNS TABLE(fee_excl numeric, fee_vat numeric, half_a numeric, half_b numeric, to_interest numeric, to_costs numeric, to_capital numeric, rolled numeric, excess numeric)
 LANGUAGE plpgsql
 IMMUTABLE
AS $function$
declare
  v_costs numeric;
  v_rem numeric;
  v_pot numeric;
  v_over numeric;
  v_i numeric;
  v_c numeric;
  v_i2 numeric;
  v_c2 numeric;
  v_base numeric;
begin
  /* 1. THE RECEIPT FEE, CHARGED IMMEDIATELY BEFORE THE PAYMENT -- so the payment can pay it.
        Annexure B item 9: 10 per cent of the payment, capped, plus VAT. It joins costs.
        THE BASE IS NEVER MORE THAN WHAT WAS OWED (S18, Stephan 5 Nov): an overpayment is charged
        on what it took to settle, not on money that was never a payment towards the debt. */
  v_base   := least(greatest(p_payment, 0),
                    greatest(coalesce(p_interest, 0), 0) + greatest(coalesce(p_costs, 0), 0)
                    + greatest(coalesce(p_capital, 0), 0));
  /* ROUNDED ONCE, ON THE VAT-INCLUSIVE FIGURE (finance review, 30 Nov; Stephan: "round it up like Swordfish").
     The "To settle" figure a debtor is quoted (receiptFeeInclVat) rounds 10% x 1.15 once; this rounded the fee and
     then the VAT on the rounded fee, and on 29% of balances the two were a cent apart -- a debtor paying the quote
     exactly was left owing R0,01 or holding a R0,01 credit. The VAT is what is left of the inclusive figure, so the
     two parts still add to it. */
  fee_excl := round(least(v_base * p_fee_rate, p_fee_cap_excl), 2);
  fee_vat  := round(least(v_base * p_fee_rate, p_fee_cap_excl) * (1 + coalesce(p_vat, 0)), 2) - fee_excl;
  v_costs  := greatest(coalesce(p_costs, 0), 0) + fee_excl + fee_vat;

  /* 2. FIFTY-FIFTY. half_b takes the odd cent, so the two halves always add back to the payment. */
  half_a := round(greatest(p_payment, 0) / 2, 2);
  half_b := greatest(p_payment, 0) - half_a;

  /* 3. HALF A: INTEREST FIRST, THEN COSTS (VAT-inclusive). */
  v_i   := least(half_a, greatest(coalesce(p_interest, 0), 0));
  v_rem := half_a - v_i;
  v_c   := least(v_rem, v_costs);
  v_rem := v_rem - v_c;
  rolled := v_rem;

  /* 4. HALF B, PLUS WHATEVER HALF A COULD NOT USE: CAPITAL. */
  v_pot := half_b + rolled;
  to_capital := least(v_pot, greatest(coalesce(p_capital, 0), 0));
  v_over := v_pot - to_capital;

  /* 5. CAPITAL SETTLED AND MONEY STILL LEFT: remaining interest, then remaining costs; anything
        after that is an overpayment held as a credit, never paid to the client. */
  v_i2 := least(v_over, greatest(coalesce(p_interest, 0) - v_i, 0));
  v_over := v_over - v_i2;
  v_c2 := least(v_over, greatest(v_costs - v_c, 0));
  v_over := v_over - v_c2;

  to_interest := v_i + v_i2;
  to_costs    := v_c + v_c2;
  excess      := v_over;
  return next;
end $function$;
