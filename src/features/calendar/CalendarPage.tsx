import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus, Star } from 'lucide-react';
import { addDays, dayState, isScheduled, parseISODate, startOfWeek, toISODate, type DayState } from '@shared/stats-core';
import { PageHeader, ErrorState } from '@/components/shared';
import { HabitIcon } from '@/components/shared/HabitIcon';
import { Button } from '@/components/ui/button';
import { Badge, Card, Segmented } from '@/components/ui/misc';
import { useCategories, useHabitLogs, useHabits, useSettings, useTasks, useToday } from '@/hooks/queries';
import { useLogMutation } from '@/features/habits/useHabitData';
import { TaskForm } from '@/features/tasks/TaskForm';
import { TaskItem, useTaskToggle } from '@/features/tasks/TaskItem';
import { cn, fmtDate, formatIso } from '@/lib/utils';
import type { Habit, HabitLog, Task } from '@/types';

type View = 'month' | 'week' | 'day';

function monthStart(iso: string) {
  return `${iso.slice(0, 7)}-01`;
}
function addMonths(iso: string, n: number) {
  const d = new Date(parseISODate(monthStart(iso)));
  d.setUTCMonth(d.getUTCMonth() + n);
  return toISODate(d.getTime());
}

interface DaySummary {
  date: string;
  habits: { habit: Habit; state: DayState; log?: HabitLog }[];
  tasks: Task[];
  done: number;
  missed: number;
  scheduled: number;
}

const STATE_DOT: Record<string, string> = {
  done: 'bg-emerald',
  partial: 'bg-emerald/40',
  missed: 'bg-danger/60',
  skipped: 'bg-muted/40',
  pending: 'bg-mint ring-1 ring-emerald/50',
  future: 'bg-line',
};
const STATE_LABEL: Record<string, string> = { done: 'Completed', partial: 'Partial', missed: 'Missed', skipped: 'Skipped', pending: 'Scheduled', future: 'Scheduled', unscheduled: '' };

