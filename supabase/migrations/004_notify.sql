-- 004: push platform and an evening-reminder log.
-- Additive and idempotent. Does not update, delete, or rewrite rows in
-- pairs, members, streaks, words, attachments, or srs_states.

alter table public.push_subscriptions
  add column if not exists platform text not null default 'web';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'push_subscriptions_platform_check') then
    alter table public.push_subscriptions
      add constraint push_subscriptions_platform_check check (platform in ('web', 'fcm'));
  end if;
end $$;

create table if not exists public.reminder_log (
  member_id uuid not null references public.members (id) on delete cascade,
  local_date date not null,
  sent_at timestamptz not null default now(),
  primary key (member_id, local_date)
);

alter table public.reminder_log enable row level security;
revoke all on public.reminder_log from anon, authenticated;
