import { useEffect, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { addDays, timeInTz, todayInTz } from '@shared/stats-core';
import { habitService } from '@/services/habit.service';
import { taskService } from '@/services/task.service';
import { goalService } from '@/services/goal.service';
import { journalService } from '@/services/journal.service';
import { focusService } from '@/services/focus.service';
import { categoryService, settingsService } from '@/services/settings.service';
import { errorMessage } from '@/lib/utils';
import { useAuth } from '@/features/auth/AuthProvider';

export const qk = {
  settings: ['settings'] as const,
  profile: ['profile'] as const,
  categories: ['categories'] as const,
  habits: (archived = false) => ['habits', { archived }] as const,
  habitLogs: (from: string, to: string) => ['habit-logs', from, to] as const,
  tasks: ['tasks'] as const,
  goals: ['goals'] as const,
  journal: (search: string) => ['journal', search] as const,
  focus: (from: string, to: string) => ['focus', from, to] as const,
  aiSettings: ['ai-settings'] as const,
  aiConversations: ['ai-conversations'] as const,
  aiMessages: (id: string) => ['ai-messages', id] as const,
};

export function useSettings() {
  const { user } = useAuth();
  return useQuery({ queryKey: qk.settings, queryFn: settingsService.settings, enabled: !!user, staleTime: 5 * 60_000 });
}

export function useProfile() {
  const { user } = useAuth();
  return useQuery({ queryKey: qk.profile, queryFn: settingsService.profile, enabled: !!user, staleTime: 5 * 60_000 });
}

export function useTimezone(): string {
  const { data } = useSettings();
  return data?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

/** Today's calendar date in the user's timezone; re-renders when the day rolls over. */
export function useToday(): string {
  const tz = useTimezone();
  const [today, setToday] = useState(() => todayInTz(tz));
  useEffect(() => {
    setToday(todayInTz(tz));
    const id = window.setInterval(() => setToday(todayInTz(tz)), 30_000);
    return () => window.clearInterval(id);
  }, [tz]);
  return today;
}

export function useNowTime(): string {
  const tz = useTimezone();
  const [t, setT] = useState(() => timeInTz(tz));
  useEffect(() => {
    const id = window.setInterval(() => setT(timeInTz(tz)), 30_000);
    return () => window.clearInterval(id);
  }, [tz]);
  return t;
}

export function useCategories() {
  return useQuery({ queryKey: qk.categories, queryFn: categoryService.list, staleTime: 5 * 60_000 });
}

export function useHabits(includeArchived = false) {
  return useQuery({ queryKey: qk.habits(includeArchived), queryFn: () => habitService.list(includeArchived) });
}

export function useHabitLogs(from: string, to: string) {
  return useQuery({
    queryKey: qk.habitLogs(from, to),
    queryFn: () => habitService.logs(from, to),
    placeholderData: keepPreviousData,
  });
}

/** Logs for the last `days` days up to today — used for streaks. */
export function useRecentLogs(days = 400) {
  const today = useToday();
  return useHabitLogs(addDays(today, -days), today);
}

export function useTasks() {
  return useQuery({ queryKey: qk.tasks, queryFn: taskService.list });
}

export function useGoals() {
  return useQuery({ queryKey: qk.goals, queryFn: goalService.list });
}

export function useJournal(search: string) {
  return useQuery({ queryKey: qk.journal(search), queryFn: () => journalService.list(search), placeholderData: keepPreviousData });
}

export function useFocusSessions(from: string, to: string) {
  return useQuery({ queryKey: qk.focus(from, to), queryFn: () => focusService.list(from, to) });
}

/** Mutation helper: shows toasts and invalidates the given query prefixes. */
export function useAppMutation<TArgs, TResult>(
  fn: (args: TArgs) => Promise<TResult>,
  opts: { invalidate: string[]; success?: string | ((r: TResult) => string); onSuccess?: (r: TResult) => void } = { invalidate: [] },
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (r) => {
      for (const key of opts.invalidate) qc.invalidateQueries({ queryKey: [key] });
      if (opts.success) toast.success(typeof opts.success === 'function' ? opts.success(r) : opts.success);
      opts.onSuccess?.(r);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
}
