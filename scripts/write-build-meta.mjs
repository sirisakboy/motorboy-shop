import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const VERSION_PATTERN = /^\\d+\\.\\d+\\.\\d+(?:-[0-9A-Za-z.-]+)?$/;
const COMMIT_PATTERN = /^[0-9a-f]{7,40}$/i;

export function createBuildMetadata({ version, builtAt, commitSha = null } = {}) {
  if (typeof version !== 'string' || !VERSION_PATTERN.test(version)) {
    throw new TypeError('Build metadata requires a valid semantic app version.');
  }

  const timestamp = new Date(builtAt);
  if (!Number.isFinite(timestamp.getTime())) {
    throw new TypeError('Build metadata requires a valid build timestamp.');
  }

  const commit = typeof commitSha === 'string' && COMMIT_PATTERN.test(commitSha)
    ? commitSha.slice(0, 12).toLowerCase()
    : null;

  return {
    version,
    builtAt: timestamp.toISOString(),
    commit,
  };
}

export function writeBuildMetadata({ root = process.cwd(), env = process.env, now = new Date() } = {}) {
  const packagePath = join(root, 'package.json');
  const outputDir = join(root, 'dist');
  const indexPath = join(outputDir, 'index.html');

  if (!existsSync(indexPath)) {
    throw new Error('Build metadata cannot be written before dist/index.html exists.');
  }

  const packageJson = JSON.parse(readFileSync(packagePath, 'utf8'));
  const metadata = createBuildMetadata({
    version: packageJson.version,
    builtAt: now,
    commitSha: env.CF_PAGES_COMMIT_SHA || env.GITHUB_SHA || null,
  });

  mkdirSync(outputDir, { recursive: true });
  writeFileSync(join(outputDir, 'build-meta.json'), `${JSON.stringify(metadata, null, 2)}\\n`, 'utf8');
  return metadata;
}

const invokedPath = process.argv[1] ? pathToFileURL(process.argv[1]).href : '';
if (invokedPath === import.meta.url) {
  try {
    const metadata = writeBuildMetadata();
    process.stdout.write(`Build metadata written: v${metadata.version} · ${metadata.builtAt}\\n`);
  } catch (error) {
    process.stderr.write(`Build metadata failed: ${error?.message || error}\\n`);
    process.exitCode = 1;
  }
}
