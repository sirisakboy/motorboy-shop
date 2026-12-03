import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createBuildMetadata, writeBuildMetadata } from './write-build-meta.mjs';

test('creates stable, cache-safe build metadata without exposing full commit hashes', () => {
  const metadata = createBuildMetadata({
    version: '1.2.3',
    builtAt: '2026-12-03T04:00:00.000Z',
    commitSha: 'ABCDEF1234567890',
  });

  assert.deepEqual(metadata, {
    version: '1.2.3',
    builtAt: '2026-12-03T04:00:00.000Z',
    commit: 'abcdef123456',
  });
});

test('rejects invalid app versions and timestamps', () => {
  assert.throws(() => createBuildMetadata({
    version: 'latest',
    builtAt: '2026-12-03T04:00:00.000Z',
  }), /semantic app version/);

  assert.throws(() => createBuildMetadata({
    version: '1.0.0',
    builtAt: 'not-a-date',
  }), /valid build timestamp/);
});

test('writes metadata only after the web build exists and uses the package version', () => {
  const root = mkdtempSync(join(tmpdir(), 'motorboy-build-meta-'));
  try {
    mkdirSync(join(root, 'dist'), { recursive: true });
    writeFileSync(join(root, 'package.json'), JSON.stringify({ version: '2.0.1' }));
    writeFileSync(join(root, 'dist', 'index.html'), '<html></html>');

    const metadata = writeBuildMetadata({
      root,
      env: { GITHUB_SHA: '1234567890abcdef' },
      now: new Date('2026-12-03T05:06:07.000Z'),
    });
    const saved = JSON.parse(readFileSync(join(root, 'dist', 'build-meta.json'), 'utf8'));

    assert.deepEqual(saved, metadata);
    assert.equal(saved.version, '2.0.1');
    assert.equal(saved.builtAt, '2026-12-03T05:06:07.000Z');
    assert.equal(saved.commit, '1234567890ab');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('does not create metadata when the build output is missing', () => {
  const root = mkdtempSync(join(tmpdir(), 'motorboy-build-meta-empty-'));
  try {
    writeFileSync(join(root, 'package.json'), JSON.stringify({ version: '1.0.0' }));
    assert.throws(() => writeBuildMetadata({ root }), (error) => error.message.includes('dist/index.html'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
