// deno-lint-ignore-file no-explicit-any
/**
 * The ONLY operations the AI assistant can perform. Every tool has:
 *  - a strict JSON schema (sent to the model)
 *  - a strict zod schema (re-validated on the server; unknown keys rejected)
 *  - an executor that runs with the USER's Supabase client (RLS enforced) and
 *    the user id taken from the verified JWT — never from model output.
 * There is no SQL tool and no way to touch another user's data.
 */
import { z } from 'npm:zod@3.25.76';
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.120.0';
import {
  addDays,
  computeHabitStats,
  describeFrequency,
  startOfWeek,
  summarizePeriod,
  todayInTz,
  type HabitWithId,
} from './stats-core.ts';
import type { ToolSpec } from './providers.ts';

export interface ToolCtx {
  db: SupabaseClient; // user-scoped client
  userId: string;
  tz: string;
  weekStart: number;
}

const ISO = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const TIME = z.string().regex(/^\d{2}:\d{2}$/, 'Use HH:MM (24h)');
const UUID = z.string().uuid();
const FREQ = z.enum(['daily', 'weekdays', 'weekends', 'specific_days', 'interval']);
const PRIORITY = z.enum(['low', 'medium', 'high', 'urgent']);

/** Models often send `null` for omitted optionals — strip them before strict validation. */
const clean = (v: unknown) =>
  v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v as object).filter(([, x]) => x !== null && x !== undefined)) : v;
const obj = <T extends z.ZodRawShape>(shape: T) => z.preprocess(clean, z.object(shape).strict());

/* ---------------------------------------------------------------------------
 * Schemas
 * ------------------------------------------------------------------------ */
const habitFields = {
  name: z.string().trim().min(1).max(80),
  description: z.string().max(500).optional(),
  icon: z.string().max(30).optional(),
  category: z.string().max(40).optional(),
  frequency_type: FREQ.optional(),
  frequency_days: z.array(z.number().int().min(0).max(6)).max(7).optional(),
  interval_days: z.number().int().min(2).max(365).optional(),
  target_value: z.number().positive().max(100000).optional(),
  target_unit: z.string().trim().min(1).max(24).optional(),
  start_date: ISO.optional(),
  reminder_time: TIME.optional(),
};

export const SCHEMAS = {
  get_habits: obj({ include_archived: z.boolean().optional() }),
  create_habit: obj({ ...habitFields, frequency_type: FREQ.default('daily') }),
  update_habit: obj({ habit_id: UUID, ...Object.fromEntries(Object.entries(habitFields).map(([k, v]) => [k, (v as z.ZodTypeAny).optional()])) } as any),
  complete_habit: obj({ habit_id: UUID, date: ISO.optional(), value: z.number().min(0).max(100000).optional(), status: z.enum(['completed', 'skipped']).optional() }),
  archive_habit: obj({ habit_id: UUID, archived: z.boolean().optional() }),

  get_tasks: obj({ status: z.enum(['todo', 'done', 'all']).optional(), from: ISO.optional(), to: ISO.optional(), search: z.string().max(80).optional() }),
  create_task: obj({
    title: z.string().trim().min(1).max(200),
    description: z.string().max(2000).optional(),
    priority: PRIORITY.optional(),
    due_date: ISO.optional(),
    due_time: TIME.optional(),
    category: z.string().max(40).optional(),
    is_event: z.boolean().optional(),
  }),
  update_task: obj({
    task_id: UUID,
    title: z.string().trim().min(1).max(200).optional(),
    description: z.string().max(2000).optional(),
    priority: PRIORITY.optional(),
    due_date: ISO.optional(),
    due_time: TIME.optional(),
    category: z.string().max(40).optional(),
  }),
  complete_task: obj({ task_id: UUID, done: z.boolean().optional() }),
  delete_task: obj({ task_id: UUID }),

  get_goals: obj({ status: z.enum(['active', 'completed', 'paused', 'abandoned', 'all']).optional() }),
  create_goal: obj({
    title: z.string().trim().min(1).max(120),
    description: z.string().max(1000).optional(),
    period: z.enum(['daily', 'weekly', 'monthly', 'yearly']),
    target_value: z.number().positive(),
    unit: z.string().max(24).optional(),
    current_value: z.number().min(0).optional(),
    start_date: ISO.optional(),
    deadline: ISO.optional(),
    category: z.string().max(40).optional(),
  }),
  update_goal: obj({
    goal_id: UUID,
    title: z.string().trim().min(1).max(120).optional(),
    description: z.string().max(1000).optional(),
    target_value: z.number().positive().optional(),
    current_value: z.number().min(0).optional(),
    status: z.enum(['active', 'completed', 'paused', 'abandoned']).optional(),
    deadline: ISO.optional(),
  }),

  get_journal_entries: obj({ from: ISO.optional(), to: ISO.optional(), search: z.string().max(80).optional(), limit: z.number().int().min(1).max(30).optional() }),
  create_journal_entry: obj({
    title: z.string().max(160).optional(),
    content: z.string().min(1).max(20000),
    entry_date: ISO.optional(),
    tags: z.array(z.string().min(1).max(30)).max(12).optional(),
    mood: z.number().int().min(1).max(5).optional(),
  }),

  get_weekly_statistics: obj({ week_offset: z.number().int().min(-52).max(0).optional() }),
  get_monthly_statistics: obj({ month: z.string().regex(/^\d{4}-\d{2}$/).optional() }),
  get_habit_consistency: obj({ habit_id: UUID.optional(), days: z.number().int().min(7).max(365).optional() }),
} as const;

