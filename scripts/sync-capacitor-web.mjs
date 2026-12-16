#!/usr/bin/env node
// Copy the Vite Capacitor build into the native WebView assets without installing or running the Capacitor CLI.
// Native plugin wiring, Capacitor config, icons, and splash resources are versioned under android/ and checked below.
import { cp, mkdir, readFile, readdir, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const root = resolve(process.env.MOTORBOY_CAPACITOR_ROOT || process.cwd());
const distDir = resolve(root, process.env.MOTORBOY_CAPACITOR_DIST || 'dist');
const publicDir = resolve(root, process.env.MOTORBOY_CAPACITOR_PUBLIC_DIR || 'android/app/src/main/assets/public');
const readJson = async (path) => JSON.parse(await readFile(join(root, path), 'utf8'));

const indexPath = join(distDir, 'index.html');
try {
  await readFile(indexPath);
} catch {
  throw new Error(`Missing ${indexPath}; run npm run build:capacitor before syncing the native web assets.`);
}

const packageJson = await readJson('package.json');
const nativeConfig = await readJson('android/app/src/main/assets/capacitor.config.json');
const pluginRegistry = await readJson('android/app/src/main/assets/capacitor.plugins.json');
if (nativeConfig.appId !== 'com.motorboy.rcmb.shine' || nativeConfig.server?.androidScheme !== 'https' || nativeConfig.server?.url) {
  throw new Error('The checked-in Capacitor config must keep the Shine app ID, secure https origin, and bundled local web app.');
}

const dependencies = packageJson.dependencies || {};
const expectedPlugins = Object.keys(dependencies).filter((name) =>
  (name.startsWith('@capacitor/') && !['@capacitor/android', '@capacitor/core'].includes(name))
  || name.startsWith('@capacitor-community/'),
).sort();
const registeredPlugins = pluginRegistry.map((plugin) => plugin?.pkg).filter(Boolean).sort();
if (JSON.stringify(registeredPlugins) !== JSON.stringify(expectedPlugins)) {
  throw new Error(`Native plugin registry differs from package dependencies. Expected [${expectedPlugins.join(', ')}], found [${registeredPlugins.join(', ')}]. Update the checked-in Android plugin files explicitly.`);
}

const settingsGradle = await readFile(join(root, 'android/capacitor.settings.gradle'), 'utf8');
const pluginsGradle = await readFile(join(root, 'android/app/capacitor.build.gradle'), 'utf8');
const moduleName = (pkg) => pkg.startsWith('@capacitor/')
  ? `capacitor-${pkg.slice('@capacitor/'.length)}`
  : pkg.slice(1).replace('/', '-');
for (const pkg of expectedPlugins) {
  const module = moduleName(pkg);
  if (!settingsGradle.includes(`include ':${module}'`)
    || !settingsGradle.includes(`../node_modules/${pkg}/android`)
    || !pluginsGradle.includes(`implementation project(':${module}')`)) {
    throw new Error(`Android Gradle registration for ${pkg} is missing. Update android/capacitor.settings.gradle and android/app/capacitor.build.gradle.`);
  }
}

const assetsDir = join(distDir, 'assets');
const assetFiles = await readdir(assetsDir).catch(() => []);
const jsFiles = assetFiles.filter((name) => name.endsWith('.js'));
let hasProductionApi = false;
for (const file of jsFiles) {
  const text = await readFile(join(assetsDir, file), 'utf8');
  if (text.includes('https://motorboy-shop.pages.dev')) {
    hasProductionApi = true;
    break;
  }
}
if (!hasProductionApi) throw new Error('Capacitor web bundle must include the production Pages API origin. Run npm run build:capacitor.');

await rm(publicDir, { recursive: true, force: true });
await mkdir(publicDir, { recursive: true });
await cp(distDir, publicDir, { recursive: true, force: true });
console.log(`[capacitor] Copied ${jsFiles.length} JavaScript assets from dist/ to ${publicDir}; Android plugin and brand assets remain versioned and unchanged.`);
