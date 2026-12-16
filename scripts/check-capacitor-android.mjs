#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const errors = [];
const passed = [];
const fail = (message) => errors.push(message);
const pass = (message) => passed.push(message);
const read = (path) => {
  try {
    return readFileSync(join(root, path), 'utf8');
  } catch {
    return '';
  }
};
const requireText = (text, pattern, label, message) => (pattern.test(text) ? pass(label) : fail(message));

for (const path of [
  'android/app/src/main/assets/capacitor.config.json',
  'android/app/src/main/assets/capacitor.plugins.json',
  'android/capacitor-cordova-android-plugins/build.gradle',
  'android/capacitor-cordova-android-plugins/cordova.variables.gradle',
  'android/capacitor-cordova-android-plugins/src/main/AndroidManifest.xml',
]) {
  try {
    execFileSync('git', ['ls-files', '--error-unmatch', '--', path], { cwd: root, stdio: 'ignore' });
    pass(`CLI-free Android build input is tracked: ${path}`);
  } catch {
    fail(`CLI-free Android build input must be checked into Git: ${path}`);
  }
}

const pkg = JSON.parse(read('package.json') || '{}');
const capacitorConfig = read('capacitor.config.ts');
const syncedConfigText = read('android/app/src/main/assets/capacitor.config.json');
const androidBridgeChromeClient = read('node_modules/@capacitor/android/capacitor/src/main/java/com/getcapacitor/BridgeWebChromeClient.java');
const androidManifest = read('android/app/src/main/AndroidManifest.xml');
const fileProviderPaths = read('android/app/src/main/res/xml/file_paths.xml');
const appGradle = read('android/app/build.gradle');
const variablesGradle = read('android/variables.gradle');
const middleware = read('functions/_middleware.ts');
const appWorkflow = read('.github/workflows/build-capacitor-apk.yml');
const oldAppGradle = read('app/build.gradle.kts');

const capCore = pkg.dependencies?.['@capacitor/core'] || '';
const capAndroid = pkg.dependencies?.['@capacitor/android'] || '';
const blePlugin = pkg.dependencies?.['@capacitor-community/bluetooth-le'] || '';
if (!/^[~^]?8\./.test(blePlugin)) fail(`BLE OBD-II plugin must stay on Capacitor 8.x (found ${blePlugin || 'missing'}).`);
else pass(`Bluetooth LE plugin ${blePlugin} matches Capacitor 8.`);
if (![capCore, capAndroid].every((version) => /^8\./.test(version))) {
  fail(`Capacitor core/android must stay on the compatible 8.x line (found ${capCore}, ${capAndroid}).`);
} else {
  pass(`Capacitor core ${capCore} and Android ${capAndroid} are pinned to compatible 8.x releases.`);
}
if (pkg.devDependencies?.['@capacitor/cli'] || pkg.devDependencies?.['@capacitor/assets']) {
  fail('Do not install the audited Capacitor CLI/assets generators; use the checked-in native project and sync-capacitor-web.mjs.');
} else {
  pass('No Capacitor CLI or image-generator dependency; Android assets and plugin wiring are checked in.');
}
for (const [name, version] of Object.entries(pkg.dependencies || {})) {
  if (name.startsWith('@capacitor/') && !/^8\./.test(String(version))) {
    fail(`${name} must stay on Capacitor major 8 (found ${version}).`);
  }
}
if (!/^22\s*$/.test(read('.nvmrc'))) fail('.nvmrc must select Node 22 for the verified Capacitor/Android build.');
else pass('Node 22 is pinned for the verified Capacitor/Android build.');

