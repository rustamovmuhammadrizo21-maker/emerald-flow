import { useMemo } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { computeHabitStats, isLogComplete, isScheduled, type HabitStats } from '@shared/stats-core';
import { habitService } from '@/services/habit.service';
import { useCategories, useHabits, useRecentLogs, useToday } from '@/hooks/queries';
import type { Category, Habit, HabitLog, LogStatus } from '@/types';
import { errorMessage } from '@/lib/utils';

export interface HabitView {
  habit: Habit;
  category: Category | undefined;
  todayLog: HabitLog | undefined;
  scheduledToday: boolean;
  doneToday: boolean;
  skippedToday: boolean;
  stats: HabitStats;
  logs: HabitLog[];
}

export function useHabitViews(includeArchived = false) {
  const today = useToday();
  const habitsQ = useHabits(includeArchived);
  const logsQ = useRecentLogs();
  const { data: categories } = useCategories();

  const views = useMemo<HabitView[]>(() => {
    const habits = habitsQ.data ?? [];
    const logs = logsQ.data ?? [];
    const byHabit = new Map<string, HabitLog[]>();
    for (const l of logs) {
      const arr = byHabit.get(l.habit_id) ?? [];
      arr.push(l);
      byHabit.set(l.habit_id, arr);
    }
    return habits.map((habit) => {
      const hl = byHabit.get(habit.id) ?? [];
      const todayLog = hl.find((l) => l.log_date === today);
      return {
        habit,
        category: categories?.find((c) => c.id === habit.category_id),
        todayLog,
        scheduledToday: isScheduled(habit, today),
        doneToday: isLogComplete(habit, todayLog),
        skippedToday: todayLog?.status === 'skipped',
        stats: computeHabitStats(habit, hl, today),
        logs: hl,
      };
    });
  }, [habitsQ.data, logsQ.data, categories, today]);

  return {
    views,
    today,
    isLoading: habitsQ.isLoading || logsQ.isLoading,
    error: habitsQ.error ?? logsQ.error,
    refetch: () => {
      void habitsQ.refetch();
      void logsQ.refetch();
    },
  };
}

/** Set / clear a habit log with an optimistic update across every cached log range. */
export function useLogMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { habit: Habit; date: string; status: LogStatus | 'clear'; value?: number }) => {
      if (v.status === 'clear') {
        await habitService.clearLog(v.habit.id, v.date);
        return null;
      }
      return habitService.setLog(v.habit, v.date, v.status, v.value);
    },
    onMutate: async (v) => {
      await qc.cancelQueries({ queryKey: ['habit-logs'] });
      const snapshots = qc.getQueriesData<HabitLog[]>({ queryKey: ['habit-logs'] });
      for (const [key, data] of snapshots) {
        if (!data) continue;
        const [, from, to] = key as [string, string, string];
        if (v.date < from || v.date > to) continue;
        const rest = data.filter((l) => !(l.habit_id === v.habit.id && l.log_date === v.date));
        if (v.status === 'clear') {
          qc.setQueryData(key, rest);
        } else {
          const value = v.value ?? (v.status === 'completed' ? Number(v.habit.target_value) : 0);
          const status: LogStatus = v.status === 'pending' && value >= v.habit.target_value ? 'completed' : v.status;
          qc.setQueryData(key, [
            ...rest,
            { id: `optimistic-${v.habit.id}-${v.date}`, user_id: v.habit.user_id, habit_id: v.habit.id, log_date: v.date, status, value, note: null, created_at: '', updated_at: '' },
          ]);
        }
      }
      return { snapshots };
    },
    onError: (e, _v, ctx) => {
      ctx?.snapshots.forEach(([key, data]) => qc.setQueryData(key, data));
      toast.error(errorMessage(e));
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['habit-logs'] }),
  });
}
