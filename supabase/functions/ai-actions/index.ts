// deno-lint-ignore-file no-explicit-any
/**
 * POST /functions/v1/ai-actions
 * body: { ids: string[], decision: 'confirm' | 'reject' }
 *
 * Executes (or rejects) AI-proposed operations that the user explicitly
 * confirmed. Arguments are re-validated; execution uses the user's own
 * Supabase client so RLS applies; the stored result is the real DB outcome.
 */
import { authenticate, corsHeaders, errorResponse, HttpError, json } from '../_shared/http.ts';
import { executeWriteTool, READ_TOOLS, validateArgs, type ToolCtx } from '../_shared/tools.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  try {
    const { userId, userClient: db, admin } = await authenticate(req);
    const body = await req.json().catch(() => ({}));
    const ids: string[] = Array.isArray(body.ids) ? body.ids.filter((x: unknown) => typeof x === 'string').slice(0, 25) : [];
    const decision = body.decision;
    if (!ids.length) throw new HttpError(400, 'ids are required');
    if (decision !== 'confirm' && decision !== 'reject') throw new HttpError(400, 'decision must be confirm or reject');

    const { data: rows, error } = await admin
      .from('ai_tool_executions')
      .select('id,conversation_id,tool_name,arguments,status,created_at')
      .eq('user_id', userId) // ownership enforced explicitly with the service client
      .in('id', ids);
    if (error) throw new Error(error.message);
    if (!rows?.length) throw new HttpError(404, 'No matching proposals');

    const { data: settings } = await db.from('user_settings').select('timezone,week_start').eq('user_id', userId).maybeSingle();
    const ctx: ToolCtx = { db, userId, tz: settings?.timezone ?? 'UTC', weekStart: settings?.week_start ?? 1 };

    const results: any[] = [];
    const lines: string[] = [];
    for (const row of rows) {
      if (row.status !== 'proposed') {
        results.push({ id: row.id, status: row.status, error: 'Already decided' });
        continue;
      }
      if (Date.now() - Date.parse(row.created_at) > 24 * 3600 * 1000) {
        await admin.from('ai_tool_executions').update({ status: 'rejected', error: 'Expired', decided_at: new Date().toISOString() }).eq('id', row.id).eq('user_id', userId);
        results.push({ id: row.id, status: 'rejected', error: 'Proposal expired (older than 24h)' });
        continue;
      }
      if (decision === 'reject') {
        await admin.from('ai_tool_executions').update({ status: 'rejected', decided_at: new Date().toISOString() }).eq('id', row.id).eq('user_id', userId).eq('status', 'proposed');
        results.push({ id: row.id, status: 'rejected' });
        lines.push(`✖️ Cancelled: ${row.tool_name.replace(/_/g, ' ')}`);
        continue;
      }
      const v = validateArgs(row.tool_name, row.arguments);
      if (!v.ok || READ_TOOLS.has(v.name)) {
        const err = v.ok ? 'Not a write operation' : v.error;
        await admin.from('ai_tool_executions').update({ status: 'failed', error: err, decided_at: new Date().toISOString() }).eq('id', row.id).eq('user_id', userId);
        results.push({ id: row.id, status: 'failed', error: err });
        lines.push(`⚠️ Failed: ${err}`);
        continue;
      }
      // Claim the row first so a double click cannot execute twice.
      const { data: claimed } = await admin
        .from('ai_tool_executions')
        .update({ status: 'executed', decided_at: new Date().toISOString() })
        .eq('id', row.id)
        .eq('user_id', userId)
        .eq('status', 'proposed')
        .select('id');
      if (!claimed?.length) {
        results.push({ id: row.id, status: 'executed', error: 'Already being processed' });
        continue;
      }
      try {
        const out = await executeWriteTool(v.name, v.args, ctx);
        await admin.from('ai_tool_executions').update({ result: out }).eq('id', row.id).eq('user_id', userId);
        results.push({ id: row.id, status: 'executed', result: out });
        lines.push(`✅ ${out.summary}`);
      } catch (e) {
        const err = (e as Error).message;
        await admin.from('ai_tool_executions').update({ status: 'failed', error: err }).eq('id', row.id).eq('user_id', userId);
        results.push({ id: row.id, status: 'failed', error: err });
        lines.push(`⚠️ Could not complete ${row.tool_name.replace(/_/g, ' ')}: ${err}`);
      }
    }

    const conversationId = rows[0].conversation_id;
    if (conversationId && lines.length) {
      await db.from('ai_messages').insert({
        conversation_id: conversationId,
        user_id: userId,
        role: 'assistant',
        content: lines.join('\n'),
        metadata: { kind: 'action_result', execution_ids: results.map((r) => r.id) },
      });
    }
    return json({ results });
  } catch (e) {
    return errorResponse(e);
  }
});
