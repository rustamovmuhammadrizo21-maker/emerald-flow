// deno-lint-ignore-file no-explicit-any
/**
 * Provider-agnostic AI layer. Two wire protocols cover almost every service:
 *  - "openai"    → OpenAI Chat Completions (OpenAI, Gemini's OpenAI endpoint, OpenRouter, Groq,
 *                  DeepSeek, Mistral, Together, Ollama / LM Studio, any compatible gateway)
 *  - "anthropic" → Anthropic Messages API
 * Adding a provider = adding a preset below. Nothing is hard-coded elsewhere.
 */
import { redact } from './crypto.ts';
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.120.0';
import { decryptSecret } from './crypto.ts';

export type Protocol = 'openai' | 'anthropic' | 'gemini';

export const PRESETS: Record<string, { label: string; protocol: Protocol; baseUrl: string; defaultModel: string }> = {
  openai: { label: 'OpenAI', protocol: 'openai', baseUrl: 'https://api.openai.com/v1', defaultModel: 'gpt-4o-mini' },
  anthropic: { label: 'Anthropic', protocol: 'anthropic', baseUrl: 'https://api.anthropic.com/v1', defaultModel: 'claude-haiku-5-5' },
  gemini: { label: 'Google Gemini', protocol: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta', defaultModel: 'gemini-flash-latest' },
  openrouter: { label: 'OpenRouter', protocol: 'openai', baseUrl: 'https://openrouter.ai/api/v1', defaultModel: 'openai/gpt-4o-mini' },
  groq: { label: 'Groq', protocol: 'openai', baseUrl: 'https://api.groq.com/openai/v1', defaultModel: 'llama-3.3-70b-versatile' },
  deepseek: { label: 'DeepSeek', protocol: 'openai', baseUrl: 'https://api.deepseek.com/v1', defaultModel: 'deepseek-chat' },
  mistral: { label: 'Mistral', protocol: 'openai', baseUrl: 'https://api.mistral.ai/v1', defaultModel: 'mistral-small-latest' },
  custom: { label: 'Custom (OpenAI-compatible)', protocol: 'openai', baseUrl: '', defaultModel: '' },
};

export interface ProviderConfig {
  provider: string;
  protocol: Protocol;
  baseUrl: string;
  model: string;
  apiKey: string;
  source: 'user' | 'server';
  /** Other models to try, in order, if this one is overloaded / unavailable. */
  fallbacks?: string[];
}

export function validateBaseUrl(url: string): string {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new Error('API endpoint must be a valid URL');
  }
  if (u.protocol !== 'https:') throw new Error('API endpoint must use https://');
  if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.0\.0\.0|\[?::1)/.test(u.hostname)) throw new Error('Private network endpoints are not allowed');
  return url.replace(/\/+$/, '');
}

/** Resolve the provider config for a user: their own encrypted key first, else the server default (Supabase secret). */
export async function resolveProvider(admin: SupabaseClient, userId: string): Promise<{ config: ProviderConfig | null; enabled: boolean; reason?: string }> {
  const { data: row } = await admin
    .from('ai_provider_settings')
    .select('provider, base_url, model, api_key_encrypted, enabled')
    .eq('user_id', userId)
    .maybeSingle();

  if (row && !row.enabled) return { config: null, enabled: false, reason: 'The AI assistant is disabled in Settings → AI configuration.' };

  if (row?.api_key_encrypted) {
    const preset = PRESETS[row.provider] ?? PRESETS.custom;
    const baseUrl = validateBaseUrl(row.base_url || preset.baseUrl);
    const model = row.model || preset.defaultModel;
    if (!model) return { config: null, enabled: true, reason: 'Choose a model in Settings → AI configuration.' };
    return {
      enabled: true,
      config: { provider: row.provider, protocol: preset.protocol, baseUrl, model, apiKey: await decryptSecret(row.api_key_encrypted), source: 'user' },
    };
  }

  const server = await serverProvider(admin);
  if (server) return { enabled: true, config: server };
  return { config: null, enabled: !!row?.enabled, reason: 'No AI provider is connected yet. The app owner needs to set GEMINI_API_KEY in Supabase → Edge Functions → Secrets (or add your own key in Settings → AI configuration).' };
}

