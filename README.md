# Emerald Flow

**AI-powered personal productivity & habit tracking.**
Habits, tasks, calendar, goals, focus timer, journal and an AI assistant that can read your data and propose changes. Nothing changes until you confirm it. The app is built with React and Supabase.

> Less clutter. More clarity. Better consistency.

---

## Features

| Area | What it does |
|---|---|
| **Dashboard** | Greeting, daily progress ring, today's habits (one-click complete), weekly overview, streaks, today's tasks, upcoming deadlines, weekly productivity chart, recent activity |
| **Habits** | Create / edit / archive / delete; daily, weekdays, weekends, specific days, every-N-days schedules; measurable targets with partial progress (e.g. 10/20 pages); skip without breaking the streak; 16-week history with editable past days |
| **Streaks** | Scheduled-day aware, timezone-correct, today never breaks a streak while in progress, skipped days are neutral. The logic is shared by the UI and the AI, and covered by unit tests |
| **Tasks** | Priorities (low → urgent), categories, due date/time, important events, goal links, Today / Upcoming / Completed / All views, search and filters |
| **Calendar** | Month / week / day views showing habit completion, missed days, tasks and events. Click a day to see and edit its activities |
| **Analytics** | Daily progress ring, completion trend line, GitHub-style consistency heatmap, weekday activity bars, category donut, per-habit breakdown, date-range filter. Everything is computed from your real logs |
| **Goals** | Daily / weekly / monthly / yearly goals with progress bars, deadlines, status, linked habits and tasks |
| **Focus** | Pomodoro presets (25/5, 50/10) plus custom length. The timer survives page changes, reloads and background tabs. Sessions and daily stats are saved to Supabase |
| **Journal** | Distraction-free editor with autosave, mood, tags, search and month grouping |
| **AI Assistant** | Full-page chat plus a floating assistant on every page. It is context-aware, streams its replies and renders Markdown. It reads your data with 17 strictly-typed tools, and every change goes through a preview → confirm flow |
| **Settings** | Profile and avatar, light / dark / system theme, particles, reduced motion, timezone, week start, date format, assistant language, reminders, categories, AI provider configuration, JSON export, password change, account deletion |
| **PWA** | Installable app with offline app shell and previously loaded data available offline. It shows clear offline and sync banners, and writes are blocked offline so nothing is silently overwritten |

## Tech stack

React 18 · TypeScript · Vite · Tailwind CSS · Radix UI primitives (shadcn-style components) · Lucide · Framer Motion · TanStack Query (+ persisted cache) · React Hook Form · Zod · Recharts · date-fns · tsParticles · vite-plugin-pwa · Supabase (Postgres, Auth, Edge Functions, Storage)

## Project structure

```
src/
  components/{ui,layout,shared}   design system, app shell, particles, banners
  features/                       dashboard · habits · tasks · calendar · analytics · goals
                                  focus · journal · ai · settings · auth
  hooks/                          TanStack Query hooks, reminders
  services/                       habit · task · goal · journal · focus · settings · ai
  lib/                            supabase client, query client, utils
  routes/ types/ styles/
supabase/
  migrations/                     schema, RLS, triggers, storage
  functions/
    _shared/                      stats-core (shared with the frontend), providers, tools, crypto, http
    ai-chat/                      streaming chat + tool calling (SSE)
    ai-actions/                   executes user-confirmed proposals
    ai-config/                    encrypted provider settings, connection test, model list
    account/                      account deletion
public/                           manifest.webmanifest, icons
```

## Getting started

```bash
npm install
cp .env.example .env      # set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
npm run dev               # http://localhost:5173
npm test                  # streak / statistics unit tests
npm run build             # type-check + production build (+ service worker)
```

### Supabase setup (for a fresh project)

