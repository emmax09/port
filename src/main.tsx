import { StrictMode, lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import '../styles.css';
import '../portfolio.css';
import '../refinements.css';
import '../preloader.css';

declare const __ADMIN_PATH_HASH__: string;
declare const __ADMIN_PATH_SEGMENTS__: number;
declare const __ADMIN_PATH_SALT__: string;
declare const __ADMIN_PATH_ROUNDS__: number;

// The admin is loaded only on its own address, so public visitors never download it.
const AdminApp = lazy(() => import('./Admin.tsx'));

// The admin address is set with ADMIN_PATH in .env. This bundle holds only a slow
// one-way fingerprint of it, so the address cannot be read from the site's files.
// The check runs only for addresses that are not public pages.
const PUBLIC_FIRST_PARTS = new Set(['', 'projects', 'blog', 'about', 'contact', 'privacy', 'terms', 'services']);

async function isAdminAddress(): Promise<boolean> {
  const parts = window.location.pathname.toLowerCase().split('/').filter(Boolean);
  if (parts.length < __ADMIN_PATH_SEGMENTS__ || PUBLIC_FIRST_PARTS.has(parts[0] || '')) return false;
  if (!window.crypto?.subtle) return false;
  try {
    const encoder = new TextEncoder();
    const candidate = parts.slice(0, __ADMIN_PATH_SEGMENTS__).join('/');
    const key = await window.crypto.subtle.importKey('raw', encoder.encode(candidate), 'PBKDF2', false, ['deriveBits']);
    const bits = await window.crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: encoder.encode(__ADMIN_PATH_SALT__), iterations: __ADMIN_PATH_ROUNDS__ }, key, 256);
    const hex = Array.from(new Uint8Array(bits), (byte) => byte.toString(16).padStart(2, '0')).join('');
    return hex === __ADMIN_PATH_HASH__;
  } catch {
    return false;
  }
}

isAdminAddress().then((admin) => {
  createRoot(document.getElementById('root')).render(
    <StrictMode>
      {admin ? <Suspense fallback={null}><AdminApp /></Suspense> : <App />}
    </StrictMode>,
  );
});
