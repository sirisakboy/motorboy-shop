import assert from 'node:assert/strict';
import { AI_TIER_RANK_ORDER, personaForMeta } from '../src/lib/aiTierPersona';

const gemini = personaForMeta({ source: 'gemini' });
assert.equal(gemini.rank, 1);
assert.equal(gemini.poseKey, 'gemini');
assert.match(gemini.note, /GEMINI_API_KEY.*เซิร์ฟเวอร์/);

for (const source of ['offline_isan', 'offline_fallback', 'obsolete-provider', 'backup_ai', 'unknown']) {
  const persona = personaForMeta({ source });
  assert.equal(persona.rank, 2, `${source} must not be presented as an online chat provider`);
  assert.equal(persona.poseKey, 'offline', `${source} must map to Local-0.1 fallback`);
}

const mediaFallback = personaForMeta({ source: 'offline_isan', mediaAnalyzed: false });
assert.equal(mediaFallback.poseKey, 'offline-media');
assert.match(mediaFallback.note, /ดูภาพไม่ได้.*ไฟล์เสียงไม่ส่งให้แชท/);

assert.deepEqual(AI_TIER_RANK_ORDER, [
  { source: 'gemini', rank: 1 },
  { source: 'offline_isan', rank: 2 },
]);

console.log('AI persona regression: passed');
