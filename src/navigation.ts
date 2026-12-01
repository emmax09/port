// Moving around the site without reloading the page.
//
// A click on a link to another page of the site no longer makes the browser throw the page away
// and start again (which shows as a blink). Instead the content the next page needs is fetched
// first, then the page is swapped in place with a short cross-fade. The address bar, the Back
// button, bookmarks and opening in a new tab all behave as normal links do.
import { flushSync } from 'react-dom';
import { apiRequest } from './api.ts';

/* ------------------------------------------------------------------ content each page starts with */

// Keyed by the API path it came from. Seeded with what the server sent inside the page, then
// added to as pages are visited, so going back to a page is instant.
let store: Record<string, any> | null = null;
function data() {
  if (store === null) {
    try { store = JSON.parse(document.getElementById('codec-data')?.textContent || '{}') || {}; }
    catch { store = {}; }
  }
  return store!;
}
export const pageData = (path: string) => data()[path] ?? null;
export const rememberPageData = (path: string, value: unknown) => { if (value != null) data()[path] = value; };

/** What a page fetches as it opens, so it can be fetched before the page is shown. */
function needs(pathname: string) {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (path === '/blog') return ['/public/posts'];
  const article = path.match(/^\/blog\/([^/]+)$/); if (article) return [`/public/posts/${article[1]}`];
  const project = path.match(/^\/projects\/([^/]+)$/); if (project) return [`/public/projects/${project[1]}`];
  if (path === '/privacy') return ['/public/privacy'];
  if (path === '/terms') return ['/public/terms'];
  return [];
}
const inFlight = new Map<string, Promise<void>>();
function fetchInto(path: string) {
  if (pageData(path)) return Promise.resolve();
  if (!inFlight.has(path)) inFlight.set(path, apiRequest(path, { cache: 'no-store' }).then((value) => rememberPageData(path, value)).catch(() => { /* The page shows its own message. */ }).finally(() => { inFlight.delete(path); }));
  return inFlight.get(path)!;
}
/** Fetch a page's content ahead of time (called when a link is hovered or touched). */
export const prefetch = (pathname: string) => Promise.all(needs(pathname).map(fetchInto));

/* ------------------------------------------------------------------ the current address */

const listeners = new Set<() => void>();
let version = 0;
export const subscribeToLocation = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const locationVersion = () => version;
const announce = () => { version += 1; listeners.forEach((listener) => listener()); };
/** True once the visitor has moved to another page without a reload. */
export let hasNavigated = false;

const reducedMotion = () => { try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };
const wait = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

/** Which links stay ordinary browser links: other sites, files, the admin, anything not a page. */
function isPage(url: URL) {
  if (url.origin !== window.location.origin) return false;
  if (/^\/(api|uploads|assets|fonts|mcp)(\/|$)/.test(url.pathname)) return false;
  if (/\.[a-z0-9]{2,5}$/i.test(url.pathname)) return false;        // sitemap.xml, a PDF, an image…
  return ['/', '/projects', '/about', '/blog', '/contact', '/book', '/privacy', '/terms'].includes(url.pathname.replace(/\/+$/, '') || '/') || /^\/(blog|projects)\/[^/]+\/?$/.test(url.pathname);
}

let moving = false;
/** Go to another page of the site in place. Returns false if the address is not one of its pages. */
export async function navigate(href: string, { replace = false }: { replace?: boolean } = {}) {
  const url = new URL(href, window.location.href);
  if (!isPage(url)) return false;
  const here = window.location;
  const samePage = url.pathname === here.pathname && url.search === here.search;
  if (samePage && !url.hash) { window.scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' }); return true; }
  if (moving) return true;
  moving = true;
  document.documentElement.classList.add('is-navigating');
  try {
    // Have the next page's content in hand before leaving this one. If the connection is slow the
    // move still happens after a moment, and the page shows its own loading state.
    await Promise.race([prefetch(url.pathname), wait(1500)]);
    const swap = () => {
      const address = `${url.pathname}${url.search}${url.hash}`;
      // Remember how far down this page was, so Back returns to the same spot.
      if (!replace) window.history.replaceState({ ...(window.history.state || {}), scrollY: window.scrollY }, '');
      if (replace) window.history.replaceState(null, '', address); else window.history.pushState(null, '', address);
      hasNavigated = true;
      flushSync(announce);
      if (!url.hash) window.scrollTo(0, 0);
    };
    const start = (document as any).startViewTransition?.bind(document);
    if (start && !reducedMotion() && !samePage) { try { await start(swap).updateCallbackDone; } catch { /* The swap itself still happened. */ } }
    else swap();
  } finally {
    moving = false;
    document.documentElement.classList.remove('is-navigating');
  }
  return true;
}

/** Turns ordinary links to the site's own pages into in-place moves. Call once. */
export function installNavigation() {
  const linkOf = (event: Event) => (event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href]') : null);
  const usable = (link: HTMLAnchorElement | null): link is HTMLAnchorElement => Boolean(link) && !link!.target && !link!.hasAttribute('download') && link!.getAttribute('rel') !== 'external' && !link!.closest('[data-reload]');

  const onClick = (event: MouseEvent) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = linkOf(event);
    if (!usable(link)) return;
    const url = new URL(link.href, window.location.href);
    if (!isPage(url)) return;
    // A jump to a section of the page already open is left to the browser.
    if (url.pathname === window.location.pathname && url.search === window.location.search && url.hash) return;
    event.preventDefault();
    void navigate(link.href);
  };
  // Start fetching as soon as a link looks likely to be used, so the move itself is instant.
  const onIntent = (event: Event) => { const link = linkOf(event); if (!usable(link)) return; try { const url = new URL(link.href, window.location.href); if (isPage(url)) void prefetch(url.pathname); } catch { /* Not a usable address. */ } };
  // Back and Forward: swap the page in place, then return to where the visitor had scrolled to.
  try { window.history.scrollRestoration = 'manual'; } catch { /* The browser keeps its own behaviour. */ }
  const onPop = (event: PopStateEvent) => {
    hasNavigated = true;
    const scrollY = Number((event.state as any)?.scrollY) || 0;
    void Promise.race([prefetch(window.location.pathname), wait(1200)]).then(() => {
      const swap = () => { flushSync(announce); if (!window.location.hash) window.scrollTo(0, scrollY); };
      const start = (document as any).startViewTransition?.bind(document);
      if (start && !reducedMotion()) { try { start(swap); } catch { swap(); } } else swap();
    });
  };

  document.addEventListener('click', onClick);
  document.addEventListener('pointerenter', onIntent, true);
  document.addEventListener('touchstart', onIntent, { capture: true, passive: true });
  document.addEventListener('focusin', onIntent);
  window.addEventListener('popstate', onPop);
  return () => {
    document.removeEventListener('click', onClick);
    document.removeEventListener('pointerenter', onIntent, true);
    document.removeEventListener('touchstart', onIntent, true);
    document.removeEventListener('focusin', onIntent);
    window.removeEventListener('popstate', onPop);
  };
}
