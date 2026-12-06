import { onRequestGet as getPolicies, onRequestPost as createPolicy } from '../functions/api/internal/pricing/policies';
import { onRequestGet as getCosts, onRequestPost as createCost } from '../functions/api/internal/pricing/costs';
import { onRequestPost as createParameter } from '../functions/api/internal/pricing/parameters';

type AnyRow = Record<string, any>;
class FakeStatement {
  constructor(private sql: string, private args: any[], private db: FakeD1) {}
  bind(...args: any[]) { return new FakeStatement(this.sql, args, this.db); }
  async first(): Promise<AnyRow | null> {
    if (this.sql.includes('COALESCE(MAX(version)')) return { version: 0 };
    if (this.sql.includes('SELECT status, province_code')) return { status: this.db.policyStatus, provinceCode: 'TH-XX', districtCode: null };
    if (this.sql.includes('SELECT status FROM pricing_policy_versions')) {
      return this.db.policyStatus ? { status: this.db.policyStatus } : null;
    }
    return null;
  }
  async all() { return { results: [] }; }
  async run() { this.db.statements.push({ sql: this.sql, args: this.args }); return { success: true }; }
}
class FakeD1 {
  statements: Array<{sql:string;args:any[]}> = [];
  batches: any[][] = [];
  policyStatus: string | null = 'draft';
  prepare(sql: string) { return new FakeStatement(sql, [], this); }
  async batch(stmts: FakeStatement[]) {
    this.batches.push(stmts as any[]);
    for (const statement of stmts) await statement.run();
    return [];
  }
}
function context(env: any, method: string, path: string, body?: unknown, token?: string) {
  const headers: Record<string,string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  return {
    request: new Request('https://shop.example.com' + path, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
    }),
    env, params: {}, next: async () => new Response('next'), waitUntil: () => {},
  } as any;
}
function check(name: string, condition: boolean) {
  if (!condition) throw new Error('FAIL: ' + name);
  console.log('PASS:', name);
}
const token = 'test-token-that-is-long-enough-123456';
const db = new FakeD1();
const env = { DB: db, SHOP_PRICING_API_TOKEN: token };

const noSecret = await getPolicies(context({ DB: db }, 'GET', '/api/internal/pricing/policies'));
check('missing server token fails closed with 503', noSecret.status === 503);
const noAuth = await getPolicies(context(env, 'GET', '/api/internal/pricing/policies'));
check('missing bearer token rejected', noAuth.status === 401);
const wrongAuth = await getPolicies(context(env, 'GET', '/api/internal/pricing/policies', undefined, 'wrong-token-value-which-is-long-enough'));
check('wrong bearer token rejected', wrongAuth.status === 401);
const validAuth = await getPolicies(context(env, 'GET', '/api/internal/pricing/policies', undefined, token));
check('valid bearer token accepted', validAuth.status === 200);

const badScope = await createPolicy(context(env, 'POST', '/api/internal/pricing/policies', {
  profileName: 'Invalid scope', effectiveFrom: '2026-12-04', districtCode: 'D01',
}, token));
check('district without province rejected', badScope.status === 400);

const policyResponse = await createPolicy(context(env, 'POST', '/api/internal/pricing/policies', {
  profileName: 'MotorBoy draft', effectiveFrom: '2026-12-04', provinceCode: 'TH-XX',
  sourceSummary: 'test only',
}, token));
const policyBody = await policyResponse.json() as any;
check('valid policy is created as draft only', policyResponse.status === 201 && policyBody.policy.status === 'draft');
check('policy and audit are written in one D1 batch', db.batches.at(-1)?.length === 2);

const invalidCost = await createCost(context(env, 'POST', '/api/internal/pricing/costs', {
  policyVersionId: policyBody.policy.id, costKey: 'electricity',
  periodStart: '2026-11-01', periodEnd: '2026-11-30', amountSatang: -1,
  allocationBasis: 'billable_minutes', sourceKind: 'shop_bill', sourceReference: 'bill-1',
}, token));
check('negative expense rejected', invalidCost.status === 400);

const missingEvidence = await createCost(context(env, 'POST', '/api/internal/pricing/costs', {
  policyVersionId: policyBody.policy.id, costKey: 'electricity',
  periodStart: '2026-11-01', periodEnd: '2026-11-30', amountSatang: 12000,
  allocationBasis: 'billable_minutes', sourceKind: 'shop_bill',
}, token));
check('bill expense requires source reference', missingEvidence.status === 400);

const badParameter = await createParameter(context(env, 'POST', '/api/internal/pricing/parameters', {
  policyVersionId: policyBody.policy.id, parameterKey: 'vat_rate_bps',
  valueScaled: 700, valueScale: 10000, unit: 'bps', scope: 'national',
  sourceKind: 'estimate', sourceName: 'unverified estimate', confidence: 'verified',
  effectiveFrom: '2026-12-04',
}, token));
check('estimate cannot be marked verified', badParameter.status === 400);

const parameterResponse = await createParameter(context(env, 'POST', '/api/internal/pricing/parameters', {
  policyVersionId: policyBody.policy.id, parameterKey: 'vat_rate_bps',
  valueScaled: 700, valueScale: 10000, unit: 'bps', scope: 'national',
  sourceKind: 'official', sourceName: 'Revenue Department',
  sourceUrl: 'https://www.rd.go.th/english/6043.html', confidence: 'verified',
  effectiveFrom: '2026-12-04',
}, token));
const parameterBody = await parameterResponse.json() as any;
check('official parameter with source is recorded', parameterResponse.status === 201 && parameterBody.parameter.confidence === 'verified');
check('parameter and audit are written in one D1 batch', db.batches.at(-1)?.length === 2);

const costResponse = await createCost(context(env, 'POST', '/api/internal/pricing/costs', {
  policyVersionId: policyBody.policy.id, costKey: 'electricity',
  periodStart: '2026-11-01', periodEnd: '2026-11-30', amountSatang: 12000,
  allocationBasis: 'billable_minutes', sourceKind: 'shop_bill', sourceReference: 'bill-1',
}, token));
const costBody = await costResponse.json() as any;
check('valid cost is recorded but not marked verified', costResponse.status === 201 && costBody.verified === false);
check('cost and audit are written in one D1 batch', db.batches.at(-1)?.length === 2);

db.policyStatus = 'active';
const activeCost = await createCost(context(env, 'POST', '/api/internal/pricing/costs', {
  policyVersionId: policyBody.policy.id, costKey: 'water',
  periodStart: '2026-11-01', periodEnd: '2026-11-30', amountSatang: 100,
  allocationBasis: 'manual', sourceKind: 'user_input',
}, token));
check('active policy is immutable through cost API', activeCost.status === 409);

console.log('Pricing API: 15 checks passed');
