import { useEffect, useRef } from 'react';
import { toast } from 'sonner';
import { isLogComplete, isScheduled } from '@shared/stats-core';
import { useHabitLogs, useHabits, useNowTime, useSettings, useTasks, useToday } from './queries';

/**
 * In-app reminders: while Emerald Flow is open (tab or installed PWA), fire a
 * notification at a habit's reminder time if it is still open for today, and
 * at a task's due time. Each reminder fires once per day.
 */
export function useReminders() {
  const { data: settings } = useSettings();
  const today = useToday();
  const now = useNowTime();
  const { data: habits } = useHabits();
  const { data: logs } = useHabitLogs(today, today);
  const { data: tasks } = useTasks();
  const fired = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!settings) return;
    const notify = (key: string, title: string, body: string) => {
      const k = `${today}|${key}`;
      if (fired.current.has(k)) return;
      fired.current.add(k);
      toast(title, { description: body });
      if ('Notification' in window && Notification.permission === 'granted') {
        try {
          new Notification(title, { body, icon: '/icons/icon-192.png', tag: k });
        } catch {
          /* some mobile browsers only allow SW notifications */
        }
      }
    };

    if (settings.habit_reminders && habits) {
      for (const h of habits) {
        if (!h.reminder_time || h.reminder_time.slice(0, 5) !== now) continue;
        if (!isScheduled(h, today)) continue;
        const log = logs?.find((l) => l.habit_id === h.id);
        if (isLogComplete(h, log) || log?.status === 'skipped') continue;
        notify(`habit:${h.id}`, `Reminder: ${h.name}`, `Target today: ${h.target_value} ${h.target_unit}`);
      }
    }
    if (settings.task_reminders && tasks) {
      for (const t of tasks) {
        if (t.status === 'done' || t.due_date !== today || !t.due_time) continue;
        if (t.due_time.slice(0, 5) !== now) continue;
        notify(`task:${t.id}`, `Due now: ${t.title}`, t.description ?? 'Task due');
      }
    }
  }, [now, today, settings, habits, logs, tasks]);
}
