-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-03 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- role_capabilities(p_role text)
CREATE OR REPLACE FUNCTION public.role_capabilities(p_role text)
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select case p_role
    when 'Administrator' then array['quotes.raise',
      'finance.view','business.view','people.leave','payment.record','payment.approve','payment.reverse','payment.move',
      'payover.approve','payover.pay',
      'book.hand_out','book.reassign','book.freeze','book.export','floor.lead','campaign.run','handover.upload','handover.discard',
      'client.view','dispute.write_to_client','dispute.pool','mail.refile','settlement.approve',
      'marketing.send','library.view','library.edit']
    when 'Sales Manager' then array['quotes.raise','book.reassign','client.view','marketing.send','library.view']
    when 'Sales Representative' then array['quotes.raise','client.view','library.view']
    when 'Liaison Manager' then array['quotes.raise',
      'payment.record','book.hand_out','book.reassign','book.freeze','book.export','campaign.run','handover.upload',
      'client.view','dispute.write_to_client','settlement.approve','marketing.send','library.view']
    when 'Liaison' then array['quotes.raise',
      'payment.record','book.freeze','campaign.run','handover.upload','client.view','dispute.write_to_client','settlement.approve',
      'library.view']
    when 'Call Centre Manager' then array[
      'payment.record','book.hand_out','book.export','floor.lead','campaign.run','client.view','library.view']
    when 'Pre-legal Team Leader' then array[
      'payment.record','book.hand_out','book.freeze','book.export','floor.lead','campaign.run','client.view','library.view']
    -- NO client.view: a pre-legal agent works debtors, not the firm's relationships.
    when 'Pre-legal Agent' then array['library.view']
    when 'Read Only' then array['library.view']
    else array[]::text[]
  end
$function$;
