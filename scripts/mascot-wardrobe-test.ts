import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  DAILY_MASCOT_WARDROBE_IDS,
  MASCOT_WARDROBE_CATALOG,
  MASCOT_WARDROBE_STORAGE_KEY,
  SPECIAL_MASCOT_WARDROBE_IDS,
  chooseManualWardrobeLook,
  createDefaultWardrobeState,
  formatBangkokDate,
  getBangkokDateKey,
  readWardrobeState,
  resolveDailyWardrobe,
  setDailyWardrobeRotation,
  type WardrobeStorage,
} from '../src/services/mascotWardrobe';

class MemoryStorage implements WardrobeStorage {
  private values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
}

class BrokenStorage implements WardrobeStorage {
  getItem(): string | null { throw new Error('storage blocked'); }
  setItem(): void { throw new Error('storage blocked'); }
}

class WriteBlockedStorage implements WardrobeStorage {
  constructor(private readonly value: string | null) {}
  getItem() { return this.value; }
  setItem(): void { throw new Error('quota exceeded'); }
}

assert.equal(MASCOT_WARDROBE_CATALOG.length, 10, 'catalog must contain exactly ten local looks');
assert.equal(new Set(MASCOT_WARDROBE_CATALOG.map((look) => look.id)).size, 10, 'look IDs must be unique');
assert.equal(DAILY_MASCOT_WARDROBE_IDS.length, 7, 'daily preview pool must contain only looks 01–07');
assert.equal(MASCOT_WARDROBE_CATALOG[1].id, '02-racing-team-v2', 'new mascot version is outfit slot 02');
assert.equal(MASCOT_WARDROBE_CATALOG[1].mascotVersion, 'v2', 'look 02 is explicitly pinned to mascot v2');
assert.ok(MASCOT_WARDROBE_CATALOG.filter((look) => look.id !== '02-racing-team-v2').every((look) => look.mascotVersion === 'v1'));
assert.equal(SPECIAL_MASCOT_WARDROBE_IDS.length, 3, 'special looks 08–10 are separate from random rotation');
assert.ok(SPECIAL_MASCOT_WARDROBE_IDS.every((id) => !DAILY_MASCOT_WARDROBE_IDS.includes(id)));
assert.equal(MASCOT_WARDROBE_CATALOG.filter((look) => look.review === 'needs-review').length, 3, 'artifacts with known visual issues must remain flagged');

const dateBeforeBangkokMidnight = new Date('2026-11-12T16:59:59.000Z');
const dateAtBangkokMidnight = new Date('2026-11-12T17:00:00.000Z');
assert.equal(getBangkokDateKey(dateBeforeBangkokMidnight), '2026-11-12');
assert.equal(getBangkokDateKey(dateAtBangkokMidnight), '2026-11-13');
assert.match(formatBangkokDate(dateAtBangkokMidnight), /2569/, 'Thai date label should use Buddhist year');

const storage = new MemoryStorage();
const initial = readWardrobeState(storage);
assert.equal(initial.storageAvailable, true);
assert.equal(initial.persisted, false);
assert.equal(initial.state.locked, true, 'default is fail-closed and manually locked');
assert.equal(initial.state.dailyRotationEnabled, false, 'rotation is off by default');
assert.deepEqual(initial.state, createDefaultWardrobeState());

const legacyStorage = new MemoryStorage();
legacyStorage.setItem(MASCOT_WARDROBE_STORAGE_KEY, JSON.stringify({
  ...createDefaultWardrobeState(),
  selectedLookId: '02-long-sleeve-pro',
  manualLookId: '02-long-sleeve-pro',
}));
const migratedLegacy = readWardrobeState(legacyStorage);
assert.equal(migratedLegacy.selectedLookId, '02-racing-team-v2', 'old slot-02 state should migrate to the new candidate');
assert.ok(!legacyStorage.getItem(MASCOT_WARDROBE_STORAGE_KEY)?.includes('02-long-sleeve-pro'));

