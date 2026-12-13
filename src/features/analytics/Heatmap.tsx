import { useMemo } from 'react';
import { addDays, dailyAggregates, diffDays, type HabitLogLike, type HabitWithId } from '@shared/stats-core';
import { cn, formatIso } from '@/lib/utils';

const LEVELS = ['bg-mint-light', 'bg-emerald/25', 'bg-emerald/45', 'bg-emerald/70', 'bg-emerald'];

/** GitHub-style contribution heatmap, built with plain divs (keyboard + screen-reader friendly). */
export function Heatmap({ habits, logs, from, today, weekStart }: { habits: HabitWithId[]; logs: HabitLogLike[]; from: string; today: string; weekStart: number }) {
  const days = useMemo(() => dailyAggregates(habits, logs, from, today, today), [habits, logs, from, today]);
  const weeks = Math.ceil((diffDays(today, from) + 1) / 7);
  const byDate = new Map(days.map((d) => [d.date, d]));
  const level = (rate: number | null, completed: number) => {
    if (rate == null) return completed ? 1 : -1;
    if (rate === 0) return 0;
    if (rate < 0.34) return 1;
    if (rate < 0.67) return 2;
    if (rate < 1) return 3;
    return 4;
  };
  const dayLabels = Array.from({ length: 7 }, (_, i) => formatIso(addDays('2026-12-06', (weekStart + i) % 7), 'EEE'));

  return (
    <div>
      <div className="scrollbar-thin overflow-x-auto pb-1">
        <div className="flex min-w-max gap-[3px]">
          <div className="mr-1 flex flex-col gap-[3px] pt-[18px]">
            {dayLabels.map((l, i) => (
              <span key={l} className={cn('h-3 text-[9px] leading-3 text-muted', i % 2 && 'invisible')}>{l}</span>
            ))}
          </div>
          {Array.from({ length: weeks }, (_, w) => {
            const weekStartDate = addDays(from, w * 7);
            const showMonth = w === 0 || weekStartDate.slice(8) <= '07';
            return (
              <div key={w} className="flex flex-col gap-[3px]">
                <span className="h-[15px] text-[10px] text-muted">{showMonth ? formatIso(weekStartDate, 'MMM') : ''}</span>
                {Array.from({ length: 7 }, (_, d) => {
                  const date = addDays(from, w * 7 + d);
                  if (date > today) return <span key={d} className="size-3" />;
                  const agg = byDate.get(date);
                  const lv = agg ? level(agg.rate, agg.completed) : -1;
                  const text = agg && agg.scheduled ? `${agg.completed}/${agg.scheduled} habits` : 'Nothing scheduled';
                  return (
                    <span
                      key={d}
                      role="img"
                      aria-label={`${formatIso(date, 'MMM d, yyyy')}: ${text}`}
                      title={`${formatIso(date, 'EEE, MMM d, yyyy')} — ${text}`}
                      className={cn('size-3 rounded-[3px]', lv < 0 ? 'bg-bg ring-1 ring-inset ring-line' : LEVELS[lv], date === today && 'ring-1 ring-ink/40')}
                    />
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
      <div className="mt-3 flex items-center justify-end gap-1.5 text-[11px] text-muted">
        Less {LEVELS.map((c) => <span key={c} className={cn('size-3 rounded-[3px]', c)} />)} More
      </div>
    </div>
  );
}
