-- The AI assistant is powered app-wide by a key stored in Supabase Secrets,
-- so it is enabled for every user by default (each user can still turn it off).
alter table public.ai_provider_settings alter column enabled set default true;
update public.ai_provider_settings set enabled = true where enabled = false and api_key_encrypted is null and last_tested_at is null;
