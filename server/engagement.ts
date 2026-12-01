// Reader engagement on articles: views, shares and likes.
//
// A reader is known only by a random id their browser makes up and keeps; no name, email or IP
// address is stored. The id is kept here as a one-way fingerprint.
//
// Views are counted in memory and written in batches. The database is rewritten in full on every
// change, so writing once per page view would be wasteful on a busy article.
import { createHash } from 'node:crypto';
import { all, one, run, transaction } from './db.ts';
import { beforeAnalyticsReport, trackPostEvent } from './analytics.ts';

const livePost = "status = 'published' AND (published_at IS NULL OR julianday(published_at) <= julianday('now'))";
const fail = (message: string, status = 400) => Object.assign(new Error(message), { status });
const fingerprint = (visitor: string) => createHash('sha256').update(`codec-reader:${visitor}`).digest('hex');
const today = () => new Date().toISOString().slice(0, 10);

/** The id a browser sends for its reader. Anything else is refused rather than stored. */
export function readerId(value: unknown) {
  const visitor = String(value ?? '').trim();
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(visitor)) throw fail('This browser could not be recognised. Reload the page and try again.');
  return visitor;
}

function postBySlug(slug: unknown) {
  const post: any = one(`SELECT id, slug, view_count, share_count, like_count FROM blog_posts WHERE slug = ? AND ${livePost}`, [String(slug ?? '')]);
  if (!post) throw fail('Article not found.', 404);
  return post;
}

/* ------------------------------------------------------------------ views (batched) */

const pendingViews = new Map<string, number>();
// Who has already been counted today, per article, so reloading a page does not inflate the number.
let seenDay = today(); let seen = new Set<string>();
const SEEN_LIMIT = 200_000;
let flushTimer: ReturnType<typeof setTimeout> | null = null;

/** Writes the views counted since the last flush. Safe to call at any time. */
export function flushViews() {
  if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; }
  if (!pendingViews.size) return 0;
  const batch = [...pendingViews.entries()]; pendingViews.clear();
  let written = 0;
  try {
    transaction(() => { for (const [postId, count] of batch) { run('UPDATE blog_posts SET view_count = view_count + ? WHERE id = ?', [count, postId]); written += count; } });
  } catch (error) {
    // Keep the numbers and try again on the next flush.
    for (const [postId, count] of batch) pendingViews.set(postId, (pendingViews.get(postId) || 0) + count);
    console.error('Article views could not be saved yet:', error);
    return 0;
  }
  return written;
}
beforeAnalyticsReport(flushViews);
function scheduleFlush() {
  if (flushTimer) return;
  flushTimer = setTimeout(() => { flushTimer = null; flushViews(); }, 20_000);
  flushTimer.unref?.();
}
const waitingViews = (postId: string) => pendingViews.get(postId) || 0;

export function recordView(slug: unknown, visitorValue: unknown) {
  const visitor = readerId(visitorValue);
  const post = postBySlug(slug);
  if (seenDay !== today()) { seenDay = today(); seen = new Set(); }
  const key = `${post.id}:${fingerprint(visitor).slice(0, 24)}`;
  if (!seen.has(key)) {
    if (seen.size >= SEEN_LIMIT) seen = new Set();
    seen.add(key);
    pendingViews.set(post.id, waitingViews(post.id) + 1);
    trackPostEvent(post.id, 'views');
    scheduleFlush();
  }
  return { views: post.view_count + waitingViews(post.id) };
}

/* ------------------------------------------------------------------ likes */

export function setLike(slug: unknown, visitorValue: unknown, liked: unknown) {
  const visitor = fingerprint(readerId(visitorValue));
  const post = postBySlug(slug);
  const exists = Boolean(one('SELECT 1 AS ok FROM blog_post_likes WHERE post_id = ? AND visitor_hash = ?', [post.id, visitor]));
  const want = liked !== false;
  if (want !== exists) transaction(() => {
    if (want) run('INSERT INTO blog_post_likes (post_id, visitor_hash, created_at) VALUES (?, ?, ?)', [post.id, visitor, new Date().toISOString()]);
    else run('DELETE FROM blog_post_likes WHERE post_id = ? AND visitor_hash = ?', [post.id, visitor]);
    // Counted from the rows themselves, so the number can never drift from the truth.
    run('UPDATE blog_posts SET like_count = (SELECT COUNT(*) FROM blog_post_likes WHERE post_id = ?) WHERE id = ?', [post.id, post.id]);
  });
  if (want !== exists) trackPostEvent(post.id, 'likes', want ? 1 : -1);
  const likes = (one('SELECT like_count FROM blog_posts WHERE id = ?', [post.id]) as any).like_count;
  return { liked: want, likes };
}

/* ------------------------------------------------------------------ shares */

const SHARE_CHANNELS = new Set(['native', 'linkedin', 'facebook', 'x', 'whatsapp', 'email', 'copy']);
let sharedDay = today(); let shared = new Set<string>();

export function recordShare(slug: unknown, visitorValue: unknown, channel: unknown) {
  const visitor = readerId(visitorValue);
  const post = postBySlug(slug);
  const where = String(channel ?? '');
  if (!SHARE_CHANNELS.has(where)) throw fail('That way of sharing is not recognised.');
  if (sharedDay !== today()) { sharedDay = today(); shared = new Set(); }
  // One reader sharing the same article the same way counts once a day.
  const key = `${post.id}:${where}:${fingerprint(visitor).slice(0, 24)}`;
  if (shared.has(key)) return { shares: post.share_count };
  if (shared.size >= SEEN_LIMIT) shared = new Set();
  shared.add(key);
  run('UPDATE blog_posts SET share_count = share_count + 1 WHERE id = ?', [post.id]);
  trackPostEvent(post.id, 'shares');
  return { shares: post.share_count + 1 };
}

/* ------------------------------------------------------------------ reading the numbers */

/** The up-to-the-second numbers for one article, and whether this reader likes it. */
export function engagementFor(slug: unknown, visitorValue?: unknown) {
  const post = postBySlug(slug);
  let liked = false;
  if (visitorValue) { try { liked = Boolean(one('SELECT 1 AS ok FROM blog_post_likes WHERE post_id = ? AND visitor_hash = ?', [post.id, fingerprint(readerId(visitorValue))])); } catch { liked = false; } }
  return { views: post.view_count + waitingViews(post.id), likes: post.like_count, shares: post.share_count, liked };
}

/** Adds views that are counted but not yet written, so lists show the same number as the article page. */
export function withLiveViews<T extends { id: string; views?: number }>(post: T): T {
  const waiting = waitingViews(post.id);
  return waiting ? { ...post, views: (post.views || 0) + waiting } : post;
}

/** Which of these articles this reader likes (for showing filled hearts on a list). */
export function likedPosts(visitorValue: unknown) {
  const visitor = fingerprint(readerId(visitorValue));
  return (all('SELECT post_id FROM blog_post_likes WHERE visitor_hash = ? LIMIT 500', [visitor]) as any[]).map((row) => row.post_id as string);
}
