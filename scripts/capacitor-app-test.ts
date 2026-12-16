import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { apiUrl } from '../src/lib/apiUrl';
import { onRequest } from '../functions/_middleware';

assert.equal(
  apiUrl('/api/chat', 'https://motorboy-shop.pages.dev'),
  'https://motorboy-shop.pages.dev/api/chat',
  'Capacitor API calls should target the live Pages API',
);
assert.equal(
  apiUrl('/api/cloud-sync/pull?inventory=1', 'https://motorboy-shop.pages.dev'),
  'https://motorboy-shop.pages.dev/api/cloud-sync/pull?inventory=1',
);
assert.equal(apiUrl('/api/health', ''), '/api/health', 'the web build remains same-origin');
assert.equal(apiUrl('/icons/icon-512.png', 'https://motorboy-shop.pages.dev'), '/icons/icon-512.png');
assert.equal(apiUrl('https://example.com/api/health', 'https://motorboy-shop.pages.dev'), 'https://example.com/api/health');

const temp = await mkdtemp(join(tmpdir(), 'motorboy-capacitor-sync-'));
try {
  const dist = join(temp, 'dist');
  const publicDir = join(temp, 'android/app/src/main/assets/public');
  const android = join(temp, 'android');
  const assetDir = join(dist, 'assets');
  await mkdir(assetDir, { recursive: true });
  await mkdir(join(android, 'app/src/main/assets'), { recursive: true });
  await writeFile(join(temp, 'package.json'), await readFile(join(process.cwd(), 'package.json')));
  await writeFile(join(dist, 'index.html'), '<!doctype html><title>Shine</title>');
  await writeFile(join(assetDir, 'app.js'), 'const API_ORIGIN="https://motorboy-shop.pages.dev";');
  await writeFile(join(android, 'app/src/main/assets/capacitor.config.json'), JSON.stringify({ appId: 'com.motorboy.rcmb.shine', server: { androidScheme: 'https' } }));
  await writeFile(join(android, 'app/src/main/assets/capacitor.plugins.json'), JSON.stringify([
    { pkg: '@capacitor/app' }, { pkg: '@capacitor/browser' }, { pkg: '@capacitor/camera' },
    { pkg: '@capacitor/clipboard' }, { pkg: '@capacitor/device' }, { pkg: '@capacitor/filesystem' },
    { pkg: '@capacitor/haptics' }, { pkg: '@capacitor/keyboard' }, { pkg: '@capacitor/share' },
    { pkg: '@capacitor/splash-screen' }, { pkg: '@capacitor/status-bar' },
    { pkg: '@capacitor-community/bluetooth-le' },
  ]));
  await writeFile(join(android, 'capacitor.settings.gradle'), [
    "include ':capacitor-app'", "project(':capacitor-app').projectDir = new File('../node_modules/@capacitor/app/android')",
    "include ':capacitor-browser'", "project(':capacitor-browser').projectDir = new File('../node_modules/@capacitor/browser/android')",
    "include ':capacitor-camera'", "project(':capacitor-camera').projectDir = new File('../node_modules/@capacitor/camera/android')",
    "include ':capacitor-clipboard'", "project(':capacitor-clipboard').projectDir = new File('../node_modules/@capacitor/clipboard/android')",
    "include ':capacitor-device'", "project(':capacitor-device').projectDir = new File('../node_modules/@capacitor/device/android')",
    "include ':capacitor-filesystem'", "project(':capacitor-filesystem').projectDir = new File('../node_modules/@capacitor/filesystem/android')",
    "include ':capacitor-haptics'", "project(':capacitor-haptics').projectDir = new File('../node_modules/@capacitor/haptics/android')",
    "include ':capacitor-keyboard'", "project(':capacitor-keyboard').projectDir = new File('../node_modules/@capacitor/keyboard/android')",
    "include ':capacitor-share'", "project(':capacitor-share').projectDir = new File('../node_modules/@capacitor/share/android')",
    "include ':capacitor-splash-screen'", "project(':capacitor-splash-screen').projectDir = new File('../node_modules/@capacitor/splash-screen/android')",
    "include ':capacitor-status-bar'", "project(':capacitor-status-bar').projectDir = new File('../node_modules/@capacitor/status-bar/android')",
    "include ':capacitor-community-bluetooth-le'", "project(':capacitor-community-bluetooth-le').projectDir = new File('../node_modules/@capacitor-community/bluetooth-le/android')",
  ].join('\\n'));
  await writeFile(join(android, 'app/capacitor.build.gradle'), [
    "implementation project(':capacitor-app')", "implementation project(':capacitor-browser')",
    "implementation project(':capacitor-camera')", "implementation project(':capacitor-clipboard')",
    "implementation project(':capacitor-device')", "implementation project(':capacitor-filesystem')",
    "implementation project(':capacitor-haptics')", "implementation project(':capacitor-keyboard')",
    "implementation project(':capacitor-share')", "implementation project(':capacitor-splash-screen')",
    "implementation project(':capacitor-status-bar')", "implementation project(':capacitor-community-bluetooth-le')",
  ].join('\\n'));
  await mkdir(publicDir, { recursive: true });
  await writeFile(join(publicDir, 'stale-file.txt'), 'should be replaced');
  const sync = spawnSync(process.execPath, ['scripts/sync-capacitor-web.mjs'], {
    cwd: process.cwd(), encoding: 'utf8', env: {
      ...process.env,
      MOTORBOY_CAPACITOR_ROOT: temp,
      MOTORBOY_CAPACITOR_DIST: dist,
      MOTORBOY_CAPACITOR_PUBLIC_DIR: publicDir,
    },
  });
  assert.equal(sync.status, 0, sync.stderr);
  assert.equal(await readFile(join(publicDir, 'index.html'), 'utf8'), '<!doctype html><title>Shine</title>');
  assert.equal(await readFile(join(publicDir, 'assets/app.js'), 'utf8'), 'const API_ORIGIN="https://motorboy-shop.pages.dev";');
  await assert.rejects(readFile(join(publicDir, 'stale-file.txt')));
  const badRegistry = JSON.parse(await readFile(join(android, 'app/src/main/assets/capacitor.plugins.json'), 'utf8'));
  await writeFile(join(android, 'app/src/main/assets/capacitor.plugins.json'), JSON.stringify(badRegistry.slice(0, -1)));
  const badSync = spawnSync(process.execPath, ['scripts/sync-capacitor-web.mjs'], {
    cwd: process.cwd(), encoding: 'utf8', env: {
      ...process.env,
      MOTORBOY_CAPACITOR_ROOT: temp,
      MOTORBOY_CAPACITOR_DIST: dist,
      MOTORBOY_CAPACITOR_PUBLIC_DIR: publicDir,
    },
  });
  assert.notEqual(badSync.status, 0, 'Sync must reject a plugin registry that could silently drop a native plugin.');
  assert.match(badSync.stderr, /plugin registry differs/);
} finally {
  await rm(temp, { recursive: true, force: true });
}

