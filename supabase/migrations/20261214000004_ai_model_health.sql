-- Shared memory of AI models that are currently overloaded (HTTP 429/503 or silent).
-- Written and read only by Edge Functions with the service role; browsers have no access.
create table if not exists public.ai_model_health (
  model text primary key,
  busy_until timestamptz not null,
  reason text,
  updated_at timestamptz not null default now()
);
alter table public.ai_model_health enable row level security;
revoke all on public.ai_model_health from anon, authenticated;