/* ---------------------------------------------------------------------------
 * App-wide (server) provider — configured once in Supabase Secrets, used by everyone
 *   GEMINI_API_KEY | OPENAI_API_KEY | ANTHROPIC_API_KEY | AI_DEFAULT_API_KEY (+ AI_DEFAULT_PROVIDER)
 *   Optional: AI_DEFAULT_MODEL, AI_DEFAULT_BASE_URL
 * ------------------------------------------------------------------------ */
export const NON_CHAT_MODEL = /(tts|embed|embedding|image|imagen|veo|audio|speech|whisper|transcri|dall-e|moderation|realtime|live|aqa|lyria|vision-only|computer-use|banana|genie|robotics|antigravity|deep-research|decision|customtools)/i;

function serverKey(): { provider: string; apiKey: string } | null {
  const explicit = Deno.env.get('AI_DEFAULT_API_KEY');
  if (explicit) return { provider: Deno.env.get('AI_DEFAULT_PROVIDER') ?? 'gemini', apiKey: explicit };
  for (const [env, provider] of [['GEMINI_API_KEY', 'gemini'], ['OPENAI_API_KEY', 'openai'], ['ANTHROPIC_API_KEY', 'anthropic']] as const) {
    const k = Deno.env.get(env);
    if (k) return { provider, apiKey: k };
  }
  return null;
}

let pickedModels: { key: string; models: string[]; at: number } | null = null;

/** Rank the text-chat models the key can use (best first), preferring stable "flash" models for Gemini. */
async function autoPickModels(cfg: Omit<ProviderConfig, 'model'>): Promise<string[]> {
  const cacheKey = `${cfg.provider}|${cfg.baseUrl}`;
  if (pickedModels && pickedModels.key === cacheKey && Date.now() - pickedModels.at < 6 * 3600_000) return pickedModels.models;
  const preset = PRESETS[cfg.provider] ?? PRESETS.custom;
  let models: string[] = [preset.defaultModel];
  try {
    const ids = (await listModels(cfg)).filter((m) => !NON_CHAT_MODEL.test(m));
    const version = (m: string) => Number((m.match(/(\d+(?:\.\d+)?)/) ?? [])[1] ?? 0);
    const score = (m: string) => {
      let sc = version(m) * 10;
      if (cfg.provider === 'gemini') {
        if (/flash/.test(m)) sc += 50;
        if (/lite/.test(m)) sc -= 8;
        if (/pro/.test(m)) sc -= 20; // slower / pricier for chat
      }
      if (/(preview|exp|experimental|thinking)/.test(m)) sc -= 30;
      if (/\d{3,}$|-\d{2}-\d{2}/.test(m)) sc -= 2; // dated snapshot: prefer the alias
      return sc;
    };
    if (ids.length) {
      const ranked = [...ids].sort((a, b) => score(b) - score(a)).slice(0, 5);
      for (const alias of ['gemini-flash-latest', preset.defaultModel]) if (ids.includes(alias) && !ranked.includes(alias)) ranked.push(alias);
      models = ranked;
    }
  } catch (e) {
    console.error('[ai] model auto-pick failed:', redact((e as Error).message, cfg.apiKey));
  }
  pickedModels = { key: cacheKey, models, at: Date.now() };
  return models;
}

