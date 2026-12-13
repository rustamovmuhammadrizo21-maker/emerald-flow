/**
 * Emerald Flow — dependency-free scheduling, streak and statistics logic.
 *
 * Shared by the React app (via the `@shared` alias) and the Supabase Edge
 * Functions (Deno), so the AI assistant reports exactly the same numbers the
 * user sees in the UI.
 *
 * All dates are ISO calendar dates ("YYYY-MM-DD") in the *user's* timezone.
 * Arithmetic is done in UTC so DST never shifts a day.
 */

export type FrequencyType = 'daily' | 'weekdays' | 'weekends' | 'specific_days' | 'interval';
export type LogStatus = 'completed' | 'skipped' | 'pending';

export interface HabitScheduleLike {
  frequency_type: FrequencyType;
  frequency_days: number[]; // 0 = Sunday … 6 = Saturday
  interval_days: number | null;
  start_date: string;
  target_value: number;
  archived_at?: string | null;
}

export interface HabitLogLike {
  habit_id: string;
  log_date: string;
  status: LogStatus;
  value: number;
}

/* ----------------------------------------------------------------------------
 * Date helpers
 * ------------------------------------------------------------------------- */

const DAY_MS = 86_400_000;

export function parseISODate(iso: string): number {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

export function toISODate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDays(iso: string, n: number): string {
  return toISODate(parseISODate(iso) + n * DAY_MS);
}

export function diffDays(a: string, b: string): number {
  return Math.round((parseISODate(a) - parseISODate(b)) / DAY_MS);
}

export function dayOfWeek(iso: string): number {
  return new Date(parseISODate(iso)).getUTCDay();
}

/** Calendar date "now" in an IANA timezone, e.g. todayInTz('Asia/Tashkent'). */
export function todayInTz(timeZone: string, now: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now);
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
    return `${get('year')}-${get('month')}-${get('day')}`;
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

/** Current wall-clock "HH:MM" in a timezone. */
export function timeInTz(timeZone: string, now: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hour12: false })
      .format(now)
      .replace(/^24/, '00');
  } catch {
    return now.toISOString().slice(11, 16);
  }
}

