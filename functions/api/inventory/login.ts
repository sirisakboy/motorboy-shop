import { json, readJson, type Handler } from '../../_shared';
import { createInventorySession, inventoryCookie, inventoryLoginAllowed, validInventoryPin, type InventoryEnv } from '../../_inventory-auth';

export const onRequestPost: Handler = async ({ request, env }) => {
  const inventoryEnv = env as InventoryEnv;
  if (!inventoryEnv.SHOP_INVENTORY_PIN || inventoryEnv.SHOP_INVENTORY_PIN.length < 8 ||
      !inventoryEnv.SHOP_INVENTORY_SESSION_SECRET || inventoryEnv.SHOP_INVENTORY_SESSION_SECRET.length < 32) {
    return json({ ok: false, error: 'ระบบเข้าสู่ระบบสตอกยังไม่ได้ตั้งค่า Secret' }, 503);
  }
  if (!(await inventoryLoginAllowed(request, inventoryEnv))) {
    return json({ ok: false, error: 'พยายามเข้าสู่ระบบมากเกินไป กรุณารอ 15 นาที' }, 429);
  }
  const body = await readJson(request);
  if (!validInventoryPin(request, inventoryEnv, body.pin)) {
    return json({ ok: false, error: 'รหัสผ่านไม่ถูกต้อง' }, 401);
  }
  const token = await createInventorySession(inventoryEnv.SHOP_INVENTORY_SESSION_SECRET);
  return new Response(JSON.stringify({ ok: true, expiresIn: 43200 }), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Set-Cookie': inventoryCookie(token),
    },
  });
};

export const onRequestDelete: Handler = async () => new Response(JSON.stringify({ ok: true }), {
  status: 200,
  headers: {
    'Content-Type': 'application/json; charset=utf-8',
    'Set-Cookie': inventoryCookie('', 0),
    'Cache-Control': 'no-store',
  },
});