1. Create a project at [supabase.com](https://supabase.com).
2. Apply the migrations in `supabase/migrations/` in order. Either run `supabase db push` with the CLI, or paste them into the SQL editor.
3. Deploy the Edge Functions:
   ```bash
   supabase functions deploy ai-chat
   supabase functions deploy ai-actions
   supabase functions deploy ai-config
   supabase functions deploy account
   ```
4. *(Recommended)* Set a dedicated encryption key for stored AI keys:
   ```bash
   supabase secrets set AI_ENCRYPTION_KEY=$(openssl rand -base64 32)
   ```
   Without it, the functions derive an AES key from the server-only service-role key, which is also secure. If you add or change the key later, users only need to re-enter their AI key once.
5. In **Authentication → URL Configuration**, add your site URL and `<site>/reset-password` to the redirect URLs.

## AI assistant

**App-wide key (recommended, like a portfolio site):** add one secret in Supabase → Edge Functions → Secrets: `GEMINI_API_KEY` (or `OPENAI_API_KEY` / `ANTHROPIC_API_KEY`). Every user can then use the assistant with no setup. The best text-chat model is picked automatically; you can pin one with `AI_DEFAULT_MODEL`.

**Per-user key (optional):** go to Settings → AI configuration → *Use your own API key*, pick a provider (OpenAI, Anthropic, Google Gemini, OpenRouter, Groq, DeepSeek, Mistral, or any OpenAI-compatible endpoint), paste your API key, choose a model (the *Load* button lists your models), then press **Save** and **Test connection**.

**Security model**

- The API key is sent once over HTTPS to the `ai-config` Edge Function, encrypted with AES-256-GCM and stored in `ai_provider_settings.api_key_encrypted`.
- The browser role has **no column privilege** on that column and no write access to the table. The key is never returned, logged or kept in local storage, and provider error messages are redacted.
- The AI can only call 17 explicitly defined tools with strict Zod schemas that reject unknown keys. There is **no SQL tool**.
- Tools run with the *user's own* Supabase client, so Row Level Security applies. The user id comes from the verified JWT, never from the model.
- Write tools only create a **proposal** (`ai_tool_executions`, status `proposed`) with a human-readable preview. `ai-actions` executes a proposal only after you press **Confirm**: it re-validates the arguments, claims the row atomically to prevent double execution, and stores the real database result. Destructive actions are highlighted.
- *Personal deployment option:* set `AI_DEFAULT_PROVIDER`, `AI_DEFAULT_API_KEY` and `AI_DEFAULT_MODEL` as Supabase secrets to use a server-side key without saving one in the app.

**Tools**

- Read: `get_habits` `get_tasks` `get_goals` `get_journal_entries` `get_weekly_statistics` `get_monthly_statistics` `get_habit_consistency`
- Write (confirmation required): `create_habit` `update_habit` `complete_habit` `archive_habit` `create_task` `update_task` `complete_task` `delete_task` `create_goal` `update_goal` `create_journal_entry`

## Database

The schema has these tables: `profiles`, `user_settings`, `categories`, `habits`, `habit_logs` (unique on `habit_id, log_date`), `tasks`, `goals`, `journal_entries`, `focus_sessions`, `ai_conversations`, `ai_messages`, `ai_tool_executions` and `ai_provider_settings`.

- All tables use UUID keys, foreign keys with cascades, indexes on hot paths, `updated_at` triggers and check constraints.
- Row Level Security is enabled on every user table: users can only read and write their own rows, and the anon role gets nothing.
- A signup trigger creates the profile, settings (with the browser timezone) and default categories in one transaction.
- Dates are stored as calendar dates in the user's timezone. "Today" is always computed with the timezone from Settings.

## Deployment

The frontend is a static SPA, so any static host works (Vercel, Netlify, Cloudflare Pages):

- Build command: `npm run build`
- Output directory: `dist`
- Environment variables: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`
- Add an SPA rewrite to `/index.html`. `vercel.json` and `public/_redirects` are included.

Reminders fire while the app is open (tab or installed PWA). Push notifications for a closed app would need a push service and are not included.
