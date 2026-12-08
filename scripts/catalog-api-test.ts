import { onRequestGet } from '../functions/api/catalog/prices';

type Row = Record<string, any>;
const rows: Row[] = [
  { id: 'p1', category: 'ยางนอก', item_name: 'ยางนอก', variant: '60/100-17', item_type: 'part', price_min: 380, price_max: 380, price_basis: 'ต่อเส้น', currency: 'THB', updated_at: '2026-12-03' },
  { id: 's1', category: 'น้ำมันเครื่องและงานซ่อม', item_name: 'ล้างคาร์บูเรเตอร์', variant: '', item_type: 'service', price_min: 280, price_max: 380, price_basis: 'ต่อครั้ง', currency: 'THB', updated_at: '2026-12-03' },
  { id: 'l1', category: 'ค่าแรง', item_name: 'เปลี่ยนโช๊คหลัง', variant: '', item_type: 'labor', price_min: 280, price_max: 280, price_basis: 'ต่อครั้ง', currency: 'THB', updated_at: '2026-12-03' },
];

function assert(ok: boolean, message: string) {
  if (!ok) throw new Error(message);
}

function filtered(sql: string, args: any[]) {
  let selected = [...rows];
  let i = 0;
  if (sql.includes('item_type = ?')) {
    const itemType = args[i++];
    selected = selected.filter((r) => r.item_type === itemType);
  }
  if (sql.includes('category = ?')) {
    const category = args[i++];
    selected = selected.filter((r) => r.category === category);
  }
  if (sql.includes('LIKE')) {
    const patterns = args.slice(i, i + 3).map((v) => String(v));
    selected = selected.filter((r) => [r.item_name, r.variant, r.category]
      .some((v) => patterns.some((pattern) => String(v).includes(pattern.slice(1, -1)))));
  }
  return selected;
}

function makeEnv() {
  return {
    DB: {
      prepare(sql: string) {
        let args: any[] = [];
        return {
          bind(...values: any[]) { args = values; return this; },
          async first() {
            if (sql.includes('COUNT(*)')) return { total: filtered(sql, args).length };
            if (sql.includes('INSERT INTO rate_hits')) return { count: 1 };
            return null;
          },
          async all() {
            const selected = filtered(sql, args);
            const limit = Number(args[args.length - 2] ?? 50);
            const offset = Number(args[args.length - 1] ?? 0);
            return { results: selected.slice(offset, offset + limit).map((r) => ({
              id: r.id, category: r.category, name: r.item_name, variant: r.variant,
              type: r.item_type, priceMin: r.price_min, priceMax: r.price_max,
              priceBasis: r.price_basis, currency: r.currency, updatedAt: r.updated_at,
            })) };
          },
          async run() { return { success: true }; },
        };
      },
    },
  } as any;
}

function ctx(url: string, env = makeEnv()) {
  return {
    request: new Request(url, { headers: { 'CF-Connecting-IP': '203.0.113.10' } }),
    env, params: {}, next: async () => new Response('next'), waitUntil: () => {},
  } as any;
}

async function main() {
  const all = await onRequestGet(ctx('https://shop.test/api/catalog/prices'));
  const allBody = await all.json() as any;
  assert(all.status === 200 && allBody.ok && allBody.items.length === 3, 'default list returns all active catalog records');
  assert(allBody.items.some((x: any) => x.priceMin === 280 && x.priceMax === 380), 'price range is preserved');

  const byType = await onRequestGet(ctx('https://shop.test/api/catalog/prices?type=labor'));
  const typeBody = await byType.json() as any;
  assert(byType.status === 200 && typeBody.items.length === 1 && typeBody.items[0].type === 'labor', 'type filter works');

  const byCategory = await onRequestGet(ctx('https://shop.test/api/catalog/prices?category=%E0%B8%A2%E0%B8%B2%E0%B8%87%E0%B8%99%E0%B8%AD%E0%B8%81'));
  const categoryBody = await byCategory.json() as any;
  assert(byCategory.status === 200 && categoryBody.items.length === 1, 'exact category filter works');

  const byQuery = await onRequestGet(ctx('https://shop.test/api/catalog/prices?q=%E0%B8%84%E0%B8%B2%E0%B8%A3%E0%B9%8C%E0%B8%9A%E0%B8%B9'));
  const queryBody = await byQuery.json() as any;
  assert(byQuery.status === 200 && queryBody.items.length === 1 && queryBody.pagination.total === 1, 'Thai substring search and filtered count work');

  const badType = await onRequestGet(ctx('https://shop.test/api/catalog/prices?type=customer'));
  assert(badType.status === 400, 'unsupported type is rejected');

  const page = await onRequestGet(ctx('https://shop.test/api/catalog/prices?limit=1&offset=1'));
  const pageBody = await page.json() as any;
  assert(pageBody.items.length === 1 && pageBody.pagination.hasMore, 'pagination works');

  const rateEnv = makeEnv();
  rateEnv.DB.prepare = () => ({ bind() { return this; }, async first() { return { count: 121, reset_at: Date.now() + 60000 }; }, async run() { return {}; }, async all() { return { results: [] }; } });
  const limited = await onRequestGet(ctx('https://shop.test/api/catalog/prices', rateEnv));
  assert(limited.status === 429, 'rate limit rejects excess requests');

  console.log('catalog API: 8 passed, 0 failed');
}
main().catch((error) => { console.error(error); process.exit(1); });
