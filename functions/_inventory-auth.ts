import { json, clientIp, type Env } from './_shared';

export interface InventoryEnv extends Env {
  SHOP_INVENTORY_PIN?: string;
  SHOP_INVENTORY_SESSION_SECRET?: string;
}

const COOKIE = 'mb_inventory_session';
const SESSION_SECONDS = 12 * 60 * 60;

function b64url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}
function fromB64url(value: string): Uint8Array {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4);
  const binary = atob(base64);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}
async function sign(value: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value))));
}
function constantTimeEqual(a: string, b: string): boolean {
  const aa = new TextEncoder().encode(a);
  const bb = new TextEncoder().encode(b);
  let diff = aa.length ^ bb.length;
  const length = Math.max(aa.length, bb.length);
  for (let i = 0; i < length; i++) diff |= (aa[i] || 0) ^ (bb[i] || 0);
  return diff === 0;
}
function cookieValue(request: Request): string {
  try {
    const cookie = request.headers.get('Cookie') || '';
    const match = cookie.split(';').map((v) => v.trim()).find((v) => v.startsWith(COOKIE + '='));
    return match ? decodeURIComponent(match.slice(COOKIE.length + 1)) : '';
  } catch {
    return '';
  }
}
export function inventoryCookie(token: string, maxAge = SESSION_SECONDS): string {
  return `${COOKIE}=${encodeURIComponent(token)}; Path=/api/inventory; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}
export async function createInventorySession(secret: string): Promise<string> {
  const payload = b64url(new TextEncoder().encode(JSON.stringify({ role: 'owner', exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS })));
  return payload + '.' + await sign(payload, secret);
}
export async function verifyInventorySession(request: Request, env: InventoryEnv): Promise<boolean> {
  const secret = env.SHOP_INVENTORY_SESSION_SECRET || '';
  if (secret.length < 32) return false;
  try {
    const token = cookieValue(request);
    const [payload, signature, extra] = token.split('.');
    if (!payload || !signature || extra) return false;
    if (!constantTimeEqual(signature, await sign(payload, secret))) return false;
    const claims = JSON.parse(new TextDecoder().decode(fromB64url(payload)));
    return claims?.role === 'owner' && Number(claims.exp) > Math.floor(Date.now() / 1000);
  } catch {
    return false;
  }
}
export async function requireInventoryOwner(request: Request, env: InventoryEnv): Promise<Response | null> {
  if (!env.SHOP_INVENTORY_SESSION_SECRET || env.SHOP_INVENTORY_SESSION_SECRET.length < 32) {
    return json({ ok: false, error: 'ระบบยืนยันตัวตนสตอกยังไม่ได้ตั้งค่า' }, 503);
  }
  return await verifyInventorySession(request, env)
    ? null
    : json({ ok: false, error: 'ต้องเข้าสู่ระบบจัดการสตอกก่อน' }, 401);
}

/** Atomic per-IP login throttling; deny authentication if D1 cannot enforce the limit. */
export async function inventoryLoginAllowed(request: Request, env: InventoryEnv): Promise<boolean> {
  const now = Date.now();
  const bucket = `inventory-login:${clientIp(request)}`;
  try {
    const row = await env.DB.prepare(
      `INSERT INTO rate_hits (bucket, count, reset_at)
       VALUES (?, 1, ?)
       ON CONFLICT(bucket) DO UPDATE SET
         count = CASE WHEN rate_hits.reset_at <= ? THEN 1 ELSE rate_hits.count + 1 END,
         reset_at = CASE WHEN rate_hits.reset_at <= ? THEN excluded.reset_at ELSE rate_hits.reset_at END
       RETURNING count`
    ).bind(bucket, now + 15 * 60_000, now, now).first();
    return Number(row?.count) > 0 && Number(row.count) <= 5;
  } catch {
    return false;
  }
}
export function validInventoryPin(_request: Request, env: InventoryEnv, pin: unknown): boolean {
  const expected = env.SHOP_INVENTORY_PIN || '';
  return expected.length >= 8 && typeof pin === 'string' && constantTimeEqual(pin, expected);
}
