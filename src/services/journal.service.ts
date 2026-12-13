import { assertOnline, requireUserId, supabase, unwrap } from '@/lib/supabase';
import type { JournalEntry } from '@/types';
import { z } from 'zod';

export const journalInputSchema = z.object({
  entry_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  title: z.string().trim().max(160).default(''),
  content: z.string().max(50000).default(''),
  tags: z.array(z.string().trim().min(1).max(30)).max(12).default([]),
  mood: z.number().int().min(1).max(5).nullable().default(null),
});
export type JournalInput = z.input<typeof journalInputSchema>;

const COLS = 'id,user_id,entry_date,title,content,tags,mood,created_at,updated_at';

export const journalService = {
  async list(search?: string): Promise<JournalEntry[]> {
    let q = supabase.from('journal_entries').select(COLS).order('entry_date', { ascending: false }).order('created_at', { ascending: false }).limit(500);
    const s = search?.trim();
    if (s) {
      const safe = s.replace(/[%,()]/g, ' ');
      q = q.or(`title.ilike.%${safe}%,content.ilike.%${safe}%`);
    }
    return unwrap(await q) as JournalEntry[];
  },
  async create(input: JournalInput): Promise<JournalEntry> {
    assertOnline();
    const user_id = await requireUserId();
    const v = journalInputSchema.parse(input);
    return unwrap(await supabase.from('journal_entries').insert({ ...v, user_id }).select(COLS).single()) as JournalEntry;
  },
  async update(id: string, input: JournalInput): Promise<JournalEntry> {
    assertOnline();
    const v = journalInputSchema.parse(input);
    return unwrap(await supabase.from('journal_entries').update(v).eq('id', id).select(COLS).single()) as JournalEntry;
  },
  async remove(id: string): Promise<void> {
    assertOnline();
    unwrap(await supabase.from('journal_entries').delete().eq('id', id));
  },
};
