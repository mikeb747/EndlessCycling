/**
 * Pure helpers for resolving Vite base paths and PWA manifest URLs
 * across local development, AI Studio preview, and GitHub Pages deployments.
 */

export interface BasePathEnv {
  VITE_BASE_PATH?: string;
  BASE_PATH?: string;
  GITHUB_ACTIONS?: string;
  GITHUB_PAGES?: string;
  GITHUB_REPOSITORY?: string;
}

/**
 * Normalizes a base path so it always starts and ends with a single '/'.
 * Empty or root inputs return '/'.
 */
export function normalizeBasePath(raw?: string | null): string {
  if (!raw) return '/';
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '/') return '/';
  const stripped = trimmed.replace(/^\/+|\/+$/g, '');
  if (!stripped) return '/';
  return `/${stripped}/`;
}

/**
 * Resolves the Vite `base` URL path:
 * 1. Explicit `VITE_BASE_PATH` or `BASE_PATH` env var wins (used by GitHub Actions configure-pages).
 * 2. When running in GitHub Actions or with `GITHUB_PAGES=true` and `GITHUB_REPOSITORY` is present,
 *    derives `/<repo>/` for project pages or `/` for `<owner>.github.io` user/org pages.
 * 3. Defaults to `/` for local development and root hosting.
 */
export function resolveBasePath(env: BasePathEnv): string {
  const explicit = env.VITE_BASE_PATH ?? env.BASE_PATH;
  if (explicit !== undefined && explicit.trim() !== '') {
    return normalizeBasePath(explicit);
  }

  const isGitHubPagesBuild =
    env.GITHUB_PAGES === 'true' || env.GITHUB_ACTIONS === 'true';

  if (isGitHubPagesBuild && env.GITHUB_REPOSITORY) {
    const repoName = env.GITHUB_REPOSITORY.split('/').pop()?.trim() ?? '';
    if (repoName && !repoName.toLowerCase().endsWith('.github.io')) {
      return normalizeBasePath(repoName);
    }
  }

  return '/';
}

/**
 * Joins a normalized base path with a relative asset filename (no duplicate slashes).
 */
export function withBasePath(base: string, assetPath: string): string {
  const normalizedBase = normalizeBasePath(base);
  const cleanAsset = assetPath.replace(/^\/+/, '');
  return `${normalizedBase}${cleanAsset}`;
}

export interface PwaManifestIcon {
  src: string;
  sizes: string;
  type: string;
  purpose: 'any' | 'maskable';
}

export interface PwaManifestConfig {
  id: string;
  name: string;
  short_name: string;
  description: string;
  theme_color: string;
  background_color: string;
  display: 'standalone';
  orientation: 'any';
  start_url: string;
  scope: string;
  icons: PwaManifestIcon[];
}

/**
 * Builds the compliant Web App Manifest object scoped to the resolved deployment base path.
 */
export function buildPwaManifest(basePath: string): PwaManifestConfig {
  const base = normalizeBasePath(basePath);
  return {
    id: base,
    name: 'Dales Drive',
    short_name: 'Dales Drive',
    description:
      'An interactive 3D countryside cycling and driving tour with dynamic day/night lighting and weather.',
    theme_color: '#18241d',
    background_color: '#18241d',
    display: 'standalone',
    orientation: 'any',
    start_url: base,
    scope: base,
    icons: [
      {
        src: withBasePath(base, 'pwa-192x192.png'),
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: withBasePath(base, 'pwa-512x512.png'),
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: withBasePath(base, 'pwa-maskable-512x512.png'),
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}
