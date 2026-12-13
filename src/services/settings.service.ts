import { assertOnline, requireUserId, supabase, unwrap } from '@/lib/supabase';
import type { Category, Profile, UserSettings } from '@/types';

export const settingsService = {
  async profile(): Promise<Profile> {
    const id = await requireUserId();
    return unwrap(await supabase.from('profiles').select('*').eq('id', id).single()) as Profile;
  },
  async updateProfile(patch: Partial<Pick<Profile, 'display_name' | 'avatar_url'>>): Promise<Profile> {
    assertOnline();
    const id = await requireUserId();
    return unwrap(await supabase.from('profiles').update(patch).eq('id', id).select('*').single()) as Profile;
  },
  async settings(): Promise<UserSettings> {
    const id = await requireUserId();
    return unwrap(await supabase.from('user_settings').select('*').eq('user_id', id).single()) as UserSettings;
  },
  async updateSettings(patch: Partial<Omit<UserSettings, 'user_id' | 'updated_at'>>): Promise<UserSettings> {
    assertOnline();
    const id = await requireUserId();
    return unwrap(await supabase.from('user_settings').update(patch).eq('user_id', id).select('*').single()) as UserSettings;
  },
};

export const categoryService = {
  async list(): Promise<Category[]> {
    return unwrap(await supabase.from('categories').select('*').order('is_default', { ascending: false }).order('name')) as Category[];
  },
  async create(input: { name: string; color: string; icon?: string }): Promise<Category> {
    assertOnline();
    const user_id = await requireUserId();
    const name = input.name.trim();
    if (!name) throw new Error('Category name is required');
    return unwrap(
      await supabase.from('categories').insert({ user_id, name, color: input.color, icon: input.icon ?? 'tag' }).select('*').single(),
    ) as Category;
  },
  async remove(id: string): Promise<void> {
    assertOnline();
    unwrap(await supabase.from('categories').delete().eq('id', id));
  },
};

/** Upload an avatar image to the `avatars` storage bucket and return its public URL. */
export async function uploadAvatar(file: File): Promise<string> {
  assertOnline();
  const id = await requireUserId();
  if (!file.type.startsWith('image/')) throw new Error('Please choose an image file');
  if (file.size > 2 * 1024 * 1024) throw new Error('Image must be 2 MB or smaller');
  const ext = file.name.split('.').pop()?.toLowerCase() || 'png';
  const path = `${id}/avatar-${Date.now()}.${ext}`;
  const { error } = await supabase.storage.from('avatars').upload(path, file, { upsert: true, contentType: file.type });
  if (error) throw new Error(error.message);
  return supabase.storage.from('avatars').getPublicUrl(path).data.publicUrl;
}

/** Export every row the user owns as one JSON document. */
export async function exportAllData() {
  const tables = ['profiles', 'user_settings', 'categories', 'habits', 'habit_logs', 'tasks', 'goals', 'journal_entries', 'focus_sessions', 'ai_conversations', 'ai_messages'] as const;
  const out: Record<string, unknown> = { exported_at: new Date().toISOString(), app: 'Emerald Flow' };
  for (const t of tables) {
    const { data, error } = await supabase.from(t).select('*');
    if (error) throw new Error(`${t}: ${error.message}`);
    out[t] = data;
  }
  return out;
}
