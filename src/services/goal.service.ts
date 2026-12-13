import { assertOnline, requireUserId, supabase, unwrap } from '@/lib/supabase';
import type { Goal } from '@/types';
import { z } from 'zod';

const emptyToNull = <T extends z.ZodTypeAny>(s: T) =>
  z.preprocess((v) => (v === '' || v === undefined ? null : v), s.nullable());

export const goalInputSchema = z
  .object({
    title: z.string().trim().min(1, 'Title is required').max(120),
    description: emptyToNull(z.string().trim().max(1000)),
    category_id: emptyToNull(z.string().uuid()),
    period: z.enum(['daily', 'weekly', 'monthly', 'yearly']),
    target_value: z.coerce.number().positive('Target must be greater than 0'),
    current_value: z.coerce.number().min(0, 'Progress cannot be negative'),
    unit: z.string().trim().min(1).max(24),
    start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    deadline: emptyToNull(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)),
    status: z.enum(['active', 'completed', 'paused', 'abandoned']).default('active'),
  })
  .refine((v) => !v.deadline || v.deadline >= v.start_date, {
    path: ['deadline'],
    message: 'Deadline must be after the start date',
  });
export type GoalInput = z.input<typeof goalInputSchema>;

const COLS =
  'id,user_id,title,description,category_id,period,target_value,current_value,unit,start_date,deadline,status,created_at,updated_at';

const num = (g: Goal): Goal => ({ ...g, target_value: Number(g.target_value), current_value: Number(g.current_value) });

export const goalService = {
  async list(): Promise<Goal[]> {
    const rows = unwrap(await supabase.from('goals').select(COLS).order('status').order('deadline', { nullsFirst: false })) as Goal[];
    return rows.map(num);
  },
  async create(input: GoalInput): Promise<Goal> {
    assertOnline();
    const user_id = await requireUserId();
    const v = goalInputSchema.parse(input);
    return num(unwrap(await supabase.from('goals').insert({ ...v, user_id }).select(COLS).single()) as Goal);
  },
  async update(id: string, input: GoalInput): Promise<Goal> {
    assertOnline();
    const v = goalInputSchema.parse(input);
    return num(unwrap(await supabase.from('goals').update(v).eq('id', id).select(COLS).single()) as Goal);
  },
  async setProgress(goal: Goal, value: number): Promise<Goal> {
    assertOnline();
    const current_value = Math.max(0, value);
    const status = current_value >= goal.target_value && goal.status === 'active' ? 'completed' : goal.status;
    return num(
      unwrap(await supabase.from('goals').update({ current_value, status }).eq('id', goal.id).select(COLS).single()) as Goal,
    );
  },
  async remove(id: string): Promise<void> {
    assertOnline();
    unwrap(await supabase.from('goals').delete().eq('id', id));
  },
};
