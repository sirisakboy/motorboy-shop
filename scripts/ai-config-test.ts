import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { migrateAIConfig } from '../src/lib/aiConfigMigration';
import type { AIConfig } from '../src/types/chat';

const legacyCredentialField = ['gemini', 'ApiKey'].join('');
const legacyModelField = ['gemini', 'Model'].join('');
const legacyConfig = {
  provider: 'legacy-provider',
  dialect: 'isan',
  [legacyCredentialField]: 'stale-secret-that-must-be-erased',
  [legacyModelField]: 'legacy-model',
} as unknown as AIConfig;

const migrated = migrateAIConfig(legacyConfig);
assert.ok(migrated, 'legacy settings should trigger one migration');
assert.equal(migrated.provider, 'gemini');
assert.equal(migrated.dialect, 'isan');
assert.equal(legacyCredentialField in migrated, false, 'legacy credentials must be removed');
assert.equal(legacyModelField in migrated, false, 'legacy model preference must be removed');
assert.equal(migrateAIConfig(migrated), null, 'current config should not be rewritten repeatedly');
assert.equal(legacyCredentialField in legacyConfig, true, 'migration should not mutate the caller’s object');

const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
const settings = readFileSync(new URL('../src/components/SettingsModal.tsx', import.meta.url), 'utf8');
assert.match(app, /migrateAIConfig\(aiConfig\)/, 'App must run the migration for existing browser data');
assert.doesNotMatch(settings, /<input[^>]*(?:type=["']password["']|(?:name|id)=["'][^"']*(?:api.?key|credential))/i, 'Settings must not expose a credential editor');

console.log('AI config migration: legacy credentials/models are erased once, current route is fixed, and Settings exposes no provider-key editor.');
