// deno-lint-ignore-file no-explicit-any
/**
 * POST /functions/v1/ai-config
 *  { action: 'save', provider, base_url?, model?, api_key?, clear_key?, enabled? }
 *  { action: 'test' }
 *  { action: 'models', provider?, base_url?, api_key? }   (uses stored key if api_key omitted)
 *  { action: 'status' }
 *
 * The API key is encrypted here and never returned to the browser.
 */
import { authenticate, corsHeaders, errorResponse, HttpError, json } from '../_shared/http.ts';
import { encryptSecret, decryptSecret, keyHint, redact } from '../_shared/crypto.ts';
import { listModels, NON_CHAT_MODEL, PRESETS, resolveProvider, serverProvider, testConnection, validateBaseUrl } from '../_shared/providers.ts';

const PUBLIC_COLS = 'provider,base_url,model,api_key_hint,enabled,last_tested_at,last_test_ok,last_test_message,updated_at';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  let secretForRedaction: string | null = null;
  try {
    const { userId, admin } = await authenticate(req);
    const body = await req.json().catch(() => ({}));

    const ensureRow = async () => {
      await admin.from('ai_provider_settings').upsert({ user_id: userId }, { onConflict: 'user_id', ignoreDuplicates: true });
    };

    switch (body.action) {
      case 'status': {
        await ensureRow();
        const { data } = await admin.from('ai_provider_settings').select(PUBLIC_COLS).eq('user_id', userId).single();
        const server = await serverProvider().catch(() => null);
        return json({
          settings: data,
          server_key_available: !!server,
          server: server ? { provider: server.provider, label: PRESETS[server.provider]?.label ?? server.provider, model: server.model } : null,
          presets: PRESETS,
        });
      }

      case 'save': {
        await ensureRow();
        const provider = String(body.provider ?? '');
        if (!PRESETS[provider]) throw new HttpError(400, 'Unknown provider');
        let base_url: string | null = body.base_url ? String(body.base_url).trim() : null;
        if (provider === 'custom' && !base_url) throw new HttpError(400, 'A custom provider needs an API endpoint');
        if (base_url) {
          try {
            base_url = validateBaseUrl(base_url);
          } catch (e) {
            throw new HttpError(400, (e as Error).message);
          }
        }
        const model = body.model ? String(body.model).trim().slice(0, 120) : null;
        const patch: Record<string, unknown> = { provider, base_url, model, last_test_ok: null, last_test_message: null, last_tested_at: null };
        if (typeof body.enabled === 'boolean') patch.enabled = body.enabled;
        if (typeof body.api_key === 'string' && body.api_key.trim()) {
          const k = body.api_key.trim();
          secretForRedaction = k;
          if (k.length < 8 || k.length > 400 || /\s/.test(k)) throw new HttpError(400, 'That does not look like a valid API key');
          patch.api_key_encrypted = await encryptSecret(k);
          patch.api_key_hint = keyHint(k);
        } else if (body.clear_key === true) {
          patch.api_key_encrypted = null;
          patch.api_key_hint = null;
        }
        const { data, error } = await admin.from('ai_provider_settings').update(patch).eq('user_id', userId).select(PUBLIC_COLS).single();
        if (error) throw new Error(error.message);
        return json({ settings: data });
      }

      case 'test': {
        const { config, reason } = await resolveProvider(admin, userId).catch((e) => ({ config: null, reason: (e as Error).message, enabled: false }));
        let ok = false;
        let message = reason ?? 'Not configured';
        if (config) {
          secretForRedaction = config.apiKey;
          try {
            message = await testConnection(config);
            ok = true;
          } catch (e) {
            message = redact((e as Error).message, config.apiKey);
          }
        }
        const { data } = await admin
          .from('ai_provider_settings')
          .update({ last_tested_at: new Date().toISOString(), last_test_ok: ok, last_test_message: message })
          .eq('user_id', userId)
          .select(PUBLIC_COLS)
          .single();
        return json({ ok, message, settings: data });
      }

      case 'models': {
        const { data: row } = await admin.from('ai_provider_settings').select('provider,base_url,api_key_encrypted').eq('user_id', userId).maybeSingle();
        const provider = String(body.provider ?? row?.provider ?? 'openai');
        const preset = PRESETS[provider] ?? PRESETS.custom;
        let apiKey = typeof body.api_key === 'string' && body.api_key.trim() ? body.api_key.trim() : null;
        if (!apiKey && row?.api_key_encrypted && (row.provider === provider)) apiKey = await decryptSecret(row.api_key_encrypted);
        if (!apiKey) {
          const server = await serverProvider().catch(() => null);
          if (server && server.provider === provider) apiKey = server.apiKey;
        }
        if (!apiKey) throw new HttpError(400, 'Enter an API key first');
        secretForRedaction = apiKey;
        const baseUrl = validateBaseUrl(String(body.base_url || row?.base_url || preset.baseUrl));
        try {
          const models = await listModels({ provider, protocol: preset.protocol, baseUrl, apiKey, source: 'user' });
          return json({ models: models.filter((m) => !NON_CHAT_MODEL.test(m)) });
        } catch (e) {
          throw new HttpError(400, redact((e as Error).message, apiKey));
        }
      }
      default:
        throw new HttpError(400, 'Unknown action');
    }
  } catch (e) {
    if (e instanceof HttpError) return json({ error: redact(e.message, secretForRedaction) }, e.status);
    console.error('[ai-config] error:', redact((e as Error)?.message ?? String(e), secretForRedaction));
    return json({ error: redact((e as Error)?.message ?? 'Internal error', secretForRedaction) }, 500);
  }
});