export async function serverProvider(admin?: SupabaseClient): Promise<ProviderConfig | null> {
  const k = serverKey();
  if (!k) return null;
  const preset = PRESETS[k.provider] ?? PRESETS.custom;
  const baseUrl = validateBaseUrl(Deno.env.get('AI_DEFAULT_BASE_URL') || preset.baseUrl);
  const base = { provider: k.provider, protocol: preset.protocol, baseUrl, apiKey: k.apiKey, source: 'server' as const };
  const pinned = Deno.env.get('AI_DEFAULT_MODEL');
  const ranked = await autoPickModels(base);
  // Models that were overloaded a moment ago (seen by any request) go to the back of the queue.
  const busy = admin ? await busyModels(admin) : new Set<string>();
  const ordered = [...ranked.filter((m) => !busy.has(m)), ...ranked.filter((m) => busy.has(m))];
  const model = pinned || ordered[0];
  return { ...base, model, fallbacks: ordered.filter((m) => m !== model).slice(0, 5) };
}

/** Shared (database) memory of models that recently returned 429/503 or went silent. */
const BUSY_COOLDOWN_MS = 10 * 60_000;
async function busyModels(admin: SupabaseClient): Promise<Set<string>> {
  const { data } = await admin.from('ai_model_health').select('model').gt('busy_until', new Date().toISOString());
  return new Set((data ?? []).map((r: { model: string }) => r.model));
}
export async function markModelBusy(admin: SupabaseClient, model: string, reason: string) {
  await admin
    .from('ai_model_health')
    .upsert({ model, reason, busy_until: new Date(Date.now() + BUSY_COOLDOWN_MS).toISOString(), updated_at: new Date().toISOString() })
    .then(() => undefined, () => undefined);
}

/* ---------------------------------------------------------------------------
 * Neutral message format
 * ------------------------------------------------------------------------ */
export interface ToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
  rawArgs: string;
  /** Provider-specific data that must be echoed back (e.g. Gemini's extra_content.google.thought_signature). */
  extra?: Record<string, unknown>;
}
export type ChatMsg =
  | { role: 'user'; content: string }
  | { role: 'assistant'; content: string; toolCalls?: ToolCall[] }
  | { role: 'tool'; toolCallId: string; name: string; content: string };

export interface ToolSpec {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export type StreamEvent = { type: 'text'; delta: string } | { type: 'tool_call'; call: ToolCall } | { type: 'done'; stopReason: string };

/* ---------------------------------------------------------------------------
 * SSE reader
 * ------------------------------------------------------------------------ */
async function* sseData(res: Response): AsyncGenerator<string> {
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let buf = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let idx;
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx).replace(/\r$/, '');
      buf = buf.slice(idx + 1);
      if (line.startsWith('data:')) yield line.slice(5).trim();
    }
  }
  if (buf.startsWith('data:')) yield buf.slice(5).trim();
}

function parseArgs(raw: string): Record<string, unknown> {
  if (!raw.trim()) return {};
  try {
    const v = JSON.parse(raw);
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    return { __invalid_json: raw.slice(0, 200) };
  }
}

async function failIfBad(res: Response, cfg: ProviderConfig) {
  if (res.ok) return;
  const text = await res.text().catch(() => '');
  let msg = text;
  try {
    let j = JSON.parse(text);
    if (Array.isArray(j)) j = j[0];
    msg = j?.error?.message ?? j?.error ?? j?.message ?? text;
    if (typeof msg !== 'string') msg = JSON.stringify(msg);
  } catch {
    /* keep text */
  }
  const hint = res.status === 401 || res.status === 403 ? ' — check your API key' : res.status === 404 ? ' — check the model name and endpoint' : res.status === 429 ? ' — rate limit or quota exceeded' : '';
  const err = new Error(`${PRESETS[cfg.provider]?.label ?? cfg.provider} returned ${res.status}${hint}: ${redact(String(msg), cfg.apiKey)}`);
  (err as any).status = res.status;
  throw err;
}

/* ---------------------------------------------------------------------------
 * OpenAI-compatible
 * ------------------------------------------------------------------------ */
