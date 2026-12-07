import { authorizePricingService, clip, json, readJson, type Handler } from '../../../_shared';

const COST_KEYS = new Set([
  'electricity', 'water', 'transport', 'rent', 'internet', 'phone',
  'tools_depreciation', 'tools_maintenance', 'consumables',
  'insurance', 'accounting', 'bank_fees', 'other',
]);
const ALLOCATION = new Set([
  'billable_minutes', 'machine_kwh', 'distance', 'job_count',
  'direct_job', 'revenue_share', 'manual',
]);
const SOURCES = new Set(['shop_bill', 'shop_measurement', 'user_input', 'estimate']);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
  const d = new Date(value + 'T00:00:00.000Z');
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === value;
}
function safeInteger(value: unknown, min = 0): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min;
}

export const onRequestGet: Handler = async ({ request, env }) => {
  const denied = authorizePricingService(request, env);
  if (denied) return denied;
  const policyId = new URL(request.url).searchParams.get('policyVersionId') || '';
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(policyId)) {
    return json({ ok: false, error: 'ต้องระบุ policyVersionId ที่ถูกต้อง' }, 400);
  }
  try {
    const result = await env.DB.prepare(
      `SELECT id, policy_version_id AS policyVersionId, cost_key AS costKey,
              period_start AS periodStart, period_end AS periodEnd,
              amount_satang AS amountSatang, usage_quantity_milli AS usageQuantityMilli,
              usage_unit AS usageUnit, allocation_basis AS allocationBasis,
              source_kind AS sourceKind, source_reference AS sourceReference,
              verified_at AS verifiedAt, notes, created_at AS createdAt
       FROM shop_operating_costs WHERE policy_version_id = ?
       ORDER BY period_start DESC, cost_key LIMIT 200`
    ).bind(policyId).all();
    return json({ ok: true, costs: result.results || [] });
  } catch {
    return json({ ok: false, error: 'อ่านค่าใช้จ่ายไม่สำเร็จ' }, 503);
  }
};

export const onRequestPost: Handler = async ({ request, env }) => {
  const denied = authorizePricingService(request, env);
  if (denied) return denied;
  const body = await readJson(request);
  const policyId = typeof body.policyVersionId === 'string' ? body.policyVersionId : '';
  const costKey = typeof body.costKey === 'string' ? body.costKey : '';
  const allocationBasis = typeof body.allocationBasis === 'string' ? body.allocationBasis : '';
  const sourceKind = typeof body.sourceKind === 'string' ? body.sourceKind : '';
  const periodStart = body.periodStart;
  const periodEnd = body.periodEnd;
  const amountSatang = body.amountSatang;
  const sourceReference = clip(body.sourceReference, 200) || null;
  const usageQuantityMilli = body.usageQuantityMilli === undefined || body.usageQuantityMilli === null
    ? null : body.usageQuantityMilli;
  const usageUnit = clip(body.usageUnit, 40) || null;
  const notes = clip(body.notes, 1000) || null;
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(policyId) ||
      !COST_KEYS.has(costKey) || !ALLOCATION.has(allocationBasis) || !SOURCES.has(sourceKind) ||
      !validDate(periodStart) || !validDate(periodEnd) || periodEnd < periodStart ||
      !safeInteger(amountSatang) ||
      (usageQuantityMilli !== null && !safeInteger(usageQuantityMilli)) ||
      ((sourceKind === 'shop_bill' || sourceKind === 'shop_measurement') && !sourceReference)) {
    return json({ ok: false, error: 'ข้อมูลค่าใช้จ่ายไม่ครบหรือไม่ถูกต้อง' }, 400);
  }
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const requestId = clip(request.headers.get('x-request-id'), 100) || crypto.randomUUID();
  const audit = {
    id, policyVersionId: policyId, costKey, periodStart, periodEnd,
    amountSatang, usageQuantityMilli, usageUnit, allocationBasis,
    sourceKind, sourceReference, verifiedAt: null, notes, createdAt: now,
  };
  try {
    const policy = await env.DB.prepare(
      `SELECT status FROM pricing_policy_versions WHERE id = ?`
    ).bind(policyId).first();
    if (!policy) return json({ ok: false, error: 'ไม่พบนโยบายราคาที่ระบุ' }, 404);
    if (policy.status !== 'draft') {
      return json({ ok: false, error: 'บันทึกค่าใช้จ่ายได้เฉพาะนโยบายฉบับร่าง' }, 409);
    }
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO shop_operating_costs
         (id, policy_version_id, cost_key, period_start, period_end, amount_satang,
          usage_quantity_milli, usage_unit, allocation_basis, source_kind,
          source_reference, verified_at, notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`
      ).bind(id, policyId, costKey, periodStart, periodEnd, amountSatang,
        usageQuantityMilli, usageUnit, allocationBasis, sourceKind, sourceReference, notes, now),
      env.DB.prepare(
        `INSERT INTO pricing_audit_log
         (id, policy_version_id, entity_type, entity_id, action, actor_id, actor_type,
          source, request_id, after_json, created_at)
         VALUES (?, ?, 'operating_cost', ?, 'record_cost', 'ai_service', 'ai_service',
                 'ai_server', ?, ?, ?)`
      ).bind(crypto.randomUUID(), policyId, id, requestId, JSON.stringify(audit), now),
    ]);
    return json({ ok: true, cost: audit, verified: false }, 201);
  } catch {
    return json({ ok: false, error: 'บันทึกค่าใช้จ่ายไม่สำเร็จ' }, 503);
  }
};
