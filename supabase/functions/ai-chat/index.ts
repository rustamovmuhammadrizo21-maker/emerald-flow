// deno-lint-ignore-file no-explicit-any
/**
 * POST /functions/v1/ai-chat   (Server-Sent Events)
 * body: { conversation_id?: string, message: string, context_page?: string }
 *
 * Streams: {type:'meta', conversation_id} · {type:'text', delta} · {type:'tool', name, phase}
 *          {type:'proposal', batch_id, items[]} · {type:'done', message_id} · {type:'error', message}
 *
 * Read tools run immediately. Write tools are only *proposed*: they are
 * validated, stored as `ai_tool_executions` rows with status 'proposed', and
 * executed later by ai-actions after the user confirms in the UI.
 */
import { authenticate, corsHeaders, errorResponse, HttpError, json } from '../_shared/http.ts';
import { isRetryable, markModelBusy, resolveProvider, streamChat, type ChatMsg, type ToolCall } from '../_shared/providers.ts';
import { buildPreview, DESTRUCTIVE_TOOLS, pageContext, READ_TOOLS, runReadTool, TOOL_SPECS, validateArgs, type ToolCtx } from '../_shared/tools.ts';
import { todayInTz, timeInTz } from '../_shared/stats-core.ts';
import { redact } from '../_shared/crypto.ts';

const MAX_ROUNDS = 6;
const FIRST_EVENT_MS = 12_000; // max wait for the model's first output in a round
const ROUND_MAX_MS = 90_000; // hard cap for one streamed round
const LANGS: Record<string, string> = { en: 'English', uz: 'Uzbek', ru: 'Russian', tr: 'Turkish', es: 'Spanish', de: 'German', fr: 'French' };