export type ToolName = keyof typeof SCHEMAS;
export const READ_TOOLS = new Set<ToolName>(['get_habits', 'get_tasks', 'get_goals', 'get_journal_entries', 'get_weekly_statistics', 'get_monthly_statistics', 'get_habit_consistency']);
export const DESTRUCTIVE_TOOLS = new Set<ToolName>(['delete_task', 'archive_habit']);

/* ---------------------------------------------------------------------------
 * JSON schemas for the model
 * ------------------------------------------------------------------------ */
const s = (type: string, description?: string, extra: Record<string, unknown> = {}) => ({ type, ...(description ? { description } : {}), ...extra });
const habitProps = {
  name: s('string', 'Short habit name, e.g. "Reading"'),
  description: s('string'),
  icon: s('string', 'One of: sparkles, book-open, graduation-cap, languages, code, dumbbell, footprints, bike, heart-pulse, droplets, apple, bed, moon, sunrise, brain, pen-line, notebook-pen, music, palette, leaf, sprout, coffee, piggy-bank, target, timer, zap'),
  category: s('string', 'Category name, e.g. Education, Reading, Fitness, Health, Spiritual, Productivity, Personal Development, Other, or a custom one'),
  frequency_type: s('string', 'daily | weekdays | weekends | specific_days | interval', { enum: ['daily', 'weekdays', 'weekends', 'specific_days', 'interval'] }),
  frequency_days: s('array', 'For specific_days: weekday numbers 0=Sun … 6=Sat', { items: { type: 'integer', minimum: 0, maximum: 6 } }),
  interval_days: s('integer', 'For interval: every N days (2-365)'),
  target_value: s('number', 'Daily target amount, e.g. 30 for 30 minutes. Use 1 for simple yes/no habits'),
  target_unit: s('string', 'minutes, pages, times, sessions, hours, glasses…'),
  start_date: s('string', 'YYYY-MM-DD, defaults to today'),
  reminder_time: s('string', 'HH:MM 24h'),
};
const props = (p: Record<string, unknown>, required: string[] = []) => ({ type: 'object', properties: p, required, additionalProperties: false });

