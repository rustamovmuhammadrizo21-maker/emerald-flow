/**
 * AES-256-GCM encryption for users' AI API keys.
 * The 32-byte key lives only in the AI_ENCRYPTION_KEY Edge Function secret.
 * Stored format: "v1:" + base64(iv[12] || ciphertext+tag)
 */

function b64encode(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}
function b64decode(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

let cached: CryptoKey | null = null;
/**
 * Preferred: a dedicated AI_ENCRYPTION_KEY secret (base64, 32 bytes).
 * Fallback: an AES key derived with HKDF-SHA256 from the server-only
 * SUPABASE_SERVICE_ROLE_KEY, so the app works securely out of the box.
 * (If you later add AI_ENCRYPTION_KEY or rotate the service key, users simply re-enter their AI key.)
 */
async function key(): Promise<CryptoKey> {
  if (cached) return cached;
  const raw = Deno.env.get('AI_ENCRYPTION_KEY');
  if (raw) {
    const bytes = b64decode(raw.trim());
    if (bytes.length !== 32) throw new Error('AI_ENCRYPTION_KEY must be 32 bytes, base64-encoded');
    cached = await crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
    return cached;
  }
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!service) throw new Error('No encryption key available (set the AI_ENCRYPTION_KEY secret)');
  const ikm = await crypto.subtle.importKey('raw', new TextEncoder().encode(service), 'HKDF', false, ['deriveKey']);
  cached = await crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new TextEncoder().encode('emerald-flow/ai-provider-keys/v1'), info: new TextEncoder().encode('aes-256-gcm') },
    ikm,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
  return cached;
}

export async function encryptSecret(plain: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(), new TextEncoder().encode(plain)));
  const out = new Uint8Array(iv.length + ct.length);
  out.set(iv);
  out.set(ct, iv.length);
  return `v1:${b64encode(out)}`;
}

export async function decryptSecret(stored: string): Promise<string> {
  if (!stored.startsWith('v1:')) throw new Error('Unknown secret format');
  const data = b64decode(stored.slice(3));
  const iv = data.slice(0, 12);
  const ct = data.slice(12);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await key(), ct);
  return new TextDecoder().decode(pt);
}

export function keyHint(k: string): string {
  return k.length > 8 ? `…${k.slice(-4)}` : '…';
}

/** Remove anything that looks like a secret from provider error text before it reaches logs or the browser. */
export function redact(text: string, secret?: string | null): string {
  let t = text;
  if (secret) t = t.split(secret).join('[redacted]');
  return t
    .replace(/\b(sk|rk|pk|gsk|sk-ant|sk-or|AIza)[-_A-Za-z0-9*]{8,}/g, '[redacted]')
    .replace(/Bearer\s+[A-Za-z0-9._\-*]+/gi, 'Bearer [redacted]')
    .slice(0, 400);
}
