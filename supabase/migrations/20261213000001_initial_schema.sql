-- =============================================================================
-- Emerald Flow — initial schema
-- All user data is isolated by Row Level Security keyed on auth.uid().
-- =============================================================================

create extension if not exists pgcrypto;

-- -----------------------------------------------------------------------------
-- Helpers
-- -----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- profiles
-- -----------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text check (char_length(display_name) <= 80),
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- user_settings
-- -----------------------------------------------------------------------------
create table public.user_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  timezone text not null default 'UTC',
  week_start smallint not null default 1 check (week_start between 0 and 6),
  date_format text not null default 'MMM d, yyyy',
  language text not null default 'en',
  theme text not null default 'light' check (theme in ('light','dark','system')),
  reduce_motion boolean not null default false,
  show_particles boolean not null default true,
  habit_reminders boolean not null default true,
  task_reminders boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- categories (shared by habits, tasks, goals)
-- -----------------------------------------------------------------------------
create table public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  color text not null default '#07875B',
  icon text not null default 'tag',
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, name)
);
create index categories_user_idx on public.categories(user_id);

-- -----------------------------------------------------------------------------
-- goals (declared before habits/tasks so they can reference it)
-- -----------------------------------------------------------------------------
create table public.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  description text,
  category_id uuid references public.categories(id) on delete set null,
  period text not null default 'monthly' check (period in ('daily','weekly','monthly','yearly')),
  target_value numeric not null default 1 check (target_value > 0),
  current_value numeric not null default 0 check (current_value >= 0),
  unit text not null default 'times',
  start_date date not null default current_date,
  deadline date,
  status text not null default 'active' check (status in ('active','completed','paused','abandoned')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (deadline is null or deadline >= start_date)
);
create index goals_user_status_idx on public.goals(user_id, status);

-- -----------------------------------------------------------------------------
-- habits
-- frequency_type:
--   daily         every day
--   weekdays      Mon–Fri
--   weekends      Sat–Sun
--   specific_days frequency_days = array of ISO weekday numbers 0=Sun … 6=Sat
--   interval      every interval_days days counted from start_date
-- -----------------------------------------------------------------------------
create table public.habits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  description text,
  icon text not null default 'sparkles',
  color text not null default '#07875B',
  category_id uuid references public.categories(id) on delete set null,
  goal_id uuid references public.goals(id) on delete set null,
  frequency_type text not null default 'daily'
    check (frequency_type in ('daily','weekdays','weekends','specific_days','interval')),
  frequency_days smallint[] not null default '{}',
  interval_days smallint check (interval_days is null or interval_days between 2 and 365),
  target_value numeric not null default 1 check (target_value > 0),
  target_unit text not null default 'times',
  start_date date not null default current_date,
  reminder_time time,
  is_active boolean not null default true,
  archived_at timestamptz,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (frequency_type <> 'specific_days' or cardinality(frequency_days) > 0),
  check (frequency_type <> 'interval' or interval_days is not null),
  check (frequency_days <@ array[0,1,2,3,4,5,6]::smallint[])
);
create index habits_user_active_idx on public.habits(user_id, is_active);
create index habits_goal_idx on public.habits(goal_id);
create index habits_category_idx on public.habits(category_id);

-- -----------------------------------------------------------------------------
-- habit_logs — one row per habit per calendar day (in the user's timezone)
-- -----------------------------------------------------------------------------
create table public.habit_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  habit_id uuid not null references public.habits(id) on delete cascade,
  log_date date not null,
  status text not null default 'completed' check (status in ('completed','skipped','pending')),
  value numeric not null default 0 check (value >= 0),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint habit_logs_habit_date_unique unique (habit_id, log_date)
);
create index habit_logs_user_date_idx on public.habit_logs(user_id, log_date);
create index habit_logs_habit_date_idx on public.habit_logs(habit_id, log_date desc);

-- A log must belong to the same user as its habit.
create or replace function public.habit_logs_check_owner()
returns trigger language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from public.habits h where h.id = new.habit_id and h.user_id = new.user_id) then
    raise exception 'habit does not belong to user';
  end if;
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- tasks
-- -----------------------------------------------------------------------------
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  description text,
  priority text not null default 'medium' check (priority in ('low','medium','high','urgent')),
  category_id uuid references public.categories(id) on delete set null,
  goal_id uuid references public.goals(id) on delete set null,
  due_date date,
  due_time time,
  is_event boolean not null default false,
  status text not null default 'todo' check (status in ('todo','done')),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index tasks_user_status_due_idx on public.tasks(user_id, status, due_date);
