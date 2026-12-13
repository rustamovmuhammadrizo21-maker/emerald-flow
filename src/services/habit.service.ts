import { assertOnline, requireUserId, supabase, unwrap } from '@/lib/supabase';
import type { Habit, HabitLog, LogStatus } from '@/types';
import { z } from 'zod';

export const habitInputSchema = z
  .object({
    name: z.string().trim().min(1, 'Name is required').max(80),
    description: z.string().trim().max(500).optional().nullable(),
    icon: z.string().min(1).default('sparkles'),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#07875B'),
    category_id: z.string().uuid().nullable().optional(),
    goal_id: z.string().uuid().nullable().optional(),
    frequency_type: z.enum(['daily', 'weekdays', 'weekends', 'specific_days', 'interval']),
    frequency_days: z.array(z.number().int().min(0).max(6)).default([]),
    interval_days: z.number().int().min(2).max(365).nullable().optional(),
    target_value: z.coerce.number().positive('Target must be greater than 0').max(100000),
    target_unit: z.string().trim().min(1).max(24),
    start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    reminder_time: z
      .string()
      .regex(/^\d{2}:\d{2}(:\d{2})?$/)
      .nullable()
      .optional()
      .or(z.literal('').transform(() => null)),
  })
  .superRefine((v, ctx) => {
    if (v.frequency_type === 'specific_days' && v.frequency_days.length === 0)
      ctx.addIssue({ code: 'custom', path: ['frequency_days'], message: 'Pick at least one day' });
    if (v.frequency_type === 'interval' && !v.interval_days)
      ctx.addIssue({ code: 'custom', path: ['interval_days'], message: 'Set how many days apart' });
  });

export type HabitInput = z.input<typeof habitInputSchema>;

const HABIT_COLS =
  'id,user_id,name,description,icon,color,category_id,goal_id,frequency_type,frequency_days,interval_days,target_value,target_unit,start_date,reminder_time,is_active,archived_at,sort_order,created_at,updated_at';

function normalize(input: HabitInput) {
  const v = habitInputSchema.parse(input);
  return {
    ...v,
    description: v.description || null,
    category_id: v.category_id || null,
    goal_id: v.goal_id || null,
    frequency_days: v.frequency_type === 'specific_days' ? v.frequency_days : [],
    interval_days: v.frequency_type === 'interval' ? v.interval_days ?? null : null,
    reminder_time: v.reminder_time || null,
  };
}

export const habitService = {
  async list(includeArchived = false): Promise<Habit[]> {
    let q = supabase.from('habits').select(HABIT_COLS).order('sort_order').order('created_at');
    if (!includeArchived) q = q.eq('is_active', true);
    return unwrap(await q) as Habit[];
  },

  async create(input: HabitInput): Promise<Habit> {
    assertOnline();
    const user_id = await requireUserId();
    return unwrap(await supabase.from('habits').insert({ ...normalize(input), user_id }).select(HABIT_COLS).single()) as Habit;
  },

  async update(id: string, input: HabitInput): Promise<Habit> {
    assertOnline();
    return unwrap(await supabase.from('habits').update(normalize(input)).eq('id', id).select(HABIT_COLS).single()) as Habit;
  },

  async setArchived(id: string, archived: boolean): Promise<void> {
    assertOnline();
    unwrap(
      await supabase
        .from('habits')
        .update({ is_active: !archived, archived_at: archived ? new Date().toISOString() : null })
        .eq('id', id),
    );
  },

  async remove(id: string): Promise<void> {
    assertOnline();
    unwrap(await supabase.from('habits').delete().eq('id', id));
  },

  async logs(from: string, to: string, habitId?: string): Promise<HabitLog[]> {
    let q = supabase
      .from('habit_logs')
      .select('id,user_id,habit_id,log_date,status,value,note,created_at,updated_at')
      .gte('log_date', from)
      .lte('log_date', to)
      .order('log_date');
    if (habitId) q = q.eq('habit_id', habitId);
    const rows = unwrap(await q) as HabitLog[];
    return rows.map((r) => ({ ...r, value: Number(r.value) }));
  },

  /** Upsert the single log row for (habit, date). Unique constraint guarantees no duplicates. */
  async setLog(habit: Pick<Habit, 'id' | 'target_value'>, date: string, status: LogStatus, value?: number): Promise<HabitLog> {
    assertOnline();
    const user_id = await requireUserId();
    const v = value ?? (status === 'completed' ? Number(habit.target_value) : 0);
    const finalStatus: LogStatus = status === 'pending' && v >= Number(habit.target_value) ? 'completed' : status;
    return unwrap(
      await supabase
        .from('habit_logs')
        .upsert({ user_id, habit_id: habit.id, log_date: date, status: finalStatus, value: v }, { onConflict: 'habit_id,log_date' })
        .select('id,user_id,habit_id,log_date,status,value,note,created_at,updated_at')
        .single(),
    ) as HabitLog;
  },

  async clearLog(habitId: string, date: string): Promise<void> {
    assertOnline();
    unwrap(await supabase.from('habit_logs').delete().eq('habit_id', habitId).eq('log_date', date));
  },
};
