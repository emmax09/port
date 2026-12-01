// The address of the admin sign-in page. It is set with ADMIN_PATH in .env, for
// example "backroom/desk-42" -> https://yoursite.com/backroom/desk-42. When it is
// not set the admin stays at /admin.
//
// The browser bundle never contains the address itself, only a slow one-way
// fingerprint of it (see src/main.tsx), so it cannot be read out of the site's files.
import { pbkdf2Sync } from 'node:crypto';

const RESERVED = new Set(['api', 'uploads', 'assets', 'fonts', 'projects', 'blog', 'about', 'contact', 'privacy', 'terms', 'services', 'robots.txt', 'sitemap.xml']);
export const ADMIN_PATH_SALT = 'codecstudio-admin-path-v1';
export const ADMIN_PATH_ROUNDS = 150000;

export function normalizeAdminPath(value: unknown): string {
  const cleaned = String(value ?? '').trim().toLowerCase().replace(/^\/+|\/+$/g, '');
  if (!cleaned) return 'admin';
  const parts = cleaned.split('/');
  const valid = parts.length <= 3 && parts.every((part) => /^[a-z0-9][a-z0-9-]{1,39}$/.test(part)) && !RESERVED.has(parts[0]);
  if (!valid) throw new Error('ADMIN_PATH must be one to three parts of letters, numbers and dashes (for example "backroom/desk-42") and must not start with a public page name.');
  return parts.join('/');
}

/** The admin address without slashes at either end, e.g. "backroom/desk-42". */
export function getAdminPath(): string {
  return normalizeAdminPath(process.env.ADMIN_PATH);
}

/** True when a request path is the admin page (or something under it). */
export function isAdminPath(path: string): boolean {
  const base = `/${getAdminPath()}`;
  const lower = String(path || '').toLowerCase().replace(/\/+$/, '') || '/';
  return lower === base || lower.startsWith(`${base}/`);
}

/** What the browser bundle gets instead of the address. */
export function adminPathFingerprint(path = getAdminPath()) {
  return {
    hash: pbkdf2Sync(path, ADMIN_PATH_SALT, ADMIN_PATH_ROUNDS, 32, 'sha256').toString('hex'),
    segments: path.split('/').length,
  };
}