requireText(capacitorConfig, /appId:\s*'com\.motorboy\.rcmb\.shine'/, 'Unique MotorBoy Shine application ID is configured.', 'capacitor.config.ts must use com.motorboy.rcmb.shine.');
requireText(capacitorConfig, /appName:\s*'MotorBoy Shine'/, 'Separate MotorBoy Shine app label is configured.', 'capacitor.config.ts must label the separate APK MotorBoy Shine.');
requireText(capacitorConfig, /webDir:\s*'dist'/, 'Capacitor bundles the local Vite build.', 'Capacitor webDir must be dist.');
requireText(capacitorConfig, /androidScheme:\s*'https'/, 'Android WebView uses the secure https://localhost origin.', 'Set server.androidScheme to https for getUserMedia and locked CORS.');
if (/\burl:\s*['"]https?:/.test(capacitorConfig)) fail('Do not load the remote site via server.url; production Capacitor must use bundled assets so the native bridge is available.');
else pass('No remote server.url is configured; the native bridge and web app ship together.');
try {
  const syncedConfig = JSON.parse(syncedConfigText || '{}');
  if (syncedConfig.appId !== 'com.motorboy.rcmb.shine' || syncedConfig.server?.androidScheme !== 'https' || syncedConfig.server?.url) {
    fail('Synced android/app/src/main/assets/capacitor.config.json must retain the unique app ID and secure bundled https origin.');
  } else {
    pass('Synced native Capacitor config matches the secure bundled app identity.');
  }
} catch {
  fail('Missing or invalid android/app/src/main/assets/capacitor.config.json; restore the checked-in secure Capacitor config.');
}
requireText(androidBridgeChromeClient, /android\.webkit\.resource\.AUDIO_CAPTURE/, 'Capacitor WebChromeClient maps getUserMedia audio requests.', 'Installed Capacitor Android bridge does not show its audio-permission handling.');
requireText(androidBridgeChromeClient, /Manifest\.permission\.RECORD_AUDIO/, 'Capacitor WebChromeClient requests Android RECORD_AUDIO at runtime.', 'Installed Capacitor Android bridge does not request RECORD_AUDIO.');
requireText(androidBridgeChromeClient, /android\.webkit\.resource\.VIDEO_CAPTURE/, 'Capacitor WebChromeClient maps camera capture requests.', 'Installed Capacitor Android bridge does not show its camera-permission handling.');

requireText(oldAppGradle, /applicationId\s*=\s*"com\.aistudio\.motorboy\.rxmtkp"/, 'The original WebView-shell application ID remains intact.', 'The existing WebView APK identity has changed or is missing.');
requireText(appGradle, /applicationId\s+["']com\.motorboy\.rcmb\.shine["']/, 'Capacitor application ID is distinct from the original APK.', 'android/app/build.gradle must use com.motorboy.rcmb.shine.');
requireText(appGradle, /githubRunNumber\s*=\s*System\.getenv\('GITHUB_RUN_NUMBER'\)\s*\?:\s*'1'/, 'CI run number is normalized before setting the APK version code.', 'Read GITHUB_RUN_NUMBER with a local-build fallback before assigning the Capacitor APK version.');
requireText(appGradle, /versionCode\(Integer\.parseInt\(githubRunNumber\)\)/, 'CI assigns monotonically increasing APK version codes without chaining a conversion onto the setter.', 'Pass a parsed integer to versionCode with explicit method parentheses to avoid a null result from Groovy method chaining.');
requireText(variablesGradle, /compileSdkVersion\s*=\s*36/, 'Android project compiles against SDK 36.', 'Capacitor 8 Android project must compile against SDK 36.');
requireText(read('android/gradle/wrapper/gradle-wrapper.properties'), /gradle-8\.14\.3-/, 'Gradle wrapper is pinned to Capacitor 8 compatible Gradle 8.14.3.', 'Expected Gradle wrapper 8.14.3 for the generated Capacitor Android project.');

for (const permission of [
  'INTERNET',
  'ACCESS_NETWORK_STATE',
  'CAMERA',
  'MODIFY_AUDIO_SETTINGS',
  'RECORD_AUDIO',
  'VIBRATE',
  'BLUETOOTH_SCAN',
  'BLUETOOTH_CONNECT',
]) {
  requireText(androidManifest, new RegExp(`android\\.permission\\.${permission}`), `Android manifest declares ${permission}.`, `Missing Android permission: ${permission}.`);
}
requireText(androidManifest, /android:name="android\.permission\.BLUETOOTH_SCAN"[\s\S]{0,160}android:usesPermissionFlags="neverForLocation"/, 'BLE scanner does not request location.', 'Set BLUETOOTH_SCAN neverForLocation for the OBD scanner.');
requireText(androidManifest, /android:name="android\.permission\.ACCESS_COARSE_LOCATION"[^>]*tools:node="remove"/, 'BLE plugin coarse-location permission is removed.', 'Remove the BLE dependency coarse-location permission from the merged app.');
requireText(androidManifest, /android:name="android\.permission\.ACCESS_FINE_LOCATION"[^>]*tools:node="remove"/, 'BLE plugin fine-location permission is removed.', 'Remove the BLE dependency fine-location permission from the merged app.');
requireText(read('src/services/obd2/transport.ts'), /androidSDKVersion < 31/, 'Native Android BLE is limited to Android 12+ without location permission.', 'Reject Android <12 before the BLE plugin can request location.');
requireText(read('src/services/obd2/transport.ts'), /BleClient\.initialize\(\{\s*androidNeverForLocation:\s*true\s*\}\)/, 'Capacitor BLE requests only scan/connect permissions without deriving location.', 'Initialize Capacitor BLE with androidNeverForLocation true.');
requireText(androidManifest, /android:allowBackup="false"/, 'Native app backup is disabled for local shop/customer data.', 'Set android:allowBackup="false".');
requireText(androidManifest, /android:usesCleartextTraffic="false"/, 'Cleartext network traffic is disabled.', 'Set android:usesCleartextTraffic="false".');
requireText(androidManifest, /android:requestLegacyExternalStorage="true"/, 'Legacy Documents export is bounded by maxSdkVersion 29.', 'Capacitor Documents exports need Android 10 legacy storage mode for old Android only.');
requireText(fileProviderPaths, /<cache-path\s+name="motorboy_share"\s+path="motorboy-share\/"\s*\/>/, 'Share FileProvider exposes only the app cache folder used for staged shares.', 'Configure FileProvider to share only cache/motorboy-share/.');
if (/<external-path\b|path="\."/.test(fileProviderPaths)) fail('Do not expose the entire shared/external filesystem through FileProvider paths.');
else pass('FileProvider does not expose broad shared/external storage paths.');
if (/android:name="android\.permission\.(?:READ_MEDIA_IMAGES|READ_MEDIA_VIDEO|MANAGE_EXTERNAL_STORAGE)"/.test(androidManifest)) {
  fail('Do not request broad media/all-files access; the app uses the system picker and scoped Documents storage.');
} else {
  pass('No broad media-library or all-files permission is requested.');
}
requireText(androidManifest, /android:name="android\.permission\.READ_EXTERNAL_STORAGE"\s+android:maxSdkVersion="29"/, 'Legacy read permission is restricted to Android 10 and older.', 'READ_EXTERNAL_STORAGE must be capped at API 29.');
requireText(androidManifest, /android:name="android\.permission\.WRITE_EXTERNAL_STORAGE"\s+android:maxSdkVersion="29"/, 'Legacy write permission is restricted to Android 10 and older.', 'WRITE_EXTERNAL_STORAGE must be capped at API 29.');

requireText(middleware, /CAPACITOR_ANDROID_ORIGIN\s*=\s*'https:\/\/localhost'/, 'Pages API CORS is locked to the Capacitor Android origin.', 'The Pages API middleware must allow the exact https://localhost origin.');
if (/Access-Control-Allow-Origin['"]?\s*[:,]\s*['"]\*/.test(middleware)) fail('Do not enable wildcard CORS for the Pages API.');
else pass('Pages API CORS does not use a wildcard origin.');
requireText(read('src/lib/apiUrl.ts'), /VITE_MOTORBOY_API_BASE/, 'Capacitor API paths are resolved to the production Pages API.', 'src/lib/apiUrl.ts must support the Capacitor API base.');
requireText(read('scripts/build-capacitor-web.mjs'), /https:\/\/motorboy-shop\.pages\.dev/, 'Capacitor web build points to the live Pages API by default.', 'Set the production API base in scripts/build-capacitor-web.mjs.');

if (!existsSync(join(root, 'assets/logo.png'))) fail('Missing the user-provided shine logo at assets/logo.png.');
else pass('The supplied Shine logo is included as a dedicated Android asset source.');
for (const path of [
  'android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml',
  'android/app/src/main/res/mipmap-xxxhdpi/ic_launcher_foreground.png',
  'android/app/src/main/res/mipmap-xxxhdpi/ic_launcher_background.png',
  'android/app/src/main/res/drawable/splash.png',
  'android/app/src/main/res/values/colors.xml',
]) {
  if (!existsSync(join(root, path))) fail(`Missing generated/brand Android resource: ${path}`);
  else pass(`Android brand resource present: ${path}`);
}

if (!existsSync(join(root, 'android/app/src/main/assets/public/index.html'))) fail('Run `npm run build:capacitor && node scripts/sync-capacitor-web.mjs` before the native check.');
else pass('Bundled app HTML is synced into the Capacitor Android project.');
requireText(appWorkflow, /node scripts\/sync-capacitor-web\.mjs/, 'APK workflow syncs only the local web bundle.', 'The APK workflow must use the audited-dependency-free Capacitor web sync script.');
if (/npx cap sync|capacitor-assets/.test(appWorkflow)) fail('Do not run Capacitor CLI or the removed image generator in the APK workflow.');
else pass('APK workflow does not install or invoke Capacitor CLI/image-generation tools.');
const publicAssets = join(root, 'android/app/src/main/assets/public/assets');
let bundledHasProductionApi = false;
if (existsSync(publicAssets)) {
  for (const file of readdirSync(publicAssets)) {
    if (!file.endsWith('.js')) continue;
    if (read(`android/app/src/main/assets/public/assets/${file}`).includes('https://motorboy-shop.pages.dev')) {
      bundledHasProductionApi = true;
      break;
    }
  }
}
if (!bundledHasProductionApi) fail('The synced Capacitor JavaScript bundle does not contain the production Pages API origin; rebuild with `npm run build:capacitor`.');
else pass('Synced JavaScript bundle contains the production Pages API base.');

requireText(appWorkflow, /motorboy-shine-capacitor-debug-apk/, 'A separate GitHub Actions APK artifact is configured.', 'Add a uniquely named Capacitor APK artifact to the CI workflow.');
requireText(appWorkflow, /workflow_dispatch/, 'Capacitor APK CI can also be started manually.', 'The Capacitor APK workflow must support workflow_dispatch.');

if (errors.length) {
  console.error(`Capacitor Android checks failed (${errors.length}):`);
  for (const message of errors) console.error(`  ✖ ${message}`);
  process.exitCode = 1;
} else {
  for (const message of passed) console.log(`  ✓ ${message}`);
  console.log(`Capacitor Android checks passed (${passed.length}).`);
}
