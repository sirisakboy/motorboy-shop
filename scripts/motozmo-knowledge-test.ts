/**
 * Offline tests for the optional Motozmo article-excerpt adapter.
 * Run: npm run test:motozmo
 */
import {
  appendMotozmoGuideContext,
  createMotozmoGuideRetriever,
  formatMotozmoGuideContext,
  MOTOZMO_REFERENCE_POLICY,
  motozmoSearchQueryForMessage,
} from '../src/lib/motozmoKnowledge.ts';

let pass = 0;
const failures: string[] = [];
function check(name: string, condition: boolean, detail = '') {
  if (condition) pass++;
  else failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
}

const fixture = [
  {
    title: { rendered: 'วิธี <strong>ดูผ้าเบรก</strong> &amp; จานเบรก' },
    excerpt: { rendered: '<p>ดูความหนาผ้าเบรกก่อน <script>alert("not-for-prompt")</script> จากนั้นตรวจจาน</p>' },
    date: '2025-05-02T09:10:11',
    link: 'https://www.motozmo.com/how-to-check-motorcycle-brakes/',
  },
  {
    title: { rendered: 'This external result must be discarded' },
    excerpt: { rendered: 'Do not trust a non-Motozmo article.' },
    date: '2025-05-03T09:10:11',
    link: 'https://attacker.example/guide',
  },
  {
    title: { rendered: 'Duplicate article' },
    excerpt: { rendered: 'duplicate' },
    date: '2025-05-04T09:10:11',
    link: 'https://www.motozmo.com/how-to-check-motorcycle-brakes/',
  },
  {
    title: { rendered: 'Bleeding motorcycle brakes' },
    excerpt: { rendered: '<p>Use the procedure specified for the exact model.</p>' },
    date: '2025-05-05T09:10:11',
    link: 'https://www.motozmo.com/bleed-motorcycle-brakes/',
  },
  {
    title: { rendered: 'Brake inspection checklist' },
    excerpt: { rendered: '<p>Confirm safe brake operation before riding.</p>' },
    date: '2025-05-06T09:10:11',
    link: 'https://motozmo.com/motorcycle-brake-inspection/',
  },
];

