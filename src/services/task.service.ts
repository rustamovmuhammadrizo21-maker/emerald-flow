import { assertOnline, requireUserId, supabase, unwrap } from '@/lib/supabase';
import type { Task } from '@/types';
import { z } from 'zod';

const emptyToNull = <T extends z.ZodTypeAny>(s: T) =>
  z.preprocess((v) => (v === '' || v === undefined ? null : v), s.nullable());

export const taskInputSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(200),
  description: emptyToNull(z.string().trim().max(2000)),
  priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
  category_id: emptyToNull(z.string().uuid()),
  goal_id: emptyToNull(z.string().uuid()),
  due_date: emptyToNull(z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid date')),
  due_time: emptyToNull(z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/, 'Invalid time')),
  is_event: z.boolean().default(false),
});
export type TaskInput = z.input<typeof taskInputSchema>;

const COLS =
  'id,user_id,title,description,priority,category_id,goal_id,due_date,due_time,is_event,status,completed_at,created_at,updated_at';

export const taskService = {
  async list(): Promise<Task[]> {
    return unwrap(
      await supabase
        .from('tasks')
        .select(COLS)
        .order('status', { ascending: false })
        .order('due_date', { ascending: true, nullsFirst: false })
        .order('created_at', { ascending: false })
        .limit(1000),
    ) as Task[];
  },

  async create(input: TaskInput): Promise<Task> {
    assertOnline();
    const user_id = await requireUserId();
    const v = taskInputSchema.parse(input);
    return unwrap(await supabase.from('tasks').insert({ ...v, user_id }).select(COLS).single()) as Task;
  },

  async update(id: string, input: TaskInput): Promise<Task> {
    assertOnline();
    const v = taskInputSchema.parse(input);
    return unwrap(await supabase.from('tasks').update(v).eq('id', id).select(COLS).single()) as Task;
  },

  async setDone(id: string, done: boolean): Promise<Task> {
    assertOnline();
    return unwrap(
      await supabase.from('tasks').update({ status: done ? 'done' : 'todo' }).eq('id', id).select(COLS).single(),
    ) as Task;
  },

  async remove(id: string): Promise<void> {
    assertOnline();
    unwrap(await supabase.from('tasks').delete().eq('id', id));
  },
};
