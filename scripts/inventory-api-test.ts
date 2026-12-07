import { createInventorySession, inventoryCookie, inventoryLoginAllowed, verifyInventorySession, type InventoryEnv } from '../functions/_inventory-auth';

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
assert(!(await verifyInventorySession(new Request('https://example.test/api/inventory', { headers: { Cookie: 'mb_inventory_session=%E0%A4%A' } }), env)), 'malformed cookie rejected without throwing');
assert(!(await verifyInventorySession(request, { SHOP_INVENTORY_SESSION_SECRET: 'short' } as InventoryEnv)), 'short signing secret fails closed');
assert(cookie.includes('HttpOnly') && cookie.includes('Secure') && cookie.includes('SameSite=Lax'), 'session cookie security flags');
assert(cookie.includes('Path=/api/inventory'), 'cookie scoped to inventory routes');

const rateEnv = {
  DB: {
    prepare: (sql: string) => ({
      bind: (...args: unknown[]) => ({
        first: async () => ({ count: sql.includes('RETURNING count') ? 5 : 0, args }),
      }),
    }),
  },
} as unknown as InventoryEnv;
assert(await inventoryLoginAllowed(request, rateEnv), 'fifth login attempt allowed');
const blockedEnv = {
  DB: {
    prepare: () => ({
      bind: () => ({ first: async () => ({ count: 6 }) }),
    }),
  },
} as unknown as InventoryEnv;
assert(!(await inventoryLoginAllowed(request, blockedEnv)), 'sixth login attempt blocked');
const unavailableEnv = {
  DB: { prepare: () => { throw new Error('D1 unavailable'); } },
} as unknown as InventoryEnv;
assert(!(await inventoryLoginAllowed(request, unavailableEnv)), 'login denied when rate limiter storage is unavailable');

console.log('inventory auth contract: 10 passed, 0 failed');
