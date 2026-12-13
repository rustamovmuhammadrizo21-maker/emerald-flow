/**
 * POST /functions/v1/account  { action: 'delete', confirm: 'DELETE' }
 * Permanently deletes the authenticated user. All rows cascade via FKs;
 * avatar files are removed from storage.
 */
import { authenticate, corsHeaders, errorResponse, HttpError, json } from '../_shared/http.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  try {
    const { userId, admin } = await authenticate(req);
    const body = await req.json().catch(() => ({}));
    if (body.action !== 'delete' || body.confirm !== 'DELETE') throw new HttpError(400, 'Type DELETE to confirm');

    const { data: files } = await admin.storage.from('avatars').list(userId, { limit: 100 });
    if (files?.length) await admin.storage.from('avatars').remove(files.map((f) => `${userId}/${f.name}`));

    const { error } = await admin.auth.admin.deleteUser(userId);
    if (error) throw new Error(error.message);
    return json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
});
