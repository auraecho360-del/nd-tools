-- ND CALL: run this entire file in Supabase SQL Editor.
create extension if not exists pgcrypto;

create table if not exists public.nd_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  call_id text not null unique check (call_id ~ '^[0-9]{6}$'),
  display_name text not null default 'ND CALL user',
  avatar_url text,
  created_at timestamptz not null default now()
);

create or replace function public.nd_assign_call_id()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  candidate text;
begin
  if new.call_id is null or new.call_id !~ '^[0-9]{6}$' then
    loop
      candidate := lpad((floor(random() * 1000000))::int::text, 6, '0');
      exit when not exists (select 1 from public.nd_profiles where call_id = candidate);
    end loop;
    new.call_id := candidate;
  end if;
  return new;
end;
$$;

drop trigger if exists nd_profiles_assign_call_id on public.nd_profiles;
create trigger nd_profiles_assign_call_id
before insert on public.nd_profiles
for each row execute function public.nd_assign_call_id();

create or replace function public.nd_handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.nd_profiles (user_id, display_name, avatar_url)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', 'ND CALL user'),
    new.raw_user_meta_data->>'avatar_url'
  )
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists nd_auth_user_created on auth.users;
create trigger nd_auth_user_created
after insert on auth.users
for each row execute function public.nd_handle_new_user();

create table if not exists public.nd_conversations (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  is_group boolean not null default false
);

create table if not exists public.nd_conversation_members (
  conversation_id uuid not null references public.nd_conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

create table if not exists public.nd_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.nd_conversations(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);

create index if not exists nd_messages_conversation_created_idx
on public.nd_messages (conversation_id, created_at);

create or replace function public.nd_start_direct_chat(friend_call_id text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  friend_user uuid;
  new_conversation uuid;
begin
  if auth.uid() is null then
    raise exception 'Sign in required';
  end if;
  if friend_call_id !~ '^[0-9]{6}$' then
    raise exception 'Enter a valid 6-digit ND CALL ID';
  end if;

  select user_id into friend_user
  from public.nd_profiles
  where call_id = friend_call_id;

  if friend_user is null then
    raise exception 'No ND CALL account found with that ID';
  end if;
  if friend_user = auth.uid() then
    raise exception 'You cannot start a chat with yourself';
  end if;

  select cm1.conversation_id into new_conversation
  from public.nd_conversation_members cm1
  join public.nd_conversation_members cm2
    on cm1.conversation_id = cm2.conversation_id
  join public.nd_conversations c
    on c.id = cm1.conversation_id and c.is_group = false
  where cm1.user_id = auth.uid() and cm2.user_id = friend_user
  limit 1;

  if new_conversation is null then
    insert into public.nd_conversations (is_group) values (false)
    returning id into new_conversation;
    insert into public.nd_conversation_members (conversation_id, user_id)
    values (new_conversation, auth.uid()), (new_conversation, friend_user);
  end if;

  return new_conversation;
end;
$$;

alter table public.nd_profiles enable row level security;
alter table public.nd_conversations enable row level security;
alter table public.nd_conversation_members enable row level security;
alter table public.nd_messages enable row level security;

drop policy if exists "Authenticated users can view basic profiles" on public.nd_profiles;
create policy "Authenticated users can view basic profiles"
on public.nd_profiles for select to authenticated using (true);

drop policy if exists "Users can update own profile" on public.nd_profiles;
create policy "Users can update own profile"
on public.nd_profiles for update to authenticated
using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "Members can view conversations" on public.nd_conversations;
create policy "Members can view conversations"
on public.nd_conversations for select to authenticated
using (
  exists (
    select 1 from public.nd_conversation_members m
    where m.conversation_id = id and m.user_id = auth.uid()
  )
);

drop policy if exists "Members can view conversation members" on public.nd_conversation_members;
create policy "Members can view conversation members"
on public.nd_conversation_members for select to authenticated
using (
  exists (
    select 1 from public.nd_conversation_members mine
    where mine.conversation_id = nd_conversation_members.conversation_id
      and mine.user_id = auth.uid()
  )
);

drop policy if exists "Members can read messages" on public.nd_messages;
create policy "Members can read messages"
on public.nd_messages for select to authenticated
using (
  exists (
    select 1 from public.nd_conversation_members m
    where m.conversation_id = nd_messages.conversation_id and m.user_id = auth.uid()
  )
);

drop policy if exists "Members can send messages as themselves" on public.nd_messages;
create policy "Members can send messages as themselves"
on public.nd_messages for insert to authenticated
with check (
  sender_id = auth.uid()
  and exists (
    select 1 from public.nd_conversation_members m
    where m.conversation_id = nd_messages.conversation_id and m.user_id = auth.uid()
  )
);

grant usage on schema public to authenticated;
grant select, update on public.nd_profiles to authenticated;
grant select on public.nd_conversations, public.nd_conversation_members to authenticated;
grant select, insert on public.nd_messages to authenticated;
grant execute on function public.nd_start_direct_chat(text) to authenticated;

do $$
begin
  alter publication supabase_realtime add table public.nd_messages;
exception
  when duplicate_object then null;
  when undefined_object then null;
end $$;
