import { authorizePricingService, clip, json, readJson, type Handler } from '../../../_shared';

const KEYS = new Set([
  'minimum_wage_daily_satang', 'vat_rate_bps', 'vat_registration_status',
  'vat_threshold_annual_satang', 'electricity_ft_satang_per_kwh',
  'electricity_base_tariff_satang_per_kwh', 'water_tariff_satang_per_unit',
  'social_security_employer_bps', 'social_security_wage_ceiling_satang',
  'fuel_price_satang_per_litre', 'loaded_labor_hourly_cost_satang',
  'productive_minutes_per_month', 'target_gross_margin_bps',
  'income_tax_rate_bps', 'withholding_tax_rate_bps',
]);
const SCOPES = new Set(['national', 'province', 'district', 'shop']);
const SOURCES = new Set(['official', 'shop_bill', 'shop_measurement', 'user_input', 'estimate']);
const CONFIDENCE = new Set(['verified', 'provisional', 'estimate']);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
  const d = new Date(value + 'T00:00:00.000Z');
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === value;
}
function nonNegativeInteger(value: unknown, min = 0): value is number {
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
      `SELECT id, policy_version_id AS policyVersionId, parameter_key AS parameterKey,
              value_scaled AS valueScaled, value_scale AS valueScale, unit, scope,
              source_kind AS sourceKind, source_name AS sourceName, source_url AS sourceUrl,
              observed_at AS observedAt, effective_from AS effectiveFrom,
              effective_to AS effectiveTo, confidence, notes, created_at AS createdAt
       FROM pricing_parameters WHERE policy_version_id = ?
       ORDER BY parameter_key, scope`
    ).bind(policyId).all();
    return json({ ok: true, parameters: result.results || [] });
  } catch {
    return json({ ok: false, error: 'อ่านพารามิเตอร์ราคาไม่สำเร็จ' }, 503);
  }
};

export const onRequestPost: Handler = async ({ request, env }) => {
  const denied = authorizePricingService(request, env);
  if (denied) return denied;
  const body = await readJson(request);
  const policyId = typeof body.policyVersionId === 'string' ? body.policyVersionId : '';
  const key = typeof body.parameterKey === 'string' ? body.parameterKey : '';
  const scope = typeof body.scope === 'string' ? body.scope : '';
  const sourceKind = typeof body.sourceKind === 'string' ? body.sourceKind : '';
  const confidence = typeof body.confidence === 'string' ? body.confidence : '';
  const valueScaled = body.valueScaled;
  const valueScale = body.valueScale === undefined ? 1 : body.valueScale;
  const unit = clip(body.unit, 40);
  const sourceName = clip(body.sourceName, 120);
  const sourceUrl = clip(body.sourceUrl, 500) || null;
  const effectiveFrom = body.effectiveFrom;
  const effectiveTo = body.effectiveTo || null;
  const observedAt = body.observedAt || null;
  const provinceCode = body.provinceCode ? clip(body.provinceCode, 24).toUpperCase() : null;
  const districtCode = body.districtCode ? clip(body.districtCode, 24).toUpperCase() : null;
  const notes = clip(body.notes, 1000) || null;

  if (!/^[A-Za-z0-9_-]{1,80}$/.test(policyId) || !KEYS.has(key) ||
      !SCOPES.has(scope) || !SOURCES.has(sourceKind) || !CONFIDENCE.has(confidence) ||
      !nonNegativeInteger(valueScaled) || !nonNegativeInteger(valueScale, 1) ||
      valueScale > 1000000000 || !unit || !sourceName ||
      !validDate(effectiveFrom) || (effectiveTo && (!validDate(effectiveTo) || effectiveTo <= effectiveFrom)) ||
      (observedAt && (typeof observedAt !== 'string' || !Number.isFinite(Date.parse(observedAt)))) ||
      (sourceKind === 'official' && confidence === 'verified' && (!sourceUrl || !/^https:\/\//i.test(sourceUrl))) ||
      (confidence === 'verified' && !['official', 'shop_bill', 'shop_measurement'].includes(sourceKind)) ||
      (sourceKind === 'estimate' && confidence !== 'estimate') ||
      (scope === 'district' && (!provinceCode || !districtCode)) ||
      (scope === 'province' && (!provinceCode || districtCode)) ||
      (scope === 'national' && (provinceCode || districtCode)) ||
      (scope === 'shop' && (provinceCode || districtCode))) {
    return json({ ok: false, error: 'ข้อมูลพารามิเตอร์ไม่ครบหรือไม่ถูกต้อง' }, 400);
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const requestId = clip(request.headers.get('x-request-id'), 100) || crypto.randomUUID();
  const audit = {
    id, policyVersionId: policyId, parameterKey: key, valueScaled, valueScale,
    unit, scope, sourceKind, sourceName, sourceUrl, observedAt,
    effectiveFrom, effectiveTo, confidence, notes, createdAt: now,
  };
  try {
    const policy = await env.DB.prepare('SELECT status, province_code AS provinceCode, district_code AS districtCode FROM pricing_policy_versions WHERE id = ?').bind(policyId).first();
    if (!policy) return json({ ok: false, error: 'ไม่พบนโยบายราคาที่ระบุ' }, 404);
    if (policy.status !== 'draft') return json({ ok: false, error: 'แก้ไขได้เฉพาะนโยบายฉบับร่าง' }, 409);
    if (scope === 'province' && policy.provinceCode !== provinceCode) return json({ ok: false, error: 'จังหวัดของพารามิเตอร์ไม่ตรงกับนโยบาย' }, 400);
    if (scope === 'district' && (policy.provinceCode !== provinceCode || policy.districtCode !== districtCode)) return json({ ok: false, error: 'อำเภอ/จังหวัดของพารามิเตอร์ไม่ตรงกับนโยบาย' }, 400);
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO pricing_parameters
         (id, policy_version_id, parameter_key, value_scaled, value_scale, unit, scope,
          source_kind, source_name, source_url, observed_at, effective_from, effective_to,
          confidence, notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(id, policyId, key, valueScaled, valueScale, unit, scope, sourceKind,
        sourceName, sourceUrl, observedAt, effectiveFrom, effectiveTo, confidence, notes, now),
      env.DB.prepare(
        `INSERT INTO pricing_audit_log
         (id, policy_version_id, entity_type, entity_id, action, actor_id, actor_type,
          source, request_id, after_json, created_at)
         VALUES (?, ?, 'parameter', ?, 'record_parameter', 'ai_service', 'ai_service',
                 'ai_server', ?, ?, ?)`
      ).bind(crypto.randomUUID(), policyId, id, requestId, JSON.stringify(audit), now),
    ]);
    return json({ ok: true, parameter: audit }, 201);
  } catch {
    return json({ ok: false, error: 'บันทึกพารามิเตอร์ไม่สำเร็จ' }, 503);
  }
};