export const TOOL_SPECS: ToolSpec[] = [
  { name: 'get_habits', description: 'List the user’s habits with schedule, today’s status and streak statistics.', parameters: props({ include_archived: s('boolean') }) },
  { name: 'create_habit', description: 'Propose creating a habit. Requires user confirmation in the UI. Call once per habit.', parameters: props(habitProps, ['name']) },
  { name: 'update_habit', description: 'Propose changing an existing habit (only send fields to change). Requires confirmation.', parameters: props({ habit_id: s('string', 'Habit UUID from get_habits'), ...habitProps }, ['habit_id']) },
  { name: 'complete_habit', description: 'Propose logging a habit for a date (default today). Optional value for measurable progress; status "skipped" to skip. Requires confirmation.', parameters: props({ habit_id: s('string'), date: s('string', 'YYYY-MM-DD'), value: s('number', 'Amount done, e.g. 20 pages'), status: s('string', 'completed | skipped', { enum: ['completed', 'skipped'] }) }, ['habit_id']) },
  { name: 'archive_habit', description: 'Propose archiving (or restoring with archived=false) a habit. Requires explicit confirmation.', parameters: props({ habit_id: s('string'), archived: s('boolean') }, ['habit_id']) },

  { name: 'get_tasks', description: 'List tasks. Filter by status and due-date range.', parameters: props({ status: s('string', 'todo | done | all', { enum: ['todo', 'done', 'all'] }), from: s('string', 'YYYY-MM-DD'), to: s('string', 'YYYY-MM-DD'), search: s('string') }) },
  { name: 'create_task', description: 'Propose creating a task. Requires confirmation. Check get_tasks first to avoid duplicates.', parameters: props({ title: s('string'), description: s('string'), priority: s('string', 'low | medium | high | urgent', { enum: ['low', 'medium', 'high', 'urgent'] }), due_date: s('string', 'YYYY-MM-DD'), due_time: s('string', 'HH:MM'), category: s('string'), is_event: s('boolean', 'Mark as important calendar event') }, ['title']) },
  { name: 'update_task', description: 'Propose editing a task. Requires confirmation.', parameters: props({ task_id: s('string'), title: s('string'), description: s('string'), priority: s('string', undefined, { enum: ['low', 'medium', 'high', 'urgent'] }), due_date: s('string'), due_time: s('string'), category: s('string') }, ['task_id']) },
  { name: 'complete_task', description: 'Propose marking a task done (or reopening with done=false). Requires confirmation.', parameters: props({ task_id: s('string'), done: s('boolean') }, ['task_id']) },
  { name: 'delete_task', description: 'Propose permanently deleting a task. Destructive — always requires explicit confirmation.', parameters: props({ task_id: s('string') }, ['task_id']) },

  { name: 'get_goals', description: 'List goals with progress.', parameters: props({ status: s('string', undefined, { enum: ['active', 'completed', 'paused', 'abandoned', 'all'] }) }) },
  { name: 'create_goal', description: 'Propose creating a goal. Requires confirmation.', parameters: props({ title: s('string'), description: s('string'), period: s('string', undefined, { enum: ['daily', 'weekly', 'monthly', 'yearly'] }), target_value: s('number'), unit: s('string'), current_value: s('number'), start_date: s('string'), deadline: s('string'), category: s('string') }, ['title', 'period', 'target_value']) },
  { name: 'update_goal', description: 'Propose updating a goal (progress, status, deadline…). Requires confirmation.', parameters: props({ goal_id: s('string'), title: s('string'), description: s('string'), target_value: s('number'), current_value: s('number'), status: s('string', undefined, { enum: ['active', 'completed', 'paused', 'abandoned'] }), deadline: s('string') }, ['goal_id']) },

  { name: 'get_journal_entries', description: 'Read recent journal entries (titles, dates, moods, excerpts).', parameters: props({ from: s('string'), to: s('string'), search: s('string'), limit: s('integer') }) },
  { name: 'create_journal_entry', description: 'Propose creating a journal entry. Requires confirmation.', parameters: props({ title: s('string'), content: s('string'), entry_date: s('string'), tags: s('array', undefined, { items: { type: 'string' } }), mood: s('integer', '1 (rough) to 5 (great)') }, ['content']) },

  { name: 'get_weekly_statistics', description: 'Real habit statistics for a week (0 = this week, -1 = last week…): completion rate, per-day and per-habit numbers, best day, focus time, tasks completed.', parameters: props({ week_offset: s('integer') }) },
  { name: 'get_monthly_statistics', description: 'Real habit statistics for a month (YYYY-MM, default current month).', parameters: props({ month: s('string') }) },
  { name: 'get_habit_consistency', description: 'Consistency and streaks for one habit or all habits over the last N days.', parameters: props({ habit_id: s('string'), days: s('integer') }) },
];

/* ---------------------------------------------------------------------------
 * Helpers
 * ------------------------------------------------------------------------ */
function must<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
}

async function resolveCategory(ctx: ToolCtx, name?: string): Promise<string | null | undefined> {
  if (name === undefined) return undefined;
  const { data } = await ctx.db.from('categories').select('id,name');
  const hit = (data ?? []).find((c: any) => c.name.toLowerCase() === name.trim().toLowerCase());
  return hit?.id ?? null;
}

const HABIT_COLS = 'id,name,description,icon,category_id,goal_id,frequency_type,frequency_days,interval_days,target_value,target_unit,start_date,reminder_time,is_active,archived_at';