let nextCalls = 0;
const allowed = await onRequest({
  request: new Request('https://motorboy-shop.pages.dev/api/health', {
    headers: { Origin: 'https://localhost' },
  }),
  next: async () => {
    nextCalls++;
    return new Response('{"status":"ok"}', { headers: { 'Content-Type': 'application/json', Vary: 'Accept-Encoding' } });
  },
});
assert.equal(allowed.status, 200);
assert.equal(allowed.headers.get('Access-Control-Allow-Origin'), 'https://localhost');
assert.equal(allowed.headers.get('Vary'), 'Accept-Encoding, Origin');
assert.equal(nextCalls, 1);

const preflight = await onRequest({
  request: new Request('https://motorboy-shop.pages.dev/api/chat', {
    method: 'OPTIONS',
    headers: {
      Origin: 'https://localhost',
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'content-type,x-shop-inventory-pin',
    },
  }),
  next: async () => {
    throw new Error('Allowed preflight should not reach an API handler');
  },
});
assert.equal(preflight.status, 204);
assert.equal(preflight.headers.get('Access-Control-Allow-Headers'), 'authorization,content-type,x-shop-inventory-pin');
assert.equal(preflight.headers.get('Access-Control-Allow-Headers')?.includes('api-key'), false, 'CORS never permits a provider key header');

const untrustedPreflight = await onRequest({
  request: new Request('https://motorboy-shop.pages.dev/api/chat', {
    method: 'OPTIONS',
    headers: { Origin: 'https://attacker.example', 'Access-Control-Request-Method': 'POST' },
  }),
  next: async () => {
    throw new Error('Untrusted preflight should not reach an API handler');
  },
});
assert.equal(untrustedPreflight.status, 403);
assert.equal(untrustedPreflight.headers.get('Access-Control-Allow-Origin'), null);

console.log('Capacitor API routing and locked CORS tests passed.');