export default function CalendarPage() {
  const today = useToday();
  const { data: settings } = useSettings();
  const ws = settings?.week_start ?? 1;
  const [view, setView] = useState<View>('month');
  const [cursor, setCursor] = useState(today);
  const [selected, setSelected] = useState(today);
  const [taskForm, setTaskForm] = useState(false);

  const range = useMemo(() => {
    if (view === 'month') {
      const from = startOfWeek(monthStart(cursor), ws);
      return { from, to: addDays(from, 41) };
    }
    if (view === 'week') {
      const from = startOfWeek(cursor, ws);
      return { from, to: addDays(from, 6) };
    }
    return { from: cursor, to: cursor };
  }, [view, cursor, ws]);

  const habitsQ = useHabits(true);
  const logsQ = useHabitLogs(range.from, range.to);
  const { data: tasks } = useTasks();
  const { data: categories } = useCategories();
  const log = useLogMutation();
  const toggleTask = useTaskToggle();

  const days = useMemo(() => {
    const map = new Map<string, DaySummary>();
    const logIndex = new Map((logsQ.data ?? []).map((l) => [`${l.habit_id}|${l.log_date}`, l]));
    for (let d = range.from; d <= range.to; d = addDays(d, 1)) {
      const hs = (habitsQ.data ?? [])
        .filter((h) => isScheduled(h, d) || logIndex.has(`${h.id}|${d}`))
        .map((habit) => {
          const l = logIndex.get(`${habit.id}|${d}`);
          return { habit, log: l, state: dayState(habit, l, d, today) };
        })
        .filter((x) => x.state !== 'unscheduled');
      map.set(d, {
        date: d,
        habits: hs,
        tasks: (tasks ?? []).filter((t) => t.due_date === d),
        done: hs.filter((x) => x.state === 'done').length,
        missed: hs.filter((x) => x.state === 'missed').length,
        scheduled: hs.filter((x) => isScheduled(x.habit, d)).length,
      });
    }
    return map;
  }, [range, habitsQ.data, logsQ.data, tasks, today]);

  const move = (dir: -1 | 1) => {
    const next = view === 'month' ? addMonths(cursor, dir) : addDays(cursor, view === 'week' ? 7 * dir : dir);
    setCursor(next);
    if (view !== 'month') setSelected(next);
  };
  const title =
    view === 'month'
      ? formatIso(monthStart(cursor), 'MMMM yyyy')
      : view === 'week'
        ? `${formatIso(range.from, 'MMM d')} – ${formatIso(range.to, 'MMM d, yyyy')}`
        : formatIso(cursor, 'EEEE, MMMM d, yyyy');
  const weekdayLabels = Array.from({ length: 7 }, (_, i) => formatIso(addDays('2026-12-06', (ws + i) % 7), 'EEE')); // 2026-12-06 is a Sunday
  const sel = days.get(selected) ?? null;

  const DayDetail = ({ summary }: { summary: DaySummary | null }) => (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <p className="eyebrow">{selected === today ? 'Today' : formatIso(selected, 'EEEE')}</p>
          <p className="font-semibold">{fmtDate(selected)}</p>
        </div>
        <Button size="sm" variant="soft" onClick={() => setTaskForm(true)}><Plus /> Task</Button>
      </div>
      {!summary ? (
        <p className="text-[13px] text-muted">Select a day to see its activities.</p>
      ) : (
        <>
          <div>
            <p className="mb-1.5 text-[12px] font-semibold text-muted">Habits · {summary.done}/{summary.scheduled}</p>
            {summary.habits.length === 0 ? (
              <p className="text-[13px] text-muted">No habits scheduled.</p>
            ) : (
              <ul className="space-y-1">
                {summary.habits.map(({ habit, state }) => {
                  const editable = selected <= today && selected >= habit.start_date;
                  return (
                    <li key={habit.id} className="flex items-center gap-2.5 rounded-lg px-1 py-1.5">
                      <span className={cn('size-2.5 shrink-0 rounded-full', STATE_DOT[state])} />
                      <HabitIcon name={habit.icon} className="size-4 shrink-0 text-muted" />
                      <span className="min-w-0 flex-1 truncate text-sm">{habit.name}</span>
                      <span className="text-[11px] text-muted">{STATE_LABEL[state]}</span>
                      {editable && (
                        <button
                          className="rounded-md px-2 py-0.5 text-[11px] font-medium text-emerald hover:bg-mint-light"
                          onClick={() => log.mutate({ habit, date: selected, status: state === 'done' ? 'clear' : 'completed' })}
                        >
                          {state === 'done' ? 'Undo' : 'Mark done'}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          <div>
            <p className="mb-1 text-[12px] font-semibold text-muted">Tasks & events · {summary.tasks.length}</p>
            {summary.tasks.length === 0 ? (
              <p className="text-[13px] text-muted">Nothing due.</p>
            ) : (
              summary.tasks.map((t) => (
                <TaskItem key={t.id} task={t} today={today} compact category={categories?.find((c) => c.id === t.category_id)} onToggle={() => toggleTask.mutate(t)} />
              ))
            )}
          </div>
        </>
      )}
    </div>
  );

  return (
    <>
      <PageHeader eyebrow="Calendar" title={title} actions={
        <>
          <Segmented label="Calendar view" value={view} onChange={(v) => { setView(v); setCursor(selected); }} options={[{ value: 'month', label: 'Month' }, { value: 'week', label: 'Week' }, { value: 'day', label: 'Day' }]} />
          <div className="flex items-center gap-1">
            <Button variant="secondary" size="icon" onClick={() => move(-1)} aria-label="Previous"><ChevronLeft /></Button>
            <Button variant="secondary" size="sm" onClick={() => { setCursor(today); setSelected(today); }}>Today</Button>
            <Button variant="secondary" size="icon" onClick={() => move(1)} aria-label="Next"><ChevronRight /></Button>
          </div>
        </>
      } />

      {(habitsQ.error || logsQ.error) && <Card className="mb-4"><ErrorState error={habitsQ.error ?? logsQ.error} /></Card>}

      <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
        <Card className="overflow-hidden">
          {view === 'month' && (
            <div role="grid" aria-label={title}>
              <div className="grid grid-cols-7 border-b border-line bg-bg/50" role="row">
                {weekdayLabels.map((l) => <div key={l} role="columnheader" className="py-2 text-center text-[11px] font-semibold uppercase tracking-wider text-muted">{l}</div>)}
              </div>
              <div className="grid grid-cols-7">
                {Array.from(days.values()).map((d) => {
                  const inMonth = d.date.slice(0, 7) === cursor.slice(0, 7);
                  const ratio = d.scheduled ? d.done / d.scheduled : 0;
                  return (
                    <button
                      key={d.date}
                      role="gridcell"
                      aria-selected={selected === d.date}
                      aria-label={`${formatIso(d.date, 'EEEE MMMM d')}: ${d.done} of ${d.scheduled} habits, ${d.tasks.length} tasks`}
                      onClick={() => setSelected(d.date)}
                      className={cn(
                        'relative flex min-h-[64px] flex-col items-start gap-1 border-b border-r border-line p-1.5 text-left transition-colors hover:bg-mint-light/60 sm:min-h-[92px] sm:p-2 [&:nth-child(7n)]:border-r-0',
                        !inMonth && 'bg-bg/40 text-muted/60',
                        selected === d.date && 'bg-mint-light',
                      )}
                    >
                      <span className={cn('grid size-6 place-items-center rounded-full text-[12px] font-medium tabular-nums', d.date === today && 'bg-emerald text-white dark:text-[#0b1712]')}>
                        {Number(d.date.slice(8))}
                      </span>
                      {d.scheduled > 0 && d.date <= today && (
                        <div className="h-1 w-full overflow-hidden rounded-full bg-line/70">
                          <div className={cn('h-full rounded-full', ratio === 1 ? 'bg-emerald' : 'bg-emerald/60')} style={{ width: `${ratio * 100}%` }} />
                        </div>
                      )}
                      <div className="flex flex-wrap gap-0.5">
                        {d.missed > 0 && <span className="size-1.5 rounded-full bg-danger/60" title={`${d.missed} missed`} />}
                        {d.tasks.slice(0, 3).map((t) => (
                          <span key={t.id} className={cn('size-1.5 rounded-full', t.is_event ? 'bg-warn' : t.status === 'done' ? 'bg-muted/40' : 'bg-info')} />
                        ))}
                      </div>
                      <div className="hidden w-full space-y-0.5 sm:block">
                        {d.tasks.filter((t) => t.is_event).slice(0, 1).map((t) => (
                          <p key={t.id} className="truncate rounded bg-warn/10 px-1 text-[10px] text-warn">{t.title}</p>
                        ))}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {view === 'week' && (
            <div className="grid divide-y divide-line md:grid-cols-7 md:divide-x md:divide-y-0">
              {Array.from(days.values()).map((d) => (
                <button key={d.date} onClick={() => setSelected(d.date)} className={cn('flex min-h-[120px] flex-col gap-2 p-3 text-left hover:bg-mint-light/50 md:min-h-[420px]', selected === d.date && 'bg-mint-light/70')}>
                  <div className="flex items-baseline gap-2 md:flex-col md:gap-0">
                    <span className="text-[11px] font-semibold uppercase text-muted">{formatIso(d.date, 'EEE')}</span>
                    <span className={cn('text-lg font-semibold', d.date === today && 'text-emerald')}>{Number(d.date.slice(8))}</span>
                  </div>
                  {d.habits.map(({ habit, state }) => (
                    <span key={habit.id} className="flex items-center gap-1.5 text-[12px]">
                      <span className={cn('size-2 shrink-0 rounded-full', STATE_DOT[state])} />
                      <span className={cn('truncate', state === 'done' && 'text-muted line-through')}>{habit.name}</span>
                    </span>
                  ))}
                  {d.tasks.map((t) => (
                    <span key={t.id} className={cn('truncate rounded-md px-1.5 py-0.5 text-[11px]', t.is_event ? 'bg-warn/10 text-warn' : 'bg-info/10 text-info', t.status === 'done' && 'line-through opacity-60')}>
                      {t.is_event && <Star className="mr-0.5 inline size-3" />}{t.title}
                    </span>
                  ))}
                </button>
              ))}
            </div>
          )}

          {view === 'day' && (
            <div className="p-5">
              <DayDetail summary={days.get(cursor) ?? null} />
            </div>
          )}

          <div className="flex flex-wrap gap-3 border-t border-line px-4 py-2.5 text-[11px] text-muted">
            <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-emerald" /> Completed</span>
            <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-danger/60" /> Missed</span>
            <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-mint ring-1 ring-emerald/50" /> Scheduled</span>
            <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-info" /> Task</span>
            <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-warn" /> Event</span>
          </div>
        </Card>

        {view !== 'day' && (
          <Card className="h-fit p-5 lg:sticky lg:top-6">
            <DayDetail summary={sel} />
            {sel && sel.tasks.some((t) => t.is_event) && <Badge tone="warn" className="mt-3">Important event</Badge>}
          </Card>
        )}
      </div>

      <TaskForm open={taskForm} onOpenChange={setTaskForm} defaultDate={view === 'day' ? cursor : selected} />
    </>
  );
}
