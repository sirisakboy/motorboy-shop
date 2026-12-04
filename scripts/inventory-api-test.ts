import { createInventorySession, inventoryCookie, verifyInventorySession, type InventoryEnv } from '../functions/_inventory-auth';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const secret = 'test-only-secret-with-at-least-thirty-two-characters';
const env = { SHOP_INVENTORY_SESSION_SECRET: secret } as InventoryEnv;
const token = await createInventorySession(secret);
const cookie = inventoryCookie(token);
const request = new Request('https://example.test/api/inventory', { headers: { Cookie: cookie.split(';')[0] } });

assert(await verifyInventorySession(request, env), 'valid signed owner session accepted');
assert(!(await verifyInventorySession(new Request('https://example.test/api/inventory'), env)), 'missing session rejected');
assert(!(await verifyInventorySession(new Request('https://example.test/api/inventory', { headers: { Cookie: 'mb_inventory_session=invalid.invalid' } }), env)), 'tampered session rejected');
assert(!(await verifyInventorySession(request, { SHOP_INVENTORY_SESSION_SECRET: 'short' } as InventoryEnv)), 'short signing secret fails closed');
assert(cookie.includes('HttpOnly') && cookie.includes('Secure') && cookie.includes('SameSite=Lax'), 'session cookie security flags');
assert(cookie.includes('Path=/api/inventory'), 'cookie scoped to inventory routes');

console.log('inventory auth contract: 6 passed, 0 failed');