async function loadHabits(ctx: ToolCtx, includeArchived = false): Promise<HabitWithId[] & any[]> {
  let q = ctx.db.from('habits').select(HABIT_COLS).order('created_at');
  if (!includeArchived) q = q.eq('is_active', true);
  return (must(await q) as any[]).map((h) => ({ ...h, target_value: Number(h.target_value) }));
}
async function loadLogs(ctx: ToolCtx, from: string, to: string, habitId?: string) {
  let q = ctx.db.from('habit_logs').select('habit_id,log_date,status,value').gte('log_date', from).lte('log_date', to);
  if (habitId) q = q.eq('habit_id', habitId);
  return (must(await q) as any[]).map((l) => ({ ...l, value: Number(l.value) }));
}
async function getOwned(ctx: ToolCtx, table: string, id: string, cols = '*') {
  const { data, error } = await ctx.db.from(table).select(cols).eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error(`No ${table.replace(/s$/, '')} found with id ${id}`);
  return data as any;
}
const pct = (n: number) => `${Math.round(n * 100)}%`;

function habitDto(h: any, logs: any[], today: string) {
  const own = logs.filter((l) => l.habit_id === h.id);
  const st = computeHabitStats(h, own, today);
  const t = own.find((l) => l.log_date === today);
  return {
    id: h.id,
    name: h.name,
    schedule: describeFrequency(h),
    target: `${h.target_value} ${h.target_unit}`,
    today: t ? (t.status === 'skipped' ? 'skipped' : t.status === 'completed' || t.value >= h.target_value ? 'done' : `partial ${t.value}/${h.target_value}`) : 'not logged',
    current_streak: st.currentStreak,
    longest_streak: st.longestStreak,
    completion_rate: pct(st.completionRate),
    archived: !h.is_active,
  };
}

async function periodStats(ctx: ToolCtx, from: string, to: string) {
  const today = todayInTz(ctx.tz);
  const habits = await loadHabits(ctx, true);
  const logs = await loadLogs(ctx, from, to);
  const sum = summarizePeriod(habits, logs, from, to, today);
  const [{ data: tasks }, { data: focus }] = await Promise.all([
    ctx.db.from('tasks').select('status,completed_at').eq('status', 'done').gte('completed_at', `${from}T00:00:00`).lte('completed_at', `${to}T23:59:59`),
    ctx.db.from('focus_sessions').select('actual_seconds,kind').gte('session_date', from).lte('session_date', to),
  ]);
  return {
    period: { from, to, today },
    habits: { scheduled: sum.scheduled, completed: sum.completed, skipped: sum.skipped, completion_rate: pct(sum.completionRate), active_days: sum.activeDays },
    best_day: sum.bestDay ? { date: sum.bestDay.date, completed: sum.bestDay.completed } : null,
    per_habit: sum.perHabit.filter((p) => p.scheduled > 0).map((p) => ({ name: p.name, completed: p.completed, scheduled: p.scheduled, rate: pct(p.rate) })),
    tasks_completed: tasks?.length ?? 0,
    focus_minutes: Math.round(((focus ?? []) as any[]).filter((f) => f.kind === 'focus').reduce((a, f) => a + f.actual_seconds, 0) / 60),
    note: 'Today counts only if completed; skipped and unscheduled days are excluded.',
  };
}

/* ---------------------------------------------------------------------------
 * Read tools
 * ------------------------------------------------------------------------ */
