import { assertOnline, requireUserId, supabase, unwrap } from '@/lib/supabase';
import type { FocusSession } from '@/types';

const COLS = 'id,user_id,kind,label,planned_seconds,actual_seconds,started_at,ended_at,session_date,completed,task_id,habit_id,created_at';

export interface NewFocusSession {
  kind: 'focus' | 'break';
  label: string | null;
  planned_seconds: number;
  actual_seconds: number;
  started_at: string;
  ended_at: string;
  session_date: string;
  completed: boolean;
  task_id?: string | null;
}

export const focusService = {
  async list(from: string, to: string): Promise<FocusSession[]> {
    return unwrap(
      await supabase.from('focus_sessions').select(COLS).gte('session_date', from).lte('session_date', to).order('started_at', { ascending: false }),
    ) as FocusSession[];
  },
  async create(s: NewFocusSession): Promise<FocusSession> {
    assertOnline();
    const user_id = await requireUserId();
    return unwrap(await supabase.from('focus_sessions').insert({ ...s, user_id }).select(COLS).single()) as FocusSession;
  },
  async remove(id: string): Promise<void> {
    assertOnline();
    unwrap(await supabase.from('focus_sessions').delete().eq('id', id));
  },
};
