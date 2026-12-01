// Reader engagement on articles: view, like and share counts on blog cards and the article page,
// and the like button. Counts are shared between every place an article appears on the page, so
// liking it on a card updates the number everywhere at once.
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { apiRequest } from './api.ts';

type Counts = { views: number; likes: number; shares: number };
type PostLike = { id: string; slug: string; views?: number; likes?: number; shares?: number };

/* ------------------------------------------------------------------ this reader */

const READER_KEY = 'codec:reader'; const LIKED_KEY = 'codec:liked';
let memoryReader = '';
/** A random id for this browser. It says nothing about the person; it only stops double counting. */
export function readerId() {
  try {
    const saved = window.localStorage.getItem(READER_KEY);
    if (saved && /^[A-Za-z0-9_-]{16,64}$/.test(saved)) return saved;
  } catch { /* Private windows can refuse storage: fall back to an id for this visit only. */ }
  if (!memoryReader) {
    const bytes = new Uint8Array(18);
    (window.crypto || (window as any).msCrypto).getRandomValues(bytes);
    memoryReader = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  }
  try { window.localStorage.setItem(READER_KEY, memoryReader); } catch { /* Kept in memory for this visit. */ }
  return memoryReader;
}

/* ------------------------------------------------------------------ shared state */

const counts = new Map<string, Counts>();
let liked = new Set<string>();
let version = 0;
const listeners = new Set<() => void>();
const changed = () => { version += 1; listeners.forEach((listener) => listener()); };
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const useVersion = () => useSyncExternalStore(subscribe, () => version, () => 0);

try { liked = new Set(JSON.parse(window.localStorage.getItem(LIKED_KEY) || '[]')); } catch { liked = new Set(); }
const rememberLiked = () => { try { window.localStorage.setItem(LIKED_KEY, JSON.stringify([...liked].slice(-500))); } catch { /* Shown for this visit only. */ } };

function countsOf(post: PostLike): Counts {
  return counts.get(post.id) || { views: post.views || 0, likes: post.likes || 0, shares: post.shares || 0 };
}
function setCounts(post: PostLike, next: Partial<Counts>) { counts.set(post.id, { ...countsOf(post), ...next }); changed(); }

// The server knows which articles this reader likes even if the browser's own note was cleared.
let likedRequest: Promise<void> | null = null;
function syncLiked() {
  likedRequest ||= apiRequest(`/public/posts-liked?visitor=${encodeURIComponent(readerId())}`)
    .then((data: any) => { if (Array.isArray(data?.liked)) { liked = new Set(data.liked); rememberLiked(); changed(); } })
    .catch(() => { /* The browser's own note is used instead. */ });
  return likedRequest;
}

