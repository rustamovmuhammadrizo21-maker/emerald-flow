import { lazy, Suspense, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Bot, CalendarClock, CheckCircle2, CheckSquare, Flame, Plus, Repeat2, Timer, Trophy } from 'lucide-react';
import { addDays, dailyAggregates, startOfWeek, summarizePeriod, timeInTz } from '@shared/stats-core';
import { EmptyState, ErrorState, ProgressRing } from '@/components/shared';
import { HabitIcon } from '@/components/shared/HabitIcon';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, Skeleton } from '@/components/ui/misc';
import { useCategories, useFocusSessions, useProfile, useSettings, useTasks, useTimezone } from '@/hooks/queries';
import { HabitRow } from '@/features/habits/HabitRow';
import { HabitForm } from '@/features/habits/HabitForm';
import { useHabitViews } from '@/features/habits/useHabitData';
import { TaskForm } from '@/features/tasks/TaskForm';
import { TaskItem, useTaskToggle } from '@/features/tasks/TaskItem';
import { cn, formatDuration, formatIso, greeting, pct } from '@/lib/utils';
import { useAuth } from '@/features/auth/AuthProvider';

import { QuoteCard } from './QuoteCard';

const WeekChart = lazy(() => import('./WeekChart'));

const MESSAGES = [
  'Small steps, repeated daily, become who you are.',
  'Consistency beats intensity. Show up today.',
  'Focus on the next right action — just one.',
  'Progress, not perfection.',
  'What you do every day matters more than what you do once in a while.',
  'Protect your attention; it is where your life happens.',
  'Done is a habit. Start small and finish.',
  'A calm plan beats a busy day.',
];

