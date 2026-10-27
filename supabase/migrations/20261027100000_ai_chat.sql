-- AI booking assistant (phase 2): conversations and their messages.
--
-- ai_messages stores the exact Messages API content blocks (including
-- thinking and tool_use/tool_result) so each turn replays the history
-- unchanged, plus display_text — what the customer typed or saw — for the
-- staff transcript. Internal fields (summary_de, handoff_reason_de) are
-- always German; the original transcript stays in the customer's language.

create table public.ai_conversations (
  id uuid primary key default gen_random_uuid(),
  workshop_id uuid not null references public.workshops (id) on delete cascade,
  channel text not null default 'chat' check (channel in ('chat', 'phone')),
  -- sha256 of the secret the widget holds; only its holder may continue
  -- or read the conversation.
  token_hash text not null,
  status text not null default 'open' check (status in ('open', 'booked', 'handoff', 'resolved', 'closed')),
  language text check (language is null or language ~ '^[a-z]{2,3}$'),
  customer_name text,
  customer_phone text,
  customer_email text,
  customer_id uuid references public.customers (id) on delete set null,
  job_id uuid references public.jobs (id) on delete set null,
  booking_request_id uuid references public.booking_requests (id) on delete set null,
  summary_de text,
  handoff_reason_de text,
  handoff_urgency text check (handoff_urgency is null or handoff_urgency in ('normal', 'urgent')),
  user_message_count integer not null default 0,
  privacy_accepted_at timestamptz not null,
  -- sha256(ip + daily salt) for abuse analysis without storing the IP.
  ip_hash text,
  resolved_at timestamptz,
  resolved_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_message_at timestamptz not null default now()
);

create index ai_conversations_workshop_status_idx on public.ai_conversations (workshop_id, status, last_message_at desc);
create index ai_conversations_job_idx on public.ai_conversations (job_id);
create index ai_conversations_customer_idx on public.ai_conversations (customer_id);
create index ai_conversations_request_idx on public.ai_conversations (booking_request_id);
create index ai_conversations_resolved_by_idx on public.ai_conversations (resolved_by);

create trigger ai_conversations_set_updated_at before update on public.ai_conversations
  for each row execute function private.set_updated_at();

create table public.ai_messages (
  id bigint generated always as identity primary key,
  conversation_id uuid not null references public.ai_conversations (id) on delete cascade,
  workshop_id uuid not null references public.workshops (id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content jsonb not null,
  display_text text,
  created_at timestamptz not null default now()
);

create index ai_messages_conversation_idx on public.ai_messages (conversation_id, id);
create index ai_messages_workshop_idx on public.ai_messages (workshop_id);

-- Staff (owner/Meister) read transcripts; writes happen only through the
-- server. anon and mechanics get nothing.
alter table public.ai_conversations enable row level security;
alter table public.ai_messages enable row level security;
revoke all privileges on table public.ai_conversations, public.ai_messages from public, anon;
grant select, update on table public.ai_conversations to authenticated;
grant select on table public.ai_messages to authenticated;

create policy deny_anon on public.ai_conversations as restrictive for all to anon using (false) with check (false);
create policy deny_anon on public.ai_messages as restrictive for all to anon using (false) with check (false);

create policy manager_select on public.ai_conversations for select to authenticated
  using (private.has_workshop_role(workshop_id, array['owner', 'meister']::public.member_role[]));
create policy manager_update on public.ai_conversations for update to authenticated
  using (private.has_workshop_role(workshop_id, array['owner', 'meister']::public.member_role[]))
  with check (private.has_workshop_role(workshop_id, array['owner', 'meister']::public.member_role[]));
create policy manager_select on public.ai_messages for select to authenticated
  using (private.has_workshop_role(workshop_id, array['owner', 'meister']::public.member_role[]));

-- Retention (DSGVO): transcripts are deleted after 90 days; the demo
-- workshop's are wiped with the nightly demo reset.
select cron.unschedule(jobid) from cron.job where jobname in ('ai-conversation-retention', 'werkplan-demo-reset-ai');
select cron.schedule('ai-conversation-retention', '23 3 * * *',
  $$delete from public.ai_conversations where last_message_at < now() - interval '90 days'$$);
select cron.schedule('werkplan-demo-reset-ai', '0 2 * * *',
  $$delete from public.ai_conversations where workshop_id = '11111111-1111-4111-8111-111111111111'$$);