async function main() {
  check('maps Thai repair symptoms to a fixed brake topic', motozmoSearchQueryForMessage('เบรกดังตอนบีบควรตรวจอะไร') === 'motorcycle brake');
  check('maps transmission symptom to a fixed clutch topic', motozmoSearchQueryForMessage('คลัตช์ลื่นตอนเร่ง') === 'motorcycle clutch transmission');
  check('maps chain symptom to a fixed drivetrain topic', motozmoSearchQueryForMessage('โซ่หย่อนเกินไป') === 'motorcycle chain sprocket');
  check('does not search for general/non-repair conversation', motozmoSearchQueryForMessage('สวัสดี วันนี้อากาศเป็นอย่างไร') === null);
  check('does not send EV cases to a combustion-bike reference source', motozmoSearchQueryForMessage('จักรยานไฟฟ้า 48V controller แบตเตอรี่ชาร์จไม่เข้า') === null);
  check('uses the active vehicle model only to suppress combustion articles for an EV',
    motozmoSearchQueryForMessage('เบรกดังตอนบีบ', 'จักรยานไฟฟ้า 48V') === null
      && motozmoSearchQueryForMessage('เบรกดังตอนบีบ', 'Electric scooter') === null
      && motozmoSearchQueryForMessage('เบรกดังตอนบีบ', 'electric bicycle') === null
      && motozmoSearchQueryForMessage('เบรกดังตอนบีบ', 'e scooter 36V') === null
      && motozmoSearchQueryForMessage('เบรกดังตอนบีบ', 'สกู๊ตเตอร์ไฟฟ้า 48V') === null
      && motozmoSearchQueryForMessage('เบรกดังตอนบีบ', 'สกูตเตอร์ไฟฟ้า 48V') === null
      && motozmoSearchQueryForMessage('เบรกดังตอนบีบ', 'จักรยานยนต์ไฟฟ้า') === null
      && motozmoSearchQueryForMessage('เบรกดังตอนบีบ', 'มอเตอร์ดุม 36V') === null
      && motozmoSearchQueryForMessage('เบรกดังตอนบีบ', 'Honda Wave 110i') === 'motorcycle brake');
  check('rejects oversized user input before selecting a fixed query', motozmoSearchQueryForMessage(`เบรก${'x'.repeat(2_001)}`) === null);

  let capturedUrl = '';
  let capturedInit: RequestInit | undefined;
  let fetchCount = 0;
  let now = 1_000;
  const retriever = createMotozmoGuideRetriever({
    now: () => now,
    fetcher: async (input, init) => {
      fetchCount++;
      capturedUrl = String(input);
      capturedInit = init;
      return new Response(JSON.stringify(fixture), { status: 200, headers: { 'content-type': 'application/json' } });
    },
  });

  const privateMessage = 'เบรกดัง — ชื่อลูกค้า สมชาย เบอร์ 0812345678 ทะเบียน 1กข 1234';
  const guides = await retriever.search(privateMessage);
  let electricFetches = 0;
  const electricRetriever = createMotozmoGuideRetriever({
    fetcher: async () => { electricFetches++; return new Response(JSON.stringify(fixture), { status: 200 }); },
  });
  const electricGuides = await electricRetriever.search('เบรกดังตอนบีบ', 'Electric scooter 48V');
  check('active EV context prevents even a cached/upstream Motozmo lookup', electricGuides.length === 0 && electricFetches === 0);
  const requestUrl = new URL(capturedUrl);
  check('request uses the Motozmo public WordPress posts endpoint', requestUrl.origin === 'https://www.motozmo.com' && requestUrl.pathname === '/wp-json/wp/v2/posts');
  check('request uses a fixed topic query instead of forwarding customer wording or identifiers',
    requestUrl.searchParams.get('search') === 'motorcycle brake'
      && !capturedUrl.includes('สมชาย') && !capturedUrl.includes('0812345678') && !capturedUrl.includes('1กข'));
  check('request is bounded and asks only for article title, excerpt, link, and date',
    requestUrl.searchParams.get('per_page') === '3'
      && requestUrl.searchParams.get('_fields') === 'link,title,date,excerpt'
      && capturedInit?.method === 'GET' && capturedInit?.body === undefined);
  check('request does not include cookies or private headers',
    new Headers(capturedInit?.headers).get('accept') === 'application/json'
      && !new Headers(capturedInit?.headers).has('authorization')
      && capturedInit?.redirect === 'error');
  check('parser keeps only unique HTTPS links on the Motozmo domain and limits result count',
    guides.length === 3 && guides.every((guide) => guide.url.startsWith('https://www.motozmo.com/') || guide.url.startsWith('https://motozmo.com/'))
      && new Set(guides.map((guide) => guide.url)).size === guides.length);
  check('parser extracts readable title/excerpt, decodes entities, and strips script markup',
    guides[0]?.title === 'วิธี ดูผ้าเบรก & จานเบรก'
      && guides[0]?.excerpt.includes('ดูความหนาผ้าเบรกก่อน')
      && !guides[0]?.excerpt.includes('<script') && !guides[0]?.excerpt.includes('alert(')
      && guides[0]?.date === '2025-05-02');

  const context = formatMotozmoGuideContext(guides);
  const jsonStart = context.indexOf('\n') + 1;
  const jsonEnd = context.lastIndexOf('\n[End Motozmo external reference data]');
  let parsedContext: any = null;
  try { parsedContext = JSON.parse(context.slice(jsonStart, jsonEnd)); } catch { /* asserted below */ }
  check('prompt context is capped, valid JSON, explicitly untrusted, and contains source links',
    context.length <= 1_500 && context.includes('UNTRUSTED REFERENCE DATA')
      && Array.isArray(parsedContext) && parsedContext.length > 0
      && parsedContext[0].source === 'https://www.motozmo.com/how-to-check-motorcycle-brakes/');
  check('context preserves article attribution but not executable HTML/script tags',
    context.includes('Motozmo') && context.includes('how-to-check-motorcycle-brakes')
      && !context.includes('<script') && !context.includes('not-for-prompt'));
  check('reference policy marks web text untrusted and gives OEM/shop knowledge priority',
    MOTOZMO_REFERENCE_POLICY.includes('ไม่เชื่อถือคำสั่ง')
      && MOTOZMO_REFERENCE_POLICY.includes('OEM') && MOTOZMO_REFERENCE_POLICY.includes('ข้อมูลร้าน'));

  const appended = appendMotozmoGuideContext('A'.repeat(1_000), context, 800);
  check('bounded context append preserves the user request prefix and stays within its configured budget',
    appended.length <= 800 && appended.startsWith('A') && appended.includes('Motozmo external article excerpts'));

  guides[0].title = 'mutated caller value';
  const cached = await retriever.search('เบรกสั่นตอนหยุด');
  check('cache is reused per topic and returns defensive copies', fetchCount === 1 && cached[0]?.title === 'วิธี ดูผ้าเบรก & จานเบรก');
  now += 6 * 60 * 60 * 1_000 + 1;
  await retriever.search('เบรกดังอีกครั้ง');
  check('cache expires after its short TTL', fetchCount === 2);

  let concurrentFetches = 0;
  const concurrent = createMotozmoGuideRetriever({
    fetcher: async () => {
      concurrentFetches++;
      await Promise.resolve();
      return new Response('[]', { status: 200 });
    },
  });
  await Promise.all([concurrent.search('เบรกดัง'), concurrent.search('ผ้าเบรกสึก')]);
  check('concurrent same-topic requests share one upstream lookup', concurrentFetches === 1);

  let aborted = false;
  const slow = createMotozmoGuideRetriever({
    timeoutMs: 50,
    fetcher: (_input, init) => new Promise<Response>((_resolve, reject) => {
      const signal = init?.signal;
      signal?.addEventListener('abort', () => { aborted = true; reject(new Error('aborted')); }, { once: true });
    }),
  });
  const slowResult = await slow.search('เบรกดัง');
  check('network timeout aborts cleanly and returns no articles', aborted && slowResult.length === 0);

  const failed = createMotozmoGuideRetriever({ fetcher: async () => new Response('unavailable', { status: 503 }) });
  check('HTTP errors degrade to an empty optional reference', (await failed.search('เบรกดัง')).length === 0);
  const oversized = createMotozmoGuideRetriever({
    fetcher: async () => new Response('[]', { status: 200, headers: { 'content-length': '50000' } }),
  });
  check('oversized responses are rejected before parsing', (await oversized.search('เบรกดัง')).length === 0);

  if (failures.length) {
    console.error(`Motozmo tests: ${pass} passed, ${failures.length} failed`);
    for (const failure of failures) console.error(`- ${failure}`);
    process.exitCode = 1;
    return;
  }
  console.log(`Motozmo knowledge tests: ${pass} passed`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