const legacyAutoStorage = new MemoryStorage();
legacyAutoStorage.setItem(MASCOT_WARDROBE_STORAGE_KEY, JSON.stringify({
  ...createDefaultWardrobeState(),
  selectedLookId: '02-long-sleeve-pro',
  manualLookId: null,
  locked: false,
  dailyRotationEnabled: true,
  rotationDate: '2026-11-11',
  lastAutoLookId: '02-long-sleeve-pro',
}));
const migratedLegacyAuto = readWardrobeState(legacyAutoStorage);
assert.equal(migratedLegacyAuto.selectedLookId, '02-racing-team-v2');
assert.equal(migratedLegacyAuto.state.dailyRotationEnabled, false, 'legacy v2 auto state should be frozen instead of claiming a one-look rotation');
assert.equal(migratedLegacyAuto.state.manualLookId, '02-racing-team-v2');
assert.equal(migratedLegacyAuto.state.locked, true);

const manuallySelected = chooseManualWardrobeLook(storage, '10-mourning');
assert.equal(manuallySelected.selectedLookId, '10-mourning', 'special looks can be previewed manually');
assert.equal(manuallySelected.state.locked, true);
assert.equal(manuallySelected.state.dailyRotationEnabled, false);
assert.equal(manuallySelected.persisted, true);

const firstAuto = setDailyWardrobeRotation(storage, true, '2026-11-12', () => 0.5);
assert.equal(firstAuto.storageAvailable, true);
assert.equal(firstAuto.persisted, true);
assert.ok(DAILY_MASCOT_WARDROBE_IDS.includes(firstAuto.selectedLookId));
assert.equal(MASCOT_WARDROBE_CATALOG.find((look) => look.id === firstAuto.selectedLookId)?.mascotVersion, 'v1', 'daily rotation must stay within the selected mascot version');
assert.equal(firstAuto.state.locked, false);
assert.equal(firstAuto.state.manualLookId, null);

let randomCalls = 0;
const sameDay = resolveDailyWardrobe(storage, '2026-11-12', () => { randomCalls += 1; return 0; });
assert.equal(sameDay.selectedLookId, firstAuto.selectedLookId, 'reloads on the same date keep the same look');
assert.equal(randomCalls, 0, 'same-day resolution must not reroll');

const nextDay = resolveDailyWardrobe(storage, '2026-11-13', () => 0);
assert.notEqual(nextDay.selectedLookId, firstAuto.selectedLookId, 'two consecutive daily looks must not repeat');
assert.ok(DAILY_MASCOT_WARDROBE_IDS.includes(nextDay.selectedLookId), 'automatic selection must stay in the normal pool');
assert.equal(MASCOT_WARDROBE_CATALOG.find((look) => look.id === nextDay.selectedLookId)?.mascotVersion, 'v1', 'a day change must not switch mascot versions');

const v2Storage = new MemoryStorage();
chooseManualWardrobeLook(v2Storage, '02-racing-team-v2');
const blockedV2Rotation = setDailyWardrobeRotation(v2Storage, true, '2026-11-12', () => 0.5);
assert.equal(blockedV2Rotation.selectedLookId, '02-racing-team-v2');
assert.equal(blockedV2Rotation.state.dailyRotationEnabled, false, 'single-look mascot v2 must not be presented as a rotating wardrobe');
assert.match(blockedV2Rotation.message ?? '', /เพียงชุดเดียว/);

const frozen = setDailyWardrobeRotation(storage, false, '2026-11-13', () => { throw new Error('must not reroll'); });
assert.equal(frozen.state.locked, true);
assert.equal(frozen.state.dailyRotationEnabled, false);
assert.equal(frozen.state.manualLookId, frozen.selectedLookId, 'turning rotation off freezes the currently visible outfit');

