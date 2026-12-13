import { useMemo } from 'react';
import { addDays, dayState, isScheduled, startOfWeek } from '@shared/stats-core';
import { Dialog } from '@/components/ui/dialog';
import { useSettings } from '@/hooks/queries';
import { cn, formatIso, pct } from '@/lib/utils';
import type { HabitView } from './useHabitData';
import { useLogMutation } from './useHabitData';

const STATE_CLASS: Record<string, string> = {
  done: 'bg-emerald text-white dark:text-[#0b1712]',
  partial: 'bg-emerald/40',
  skipped: 'bg-line',
  missed: 'bg-danger/20',
  pending: 'bg-mint ring-1 ring-inset ring-emerald/50',
  unscheduled: 'bg-bg',
  future: 'bg-bg opacity-40',
};

/** 16-week grid of a habit. Past days can be toggled to correct history. */
export function HabitHistoryDialog({ view, today, onClose }: { view: HabitView; today: string; onClose: () => void }) {
  const { data: settings } = useSettings();
  const weekStart = settings?.week_start ?? 1;
  const log = useLogMutation();
  const byDate = useMemo(() => new Map(view.logs.map((l) => [l.log_date, l])), [view.logs]);
  const first = startOfWeek(addDays(today, -7 * 15), weekStart);
  const weeks = Array.from({ length: 16 }, (_, w) => Array.from({ length: 7 }, (_, d) => addDays(first, w * 7 + d)));
  const { habit, stats } = view;

  const cycle = (d: string) => {
    if (d > today || d < habit.start_date) return;
    const st = dayState(habit, byDate.get(d), d, today);
    if (st === 'done') log.mutate({ habit, date: d, status: 'skipped' });
    else if (st === 'skipped') log.mutate({ habit, date: d, status: 'clear' });
    else log.mutate({ habit, date: d, status: 'completed' });
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={`${habit.name} — history`} description="Click a past day to cycle: done → skipped → cleared." size="lg">
      <div className="grid grid-cols-4 gap-3 text-center">
        {[
          ['Current streak', `${stats.currentStreak} d`],
          ['Longest streak', `${stats.longestStreak} d`],
          ['Completed', stats.totalCompleted],
          ['Completion', pct(stats.completionRate)],
        ].map(([l, v]) => (
          <div key={l as string} className="rounded-xl bg-bg p-3">
            <p className="text-[11px] text-muted">{l}</p>
            <p className="mt-1 text-lg font-semibold tabular-nums">{v}</p>
          </div>
        ))}
      </div>

      <div className="scrollbar-thin mt-5 overflow-x-auto pb-2">
        <div className="flex min-w-max gap-1.5">
          {weeks.map((week, wi) => (
            <div key={wi} className="flex flex-col gap-1.5">
              {week.map((d) => {
                const st = d < habit.start_date ? 'unscheduled' : dayState(habit, byDate.get(d), d, today);
                const clickable = d <= today && d >= habit.start_date;
                return (
                  <button
                    key={d}
                    type="button"
                    disabled={!clickable}
                    onClick={() => cycle(d)}
                    title={`${formatIso(d, 'EEE, MMM d, yyyy')} — ${st}${isScheduled(habit, d) ? '' : ' (not scheduled)'}`}
                    aria-label={`${formatIso(d, 'EEEE MMMM d')}: ${st}`}
                    className={cn(
                      'grid size-7 place-items-center rounded-md text-[10px] tabular-nums transition-transform enabled:hover:scale-110',
                      STATE_CLASS[st],
                      d === today && 'ring-2 ring-emerald ring-offset-1 ring-offset-card',
                    )}
                  >
                    {Number(d.slice(8))}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-3 text-[11px] text-muted">
        {['done', 'partial', 'skipped', 'missed', 'pending', 'unscheduled'].map((s) => (
          <span key={s} className="flex items-center gap-1.5">
            <span className={cn('size-3 rounded', STATE_CLASS[s])} /> {s}
          </span>
        ))}
      </div>
    </Dialog>
  );
}