function toOpenAI(system: string, msgs: ChatMsg[], provider: string) {
  const out: any[] = [{ role: 'system', content: system }];
  for (const m of msgs) {
    if (m.role === 'user') out.push({ role: 'user', content: m.content });
    else if (m.role === 'assistant')
      out.push({
        role: 'assistant',
        content: m.content || (m.toolCalls?.length ? null : ''),
        ...(m.toolCalls?.length
          ? {
              tool_calls: m.toolCalls.map((c, i) => ({
                id: c.id,
                type: 'function',
                function: { name: c.name, arguments: c.rawArgs || JSON.stringify(c.args) },
                // Gemini 3+ requires its thought signature to be echoed back on the first call of a turn.
                ...(c.extra
                  ? { extra_content: c.extra }
                  : provider === 'gemini' && i === 0
                    ? { extra_content: { google: { thought_signature: 'skip_thought_signature_validator' } } }
                    : {}),
              })),
            }
          : {}),
      });
    else out.push({ role: 'tool', tool_call_id: m.toolCallId, content: m.content });
  }
  return out;
}

async function* streamOpenAI(cfg: ProviderConfig, system: string, msgs: ChatMsg[], tools: ToolSpec[], signal?: AbortSignal): AsyncGenerator<StreamEvent> {
  const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${cfg.apiKey}`,
      ...(cfg.provider === 'openrouter' ? { 'HTTP-Referer': 'https://emerald-flow.app', 'X-Title': 'Emerald Flow' } : {}),
    },
    body: JSON.stringify({
      model: cfg.model,
      messages: toOpenAI(system, msgs, cfg.provider),
      tools: tools.map((t) => ({ type: 'function', function: t })),
      tool_choice: 'auto',
      stream: true,
      temperature: 0.4,
    }),
  });
  await failIfBad(res, cfg);
  const calls = new Map<number, { id: string; name: string; args: string; extra?: Record<string, unknown> }>();
  let deltaExtra: Record<string, unknown> | undefined;
  let stop = 'stop';
  for await (const data of sseData(res)) {
    if (data === '[DONE]') break;
    let j: any;
    try {
      j = JSON.parse(data);
    } catch {
      continue;
    }
    if (j.error) throw new Error(redact(j.error.message ?? JSON.stringify(j.error), cfg.apiKey));
    const choice = j.choices?.[0];
    if (!choice) continue;
    const delta = choice.delta ?? {};
    if (delta.extra_content && !deltaExtra) deltaExtra = delta.extra_content;
    if (typeof delta.content === 'string' && delta.content) yield { type: 'text', delta: delta.content };
    for (const tc of delta.tool_calls ?? []) {
      const i = tc.index ?? 0;
      const cur = calls.get(i) ?? { id: '', name: '', args: '' };
      if (tc.extra_content) cur.extra = tc.extra_content;
      if (tc.id) cur.id = tc.id;
      if (tc.function?.name) cur.name += tc.function.name;
      if (tc.function?.arguments) cur.args += tc.function.arguments;
      calls.set(i, cur);
    }
    if (choice.finish_reason) stop = choice.finish_reason;
  }
  const ordered = [...calls.entries()].sort((a, b) => a[0] - b[0]);
  if (deltaExtra && ordered.length && !ordered[0][1].extra) ordered[0][1].extra = deltaExtra;
  for (const [i, c] of ordered) {
    if (!c.name) continue;
    yield { type: 'tool_call', call: { id: c.id || `call_${i}_${crypto.randomUUID().slice(0, 8)}`, name: c.name, args: parseArgs(c.args), rawArgs: c.args, ...(c.extra ? { extra: c.extra } : {}) } };
  }
  yield { type: 'done', stopReason: stop };
}

/* ---------------------------------------------------------------------------
 * Anthropic Messages
 * ------------------------------------------------------------------------ */
function toAnthropic(msgs: ChatMsg[]) {
  const out: any[] = [];
  for (const m of msgs) {
    if (m.role === 'user') out.push({ role: 'user', content: m.content });
    else if (m.role === 'assistant') {
      const blocks: any[] = [];
      if (m.content) blocks.push({ type: 'text', text: m.content });
      for (const c of m.toolCalls ?? []) blocks.push({ type: 'tool_use', id: c.id, name: c.name, input: c.args });
      out.push({ role: 'assistant', content: blocks.length ? blocks : [{ type: 'text', text: '…' }] });
    } else {
      const block = { type: 'tool_result', tool_use_id: m.toolCallId, content: m.content };
      const last = out[out.length - 1];
      if (last?.role === 'user' && Array.isArray(last.content) && last.content.every((b: any) => b.type === 'tool_result')) last.content.push(block);
      else out.push({ role: 'user', content: [block] });
    }
  }
  return out;
}

async function* streamAnthropic(cfg: ProviderConfig, system: string, msgs: ChatMsg[], tools: ToolSpec[], signal?: AbortSignal): AsyncGenerator<StreamEvent> {
  const res = await fetch(`${cfg.baseUrl}/messages`, {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json', 'x-api-key': cfg.apiKey, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({
      model: cfg.model,
      max_tokens: 2048,
      system,
      messages: toAnthropic(msgs),
      tools: tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters })),
      stream: true,
      temperature: 0.4,
    }),
  });
  await failIfBad(res, cfg);
  const blocks = new Map<number, { id: string; name: string; json: string }>();
  let stop = 'end_turn';
  for await (const data of sseData(res)) {
    let j: any;
    try {
      j = JSON.parse(data);
    } catch {
      continue;
    }
    switch (j.type) {
      case 'content_block_start':
        if (j.content_block?.type === 'tool_use') blocks.set(j.index, { id: j.content_block.id, name: j.content_block.name, json: '' });
        break;
      case 'content_block_delta':
        if (j.delta?.type === 'text_delta') yield { type: 'text', delta: j.delta.text };
        else if (j.delta?.type === 'input_json_delta') {
          const b = blocks.get(j.index);
          if (b) b.json += j.delta.partial_json;
        }
        break;
      case 'message_delta':
        if (j.delta?.stop_reason) stop = j.delta.stop_reason;
        break;
      case 'error':
        throw new Error(redact(j.error?.message ?? 'Anthropic stream error', cfg.apiKey));
    }
  }
  for (const [, b] of [...blocks.entries()].sort((a, c) => a[0] - c[0])) {
    yield { type: 'tool_call', call: { id: b.id, name: b.name, args: parseArgs(b.json), rawArgs: b.json } };
  }
  yield { type: 'done', stopReason: stop };
}

/* ---------------------------------------------------------------------------
 * Google Gemini — native API (generateContent). Used instead of Gemini's
 * OpenAI-compatible endpoint, which rejects multi-step tool calls on newer models.
 * Thought signatures are captured from functionCall parts and echoed back verbatim.
 * ------------------------------------------------------------------------ */
const GEMINI_SKIP_SIGNATURE = 'skip_thought_signature_validator';

function geminiBase(url: string) {
  return url.replace(/\/openai\/?$/, '');
}

function toGemini(msgs: ChatMsg[]) {
  const contents: any[] = [];
  for (const m of msgs) {
    if (m.role === 'user') contents.push({ role: 'user', parts: [{ text: m.content }] });
    else if (m.role === 'assistant') {
      const parts: any[] = [];
      if (m.content) parts.push({ text: m.content });
      (m.toolCalls ?? []).forEach((c, i) => {
        const sig = (c.extra as any)?.thoughtSignature as string | undefined;
        parts.push({ functionCall: { name: c.name, args: c.args }, ...(sig ? { thoughtSignature: sig } : i === 0 ? { thoughtSignature: GEMINI_SKIP_SIGNATURE } : {}) });
      });
      contents.push({ role: 'model', parts: parts.length ? parts : [{ text: '…' }] });
    } else {
      let response: any;
      try {
        const v = JSON.parse(m.content);
        response = v && typeof v === 'object' && !Array.isArray(v) ? v : { result: v };
      } catch {
        response = { result: m.content };
      }
      const part = { functionResponse: { name: m.name, response } };
      const last = contents[contents.length - 1];
      if (last?.role === 'user' && last.parts.every((p: any) => p.functionResponse)) last.parts.push(part);
      else contents.push({ role: 'user', parts: [part] });
    }
  }
  return contents;
}

function geminiHeaders(cfg: Pick<ProviderConfig, 'apiKey'>) {
  return { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.apiKey };
}

/**
 * Gemini 2.5+/3.x models "think" before answering, which can add 10s+ per
 * tool round. For a chat assistant a light amount of thinking is plenty.
 * Returns null for models where we don't know the right knob.
 */
export function geminiThinking(model: string): Record<string, unknown> | null {
  const m = model.toLowerCase();
  if (/gemini-([3-9]|\d{2,})(\.\d+)?-/.test(m)) return { thinkingLevel: 'low' };
  if (/gemini-2\.5-flash/.test(m)) return { thinkingBudget: 0 };
  if (/gemini-2\.5-pro/.test(m)) return { thinkingBudget: 128 };
  return null;
}

async function* streamGemini(cfg: ProviderConfig, system: string, msgs: ChatMsg[], tools: ToolSpec[], signal?: AbortSignal): AsyncGenerator<StreamEvent> {
  const request = (thinking: Record<string, unknown> | null) =>
    fetch(`${geminiBase(cfg.baseUrl)}/models/${encodeURIComponent(cfg.model)}:streamGenerateContent?alt=sse`, {
      method: 'POST',
      signal,
      headers: geminiHeaders(cfg),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: toGemini(msgs),
        tools: [{ functionDeclarations: tools.map((t) => ({ name: t.name, description: t.description, parametersJsonSchema: t.parameters })) }],
        toolConfig: { functionCallingConfig: { mode: 'AUTO' } },
        generationConfig: { temperature: 0.4, ...(thinking ? { thinkingConfig: thinking } : {}) },
      }),
    });
  const thinking = geminiThinking(cfg.model);
  let res = await request(thinking);
  if (!res.ok && res.status === 400 && thinking) {
    // Model doesn't accept this thinking setting — retry once without it.
    const text = await res.text().catch(() => '');
    res = /think/i.test(text) ? await request(null) : new Response(text, { status: res.status });
  }
  await failIfBad(res, cfg);
  const calls: ToolCall[] = [];
  let stop = 'STOP';
  for await (const data of sseData(res)) {
    let j: any;
    try {
      j = JSON.parse(data);
    } catch {
      continue;
    }
    if (j.error) {
      const err = new Error(redact(j.error.message ?? JSON.stringify(j.error), cfg.apiKey));
      (err as any).status = j.error.code;
      throw err;
    }
    const cand = j.candidates?.[0];
    if (!cand) continue;
    for (const part of cand.content?.parts ?? []) {
      if (part.thought) continue; // never surface internal reasoning
      if (typeof part.text === 'string' && part.text) yield { type: 'text', delta: part.text };
      if (part.functionCall?.name) {
        const args = part.functionCall.args && typeof part.functionCall.args === 'object' ? part.functionCall.args : {};
        calls.push({
          id: part.functionCall.id ?? `call_${calls.length}_${crypto.randomUUID().slice(0, 8)}`,
          name: part.functionCall.name,
          args,
          rawArgs: JSON.stringify(args),
          ...(part.thoughtSignature ? { extra: { thoughtSignature: part.thoughtSignature } } : {}),
        });
      }
    }
    if (cand.finishReason) stop = cand.finishReason;
  }
  for (const call of calls) yield { type: 'tool_call', call };
  yield { type: 'done', stopReason: stop };
}

/** Overloaded, rate-limited, temporarily failing or unknown model → worth trying another model. */
export function isRetryable(e: unknown): boolean {
  const st = (e as any)?.status;
  return [404, 408, 429, 500, 502, 503, 504].includes(st);
}

export function streamChat(cfg: ProviderConfig, system: string, msgs: ChatMsg[], tools: ToolSpec[], signal?: AbortSignal) {
  if (cfg.protocol === 'anthropic') return streamAnthropic(cfg, system, msgs, tools, signal);
  if (cfg.protocol === 'gemini') return streamGemini(cfg, system, msgs, tools, signal);
  return streamOpenAI(cfg, system, msgs, tools, signal);
}

/* ---------------------------------------------------------------------------
 * Connection test + model listing
 * ------------------------------------------------------------------------ */
export async function testConnection(cfg: ProviderConfig): Promise<string> {
  const candidates = [cfg.model, ...(cfg.fallbacks ?? [])];
  let lastErr: unknown;
  for (const model of candidates) {
    try {
      return await testOne({ ...cfg, model });
    } catch (e) {
      lastErr = e;
      if (!isRetryable(e)) throw e;
    }
  }
  throw lastErr;
}

async function testOne(cfg: ProviderConfig): Promise<string> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 20_000);
  try {
    if (cfg.protocol === 'gemini') {
      const res = await fetch(`${geminiBase(cfg.baseUrl)}/models/${encodeURIComponent(cfg.model)}:generateContent`, {
        method: 'POST',
        signal: ctrl.signal,
        headers: geminiHeaders(cfg),
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'Reply with: OK' }] }], generationConfig: { maxOutputTokens: 16 } }),
      });
      await failIfBad(res, cfg);
    } else if (cfg.protocol === 'anthropic') {
      const res = await fetch(`${cfg.baseUrl}/messages`, {
        method: 'POST',
        signal: ctrl.signal,
        headers: { 'Content-Type': 'application/json', 'x-api-key': cfg.apiKey, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model: cfg.model, max_tokens: 8, messages: [{ role: 'user', content: 'Reply with: OK' }] }),
      });
      await failIfBad(res, cfg);
    } else {
      const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
        method: 'POST',
        signal: ctrl.signal,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` },
        body: JSON.stringify({ model: cfg.model, max_tokens: 8, messages: [{ role: 'user', content: 'Reply with: OK' }] }),
      });
      await failIfBad(res, cfg);
    }
    return `Connected to ${PRESETS[cfg.provider]?.label ?? cfg.provider} · ${cfg.model}`;
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw new Error('The provider did not respond within 20 seconds');
    throw e;
  } finally {
    clearTimeout(t);
  }
}

