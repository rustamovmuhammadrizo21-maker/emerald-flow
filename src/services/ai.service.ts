import { assertOnline, SUPABASE_ANON_KEY, SUPABASE_URL, supabase, unwrap } from '@/lib/supabase';
import type { AIConversation, AIMessage, AIProposalItem, AIProviderSettings } from '@/types';

export type ChatEvent =
  | { type: 'meta'; conversation_id: string }
  | { type: 'text'; delta: string }
  | { type: 'tool'; name: string; phase: 'start' | 'done' | 'error' }
  | { type: 'proposal'; batch_id: string; items: AIProposalItem[] }
  | { type: 'done'; message_id?: string; conversation_id?: string }
  | { type: 'error'; message: string };

async function authHeaders() {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('You are signed out. Please log in again.');
  return { Authorization: `Bearer ${token}`, apikey: SUPABASE_ANON_KEY, 'Content-Type': 'application/json' };
}

async function callFunction<T>(name: string, body: unknown): Promise<T> {
  assertOnline();
  const res = await fetch(`${SUPABASE_URL}/functions/v1/${name}`, { method: 'POST', headers: await authHeaders(), body: JSON.stringify(body) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error ?? `Request failed (${res.status})`);
  return j as T;
}

export interface AIStatus {
  settings: AIProviderSettings;
  server_key_available: boolean;
  server: { provider: string; label: string; model: string } | null;
  presets: Record<string, { label: string; protocol: string; baseUrl: string; defaultModel: string }>;
}

export const aiService = {
  async conversations(): Promise<AIConversation[]> {
    return unwrap(await supabase.from('ai_conversations').select('*').order('updated_at', { ascending: false }).limit(100)) as AIConversation[];
  },
  async messages(conversationId: string): Promise<AIMessage[]> {
    return unwrap(await supabase.from('ai_messages').select('*').eq('conversation_id', conversationId).order('created_at')) as AIMessage[];
  },
  async executions(conversationId: string): Promise<AIProposalItem[]> {
    return unwrap(
      await supabase.from('ai_tool_executions').select('id,tool_name,arguments,preview,status,result,error').eq('conversation_id', conversationId).order('created_at'),
    ) as AIProposalItem[];
  },
  async deleteConversation(id: string) {
    assertOnline();
    unwrap(await supabase.from('ai_conversations').delete().eq('id', id));
  },
  async clearConversation(id: string) {
    assertOnline();
    unwrap(await supabase.from('ai_messages').delete().eq('conversation_id', id));
  },
  async renameConversation(id: string, title: string) {
    assertOnline();
    unwrap(await supabase.from('ai_conversations').update({ title: title.slice(0, 80) }).eq('id', id));
  },

  /** Stream a chat turn from the ai-chat Edge Function (SSE). */
  async stream(opts: { conversationId: string | null; message: string; contextPage: string; signal?: AbortSignal; onEvent: (e: ChatEvent) => void }) {
    assertOnline();
    const res = await fetch(`${SUPABASE_URL}/functions/v1/ai-chat`, {
      method: 'POST',
      headers: await authHeaders(),
      signal: opts.signal,
      body: JSON.stringify({ conversation_id: opts.conversationId, message: opts.message, context_page: opts.contextPage }),
    });
    if (!res.ok || !res.body) {
      const j = await res.json().catch(() => ({}));
      throw new Error(j.error ?? `Assistant unavailable (${res.status})`);
    }
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const chunk = buf.slice(0, i);
        buf = buf.slice(i + 2);
        for (const line of chunk.split('\n')) {
          if (!line.startsWith('data:')) continue;
          try {
            opts.onEvent(JSON.parse(line.slice(5).trim()) as ChatEvent);
          } catch {
            /* ignore malformed */
          }
        }
      }
    }
  },

  decide(ids: string[], decision: 'confirm' | 'reject') {
    return callFunction<{ results: { id: string; status: string; error?: string; result?: { summary: string } }[] }>('ai-actions', { ids, decision });
  },

  status() {
    return callFunction<AIStatus>('ai-config', { action: 'status' });
  },
  saveConfig(input: { provider: string; base_url?: string | null; model?: string | null; api_key?: string; clear_key?: boolean; enabled?: boolean }) {
    return callFunction<{ settings: AIProviderSettings }>('ai-config', { action: 'save', ...input });
  },
  testConnection() {
    return callFunction<{ ok: boolean; message: string; settings: AIProviderSettings }>('ai-config', { action: 'test' });
  },
  listModels(input: { provider: string; base_url?: string | null; api_key?: string }) {
    return callFunction<{ models: string[] }>('ai-config', { action: 'models', ...input });
  },
  deleteAccount() {
    return callFunction<{ ok: boolean }>('account', { action: 'delete', confirm: 'DELETE' });
  },
};