export async function runReadTool(name: ToolName, args: any, ctx: ToolCtx): Promise<unknown> {
  const today = todayInTz(ctx.tz);
  switch (name) {
    case 'get_habits': {
      const habits = await loadHabits(ctx, !!args.include_archived);
      const logs = await loadLogs(ctx, addDays(today, -400), today);
      return { today, habits: habits.map((h) => habitDto(h, logs, today)) };
    }
    case 'get_tasks': {
      let q = ctx.db.from('tasks').select('id,title,description,priority,due_date,due_time,status,is_event,completed_at').order('due_date', { nullsFirst: false }).limit(60);
      const status = args.status ?? 'todo';
      if (status !== 'all') q = q.eq('status', status);
      if (args.from) q = q.gte('due_date', args.from);
      if (args.to) q = q.lte('due_date', args.to);
      if (args.search) q = q.ilike('title', `%${String(args.search).replace(/[%_]/g, '')}%`);
      return { today, tasks: must(await q) };
    }
    case 'get_goals': {
      let q = ctx.db.from('goals').select('id,title,period,target_value,current_value,unit,start_date,deadline,status').order('deadline', { nullsFirst: false });
      if (args.status && args.status !== 'all') q = q.eq('status', args.status);
      else if (!args.status) q = q.eq('status', 'active');
      const goals = (must(await q) as any[]).map((g) => ({ ...g, progress: pct(Number(g.current_value) / Number(g.target_value)) }));
      return { today, goals };
    }
    case 'get_journal_entries': {
      let q = ctx.db.from('journal_entries').select('id,entry_date,title,content,tags,mood').order('entry_date', { ascending: false }).limit(args.limit ?? 10);
      if (args.from) q = q.gte('entry_date', args.from);
      if (args.to) q = q.lte('entry_date', args.to);
      if (args.search) {
        const s = String(args.search).replace(/[%,()]/g, ' ');
        q = q.or(`title.ilike.%${s}%,content.ilike.%${s}%`);
      }
      const rows = must(await q) as any[];
      return { entries: rows.map((r) => ({ ...r, content: r.content.length > 600 ? `${r.content.slice(0, 600)}…` : r.content })) };
    }
    case 'get_weekly_statistics': {
      const ws = addDays(startOfWeek(today, ctx.weekStart), 7 * (args.week_offset ?? 0));
      return periodStats(ctx, ws, addDays(ws, 6));
    }
    case 'get_monthly_statistics': {
      const m = args.month ?? today.slice(0, 7);
      const from = `${m}-01`;
      const d = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0));
      return periodStats(ctx, from, d.toISOString().slice(0, 10));
    }
    case 'get_habit_consistency': {
      const days = args.days ?? 30;
      const from = addDays(today, -(days - 1));
      const habits = (await loadHabits(ctx)).filter((h) => !args.habit_id || h.id === args.habit_id);
      if (args.habit_id && !habits.length) throw new Error('Habit not found');
      const logsAll = await loadLogs(ctx, addDays(today, -400), today, args.habit_id);
      const sum = summarizePeriod(habits, logsAll.filter((l) => l.log_date >= from), from, today, today);
      return {
        window: { from, to: today, days },
        habits: habits.map((h) => {
          const st = computeHabitStats(h, logsAll.filter((l) => l.habit_id === h.id), today);
          const p = sum.perHabit.find((x) => x.id === h.id)!;
          return { id: h.id, name: h.name, schedule: describeFrequency(h), window_rate: pct(p.rate), window_completed: p.completed, window_scheduled: p.scheduled, current_streak: st.currentStreak, longest_streak: st.longestStreak, all_time_rate: pct(st.completionRate) };
        }),
      };
    }
    default:
      throw new Error(`Unknown read tool ${name}`);
  }
}

/* ---------------------------------------------------------------------------
 * Write tools: preview (at proposal time) + execute (after confirmation)
 * ------------------------------------------------------------------------ */
export interface Preview {
  title: string;
  lines: string[];
  destructive?: boolean;
}

function habitScheduleText(a: any) {
  return describeFrequency({ frequency_type: a.frequency_type ?? 'daily', frequency_days: a.frequency_days ?? [], interval_days: a.interval_days ?? null } as any);
}