export async function listModels(cfg: Omit<ProviderConfig, 'model'>): Promise<string[]> {
  if (cfg.protocol === 'gemini') {
    const res = await fetch(`${geminiBase(cfg.baseUrl)}/models?pageSize=1000`, { headers: geminiHeaders(cfg) });
    await failIfBad(res, cfg as ProviderConfig);
    const j: any = await res.json();
    const ids: string[] = (j.models ?? [])
      .filter((m: any) => !m.supportedGenerationMethods || m.supportedGenerationMethods.includes('generateContent'))
      .map((m: any) => String(m.name ?? '').replace(/^models\//, ''))
      .filter(Boolean);
    return [...new Set(ids)].sort().slice(0, 300);
  }
  const headers: Record<string, string> =
    cfg.protocol === 'anthropic' ? { 'x-api-key': cfg.apiKey, 'anthropic-version': '2023-06-01' } : { Authorization: `Bearer ${cfg.apiKey}` };
  const res = await fetch(`${cfg.baseUrl}/models${cfg.protocol === 'anthropic' ? '?limit=100' : ''}`, { headers });
  await failIfBad(res, cfg as ProviderConfig);
  const j: any = await res.json();
  const ids: string[] = (j.data ?? j.models ?? []).map((m: any) => String(m.id ?? m.name ?? '').replace(/^models\//, '')).filter(Boolean);
  return [...new Set(ids)].sort().slice(0, 300);
}
