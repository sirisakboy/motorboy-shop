import { authorizePricingService, clip, json, readJson, type Handler } from '../../../_shared';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
  const d = new Date(value + 'T00:00:00.000Z');
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === value;
}
function optionalCode(value: unknown): string | null | undefined {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,24}$/.test(value)) return undefined;
  return value.toUpperCase();
}

export const onRequestGet: Handler = async ({ request, env }) => {
  const denied = authorizePricingService(request, env);
  if (denied) return denied;
  try {
    const result = await env.DB.prepare(
      `SELECT id, country_code AS countryCode, province_code AS provinceCode,
              district_code AS districtCode, profile_name AS profileName,
              currency, version, status, effective_from AS effectiveFrom,
              effective_to AS effectiveTo, source_summary AS sourceSummary,
              notes, created_by AS createdBy, created_at AS createdAt,
              approved_by AS approvedBy, approved_at AS approvedAt
       FROM pricing_policy_versions
       ORDER BY created_at DESC LIMIT 100`
    ).all();
    return json({ ok: true, policies: result.results || [] });
  } catch {
    return json({ ok: false, error: 'อ่านนโยบายราคาไม่สำเร็จ' }, 503);
  }
};

export const onRequestPost: Handler = async ({ request, env }) => {
  const denied = authorizePricingService(request, env);
  if (denied) return denied;
  const body = await readJson(request);
  const profileName = clip(body.profileName, 80).trim();
  const effectiveFrom = body.effectiveFrom;
  const provinceCode = optionalCode(body.provinceCode);
  const districtCode = optionalCode(body.districtCode);
  if (!profileName || !validDate(effectiveFrom) || provinceCode === undefined || districtCode === undefined) {
    return json({ ok: false, error: 'ข้อมูลนโยบายไม่ครบหรือรูปแบบไม่ถูกต้อง' }, 400);
  }
  if (districtCode && !provinceCode) {
    return json({ ok: false, error: 'ต้องระบุจังหวัดก่อนระบุอำเภอ' }, 400);
  }
  const notes = clip(body.notes, 1000) || null;
  const sourceSummary = clip(body.sourceSummary, 500);
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const requestId = clip(request.headers.get('x-request-id'), 100) || crypto.randomUUID();
  try {
    const latest = await env.DB.prepare(
      `SELECT COALESCE(MAX(version), 0) AS version
       FROM pricing_policy_versions
       WHERE country_code = 'TH'
         AND COALESCE(province_code, '') = COALESCE(?, '')
         AND COALESCE(district_code, '') = COALESCE(?, '')`
    ).bind(provinceCode, districtCode).first();
    const version = Number(latest?.version || 0) + 1;
    const audit = {
      id, countryCode: 'TH', provinceCode, districtCode, profileName,
      currency: 'THB', version, status: 'draft', effectiveFrom,
      sourceSummary, notes, createdBy: 'ai_service', createdAt: now,
    };
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO pricing_policy_versions
         (id, country_code, province_code, district_code, profile_name, currency,
          version, status, effective_from, source_summary, notes, created_by, created_at)
         VALUES (?, 'TH', ?, ?, ?, 'THB', ?, 'draft', ?, ?, ?, 'ai_service', ?)`
      ).bind(id, provinceCode, districtCode, profileName, version, effectiveFrom, sourceSummary, notes, now),
      env.DB.prepare(
        `INSERT INTO pricing_audit_log
         (id, policy_version_id, entity_type, entity_id, action, actor_id, actor_type,
          source, request_id, after_json, created_at)
         VALUES (?, ?, 'policy', ?, 'create_draft', 'ai_service', 'ai_service',
                 'ai_server', ?, ?, ?)`
      ).bind(crypto.randomUUID(), id, id, requestId, JSON.stringify(audit), now),
    ]);
    return json({ ok: true, policy: audit, activationRequired: true }, 201);
  } catch {
    return json({ ok: false, error: 'สร้างนโยบายฉบับร่างไม่สำเร็จ' }, 503);
  }
};
