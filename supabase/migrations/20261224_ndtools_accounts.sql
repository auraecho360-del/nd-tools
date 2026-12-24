-- ND TOOLS account and personal-credit system
-- Run this file in the Supabase SQL Editor for the existing ND CALL project.
-- All objects use the ndtools_ prefix and do not modify ND CALL tables.

create table if not exists public.ndtools_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  credits integer not null default 100 check (credits >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.ndtools_generation_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  prompt text not null,
  model text not null,
  credits_used integer not null,
  status text not null default 'pending' check (status in ('pending','completed','failed')),
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create index if not exists ndtools_history_user_created_idx
  on public.ndtools_generation_history(user_id, created_at desc);

create table if not exists public.ndtools_settings (
  id boolean primary key default true check (id),
  monthly_generation_limit integer not null default 1000 check (monthly_generation_limit >= 0),
  monthly_generation_count integer not null default 0 check (monthly_generation_count >= 0),
  usage_month date not null default date_trunc('month', now())::date,
  updated_at timestamptz not null default now()
);
insert into public.ndtools_settings(id) values (true) on conflict (id) do nothing;

create table if not exists public.ndtools_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.ndtools_credit_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  admin_user_id uuid references auth.users(id) on delete set null,
  delta integer not null,
  reason text not null,
  created_at timestamptz not null default now()
);

alter table public.ndtools_profiles enable row level security;
alter table public.ndtools_generation_history enable row level security;
alter table public.ndtools_settings enable row level security;
alter table public.ndtools_admins enable row level security;
alter table public.ndtools_credit_events enable row level security;

-- No direct browser table access. The Worker uses the service-role key.
revoke all on public.ndtools_profiles, public.ndtools_generation_history,
  public.ndtools_settings, public.ndtools_admins, public.ndtools_credit_events
  from anon, authenticated;

create or replace function public.ndtools_create_profile()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  insert into public.ndtools_profiles(user_id, credits)
  values (new.id, 100)
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists ndtools_auth_user_created on auth.users;
create trigger ndtools_auth_user_created
after insert on auth.users
for each row execute function public.ndtools_create_profile();

create or replace function public.ndtools_start_generation(
  p_user_id uuid, p_prompt text, p_model text, p_cost integer
) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_credits integer;
  v_limit integer;
  v_count integer;
  v_month date;
  v_history_id uuid;
begin
  if p_cost < 1 or p_cost > 100 then
    return jsonb_build_object('ok', false, 'error', 'Invalid credit cost.');
  end if;
  insert into public.ndtools_profiles(user_id, credits)
  values (p_user_id, 100) on conflict (user_id) do nothing;
  select credits into v_credits from public.ndtools_profiles
    where user_id = p_user_id for update;
  select monthly_generation_limit, monthly_generation_count, usage_month
    into v_limit, v_count, v_month
    from public.ndtools_settings where id = true for update;
  if v_month <> date_trunc('month', now())::date then
    update public.ndtools_settings
      set monthly_generation_count = 0,
          usage_month = date_trunc('month', now())::date,
          updated_at = now()
      where id = true;
    v_count := 0;
  end if;
  if v_count >= v_limit then
    return jsonb_build_object('ok', false, 'error', 'ND TOOLS monthly image-generation limit has been reached.');
  end if;
  if v_credits < p_cost then
    return jsonb_build_object('ok', false, 'error', 'Not enough credits. Your balance is ' || v_credits || '.');
  end if;
  update public.ndtools_profiles
    set credits = credits - p_cost, updated_at = now()
    where user_id = p_user_id;
  update public.ndtools_settings
    set monthly_generation_count = monthly_generation_count + 1, updated_at = now()
    where id = true;
  insert into public.ndtools_generation_history(user_id, prompt, model, credits_used, status)
    values (p_user_id, p_prompt, p_model, p_cost, 'pending')
    returning id into v_history_id;
  return jsonb_build_object('ok', true, 'history_id', v_history_id, 'credits', v_credits - p_cost);