export async function buildPreview(name: ToolName, a: any, ctx: ToolCtx): Promise<Preview> {
  const today = todayInTz(ctx.tz);
  switch (name) {
    case 'create_habit': {
      if (a.frequency_type === 'specific_days' && !a.frequency_days?.length) throw new Error('specific_days requires frequency_days');
      if (a.frequency_type === 'interval' && !a.interval_days) throw new Error('interval requires interval_days');
      const cat = a.category ? ((await resolveCategory(ctx, a.category)) ? a.category : `${a.category} (not found — will be uncategorized)`) : null;
      return {
        title: `Create habit “${a.name}”`,
        lines: [`${a.target_value ?? 1} ${a.target_unit ?? 'times'} · ${habitScheduleText(a)}`, ...(cat ? [`Category: ${cat}`] : []), `Starts ${a.start_date ?? today}`, ...(a.reminder_time ? [`Reminder at ${a.reminder_time}`] : [])],
      };
    }
    case 'update_habit': {
      const h = await getOwned(ctx, 'habits', a.habit_id, HABIT_COLS);
      const changes = Object.entries(a).filter(([k]) => k !== 'habit_id').map(([k, v]) => `${k.replace(/_/g, ' ')}: ${JSON.stringify((h as any)[k] ?? '—')} → ${JSON.stringify(v)}`);
      if (!changes.length) throw new Error('No fields to update');
      return { title: `Update habit “${h.name}”`, lines: changes };
    }
    case 'complete_habit': {
      const h = await getOwned(ctx, 'habits', a.habit_id, HABIT_COLS);
      const date = a.date ?? today;
      if (date > today) throw new Error('Cannot log a habit for a future date');
      if (a.status === 'skipped') return { title: `Skip “${h.name}”`, lines: [`Date: ${date}`, 'Skipped days do not break the streak'] };
      const v = a.value ?? Number(h.target_value);
      return { title: `Log “${h.name}”`, lines: [`Date: ${date}`, `${v} / ${h.target_value} ${h.target_unit}${v >= Number(h.target_value) ? ' — completed' : ' — partial'}`] };
    }
    case 'archive_habit': {
      const h = await getOwned(ctx, 'habits', a.habit_id, 'id,name');
      const archived = a.archived ?? true;
      return { title: `${archived ? 'Archive' : 'Restore'} habit “${h.name}”`, lines: [archived ? 'It will be hidden from daily lists. History is kept.' : 'It will return to your daily lists.'], destructive: archived };
    }
    case 'create_task':
      return {
        title: `Create task “${a.title}”`,
        lines: [`Priority: ${a.priority ?? 'medium'}`, `Due: ${a.due_date ?? 'no date'}${a.due_time ? ` at ${a.due_time}` : ''}`, ...(a.category ? [`Category: ${a.category}`] : []), ...(a.is_event ? ['Important event'] : []), ...(a.description ? [a.description.slice(0, 140)] : [])],
      };
    case 'update_task': {
      const t = await getOwned(ctx, 'tasks', a.task_id, 'id,title,description,priority,due_date,due_time,category_id');
      const changes = Object.entries(a).filter(([k]) => k !== 'task_id').map(([k, v]) => `${k.replace(/_/g, ' ')}: ${JSON.stringify(t[k] ?? '—')} → ${JSON.stringify(v)}`);
      if (!changes.length) throw new Error('No fields to update');
      return { title: `Update task “${t.title}”`, lines: changes };
    }
    case 'complete_task': {
      const t = await getOwned(ctx, 'tasks', a.task_id, 'id,title,status');
      return { title: `${a.done === false ? 'Reopen' : 'Complete'} task “${t.title}”`, lines: [`Current status: ${t.status}`] };
    }
    case 'delete_task': {
      const t = await getOwned(ctx, 'tasks', a.task_id, 'id,title,due_date');
      return { title: `Delete task “${t.title}”`, lines: ['This permanently deletes the task. It cannot be undone.'], destructive: true };
    }
    case 'create_goal':
      return {
        title: `Create ${a.period} goal “${a.title}”`,
        lines: [`Target: ${a.current_value ?? 0} → ${a.target_value} ${a.unit ?? 'times'}`, `${a.start_date ?? today} → ${a.deadline ?? 'no deadline'}`],
      };
    case 'update_goal': {
      const g = await getOwned(ctx, 'goals', a.goal_id, 'id,title,description,target_value,current_value,status,deadline');
      const changes = Object.entries(a).filter(([k]) => k !== 'goal_id').map(([k, v]) => `${k.replace(/_/g, ' ')}: ${JSON.stringify(g[k] ?? '—')} → ${JSON.stringify(v)}`);
      if (!changes.length) throw new Error('No fields to update');
      return { title: `Update goal “${g.title}”`, lines: changes };
    }
    case 'create_journal_entry':
      return { title: `Create journal entry${a.title ? ` “${a.title}”` : ''}`, lines: [`Date: ${a.entry_date ?? today}`, a.content.length > 160 ? `${a.content.slice(0, 160)}…` : a.content, ...(a.tags?.length ? [`Tags: ${a.tags.join(', ')}`] : [])] };
    default:
      throw new Error(`Unknown write tool ${name}`);
  }
}

