import assert from 'node:assert/strict';
import { GEMINI_API_ROOT, generateGeminiContent } from '../src/lib/geminiApi';
import { diagnoseGeminiFailure } from '../src/lib/geminiDiagnostics';
import { testGeminiConnection } from '../src/lib/geminiProbe';

const apiKey = `AIza${'a'.repeat(35)}`;
let capturedUrl = '';
let capturedInit: RequestInit | undefined;
const successFetcher: typeof fetch = async (input, init) => {
  capturedUrl = String(input);
  capturedInit = init;
  return new Response(JSON.stringify({
    modelVersion: 'gemini-helium-test-version',
    usageMetadata: {
      promptTokenCount: 7,
      candidatesTokenCount: 3,
      thoughtsTokenCount: 2,
      totalTokenCount: 12,
      cachedContentTokenCount: 50,
      malicious: -1,
    },
    candidates: [{ content: { parts: [{ text: ' Gemini answer ' }] } }],
  }), { status: 200, headers: { 'content-type': 'application/json' } });
};

const result = await generateGeminiContent({
  apiKey,
  model: 'gemini-helium',
  systemInstruction: 'You are a careful mechanic assistant.',
  userText: 'Why does the brake squeak?',
  inlineData: [{ mimeType: 'image/png', data: 'aGVsbG8=' }],
  timeoutMs: 1_000,
  thinkingLevel: 'LOW',
  fetcher: successFetcher,
});
assert.deepEqual(result, {
  text: 'Gemini answer',
  model: 'gemini-helium',
  modelVersion: 'gemini-helium-test-version',
  usageMetadata: { promptTokenCount: 7, candidatesTokenCount: 3, thoughtsTokenCount: 2, totalTokenCount: 12 },
});
assert.equal(capturedUrl, `${GEMINI_API_ROOT}/gemini-helium:generateContent`);
assert.equal(capturedUrl.includes(apiKey), false, 'the key must never be placed in the URL');
assert.equal(new URL(capturedUrl).search, '', 'the key must not be sent as a query parameter');
assert.equal(new Headers(capturedInit?.headers).get('x-goog-api-key'), apiKey, 'the key is sent only as an API header');
const requestBody = JSON.parse(String(capturedInit?.body));
assert.equal(requestBody.systemInstruction.parts[0].text, 'You are a careful mechanic assistant.');
assert.equal(requestBody.contents[0].parts[0].text, 'Why does the brake squeak?');
assert.deepEqual(requestBody.contents[0].parts[1].inlineData, { mimeType: 'image/png', data: 'aGVsbG8=' });
assert.equal(requestBody.generationConfig.thinkingConfig.thinkingLevel, 'LOW');
assert.equal(requestBody.generationConfig.maxOutputTokens, 700);
assert.equal(Object.hasOwn(requestBody.generationConfig, 'temperature'), false, 'Helium requests must omit deprecated temperature config');
assert.equal(Object.hasOwn(requestBody.generationConfig, 'topP'), false, 'Helium requests must omit deprecated topP config');
assert.equal(Object.hasOwn(requestBody.generationConfig, 'topK'), false, 'Helium requests must omit deprecated topK config');

assert.equal(result.usageMetadata?.totalTokenCount, 12, 'provider usage metadata should be exposed when present');

for (const status of [404, 429]) {
  const probeUrls: string[] = [];
  let probeBody: any = null;
  const probe = await testGeminiConnection(apiKey, async (input, init) => {
    probeUrls.push(String(input));
    probeBody = JSON.parse(String(init?.body));
    return new Response(JSON.stringify({ error: { message: `upstream ${status}` } }), { status });
  });
  assert.equal(probe.ok, false);
  assert.equal(probe.model, 'gemini-helium');
  assert.equal(probe.code, status === 404 ? 'model_unavailable' : 'quota_or_rate_limit');
  assert.equal(probeUrls.length, 1, `HTTP ${status} must fall through without trying a different Gemini model`);
  assert.match(probeUrls[0], /gemini-helium:generateContent$/);
  assert.equal(probeBody.generationConfig.maxOutputTokens, 8);
  assert.equal(probeBody.generationConfig.thinkingConfig.thinkingLevel, 'MINIMAL');
  assert.equal(Object.hasOwn(probeBody.generationConfig, 'temperature'), false);
  assert.equal(Object.hasOwn(probeBody.generationConfig, 'topP'), false);
  assert.equal(Object.hasOwn(probeBody.generationConfig, 'topK'), false);
}