export function dateRange(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

/** First day of the week containing `iso`, given weekStart (0 = Sunday, 1 = Monday…). */
export function startOfWeek(iso: string, weekStart = 1): string {
  const dow = dayOfWeek(iso);
  const back = (dow - weekStart + 7) % 7;
  return addDays(iso, -back);
}

/* ----------------------------------------------------------------------------
 * Scheduling
 * ------------------------------------------------------------------------- */

export function isScheduled(habit: HabitScheduleLike, iso: string): boolean {
  if (iso < habit.start_date) return false;
  if (habit.archived_at && iso > habit.archived_at.slice(0, 10)) return false;
  const dow = dayOfWeek(iso);
  switch (habit.frequency_type) {
    case 'daily':
      return true;
    case 'weekdays':
      return dow >= 1 && dow <= 5;
    case 'weekends':
      return dow === 0 || dow === 6;
    case 'specific_days':
      return habit.frequency_days.includes(dow);
    case 'interval': {
      const n = Math.max(1, habit.interval_days ?? 1);
      return diffDays(iso, habit.start_date) % n === 0;
    }
    default:
      return false;
  }
}

export function describeFrequency(habit: Pick<HabitScheduleLike, 'frequency_type' | 'frequency_days' | 'interval_days'>): string {
  const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  switch (habit.frequency_type) {
    case 'daily':
      return 'Every day';
    case 'weekdays':
      return 'Weekdays';
    case 'weekends':
      return 'Weekends';
    case 'specific_days':
      return [...habit.frequency_days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => names[d]).join(', ');
    case 'interval':
      return `Every ${habit.interval_days} days`;
  }
}

/* ----------------------------------------------------------------------------
 * Log evaluation
 * ------------------------------------------------------------------------- */

export type DayState = 'done' | 'partial' | 'skipped' | 'missed' | 'pending' | 'unscheduled' | 'future';

export function isLogComplete(habit: Pick<HabitScheduleLike, 'target_value'>, log?: HabitLogLike | null): boolean {
  if (!log) return false;
  if (log.status === 'completed') return true;
  return log.status !== 'skipped' && Number(log.value) >= Number(habit.target_value);
}

export function dayState(habit: HabitScheduleLike, log: HabitLogLike | undefined, iso: string, today: string): DayState {
  if (iso > today) return isScheduled(habit, iso) ? 'future' : 'unscheduled';
  if (!isScheduled(habit, iso)) {
    // A user may still complete an unscheduled day — count it as a bonus completion.
    return isLogComplete(habit, log) ? 'done' : 'unscheduled';
  }
  if (log?.status === 'skipped') return 'skipped';
  if (isLogComplete(habit, log)) return 'done';
  if (iso === today) return log && Number(log.value) > 0 ? 'partial' : 'pending';
  return log && Number(log.value) > 0 ? 'partial' : 'missed';
}

export interface HabitStats {
  currentStreak: number;
  longestStreak: number;
  totalCompleted: number;
  scheduledDays: number;
  completionRate: number; // 0..1 over scheduled days that have finished (+ today if done)
}

/**
 * Streak rules
 * - Only scheduled days count; unscheduled days neither extend nor break a streak.
 * - A skipped day is neutral (does not break, does not extend).
 * - Today never breaks the streak while it is still in progress; it extends it once done.
 * - A past scheduled day that was not completed breaks the streak.
 */
export function computeHabitStats(habit: HabitScheduleLike, logs: HabitLogLike[], today: string): HabitStats {
  const byDate = new Map<string, HabitLogLike>();
  for (const l of logs) byDate.set(l.log_date, l);

  const end = habit.archived_at && habit.archived_at.slice(0, 10) < today ? habit.archived_at.slice(0, 10) : today;
  let longest = 0;
  let run = 0;
  let totalCompleted = 0;
  let scheduledDays = 0;
  let completedScheduled = 0;

  if (habit.start_date <= end) {
    for (let d = habit.start_date; d <= end; d = addDays(d, 1)) {
      const st = dayState(habit, byDate.get(d), d, today);
      if (st === 'done') {
        totalCompleted++;
        if (isScheduled(habit, d)) {
          scheduledDays++;
          completedScheduled++;
          run++;
          longest = Math.max(longest, run);
        }
      } else if (st === 'missed' || st === 'partial') {
        if (d !== today) {
          scheduledDays++;
          run = 0;
        }
      }
      // skipped / pending (today) / unscheduled: neutral
    }
  }

  // Current streak: walk backwards from today.
  let current = 0;
  for (let d = end; d >= habit.start_date; d = addDays(d, -1)) {
    const st = dayState(habit, byDate.get(d), d, today);
    if (st === 'done') {
      if (isScheduled(habit, d)) current++;
      continue;
    }
    if (st === 'unscheduled' || st === 'skipped' || st === 'pending') continue;
    if (st === 'partial' && d === today) continue;
    break; // missed or partial on a past day
  }

  return {
    currentStreak: current,
    longestStreak: longest,
    totalCompleted,
    scheduledDays,
    completionRate: scheduledDays ? completedScheduled / scheduledDays : 0,
  };
}

/* ----------------------------------------------------------------------------
 * Aggregate statistics
 * ------------------------------------------------------------------------- */

export interface HabitWithId extends HabitScheduleLike {
  id: string;
  name: string;
  category_id?: string | null;
}

export interface DailyAggregate {
  date: string;
  scheduled: number;
  completed: number;
  skipped: number;
  rate: number | null; // null when nothing was scheduled
}

export function dailyAggregates(
  habits: HabitWithId[],
  logs: HabitLogLike[],
  from: string,
  to: string,
  today: string,
): DailyAggregate[] {
  const index = new Map<string, HabitLogLike>();
  for (const l of logs) index.set(`${l.habit_id}|${l.log_date}`, l);
  return dateRange(from, to).map((date) => {
    let scheduled = 0;
    let completed = 0;
    let skipped = 0;
    for (const h of habits) {
      if (!isScheduled(h, date)) continue;
      const log = index.get(`${h.id}|${date}`);
      if (log?.status === 'skipped') {
        skipped++;
        continue;
      }
      scheduled++;
      if (date <= today && isLogComplete(h, log)) completed++;
    }
    return { date, scheduled, completed, skipped, rate: scheduled ? completed / scheduled : null };
  });
}

export interface PeriodSummary {
  from: string;
  to: string;
  scheduled: number;
  completed: number;
  skipped: number;
  completionRate: number;
  activeDays: number;
  bestDay: DailyAggregate | null;
  perHabit: { id: string; name: string; scheduled: number; completed: number; rate: number }[];
}

export function summarizePeriod(
  habits: HabitWithId[],
  logs: HabitLogLike[],
  from: string,
  to: string,
  today: string,
): PeriodSummary {
  const end = to > today ? today : to;
  const days = from <= end ? dailyAggregates(habits, logs, from, end, today) : [];
  // Today's still-open habits are not counted against the user.
  const counted = days.map((d) => {
    if (d.date !== today) return d;
    return { ...d, scheduled: d.completed, rate: d.completed ? 1 : null };
  });
  const scheduled = counted.reduce((s, d) => s + d.scheduled, 0);
  const completed = counted.reduce((s, d) => s + d.completed, 0);
  const skipped = counted.reduce((s, d) => s + d.skipped, 0);
  const withWork = days.filter((d) => d.completed > 0);
  const bestDay = withWork.length
    ? withWork.reduce((best, d) => (d.completed > best.completed || (d.completed === best.completed && (d.rate ?? 0) > (best.rate ?? 0)) ? d : best))
    : null;

  const index = new Map<string, HabitLogLike>();
  for (const l of logs) index.set(`${l.habit_id}|${l.log_date}`, l);
  const perHabit = habits.map((h) => {
    let s = 0;
    let c = 0;
    for (const d of days) {
      if (!isScheduled(h, d.date)) continue;
      const log = index.get(`${h.id}|${d.date}`);
      if (log?.status === 'skipped') continue;
      const done = isLogComplete(h, log);
      if (d.date === today && !done) continue;
      s++;
      if (done) c++;
    }
    return { id: h.id, name: h.name, scheduled: s, completed: c, rate: s ? c / s : 0 };
  });

  return {
    from,
    to,
    scheduled,
    completed,
    skipped,
    completionRate: scheduled ? completed / scheduled : 0,
    activeDays: withWork.length,
    bestDay,
    perHabit,
  };
}