const manualAfterAuto = chooseManualWardrobeLook(storage, '08-thai-traditional');
const noAutoOverride = resolveDailyWardrobe(storage, '2026-11-14', () => { throw new Error('manual lock must block random selection'); });
assert.equal(noAutoOverride.selectedLookId, '08-thai-traditional');
assert.equal(manualAfterAuto.state.locked, true);

const broken = new BrokenStorage();
let brokenRandomCalls = 0;
const failedResolution = resolveDailyWardrobe(broken, '2026-11-12', () => { brokenRandomCalls += 1; return 0.5; });
assert.equal(failedResolution.storageAvailable, false);
assert.equal(failedResolution.selectedLookId, createDefaultWardrobeState().selectedLookId);
assert.equal(brokenRandomCalls, 0, 'storage failure must fail closed without selecting a random look');
const failedRotation = setDailyWardrobeRotation(broken, true, '2026-11-12', () => { brokenRandomCalls += 1; return 0.5; });
assert.equal(failedRotation.state.dailyRotationEnabled, false);
assert.equal(brokenRandomCalls, 0);

const blockedEnable = setDailyWardrobeRotation(new WriteBlockedStorage(null), true, '2026-11-12', () => 0.7);
assert.equal(blockedEnable.state.dailyRotationEnabled, false, 'a failed save must not leave rotation armed');
assert.equal(blockedEnable.state.locked, true);
assert.equal(blockedEnable.persisted, false);
const staleAutoState = {
  ...createDefaultWardrobeState(),
  manualLookId: null,
  locked: false,
  dailyRotationEnabled: true,
  rotationDate: '2026-11-11',
  lastAutoLookId: '01-shorts-daywear',
};
const blockedReroll = resolveDailyWardrobe(new WriteBlockedStorage(JSON.stringify(staleAutoState)), '2026-11-12', () => 0.7);
assert.equal(blockedReroll.selectedLookId, '01-shorts-daywear', 'failed persistence must keep the old visible look');
assert.equal(blockedReroll.state.locked, true);
assert.equal(blockedReroll.state.dailyRotationEnabled, false);

const corrupt = new MemoryStorage();
corrupt.setItem(MASCOT_WARDROBE_STORAGE_KEY, JSON.stringify({ version: 1, selectedLookId: 'remote-look', locked: false, dailyRotationEnabled: true }));
let corruptRandomCalls = 0;
const corruptResult = resolveDailyWardrobe(corrupt, '2026-11-12', () => { corruptRandomCalls += 1; return 0.4; });
assert.equal(corruptResult.storageAvailable, false, 'unknown/tampered config is not trusted');
assert.equal(corruptResult.state.dailyRotationEnabled, false);
assert.equal(corruptRandomCalls, 0);

const assetManifestPath = path.resolve('src/assets/mascotWardrobe.ts');
const assetManifest = readFileSync(assetManifestPath, 'utf8');
const managerSource = readFileSync(path.resolve('src/components/mascot/MascotWardrobeManager.tsx'), 'utf8');
const selectorSource = readFileSync(path.resolve('src/services/mascotWardrobe.ts'), 'utf8');
assert.doesNotMatch(managerSource, /\b(?:fetch|XMLHttpRequest|WebSocket)\s*\(/, 'lookbook UI must not make remote calls');
assert.doesNotMatch(selectorSource, /\b(?:fetch|XMLHttpRequest|WebSocket)\s*\(/, 'selector must stay local-only');
const localAssetImports = [...assetManifest.matchAll(/from ['"]\.\/images\/mascot\/wardrobe\/([^'"]+)['"]/g)].map((match) => match[1]);
assert.equal(localAssetImports.length, 10, 'all ten asset references must be bundled local files');
assert.ok(!/https?:\/\//i.test(assetManifest), 'wardrobe assets must not use remote URLs');
for (const name of localAssetImports) {
  assert.ok(existsSync(path.resolve('src/assets/images/mascot/wardrobe', name)), `missing bundled asset: ${name}`);
}

console.log('RCMB wardrobe: 10 local assets, local-only settings, Bangkok day key, lock and no-repeat rotation — PASS');