let fetchCalls = 0;
await assert.rejects(
  generateGeminiContent({ apiKey: '', model: 'gemini-helium', userText: 'test', timeoutMs: 100, fetcher: async () => {
    fetchCalls++;
    return new Response('{}');
  } }),
  /GEMINI_API_KEY is not configured/,
);
assert.equal(fetchCalls, 0, 'an empty server key must fail before network access');

await assert.rejects(
  generateGeminiContent({ apiKey, model: 'bad/model', userText: 'test', timeoutMs: 100, fetcher: successFetcher }),
  /Invalid Gemini model ID/,
);
await assert.rejects(
  generateGeminiContent({ apiKey, model: 'gemini-helium', userText: '', timeoutMs: 100, fetcher: successFetcher }),
  /no text or media/,
);
await assert.rejects(
  generateGeminiContent({
    apiKey,
    model: 'gemini-helium',
    userText: 'inspect',
    inlineData: [{ mimeType: 'text/plain', data: 'aGVsbG8=' }],
    timeoutMs: 100,
    fetcher: successFetcher,
  }),
  /image\/\* or audio\/\*/,
);

const errorFetcher: typeof fetch = async () => new Response(JSON.stringify({ error: { message: 'quota exceeded' } }), { status: 429 });
await assert.rejects(
  generateGeminiContent({ apiKey, model: 'gemini-helium', userText: 'test', timeoutMs: 100, fetcher: errorFetcher }),
  (error: any) => error instanceof Error && /Gemini API 429: quota exceeded/.test(error.message) && !error.message.includes(apiKey),
);
for (const status of [400, 403, 500, 503]) {
  let calls = 0;
  await assert.rejects(
    generateGeminiContent({
      apiKey,
      model: 'gemini-helium',
      userText: 'test',
      timeoutMs: 100,
      fetcher: async () => {
        calls++;
        return new Response(JSON.stringify({ error: { message: `upstream ${status}` } }), { status });
      },
    }),
    new RegExp(`Gemini API ${status}`),
  );
  assert.equal(calls, 1, `HTTP ${status} must be reported to the caller after one request`);
}

let timeoutSignal: AbortSignal | null = null;
const hangingFetcher: typeof fetch = async (_input, init) => {
  timeoutSignal = init?.signal as AbortSignal;
  return await new Promise<Response>(() => undefined);
};
await assert.rejects(
  generateGeminiContent({ apiKey, model: 'gemini-helium', userText: 'test', timeoutMs: 10, fetcher: hangingFetcher }),
  /timed out after 10ms/,
);
assert.equal(timeoutSignal?.aborted, true, 'timeout must abort the in-flight request');

const rejectedKey = diagnoseGeminiFailure(new Error('Gemini API 403: PRIVATE_PROVIDER_DETAIL'));
assert.equal(rejectedKey.code, 'credentials_or_permissions');
assert.match(rejectedKey.message, /HTTP 403/);
assert.doesNotMatch(JSON.stringify(rejectedKey), /PRIVATE_PROVIDER_DETAIL|AIza/);
const invalidGoogleKey = diagnoseGeminiFailure(new Error('Gemini API 400: API key not valid. Please pass a valid API key. PRIVATE_PROVIDER_DETAIL'));
assert.equal(invalidGoogleKey.code, 'credentials_or_permissions', 'Google commonly reports an invalid key as HTTP 400');
assert.match(invalidGoogleKey.nextStep || '', /ไม่ต้องส่ง key/);
assert.doesNotMatch(JSON.stringify(invalidGoogleKey), /PRIVATE_PROVIDER_DETAIL|API key not valid|AIza/);
assert.equal(diagnoseGeminiFailure(new Error('Gemini API 400: invalid JSON payload')).code, 'invalid_request');
assert.equal(diagnoseGeminiFailure(new Error('Gemini API 429: quota')).code, 'quota_or_rate_limit');
assert.equal(diagnoseGeminiFailure(new Error('Gemini API 404: model not found')).code, 'model_unavailable');
assert.equal(diagnoseGeminiFailure(new Error('Gemini request timed out after 12000ms')).code, 'timeout');
assert.equal(diagnoseGeminiFailure(new Error('fetch failed: ENOTFOUND')).code, 'network_error');
assert.equal(diagnoseGeminiFailure(new Error('GEMINI_API_KEY is not configured')).code, 'not_configured');

console.log('Gemini API client: server-only header key, Helium text/vision payload, no Gemini model retry, thinking config, diagnostics, token metadata, and abort timeout passed.');
