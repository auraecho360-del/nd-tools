-- ND CALL device push-token registration. Run once in Supabase SQL Editor.
create table if not exists public.nd_device_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  token text not null unique,
  platform text not null default 'android' check (platform in ('android','ios','web')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists nd_device_tokens_user_id_idx
  on public.nd_device_tokens(user_id);

alter table public.nd_device_tokens enable row level security;

drop policy if exists "Users can register their own device tokens" on public.nd_device_tokens;
create policy "Users can register their own device tokens"
on public.nd_device_tokens for insert to authenticated
with check (user_id = auth.uid());

drop policy if exists "Users can update their own device tokens" on public.nd_device_tokens;
create policy "Users can update their own device tokens"
on public.nd_device_tokens for update to authenticated
using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "Users can delete their own device tokens" on public.nd_device_tokens;
create policy "Users can delete their own device tokens"
on public.nd_device_tokens for delete to authenticated
using (user_id = auth.uid());

grant insert, update, delete on public.nd_device_tokens to authenticated;