/** Executes a validated, user-confirmed write. Returns the actual database result. */
export async function executeWriteTool(name: ToolName, a: any, ctx: ToolCtx): Promise<{ summary: string; record: unknown }> {
  const today = todayInTz(ctx.tz);
  const uid = ctx.userId;
  switch (name) {
    case 'create_habit': {
      const row = {
        user_id: uid,
        name: a.name,
        description: a.description ?? null,
        icon: a.icon ?? 'sparkles',
        category_id: (await resolveCategory(ctx, a.category)) ?? null,
        frequency_type: a.frequency_type ?? 'daily',
        frequency_days: a.frequency_type === 'specific_days' ? a.frequency_days ?? [] : [],
        interval_days: a.frequency_type === 'interval' ? a.interval_days : null,
        target_value: a.target_value ?? 1,
        target_unit: a.target_unit ?? 'times',
        start_date: a.start_date ?? today,
        reminder_time: a.reminder_time ?? null,
      };
      const r = must(await ctx.db.from('habits').insert(row).select('id,name,target_value,target_unit,frequency_type').single()) as any;
      return { summary: `Created habit “${r.name}” (${r.target_value} ${r.target_unit}, ${habitScheduleText(row)})`, record: r };
    }
    case 'update_habit': {
      const { habit_id, category, ...rest } = a;
      const patch: any = { ...rest };
      if (category !== undefined) patch.category_id = await resolveCategory(ctx, category);
      if (patch.frequency_type && patch.frequency_type !== 'specific_days') patch.frequency_days = [];
      if (patch.frequency_type && patch.frequency_type !== 'interval') patch.interval_days = null;
      const r = must(await ctx.db.from('habits').update(patch).eq('id', habit_id).select('id,name').single()) as any;
      return { summary: `Updated habit “${r.name}”`, record: r };
    }
    case 'complete_habit': {
      const h = await getOwned(ctx, 'habits', a.habit_id, HABIT_COLS);
      const date = a.date ?? today;
      if (date > today) throw new Error('Cannot log a habit for a future date');
      const skipped = a.status === 'skipped';
      const value = skipped ? 0 : a.value ?? Number(h.target_value);
      const status = skipped ? 'skipped' : value >= Number(h.target_value) ? 'completed' : 'pending';
      const r = must(
        await ctx.db.from('habit_logs').upsert({ user_id: uid, habit_id: h.id, log_date: date, status, value }, { onConflict: 'habit_id,log_date' }).select('log_date,status,value').single(),
      ) as any;
      return { summary: skipped ? `Skipped “${h.name}” on ${date}` : `Logged “${h.name}” on ${date}: ${r.value}/${h.target_value} ${h.target_unit}${status === 'completed' ? ' ✓' : ''}`, record: r };
    }
    case 'archive_habit': {
      const archived = a.archived ?? true;
      const r = must(await ctx.db.from('habits').update({ is_active: !archived, archived_at: archived ? new Date().toISOString() : null }).eq('id', a.habit_id).select('id,name').single()) as any;
      return { summary: `${archived ? 'Archived' : 'Restored'} habit “${r.name}”`, record: r };
    }
    case 'create_task': {
      const r = must(
        await ctx.db
          .from('tasks')
          .insert({ user_id: uid, title: a.title, description: a.description ?? null, priority: a.priority ?? 'medium', due_date: a.due_date ?? null, due_time: a.due_time ?? null, category_id: (await resolveCategory(ctx, a.category)) ?? null, is_event: a.is_event ?? false })
          .select('id,title,due_date')
          .single(),
      ) as any;
      return { summary: `Created task “${r.title}”${r.due_date ? ` due ${r.due_date}` : ''}`, record: r };
    }
    case 'update_task': {
      const { task_id, category, ...rest } = a;
      const patch: any = { ...rest };
      if (category !== undefined) patch.category_id = await resolveCategory(ctx, category);
      const r = must(await ctx.db.from('tasks').update(patch).eq('id', task_id).select('id,title').single()) as any;
      return { summary: `Updated task “${r.title}”`, record: r };
    }
    case 'complete_task': {
      const r = must(await ctx.db.from('tasks').update({ status: a.done === false ? 'todo' : 'done' }).eq('id', a.task_id).select('id,title,status').single()) as any;
      return { summary: `${r.status === 'done' ? 'Completed' : 'Reopened'} task “${r.title}”`, record: r };
    }
    case 'delete_task': {
      const t = await getOwned(ctx, 'tasks', a.task_id, 'id,title');
      const { error, count } = await ctx.db.from('tasks').delete({ count: 'exact' }).eq('id', a.task_id);
      if (error) throw new Error(error.message);
      if (!count) throw new Error('Task was not deleted');
      return { summary: `Deleted task “${t.title}”`, record: { id: t.id } };
    }
    case 'create_goal': {
      const r = must(
        await ctx.db
          .from('goals')
          .insert({ user_id: uid, title: a.title, description: a.description ?? null, period: a.period, target_value: a.target_value, unit: a.unit ?? 'times', current_value: a.current_value ?? 0, start_date: a.start_date ?? today, deadline: a.deadline ?? null, category_id: (await resolveCategory(ctx, a.category)) ?? null })
          .select('id,title,target_value,unit')
          .single(),
      ) as any;
      return { summary: `Created goal “${r.title}” (target ${r.target_value} ${r.unit})`, record: r };
    }
    case 'update_goal': {
      const { goal_id, ...patch } = a;
      const r = must(await ctx.db.from('goals').update(patch).eq('id', goal_id).select('id,title,current_value,target_value,status').single()) as any;
      return { summary: `Updated goal “${r.title}” (${r.current_value}/${r.target_value}, ${r.status})`, record: r };
    }
    case 'create_journal_entry': {
      const r = must(
        await ctx.db.from('journal_entries').insert({ user_id: uid, title: a.title ?? '', content: a.content, entry_date: a.entry_date ?? today, tags: a.tags ?? [], mood: a.mood ?? null }).select('id,entry_date,title').single(),
      ) as any;
      return { summary: `Created journal entry${r.title ? ` “${r.title}”` : ''} for ${r.entry_date}`, record: r };
    }
    default:
      throw new Error(`Unknown write tool ${name}`);
  }
}

