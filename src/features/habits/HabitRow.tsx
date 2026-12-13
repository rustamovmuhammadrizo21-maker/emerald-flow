import { Check, Flame, Minus, Plus, SkipForward, Undo2 } from 'lucide-react';
import { motion } from 'framer-motion';
import { HabitIcon } from '@/components/shared/HabitIcon';
import { Badge } from '@/components/ui/misc';
import { cn } from '@/lib/utils';
import type { HabitView } from './useHabitData';
import { useLogMutation } from './useHabitData';

/** One habit in a checklist: one-click complete, measurable progress, skip and streak. */
export function HabitRow({ view, date, compact }: { view: HabitView; date: string; compact?: boolean }) {
  const { habit, todayLog, doneToday, skippedToday, stats, category } = view;
  const log = useLogMutation();
  const measurable = Number(habit.target_value) > 1;
  const value = Number(todayLog?.value ?? 0);
  const step = habit.target_value >= 20 ? 5 : 1;

  const toggle = () => {
    if (doneToday || skippedToday) log.mutate({ habit, date, status: 'clear' });
    else log.mutate({ habit, date, status: 'completed' });
  };
  const bump = (delta: number) => {
    const next = Math.max(0, value + delta);
    if (next === 0) log.mutate({ habit, date, status: 'clear' });
    else log.mutate({ habit, date, status: 'pending', value: next });
  };

  return (
    <div
      className={cn(
        'group flex items-center gap-3 rounded-xl border border-transparent px-2 py-2.5 transition-colors hover:border-line hover:bg-bg/60',
        doneToday && 'opacity-90',
      )}
    >
      <button
        onClick={toggle}
        aria-pressed={doneToday}
        aria-label={doneToday ? `Mark ${habit.name} as not done` : `Complete ${habit.name}`}
        className={cn(
          'relative grid size-9 shrink-0 place-items-center rounded-full border-2 transition-all',
          doneToday ? 'border-emerald bg-emerald text-white dark:text-[#0b1712]' : 'border-line text-transparent hover:border-emerald/50 hover:text-emerald/40',
          skippedToday && 'border-dashed border-muted/40 text-muted',
        )}
      >
        {skippedToday ? <SkipForward className="size-4" /> : (
          <motion.span initial={false} animate={{ scale: doneToday ? 1 : 0.6, opacity: doneToday ? 1 : 0.9 }}>
            <Check className="size-[18px]" strokeWidth={3} />
          </motion.span>
        )}
      </button>

      <div className="grid size-9 shrink-0 place-items-center rounded-lg" style={{ background: `${habit.color}14`, color: habit.color }}>
        <HabitIcon name={habit.icon} className="size-[18px]" />
      </div>

      <div className="min-w-0 flex-1">
        <p className={cn('truncate text-sm font-medium', (doneToday || skippedToday) && 'text-muted line-through decoration-muted/40')}>{habit.name}</p>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-muted">
          {!compact && category && <span>{category.name}</span>}
          <span>
            {measurable ? `${value} / ${habit.target_value} ${habit.target_unit}` : `${habit.target_value} ${habit.target_unit}`}
          </span>
          {skippedToday && <Badge>Skipped</Badge>}
        </div>
        {measurable && !skippedToday && (
          <div className="mt-1.5 h-1 w-full max-w-[220px] overflow-hidden rounded-full bg-mint-light">
            <div className="h-full rounded-full bg-emerald transition-[width] duration-300" style={{ width: `${Math.min(100, (value / habit.target_value) * 100)}%` }} />
          </div>
        )}
      </div>

      {measurable && !doneToday && !skippedToday && (
        <div className="flex items-center gap-0.5">
          <button onClick={() => bump(-step)} disabled={value === 0} className="rounded-md p-1.5 text-muted hover:bg-mint-light hover:text-ink disabled:opacity-30" aria-label={`Decrease ${habit.name}`}>
            <Minus className="size-3.5" />
          </button>
          <button onClick={() => bump(step)} className="rounded-md p-1.5 text-muted hover:bg-mint-light hover:text-emerald" aria-label={`Increase ${habit.name} by ${step}`}>
            <Plus className="size-3.5" />
          </button>
        </div>
      )}

      {!doneToday && !skippedToday && !compact && (
        <button
          onClick={() => log.mutate({ habit, date, status: 'skipped' })}
          className="hidden rounded-md p-1.5 text-muted opacity-0 hover:bg-mint-light hover:text-ink group-hover:opacity-100 sm:block"
          aria-label={`Skip ${habit.name} today`}
          title="Skip today (won't break your streak)"
        >
          <SkipForward className="size-4" />
        </button>
      )}
      {skippedToday && (
        <button onClick={() => log.mutate({ habit, date, status: 'clear' })} className="rounded-md p-1.5 text-muted hover:bg-mint-light" aria-label="Undo skip" title="Undo skip">
          <Undo2 className="size-4" />
        </button>
      )}

      <div className={cn('flex w-12 shrink-0 items-center justify-end gap-1 text-[13px] font-semibold tabular-nums', stats.currentStreak ? 'text-emerald' : 'text-muted/60')} title="Current streak">
        <Flame className="size-4" aria-hidden />
        <span>{stats.currentStreak}</span>
        <span className="sr-only">day streak</span>
      </div>
    </div>
  );
}
