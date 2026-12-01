-- Run this once in the Supabase SQL editor after both of these exist:
--   vault secret livingo_function_url  = https://<project>.supabase.co/functions/v1/notify
--   vault secret livingo_webhook_secret = the same value as the function secret WEBHOOK_SECRET
-- and after pg_cron and pg_net are enabled (Database → Extensions).
-- It does not update pairs, members, streaks, words, attachments, or srs_states.
-- Re-running replaces the same job.

do $$
begin
  if exists (select 1 from cron.job where jobname = 'livingo-evening-reminder') then
    perform cron.unschedule('livingo-evening-reminder');
  end if;
end $$;

select cron.schedule(
  'livingo-evening-reminder',
  '*/15 * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'livingo_function_url'),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-livingo-webhook', (select decrypted_secret from vault.decrypted_secrets where name = 'livingo_webhook_secret')
    ),
    body := '{"type":"reminder"}'::jsonb
  );
  $$
);