function systemPrompt(o: { today: string; time: string; tz: string; weekStart: number; page: string; context: string; name: string; language: string }) {
  return `You are the Emerald Flow assistant — a calm, concise productivity coach built into the user's personal habit/task/goal app.

Now: ${o.today} ${o.time} (${o.tz}). Week starts on ${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][o.weekStart]}.
User: ${o.name || 'the user'}. Reply in ${LANGS[o.language] ?? 'the language the user writes in'} unless the user writes in another language.
The user is currently on the "${o.page}" page.

RULES
- Use tools to get real data. Never invent numbers, habits, tasks or statistics. If data is missing, say so.
- Any change (create/update/complete/archive/delete) is only a PROPOSAL. After calling a write tool, tell the user to review the preview card and press Confirm. NEVER say something was created/updated/deleted — it has not happened until the user confirms and the app reports the result.
- Call one write tool per record (e.g. three habits → three create_habit calls).
- Before creating tasks or habits, check existing ones (get_tasks / get_habits) and avoid duplicates.
- Use IDs exactly as returned by tools. Never guess IDs.
- Dates are YYYY-MM-DD in the user's timezone. "Tomorrow" = the day after ${o.today}.
- Be brief and practical: short paragraphs, bullet lists, small tables when useful. Use Markdown.
- For plans: be realistic about time, respect priorities and existing commitments.

${o.context ? `CURRENT PAGE CONTEXT (may be partial):\n${o.context}` : ''}`;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  let auth;
  let body: any;
  try {
    auth = await authenticate(req);
    body = await req.json().catch(() => ({}));
    if (typeof body.message !== 'string' || !body.message.trim()) throw new HttpError(400, 'message is required');
    if (body.message.length > 8000) throw new HttpError(400, 'Message is too long (max 8000 characters)');
  } catch (e) {
    return errorResponse(e);
  }
  const { userId, userClient: db, admin } = auth;
  const page = typeof body.context_page === 'string' ? body.context_page.slice(0, 30) : 'dashboard';

  const stream = new ReadableStream({
    start(controller) {
      const work = (async () => {
      const startedAt = Date.now();
      const enc = new TextEncoder();
      // If the browser disconnects (tab closed, page navigated) we keep going so
      // the answer is still saved and shows up when the user comes back.
      let clientGone = false;
      const send = (e: unknown) => {
        if (clientGone) return;
        try {
          controller.enqueue(enc.encode(`data: ${JSON.stringify(e)}\n\n`));
        } catch {
          clientGone = true;
        }
      };
      let conversationId: string | null = body.conversation_id ?? null;
      let assistantText = '';
      let apiKey: string | null = null;
      const toolsUsed: string[] = [];
      const batchId = crypto.randomUUID();
      const proposalIds: string[] = [];

      try {
        // Settings & provider
        const [{ data: settings }, { data: profile }, provider] = await Promise.all([
          db.from('user_settings').select('timezone,week_start,language').eq('user_id', userId).maybeSingle(),
          db.from('profiles').select('display_name').eq('id', userId).maybeSingle(),
          resolveProvider(admin, userId),
        ]);
        const tz = settings?.timezone ?? 'UTC';
        const ctx: ToolCtx = { db, userId, tz, weekStart: settings?.week_start ?? 1 };

        // Conversation
        if (conversationId) {
          const { data } = await db.from('ai_conversations').select('id').eq('id', conversationId).maybeSingle();
          if (!data) throw new HttpError(404, 'Conversation not found');
        } else {
          const title = body.message.trim().replace(/\s+/g, ' ').slice(0, 60);
          const { data, error } = await db.from('ai_conversations').insert({ user_id: userId, title, context_page: page }).select('id').single();
          if (error) throw new Error(error.message);
          conversationId = data.id;
        }
        send({ type: 'meta', conversation_id: conversationId });

        // History (before inserting the new message)
        const { data: history } = await db
          .from('ai_messages')
          .select('role,content,metadata')
          .eq('conversation_id', conversationId)
          .order('created_at', { ascending: false })
          .limit(24);

        const { error: insErr } = await db.from('ai_messages').insert({ conversation_id: conversationId, user_id: userId, role: 'user', content: body.message, metadata: { context_page: page } });
        if (insErr) throw new Error(insErr.message);

        if (!provider.config) {
          const msg = provider.reason ?? 'The AI assistant is not configured.';
          assistantText = `⚙️ ${msg}`;
          send({ type: 'text', delta: assistantText });
          const { data: m } = await db.from('ai_messages').insert({ conversation_id: conversationId, user_id: userId, role: 'assistant', content: assistantText, metadata: { error: true } }).select('id').single();
          send({ type: 'done', message_id: m?.id, conversation_id: conversationId });
          controller.close();
          return;
        }
        const cfg = provider.config;
        apiKey = cfg.apiKey;
        console.log(`[ai-chat] setup ${Date.now() - startedAt}ms, model ${cfg.model} (${cfg.source}), fallbacks ${cfg.fallbacks?.join(',') || '-'}`);

        const msgs: ChatMsg[] = (history ?? [])
          .reverse()
          .filter((m: any) => (m.role === 'user' || m.role === 'assistant') && m.content && !m.metadata?.error)
          .map((m: any) => ({ role: m.role, content: m.content }));
        msgs.push({ role: 'user', content: body.message });

        const system = systemPrompt({
          today: todayInTz(tz),
          time: timeInTz(tz),
          tz,
          weekStart: ctx.weekStart,
          page,
          context: await pageContext(page, ctx),
          name: profile?.display_name ?? '',
          language: settings?.language ?? 'en',
        });

        for (let round = 0; round < MAX_ROUNDS; round++) {
          const calls: ToolCall[] = [];
          let roundText = '';
          // Stream one model turn. If the model is overloaded or silent for too long before it
          // produced anything, fall back to the next model instead of hanging.
          for (;;) {
            const ac = new AbortController();
            let timer = setTimeout(() => ac.abort(), FIRST_EVENT_MS);
            const t0 = Date.now();
            let first = 0;
            try {
              for await (const ev of streamChat(cfg, system, msgs, TOOL_SPECS, ac.signal)) {
                if (!first) {
                  first = Date.now() - t0;
                  clearTimeout(timer);
                  timer = setTimeout(() => ac.abort(), ROUND_MAX_MS);
                }
                if (ev.type === 'text') {
                  roundText += ev.delta;
                  assistantText += ev.delta;
                  send({ type: 'text', delta: ev.delta });
                } else if (ev.type === 'tool_call') calls.push(ev.call);
              }
              clearTimeout(timer);
              console.log(`[ai-chat] round ${round} ${cfg.model}: first event ${first}ms, total ${Date.now() - t0}ms, tool calls ${calls.length}`);
              break;
            } catch (e) {
              clearTimeout(timer);
              const timedOut = ac.signal.aborted;
              if (!roundText && !calls.length && (timedOut || isRetryable(e)) && cfg.fallbacks?.length) {
                void markModelBusy(admin, cfg.model, timedOut ? 'silent' : String((e as any).status));
                console.warn(`[ai-chat] ${cfg.model} ${timedOut ? `silent for ${Date.now() - t0}ms` : `unavailable (${(e as any).status})`}, trying ${cfg.fallbacks[0]}`);
                cfg.model = cfg.fallbacks.shift()!;
                continue;
              }
              if (timedOut) throw new Error('The AI provider is taking too long to respond right now. Please try again in a moment.');
              throw e;
            }
          }
          if (!calls.length) break;

          msgs.push({ role: 'assistant', content: roundText, toolCalls: calls });
          if (roundText && !assistantText.endsWith('\n')) {
            assistantText += '\n\n';
            send({ type: 'text', delta: '\n\n' });
          }

          const newProposals: any[] = [];
          for (const call of calls) {
            toolsUsed.push(call.name);
            const v = validateArgs(call.name, call.args);
            if (!v.ok) {
              send({ type: 'tool', name: call.name, phase: 'error' });
              msgs.push({ role: 'tool', toolCallId: call.id, name: call.name, content: JSON.stringify({ error: `Invalid arguments — ${v.error}. Fix and retry.` }) });
              continue;
            }
            if (READ_TOOLS.has(v.name)) {
              send({ type: 'tool', name: v.name, phase: 'start' });
              try {
                const result = await runReadTool(v.name, v.args, ctx);
                msgs.push({ role: 'tool', toolCallId: call.id, name: call.name, content: JSON.stringify(result).slice(0, 24_000) });
                send({ type: 'tool', name: v.name, phase: 'done' });
              } catch (e) {
                msgs.push({ role: 'tool', toolCallId: call.id, name: call.name, content: JSON.stringify({ error: (e as Error).message }) });
                send({ type: 'tool', name: v.name, phase: 'error' });
              }
              continue;
            }
            // Write tool → proposal only
            try {
              const preview = await buildPreview(v.name, v.args, ctx);
              if (DESTRUCTIVE_TOOLS.has(v.name)) preview.destructive = preview.destructive ?? true;
              const { data: row, error } = await admin
                .from('ai_tool_executions')
                .insert({ user_id: userId, conversation_id: conversationId, batch_id: batchId, tool_name: v.name, arguments: v.args, preview, status: 'proposed' })
                .select('id,tool_name,arguments,preview,status')
                .single();
              if (error) throw new Error(error.message);
              proposalIds.push(row.id);
              newProposals.push(row);
              msgs.push({
                role: 'tool',
                toolCallId: call.id,
                name: call.name,
                content: JSON.stringify({ status: 'awaiting_user_confirmation', proposal_id: row.id, preview, note: 'NOT executed. The user must press Confirm on the preview card.' }),
              });
            } catch (e) {
              msgs.push({ role: 'tool', toolCallId: call.id, name: call.name, content: JSON.stringify({ error: (e as Error).message }) });
              send({ type: 'tool', name: v.name, phase: 'error' });
            }
          }
          if (newProposals.length) send({ type: 'proposal', batch_id: batchId, items: newProposals });
        }

        if (!assistantText.trim()) {
          assistantText = proposalIds.length ? 'Please review the proposed changes below and confirm.' : 'I could not produce a response. Please try again.';
          send({ type: 'text', delta: assistantText });
        }
        const { data: saved } = await db
          .from('ai_messages')
          .insert({
            conversation_id: conversationId,
            user_id: userId,
            role: 'assistant',
            content: assistantText,
            metadata: { ...(proposalIds.length ? { batch_id: batchId, proposal_ids: proposalIds } : {}), tools_used: [...new Set(toolsUsed)] },
          })
          .select('id')
          .single();
        console.log(`[ai-chat] done in ${Date.now() - startedAt}ms${clientGone ? ' (client had disconnected, answer saved)' : ''}`);
        send({ type: 'done', message_id: saved?.id, conversation_id: conversationId });
      } catch (e) {
        const msg = e instanceof HttpError ? e.message : redact((e as Error)?.message ?? 'Unexpected error', apiKey);
        console.error('[ai-chat] error:', msg);
        send({ type: 'error', message: msg });
        if (conversationId) {
          await db
            .from('ai_messages')
            .insert({
              conversation_id: conversationId,
              user_id: userId,
              role: 'assistant',
              content: `${assistantText ? `${assistantText}\n\n` : ''}⚠️ ${msg}`,
              metadata: { error: true, ...(proposalIds.length ? { batch_id: batchId, proposal_ids: proposalIds } : {}) },
            })
            .then(() => undefined, () => undefined);
        }
      } finally {
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      }
      })();
      // Keep the worker alive until the answer is saved, even if the client left.
      (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime?.waitUntil(work);
    },
  });

  return new Response(stream, {
    headers: { ...corsHeaders, 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' },
  });
});