end;
$$;

create or replace function public.ndtools_finish_generation(
  p_history_id uuid, p_user_id uuid, p_success boolean
) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_row public.ndtools_generation_history%rowtype;
begin
  select * into v_row from public.ndtools_generation_history
    where id = p_history_id and user_id = p_user_id for update;
  if not found or v_row.status <> 'pending' then
    return jsonb_build_object('ok', false, 'error', 'Generation record is not pending.');
  end if;
  if p_success then
    update public.ndtools_generation_history
      set status = 'completed', completed_at = now() where id = p_history_id;
  else
    update public.ndtools_generation_history
      set status = 'failed', completed_at = now() where id = p_history_id;
    update public.ndtools_profiles
      set credits = credits + v_row.credits_used, updated_at = now()
      where user_id = p_user_id;
    update public.ndtools_settings
      set monthly_generation_count = greatest(0, monthly_generation_count - 1),
          updated_at = now() where id = true;
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.ndtools_admin_adjust_credits(
  p_admin_id uuid, p_user_id uuid, p_delta integer, p_reason text
) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare v_balance integer;
begin
  if not exists (select 1 from public.ndtools_admins where user_id = p_admin_id) then
    raise exception 'Admin access required';
  end if;
  if p_delta = 0 or abs(p_delta) > 10000 then
    raise exception 'Credit adjustment must be between -10000 and 10000 and not zero';
  end if;
  insert into public.ndtools_profiles(user_id, credits)
    values (p_user_id, 100) on conflict (user_id) do nothing;
  update public.ndtools_profiles
    set credits = credits + p_delta, updated_at = now()
    where user_id = p_user_id and credits + p_delta >= 0
    returning credits into v_balance;
  if not found then raise exception 'Adjustment would make credits negative'; end if;
  insert into public.ndtools_credit_events(user_id, admin_user_id, delta, reason)
    values (p_user_id, p_admin_id, p_delta, left(coalesce(p_reason, 'Admin adjustment'), 200));
  return jsonb_build_object('ok', true, 'credits', v_balance);
end;
$$;

create or replace function public.ndtools_admin_set_global_limit(
  p_admin_id uuid, p_limit integer
) returns jsonb
language plpgsql security definer set search_path = public
as $$
begin
  if not exists (select 1 from public.ndtools_admins where user_id = p_admin_id) then
    raise exception 'Admin access required';
  end if;
  if p_limit < 0 or p_limit > 100000 then
    raise exception 'Global monthly limit must be between 0 and 100000';
  end if;
  update public.ndtools_settings
    set monthly_generation_limit = p_limit, updated_at = now()
    where id = true;
  return jsonb_build_object('ok', true, 'monthly_generation_limit', p_limit);
end;
$$;

revoke all on function public.ndtools_start_generation(uuid,text,text,integer) from public, anon, authenticated;
revoke all on function public.ndtools_finish_generation(uuid,uuid,boolean) from public, anon, authenticated;
revoke all on function public.ndtools_admin_adjust_credits(uuid,uuid,integer,text) from public, anon, authenticated;
revoke all on function public.ndtools_admin_set_global_limit(uuid,integer) from public, anon, authenticated;
grant execute on function public.ndtools_start_generation(uuid,text,text,integer) to service_role;
grant execute on function public.ndtools_finish_generation(uuid,uuid,boolean) to service_role;
grant execute on function public.ndtools_admin_adjust_credits(uuid,uuid,integer,text) to service_role;
grant execute on function public.ndtools_admin_set_global_limit(uuid,integer) to service_role;

-- After creating your own account, replace the email below and run this once
-- to grant the site owner admin access:
-- insert into public.ndtools_admins(user_id)
-- select id from auth.users where lower(email) = lower('YOUR_ADMIN_EMAIL')
-- on conflict (user_id) do nothing;
