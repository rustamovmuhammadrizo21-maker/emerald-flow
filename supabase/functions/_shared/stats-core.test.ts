import { describe, expect, it } from 'vitest';
import {
  addDays,
  computeHabitStats,
  isScheduled,
  startOfWeek,
  summarizePeriod,
  todayInTz,
  type HabitLogLike,
  type HabitWithId,
} from './stats-core';

const base: HabitWithId = {
  id: 'h1',
  name: 'Reading',
  frequency_type: 'daily',
  frequency_days: [],
  interval_days: null,
  start_date: '2026-12-01',
  target_value: 1,
};
const log = (d: string, status: HabitLogLike['status'] = 'completed', value = 1): HabitLogLike => ({
  habit_id: 'h1',
  log_date: d,
  status,
  value,
});

describe('scheduling', () => {
  it('handles weekdays / weekends / specific days / interval', () => {
    // 2026-12-14 is a Monday, 2026-12-13 a Sunday
    expect(isScheduled({ ...base, frequency_type: 'weekdays' }, '2026-12-14')).toBe(true);
    expect(isScheduled({ ...base, frequency_type: 'weekdays' }, '2026-12-13')).toBe(false);
    expect(isScheduled({ ...base, frequency_type: 'weekends' }, '2026-12-13')).toBe(true);
    expect(isScheduled({ ...base, frequency_type: 'specific_days', frequency_days: [1, 3] }, '2026-12-16')).toBe(true);
    expect(isScheduled({ ...base, frequency_type: 'interval', interval_days: 3 }, '2026-12-04')).toBe(true);
    expect(isScheduled({ ...base, frequency_type: 'interval', interval_days: 3 }, '2026-12-05')).toBe(false);
    expect(isScheduled(base, '2026-11-30')).toBe(false);
  });

  it('computes week start', () => {
    expect(startOfWeek('2026-12-13', 1)).toBe('2026-12-07');
    expect(startOfWeek('2026-12-13', 0)).toBe('2026-12-13');
  });

  it('gives the calendar date in a timezone', () => {
    const instant = new Date('2026-12-13T20:30:00Z');
    expect(todayInTz('Asia/Tashkent', instant)).toBe('2026-12-14');
    expect(todayInTz('America/New_York', instant)).toBe('2026-12-13');
  });
});

describe('streaks', () => {
  it('does not break today while the day is in progress', () => {
    const logs = [log('2026-12-10'), log('2026-12-11'), log('2026-12-12')];
    const s = computeHabitStats(base, logs, '2026-12-13');
    expect(s.currentStreak).toBe(3);
    expect(s.longestStreak).toBe(3);
  });

  it('extends the streak once today is done', () => {
    const logs = [log('2026-12-11'), log('2026-12-12'), log('2026-12-13')];
    expect(computeHabitStats(base, logs, '2026-12-13').currentStreak).toBe(3);
  });

  it('breaks on a missed past scheduled day', () => {
    const logs = [log('2026-12-09'), log('2026-12-10'), log('2026-12-12')];
    const s = computeHabitStats(base, logs, '2026-12-13');
    expect(s.currentStreak).toBe(1);
    expect(s.longestStreak).toBe(2);
  });

  it('ignores unscheduled days', () => {
    const weekdays = { ...base, frequency_type: 'weekdays' as const };
    // Thu 10, Fri 11 done; Sat 12 / Sun 13 unscheduled
    const s = computeHabitStats(weekdays, [log('2026-12-10'), log('2026-12-11')], '2026-12-13');
    expect(s.currentStreak).toBe(2);
  });

  it('treats skipped days as neutral', () => {
    const logs = [log('2026-12-10'), log('2026-12-11', 'skipped', 0), log('2026-12-12')];
    expect(computeHabitStats(base, logs, '2026-12-13').currentStreak).toBe(2);
  });

  it('counts measurable habits complete only at target', () => {
    const reading = { ...base, target_value: 20 };
    const logs = [log('2026-12-11', 'pending', 20), log('2026-12-12', 'pending', 10)];
    const s = computeHabitStats(reading, logs, '2026-12-13');
    expect(s.currentStreak).toBe(0);
    expect(s.totalCompleted).toBe(1);
  });

  it('computes completion rate over finished scheduled days', () => {
    const habit = { ...base, start_date: '2026-12-10' };
    const s = computeHabitStats(habit, [log('2026-12-10'), log('2026-12-12')], '2026-12-13');
    // 10 done, 11 missed, 12 done, 13 pending (not counted)
    expect(s.scheduledDays).toBe(3);
    expect(s.completionRate).toBeCloseTo(2 / 3);
  });
});

describe('period summary', () => {
  it('summarizes real logs only and does not penalize today', () => {
    const from = '2026-12-07';
    const s = summarizePeriod([base], [log('2026-12-07'), log('2026-12-08'), log('2026-12-13')], from, addDays(from, 6), '2026-12-13');
    expect(s.completed).toBe(3);
    expect(s.scheduled).toBe(7);
    expect(s.bestDay?.date).toBe('2026-12-07');
  });
});
