-- ND AI account-based chat history and personal memory
-- Run this once in Supabase SQL Editor.
create table if not exists public.nd_ai_user_data (
  user_id uuid primary key references auth.users(id) on delete cascade,
  conversations jsonb not null default '[]'::jsonb,
  memory text not null default '',
  memory_updated_at bigint not null default 0,
  updated_at timestamptz not null default now(),
  constraint nd_ai_memory_length check (char_length(memory) <= 3000),
  constraint nd_ai_conversations_array check (jsonb_typeof(conversations) = 'array')
);
alter table public.nd_ai_user_data enable row level security;
revoke all on public.nd_ai_user_data from anon;
grant select, insert, update, delete on public.nd_ai_user_data to authenticated;
drop policy if exists "Users can read their own ND AI data" on public.nd_ai_user_data;
create policy "Users can read their own ND AI data" on public.nd_ai_user_data for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "Users can insert their own ND AI data" on public.nd_ai_user_data;
create policy "Users can insert their own ND AI data" on public.nd_ai_user_data for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "Users can update their own ND AI data" on public.nd_ai_user_data;
create policy "Users can update their own ND AI data" on public.nd_ai_user_data for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "Users can delete their own ND AI data" on public.nd_ai_user_data;
create policy "Users can delete their own ND AI data" on public.nd_ai_user_data for delete to authenticated using ((select auth.uid()) = user_id);
