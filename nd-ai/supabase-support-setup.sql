-- ND AI unified support: Web, Windows EXE and Android APK. WhatsApp channel is reserved for a later activation.
-- Run this migration in Supabase SQL Editor before enabling the support API.
-- Chat content is retained for 30 days; the Worker performs hourly cleanup.

create table if not exists public.nd_ai_support_conversations (
  id uuid primary key default gen_random_uuid(),
  channel text not null check (channel in ('web','exe','apk','whatsapp')),
  external_user_id text not null,
  display_name text,
  status text not null default 'pending' check (status in ('pending','assigned','closed','ai_handled')),
  assigned_admin uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '30 days'),
  unique (channel, external_user_id)
);

create table if not exists public.nd_ai_support_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.nd_ai_support_conversations(id) on delete cascade,
  sender_type text not null check (sender_type in ('customer','ai','agent','system')),
  body text not null check (char_length(body) between 1 and 12000),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '30 days')
);

create table if not exists public.nd_ai_support_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'agent' check (role in ('admin','agent')),
  created_at timestamptz not null default now()
);

create index if not exists nd_ai_support_conversations_status_updated_idx
  on public.nd_ai_support_conversations(status, updated_at desc);
create index if not exists nd_ai_support_conversations_expiry_idx
  on public.nd_ai_support_conversations(expires_at);
create index if not exists nd_ai_support_messages_conversation_created_idx
  on public.nd_ai_support_messages(conversation_id, created_at);
create index if not exists nd_ai_support_messages_expiry_idx
  on public.nd_ai_support_messages(expires_at);

alter table public.nd_ai_support_conversations enable row level security;
alter table public.nd_ai_support_messages enable row level security;
alter table public.nd_ai_support_admins enable row level security;

-- All support data is accessed through the authenticated ND AI Worker.
-- Never expose the Supabase service-role key in Web, EXE, or APK clients.
revoke all on public.nd_ai_support_conversations from anon, authenticated;
revoke all on public.nd_ai_support_messages from anon, authenticated;
revoke all on public.nd_ai_support_admins from anon, authenticated;
grant all on public.nd_ai_support_conversations to service_role;
grant all on public.nd_ai_support_messages to service_role;
grant all on public.nd_ai_support_admins to service_role;

comment on table public.nd_ai_support_conversations is
  'ND AI support conversations across web, desktop and Android; metadata expires after 30 days of inactivity.';
comment on table public.nd_ai_support_messages is
  'ND AI support messages; each message expires 30 days after creation.';