/** 1 240 → "1.2K", 3 400 000 → "3.4M". */
export function formatCount(value: number) {
  const number = Math.max(0, Math.round(value || 0));
  if (number < 1000) return String(number);
  if (number < 1_000_000) return `${(number / 1000).toFixed(number < 10_000 ? 1 : 0).replace(/\.0$/, '')}K`;
  return `${(number / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
}
const plural = (count: number, word: string) => `${count.toLocaleString()} ${word}${count === 1 ? '' : 's'}`;

/* ------------------------------------------------------------------ icons */

const EyeIcon = () => <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12Z" /><circle cx="12" cy="12" r="2.800" /></svg>;
const HeartIcon = () => <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path className="heart-shape" d="M12 20.300S3.500 15.300 3.500 9.200A4.700 4.700 0 0 1 12 6.500a4.700 4.700 0 0 1 8.500 2.700c0 6.100-8.500 11.100-8.500 11.100Z" /></svg>;
const ShareIcon = () => <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="6.500" cy="12" r="2.500" /><circle cx="17.500" cy="6" r="2.500" /><circle cx="17.500" cy="18" r="2.500" /><path d="m8.700 10.800 6.600-3.600M8.700 13.200l6.600 3.600" /></svg>;

/* ------------------------------------------------------------------ liking */

/** Like state for one article, with an instant update that is undone if the site refuses it. */
export function useLike(post: PostLike) {
  useVersion();
  const [busy, setBusy] = useState(false);
  useEffect(() => { void syncLiked(); }, []);
  const isLiked = liked.has(post.id);
  const toggle = useCallback(async () => {
    if (busy) return;
    const next = !liked.has(post.id); const before = countsOf(post).likes;
    setBusy(true);
    if (next) liked.add(post.id); else liked.delete(post.id);
    setCounts(post, { likes: Math.max(0, before + (next ? 1 : -1)) });
    try {
      const saved: any = await apiRequest(`/public/posts/${encodeURIComponent(post.slug)}/like`, { method: 'POST', body: { visitor: readerId(), liked: next } });
      if (saved.liked) liked.add(post.id); else liked.delete(post.id);
      setCounts(post, { likes: saved.likes });
    } catch {
      if (next) liked.delete(post.id); else liked.add(post.id);
      setCounts(post, { likes: before });
    } finally { rememberLiked(); setBusy(false); }
  }, [busy, post]);
  return { liked: isLiked, likes: countsOf(post).likes, toggle, busy };
}

export function LikeButton({ post, variant = 'chip' }: { post: PostLike; variant?: 'chip' | 'large' }) {
  const { liked: isLiked, likes, toggle } = useLike(post);
  return <button type="button" className={`like-button is-${variant}${isLiked ? ' is-liked' : ''}`} onClick={(event) => { event.preventDefault(); event.stopPropagation(); void toggle(); }} aria-pressed={isLiked} aria-label={`${isLiked ? 'Unlike' : 'Like'} this article. ${plural(likes, 'like')}`} title={isLiked ? 'You like this' : 'Like this article'} data-cursor={isLiked ? 'Liked' : 'Like'}>
    <HeartIcon /><span aria-hidden="true">{variant === 'large' ? (isLiked ? 'Liked' : 'Like') : formatCount(likes)}</span>{variant === 'large' && <b aria-hidden="true">{formatCount(likes)}</b>}
  </button>;
}

/* ------------------------------------------------------------------ the row of numbers */

/** Views, likes and shares for an article. On a card the heart is a working like button. */
export function PostStats({ post, interactive = true, className = '' }: { post: PostLike; interactive?: boolean; className?: string }) {
  useVersion();
  const current = countsOf(post);
  return <div className={`post-stats ${className}`.trim()}>
    <span className="post-stat" title={plural(current.views, 'view')}><EyeIcon /><span aria-hidden="true">{formatCount(current.views)}</span><span className="sr-only">{plural(current.views, 'view')}</span></span>
    {interactive ? <LikeButton post={post} /> : <span className={`post-stat${liked.has(post.id) ? ' is-liked' : ''}`} title={plural(current.likes, 'like')}><HeartIcon /><span aria-hidden="true">{formatCount(current.likes)}</span><span className="sr-only">{plural(current.likes, 'like')}</span></span>}
    <span className="post-stat" title={plural(current.shares, 'share')}><ShareIcon /><span aria-hidden="true">{formatCount(current.shares)}</span><span className="sr-only">{plural(current.shares, 'share')}</span></span>
  </div>;
}

/* ------------------------------------------------------------------ the article page */

/**
 * On the article page: counts the visit once, fetches the up-to-the-second numbers, and gives the
 * share buttons something to call.
 */
export function useArticleEngagement(post: PostLike | null | undefined) {
  const id = post?.id || ''; const slug = post?.slug || '';
  useEffect(() => {
    if (!id || !slug) return undefined;
    let active = true;
    const target = { id, slug };
    const path = `/public/posts/${encodeURIComponent(slug)}`;
    // Count the view once the reader has actually stayed a moment, not on an accidental click.
    const timer = window.setTimeout(() => {
      apiRequest(`${path}/view`, { method: 'POST', body: { visitor: readerId() } })
        .then((saved: any) => { if (active && typeof saved?.views === 'number') setCounts(target, { views: saved.views }); })
        .catch(() => { /* A view that cannot be counted must never get in the reader's way. */ });
    }, 1500);
    apiRequest(`${path}/engagement?visitor=${encodeURIComponent(readerId())}`)
      .then((data: any) => {
        if (!active || !data) return;
        if (data.liked) liked.add(id); else liked.delete(id);
        rememberLiked();
        counts.set(id, { views: Math.max(data.views || 0, counts.get(id)?.views || 0), likes: data.likes || 0, shares: data.shares || 0 }); changed();
      }).catch(() => { /* The numbers that came with the article are shown instead. */ });
    return () => { active = false; window.clearTimeout(timer); };
  }, [id, slug]);

  const trackShare = useCallback((channel: string) => {
    if (!id || !slug) return;
    apiRequest(`/public/posts/${encodeURIComponent(slug)}/share`, { method: 'POST', body: { visitor: readerId(), channel } })
      .then((saved: any) => { if (typeof saved?.shares === 'number') setCounts({ id, slug }, { shares: saved.shares }); })
      .catch(() => { /* Sharing still worked; only the count is missed. */ });
  }, [id, slug]);
  return { trackShare };
}