export function validateArgs(name: string, args: unknown): { ok: true; name: ToolName; args: any } | { ok: false; error: string } {
  if (!(name in SCHEMAS)) return { ok: false, error: `Unknown tool "${name}"` };
  const r = (SCHEMAS as any)[name].safeParse(args ?? {});
  if (!r.success) return { ok: false, error: r.error.issues.map((i: any) => `${i.path.join('.') || 'args'}: ${i.message}`).join('; ') };
  return { ok: true, name: name as ToolName, args: r.data };
}

/* ---------------------------------------------------------------------------
 * Page context: a SMALL, relevant snapshot (not the whole database)
 * ------------------------------------------------------------------------ */
export async function pageContext(page: string, ctx: ToolCtx): Promise<string> {
  const today = todayInTz(ctx.tz);
  try {
    switch (page) {
      case 'dashboard':
      case 'habits': {
        const habits = await loadHabits(ctx);
        const logs = await loadLogs(ctx, addDays(today, -60), today);
        const list = habits.slice(0, 25).map((h) => habitDto(h, logs, today));
        let tasksTxt = '';
        if (page === 'dashboard') {
          const { data } = await ctx.db.from('tasks').select('id,title,priority,due_date').eq('status', 'todo').lte('due_date', today).limit(15);
          tasksTxt = `\nOpen tasks due today/overdue: ${JSON.stringify(data ?? [])}`;
        }
        return `Habits (today=${today}): ${JSON.stringify(list)}${tasksTxt}`;
      }
      case 'tasks':
      case 'calendar': {
        const { data } = await ctx.db.from('tasks').select('id,title,priority,due_date,due_time,is_event').eq('status', 'todo').order('due_date', { nullsFirst: false }).limit(30);
        return `Open tasks: ${JSON.stringify(data ?? [])}`;
      }
      case 'analytics': {
        const ws = startOfWeek(today, ctx.weekStart);
        return `This week's statistics: ${JSON.stringify(await periodStats(ctx, ws, addDays(ws, 6)))}`;
      }
      case 'goals': {
        const { data } = await ctx.db.from('goals').select('id,title,period,current_value,target_value,unit,deadline,status').eq('status', 'active').limit(20);
        return `Active goals: ${JSON.stringify(data ?? [])}`;
      }
      case 'journal': {
        const { data } = await ctx.db.from('journal_entries').select('entry_date,title,mood').order('entry_date', { ascending: false }).limit(7);
        return `Recent journal entries (titles only): ${JSON.stringify(data ?? [])}`;
      }
      case 'focus': {
        const { data } = await ctx.db.from('focus_sessions').select('session_date,kind,actual_seconds,label').gte('session_date', addDays(today, -6));
        return `Focus sessions last 7 days: ${JSON.stringify(data ?? [])}`;
      }
      default:
        return '';
    }
  } catch (e) {
    return `(context unavailable: ${(e as Error).message})`;
  }
}