export default function DashboardPage() {
  const tz = useTimezone();
  const { user } = useAuth();
  const { data: profile } = useProfile();
  const { data: settings } = useSettings();
  const { views, today, isLoading, error, refetch } = useHabitViews();
  const { data: tasks } = useTasks();
  const { data: categories } = useCategories();
  const { data: focus } = useFocusSessions(addDays(today, -6), today);
  const toggleTask = useTaskToggle();
  const [habitForm, setHabitForm] = useState(false);
  const [taskForm, setTaskForm] = useState(false);

  const hour = Number(timeInTz(tz).slice(0, 2));
  const name = profile?.display_name?.split(' ')[0] || user?.email?.split('@')[0] || '';
  const message = MESSAGES[Number(today.replace(/-/g, '')) % MESSAGES.length];

  const scheduled = views.filter((v) => v.scheduledToday);
  const done = scheduled.filter((v) => v.doneToday).length;
  const skipped = scheduled.filter((v) => v.skippedToday).length;
  const countable = scheduled.length - skipped;
  const progress = countable ? done / countable : 0;

  const week = useMemo(() => {
    const ws = startOfWeek(today, settings?.week_start ?? 1);
    const logs = views.flatMap((v) => v.logs);
    const habits = views.map((v) => ({ ...v.habit, target_value: Number(v.habit.target_value) }));
    const summary = summarizePeriod(habits, logs, ws, addDays(ws, 6), today);
    const days = dailyAggregates(habits, logs, ws, addDays(ws, 6), today);
    return { ws, summary, logs, habits, days };
  }, [views, today, settings?.week_start]);

  const topStreak = views.reduce<(typeof views)[number] | null>((best, v) => (!best || v.stats.currentStreak > best.stats.currentStreak ? v : best), null);
  const longest = views.reduce((m, v) => Math.max(m, v.stats.longestStreak), 0);

  const todayTasks = (tasks ?? []).filter((t) => t.status === 'todo' && t.due_date && t.due_date <= today).slice(0, 6);
  const deadlines = (tasks ?? [])
    .filter((t) => t.status === 'todo' && t.due_date && t.due_date > today && t.due_date <= addDays(today, 14))
    .slice(0, 5);
  const focusToday = (focus ?? []).filter((f) => f.session_date === today && f.kind === 'focus').reduce((s, f) => s + f.actual_seconds, 0);

  const recent = useMemo(() => {
    const items: { at: string; text: string; icon: 'habit' | 'task' | 'focus'; key: string }[] = [];
    for (const v of views)
      for (const l of v.logs)
        if (l.status === 'completed' || l.value >= v.habit.target_value)
          items.push({ at: l.updated_at || l.log_date, text: `Completed ${v.habit.name}`, icon: 'habit', key: l.id });
    for (const t of tasks ?? []) if (t.completed_at) items.push({ at: t.completed_at, text: `Finished “${t.title}”`, icon: 'task', key: t.id });
    for (const f of focus ?? []) items.push({ at: f.ended_at, text: `${formatDuration(f.actual_seconds)} ${f.kind === 'focus' ? 'focus session' : 'break'}${f.label ? ` · ${f.label}` : ''}`, icon: 'focus', key: f.id });
    return items.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 6);
  }, [views, tasks, focus]);

  return (
    <div className="space-y-5">
      {/* Welcome */}
      <section className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="eyebrow mb-1.5">{formatIso(today, 'EEEE · MMMM d, yyyy')}</p>
          <h1 className="font-display text-[28px] font-semibold leading-tight sm:text-[34px]">
            {greeting(hour)}{name ? `, ${name}` : ''}.
          </h1>
          <p className="mt-1.5 max-w-xl text-[15px] text-muted">{message}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={() => setHabitForm(true)}><Repeat2 /> New habit</Button>
          <Button variant="secondary" size="sm" onClick={() => setTaskForm(true)}><Plus /> New task</Button>
          <Button variant="secondary" size="sm" asChild><Link to="/focus"><Timer /> Focus</Link></Button>
          <Button variant="soft" size="sm" asChild><Link to="/assistant"><Bot /> Ask AI</Link></Button>
        </div>
      </section>

      <QuoteCard today={today} />

      {error && <Card><ErrorState error={error} onRetry={refetch} /></Card>}

      <div className="grid gap-5 lg:grid-cols-3">
        {/* Daily progress */}
        <Card className="flex items-center gap-5 p-5 sm:p-6">
          {isLoading ? (
            <Skeleton className="size-[132px] rounded-full" />
          ) : (
            <ProgressRing value={progress} label={`${done} of ${countable} habits completed, ${pct(progress)}`}>
              <div>
                <p className="text-[28px] font-semibold leading-none tabular-nums">{pct(progress)}</p>
                <p className="mt-1 text-[11px] text-muted">today</p>
              </div>
            </ProgressRing>
          )}
          <div className="min-w-0">
            <p className="eyebrow">Daily progress</p>
            <p className="mt-2 text-lg font-semibold tabular-nums">
              {done} / {countable} <span className="text-sm font-normal text-muted">habits completed</span>
            </p>
            {skipped > 0 && <p className="text-[12px] text-muted">{skipped} skipped</p>}
            <p className="mt-3 text-[13px] text-muted">
              {countable === 0 ? 'Nothing scheduled — a free day.' : done === countable ? 'All done. Beautiful work.' : `${countable - done} left for today.`}
            </p>
          </div>
        </Card>

        {/* Streaks */}
        <Card className="grid grid-cols-2 divide-x divide-line">
          <div className="p-5 sm:p-6">
            <div className="flex items-center gap-2 text-emerald"><Flame className="size-4" /><span className="eyebrow !text-emerald">Current streak</span></div>
            <p className="mt-3 text-3xl font-semibold tabular-nums">{topStreak?.stats.currentStreak ?? 0}<span className="ml-1 text-sm font-normal text-muted">days</span></p>
            <p className="mt-1 truncate text-[12px] text-muted">{topStreak && topStreak.stats.currentStreak ? topStreak.habit.name : 'Complete a habit to start one'}</p>
          </div>
          <div className="p-5 sm:p-6">
            <div className="flex items-center gap-2 text-muted"><Trophy className="size-4" /><span className="eyebrow">Longest</span></div>
            <p className="mt-3 text-3xl font-semibold tabular-nums">{longest}<span className="ml-1 text-sm font-normal text-muted">days</span></p>
            <p className="mt-1 text-[12px] text-muted">Focus today: {formatDuration(focusToday)}</p>
          </div>
        </Card>

        {/* Weekly overview */}
        <Card className="p-5 sm:p-6">
          <p className="eyebrow">This week</p>
          <div className="mt-3 grid grid-cols-3 gap-3">
            <div>
              <p className="text-2xl font-semibold tabular-nums">{pct(week.summary.completionRate)}</p>
              <p className="text-[11px] text-muted">completion</p>
            </div>
            <div>
              <p className="text-2xl font-semibold tabular-nums">{week.summary.completed}</p>
              <p className="text-[11px] text-muted">completed</p>
            </div>
            <div>
              <p className="truncate text-2xl font-semibold">{week.summary.bestDay ? formatIso(week.summary.bestDay.date, 'EEE') : '—'}</p>
              <p className="text-[11px] text-muted">best day</p>
            </div>
          </div>
          <div className="mt-4 flex items-end gap-1.5" aria-label="Daily activity this week">
            {week.days.map((day) => {
              const d = day.date;
              const max = Math.max(1, ...week.days.map((x) => x.scheduled));
              const h = Math.max(4, (day.completed / max) * 40);
              return (
                <div key={d} className="flex flex-1 flex-col items-center gap-1">
                  <div className={cn('w-full rounded-md', d > today ? 'bg-bg' : day.completed ? 'bg-emerald' : 'bg-mint')} style={{ height: d > today ? 4 : h }} title={`${formatIso(d, 'EEE')}: ${day.completed} of ${day.scheduled} habits`} />
                  <span className={cn('text-[10px]', d === today ? 'font-semibold text-emerald' : 'text-muted')}>{formatIso(d, 'EEEEE')}</span>
                </div>
              );
            })}
          </div>
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1.35fr_1fr]">
        {/* Today's habits */}
        <Card>
          <CardHeader title="Today's habits" subtitle={`${scheduled.length} scheduled`} action={<Button variant="ghost" size="sm" asChild><Link to="/habits">All <ArrowRight /></Link></Button>} />
          <div className="p-3">
            {isLoading ? (
              <div className="space-y-2 p-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-12" />)}</div>
            ) : views.length === 0 ? (
              <EmptyState icon={<Repeat2 />} title="Start your first habit" description="Pick something small enough to do even on a busy day." action={<Button onClick={() => setHabitForm(true)}><Plus /> New habit</Button>} />
            ) : scheduled.length === 0 ? (
              <EmptyState icon={<CheckCircle2 />} title="No habits scheduled today" description="Unscheduled days never break your streaks." />
            ) : (
              scheduled.map((v) => <HabitRow key={v.habit.id} view={v} date={today} />)
            )}
          </div>
        </Card>

        {/* Today's tasks */}
        <Card>
          <CardHeader title="Today's tasks" subtitle="Due today or overdue" action={<Button variant="ghost" size="sm" asChild><Link to="/tasks">All <ArrowRight /></Link></Button>} />
          <div className="p-3">
            {todayTasks.length === 0 ? (
              <EmptyState icon={<CheckSquare />} title="Nothing due today" action={<Button variant="soft" size="sm" onClick={() => setTaskForm(true)}><Plus /> Add task</Button>} />
            ) : (
              todayTasks.map((t) => (
                <TaskItem key={t.id} task={t} today={today} compact category={categories?.find((c) => c.id === t.category_id)} onToggle={() => toggleTask.mutate(t)} />
              ))
            )}
          </div>
        </Card>
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Weekly productivity" subtitle="Habit completion rate for the last 7 days" />
          <div className="h-[220px] px-2 pb-3 pt-2">
            <Suspense fallback={<Skeleton className="m-3 h-[190px]" />}>
              <WeekChart habits={week.habits} logs={week.logs} today={today} />
            </Suspense>
          </div>
        </Card>

        <div className="space-y-5">
          <Card>
            <CardHeader title="Upcoming deadlines" subtitle="Next 14 days" />
            <ul className="space-y-1 p-3">
              {deadlines.length === 0 ? (
                <li className="px-2 py-3 text-[13px] text-muted">No upcoming deadlines.</li>
              ) : (
                deadlines.map((t) => (
                  <li key={t.id} className="flex items-center gap-3 rounded-lg px-2 py-2">
                    <CalendarClock className="size-4 shrink-0 text-muted" />
                    <span className="min-w-0 flex-1 truncate text-sm">{t.title}</span>
                    <span className="shrink-0 text-[12px] text-muted">{formatIso(t.due_date!, 'MMM d')}</span>
                  </li>
                ))
              )}
            </ul>
          </Card>
          <Card>
            <CardHeader title="Recent activity" />
            <ul className="space-y-1 p-3">
              {recent.length === 0 ? (
                <li className="px-2 py-3 text-[13px] text-muted">Your completed habits, tasks and focus sessions will appear here.</li>
              ) : (
                recent.map((r) => (
                  <li key={r.icon + r.key} className="flex items-center gap-3 px-2 py-1.5 text-[13px]">
                    <span className="grid size-6 shrink-0 place-items-center rounded-md bg-mint-light text-emerald">
                      {r.icon === 'habit' ? <HabitIcon name="sparkles" className="size-3.5" /> : r.icon === 'task' ? <CheckSquare className="size-3.5" /> : <Timer className="size-3.5" />}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{r.text}</span>
                  </li>
                ))
              )}
            </ul>
          </Card>
        </div>
      </div>

      <HabitForm open={habitForm} onOpenChange={setHabitForm} />
      <TaskForm open={taskForm} onOpenChange={setTaskForm} defaultDate={today} />
    </div>
  );
}