create index tasks_goal_idx on public.tasks(goal_id);
create index tasks_category_idx on public.tasks(category_id);

-- -----------------------------------------------------------------------------
-- journal_entries
-- -----------------------------------------------------------------------------
create table public.journal_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  entry_date date not null default current_date,
  title text not null default '' check (char_length(title) <= 160),
  content text not null default '',
  tags text[] not null default '{}',
  mood smallint check (mood between 1 and 5),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index journal_user_date_idx on public.journal_entries(user_id, entry_date desc);
create index journal_search_idx on public.journal_entries
  using gin (to_tsvector('simple', coalesce(title,'') || ' ' || coalesce(content,'')));

-- -----------------------------------------------------------------------------
-- focus_sessions
-- -----------------------------------------------------------------------------
create table public.focus_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null default 'focus' check (kind in ('focus','break')),
  label text,
  planned_seconds integer not null check (planned_seconds > 0),
  actual_seconds integer not null check (actual_seconds >= 0),
  started_at timestamptz not null,
  ended_at timestamptz not null,
  session_date date not null,
  completed boolean not null default true,
  task_id uuid references public.tasks(id) on delete set null,
  habit_id uuid references public.habits(id) on delete set null,
  created_at timestamptz not null default now()
);
create index focus_user_date_idx on public.focus_sessions(user_id, session_date desc);

-- -----------------------------------------------------------------------------
-- AI
-- -----------------------------------------------------------------------------
create table public.ai_provider_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  provider text not null default 'openai',
  base_url text,
  model text,
  api_key_encrypted text,          -- AES-GCM ciphertext; never readable by clients (column privilege revoked)
  api_key_hint text,               -- e.g. "…a1b2", safe to show
  enabled boolean not null default false,
  last_tested_at timestamptz,
  last_test_ok boolean,
  last_test_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.ai_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'New conversation',
  context_page text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index ai_conversations_user_idx on public.ai_conversations(user_id, updated_at desc);

create table public.ai_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.ai_conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user','assistant','tool','system')),
  content text not null default '',
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index ai_messages_conv_idx on public.ai_messages(conversation_id, created_at);

create table public.ai_tool_executions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid references public.ai_conversations(id) on delete cascade,
  batch_id uuid not null,
  tool_name text not null,
  arguments jsonb not null,
  preview jsonb not null default '{}'::jsonb,
  status text not null default 'proposed'
    check (status in ('proposed','executed','rejected','failed','auto')),
  result jsonb,
  error text,
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create index ai_tool_exec_user_idx on public.ai_tool_executions(user_id, created_at desc);
create index ai_tool_exec_batch_idx on public.ai_tool_executions(batch_id);

-- -----------------------------------------------------------------------------
-- updated_at triggers
-- -----------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['profiles','user_settings','categories','goals','habits','habit_logs',
                           'tasks','journal_entries','ai_provider_settings','ai_conversations']
  loop
    execute format('create trigger %I_set_updated_at before update on public.%I
                    for each row execute function public.set_updated_at()', t, t);
  end loop;
end $$;

create trigger habit_logs_owner before insert or update on public.habit_logs
  for each row execute function public.habit_logs_check_owner();

-- Keep completed_at consistent with status.
create or replace function public.tasks_completed_at()
returns trigger language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'done' and (tg_op = 'INSERT' or old.status <> 'done') then
    new.completed_at = coalesce(new.completed_at, now());
  elsif new.status = 'todo' then
    new.completed_at = null;
  end if;
  return new;
end;
$$;
create trigger tasks_completed_at before insert or update on public.tasks
  for each row execute function public.tasks_completed_at();

-- Touch the conversation when a message is added.
create or replace function public.ai_messages_touch_conversation()
returns trigger language plpgsql
set search_path = ''
as $$
begin
  update public.ai_conversations set updated_at = now() where id = new.conversation_id;
  return new;
end;
$$;
create trigger ai_messages_touch after insert on public.ai_messages
  for each row execute function public.ai_messages_touch_conversation();

-- -----------------------------------------------------------------------------
-- New user bootstrap: profile, settings and default categories (one transaction)
-- -----------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger language plpgsql
security definer
set search_path = ''
as $$
declare
  tz text := coalesce(nullif(new.raw_user_meta_data->>'timezone', ''), 'UTC');
begin
  -- fall back to UTC if the browser sent an unknown zone
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = tz) then
    tz := 'UTC';
  end if;

  insert into public.profiles (id, display_name)
  values (new.id, coalesce(nullif(new.raw_user_meta_data->>'display_name', ''), split_part(new.email, '@', 1)));

  insert into public.user_settings (user_id, timezone) values (new.id, tz);

  insert into public.categories (user_id, name, color, icon, is_default) values
    (new.id, 'Education',            '#07875B', 'graduation-cap', true),
    (new.id, 'Reading',              '#0E9F6E', 'book-open',      true),
    (new.id, 'Fitness',              '#0F766E', 'dumbbell',       true),
    (new.id, 'Health',               '#16A34A', 'heart-pulse',    true),
    (new.id, 'Spiritual',            '#4D7C0F', 'sunrise',        true),
    (new.id, 'Productivity',         '#066B49', 'zap',            true),
    (new.id, 'Personal Development', '#047857', 'sprout',         true),
    (new.id, 'Other',                '#74847B', 'tag',            true);

  insert into public.ai_provider_settings (user_id) values (new.id);
  return new;
