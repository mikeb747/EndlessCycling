import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPwaManifest,
  normalizeBasePath,
  resolveBasePath,
  withBasePath,
} from './pwaBase';

test('normalizeBasePath normalizes empty, root, and subpath strings', () => {
  assert.equal(normalizeBasePath(undefined), '/');
  assert.equal(normalizeBasePath(''), '/');
  assert.equal(normalizeBasePath('/'), '/');
  assert.equal(normalizeBasePath('///'), '/');
  assert.equal(normalizeBasePath('dales-drive'), '/dales-drive/');
  assert.equal(normalizeBasePath('/dales-drive'), '/dales-drive/');
  assert.equal(normalizeBasePath('/dales-drive/'), '/dales-drive/');
  assert.equal(normalizeBasePath('org/sub-path/'), '/org/sub-path/');
});

test('resolveBasePath defaults to root for local dev and honors explicit overrides', () => {
  assert.equal(resolveBasePath({}), '/');
  assert.equal(resolveBasePath({ VITE_BASE_PATH: '/' }), '/');
  assert.equal(resolveBasePath({ VITE_BASE_PATH: '/dales-drive' }), '/dales-drive/');
  assert.equal(resolveBasePath({ BASE_PATH: 'custom-site/' }), '/custom-site/');
});

test('resolveBasePath derives GitHub Pages subpath vs user/org root page', () => {
  assert.equal(
    resolveBasePath({
      GITHUB_ACTIONS: 'true',
      GITHUB_REPOSITORY: 'cyclist/dales-drive',
    }),
    '/dales-drive/'
  );
  assert.equal(
    resolveBasePath({
      GITHUB_PAGES: 'true',
      GITHUB_REPOSITORY: 'cyclist/cyclist.github.io',
    }),
    '/'
  );
  assert.equal(
    resolveBasePath({
      GITHUB_ACTIONS: 'true',
      GITHUB_REPOSITORY: 'cyclist/dales-drive',
      VITE_BASE_PATH: '/',
    }),
    '/'
  );
});

test('withBasePath joins base path and asset without duplicate slashes', () => {
  assert.equal(withBasePath('/', '/pwa-192x192.png'), '/pwa-192x192.png');
  assert.equal(withBasePath('/dales-drive/', 'pwa-192x192.png'), '/dales-drive/pwa-192x192.png');
  assert.equal(withBasePath('/dales-drive', '/pwa-512x512.png'), '/dales-drive/pwa-512x512.png');
});

test('buildPwaManifest satisfies PWA installability standards for root and GitHub Pages subpaths', () => {
  const rootManifest = buildPwaManifest('/');
  assert.equal(rootManifest.id, '/');
  assert.equal(rootManifest.start_url, '/');
  assert.equal(rootManifest.scope, '/');
  assert.equal(rootManifest.display, 'standalone');
  assert.ok(rootManifest.short_name.length <= 12);
  assert.equal(rootManifest.icons.length, 3);
  assert.deepEqual(
    rootManifest.icons.map((i) => ({ src: i.src, sizes: i.sizes, purpose: i.purpose })),
    [
      { src: '/pwa-192x192.png', sizes: '192x192', purpose: 'any' },
      { src: '/pwa-512x512.png', sizes: '512x512', purpose: 'any' },
      { src: '/pwa-maskable-512x512.png', sizes: '512x512', purpose: 'maskable' },
    ]
  );

  const subManifest = buildPwaManifest('/dales-drive/');
  assert.equal(subManifest.id, '/dales-drive/');
  assert.equal(subManifest.start_url, '/dales-drive/');
  assert.equal(subManifest.scope, '/dales-drive/');
  assert.equal(subManifest.icons[0].src, '/dales-drive/pwa-192x192.png');
  assert.equal(subManifest.icons[2].src, '/dales-drive/pwa-maskable-512x512.png');
});