end;
$$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- -----------------------------------------------------------------------------
-- Row Level Security
-- -----------------------------------------------------------------------------
alter table public.profiles             enable row level security;
alter table public.user_settings        enable row level security;
alter table public.categories           enable row level security;
alter table public.goals                enable row level security;
alter table public.habits               enable row level security;
alter table public.habit_logs           enable row level security;
alter table public.tasks                enable row level security;
alter table public.journal_entries      enable row level security;
alter table public.focus_sessions       enable row level security;
alter table public.ai_provider_settings enable row level security;
alter table public.ai_conversations     enable row level security;
alter table public.ai_messages          enable row level security;
alter table public.ai_tool_executions   enable row level security;

-- profiles: keyed on id
create policy "profiles_select_own" on public.profiles for select to authenticated using ((select auth.uid()) = id);
create policy "profiles_update_own" on public.profiles for update to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

-- Standard owner policies for tables keyed on user_id
do $$
declare t text;
begin
  foreach t in array array['user_settings','categories','goals','habits','habit_logs','tasks',
                           'journal_entries','focus_sessions','ai_conversations','ai_messages']
  loop
    execute format('create policy %I on public.%I for select to authenticated using ((select auth.uid()) = user_id)', t||'_select_own', t);
    execute format('create policy %I on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)', t||'_insert_own', t);
    execute format('create policy %I on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t||'_update_own', t);
    execute format('create policy %I on public.%I for delete to authenticated using ((select auth.uid()) = user_id)', t||'_delete_own', t);
  end loop;
end $$;

-- user_settings rows are created by the signup trigger; users may not delete them
drop policy "user_settings_delete_own" on public.user_settings;

-- AI messages must point at the user's own conversation
drop policy "ai_messages_insert_own" on public.ai_messages;
create policy "ai_messages_insert_own" on public.ai_messages for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.ai_conversations c where c.id = conversation_id and c.user_id = (select auth.uid()))
  );

-- ai_provider_settings: readable (minus the secret column), never writable from the browser.
-- All writes go through the ai-config Edge Function which encrypts the key server-side.
create policy "ai_provider_settings_select_own" on public.ai_provider_settings for select to authenticated
  using ((select auth.uid()) = user_id);
revoke all on public.ai_provider_settings from anon, authenticated;
grant select (user_id, provider, base_url, model, api_key_hint, enabled, last_tested_at,
              last_test_ok, last_test_message, created_at, updated_at)
  on public.ai_provider_settings to authenticated;

-- ai_tool_executions: read-only from the browser; created/decided by Edge Functions on the user's behalf
create policy "ai_tool_exec_select_own" on public.ai_tool_executions for select to authenticated
  using ((select auth.uid()) = user_id);
revoke insert, update, delete on public.ai_tool_executions from anon, authenticated;

-- anon role gets nothing on user data
revoke all on public.profiles, public.user_settings, public.categories, public.goals, public.habits,
              public.habit_logs, public.tasks, public.journal_entries, public.focus_sessions,
              public.ai_conversations, public.ai_messages, public.ai_tool_executions
  from anon;

-- Lock down trigger helpers
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.habit_logs_check_owner() from public, anon, authenticated;
revoke execute on function public.tasks_completed_at() from public, anon, authenticated;
revoke execute on function public.ai_messages_touch_conversation() from public, anon, authenticated;
revoke execute on function public.set_updated_at() from public, anon, authenticated;
