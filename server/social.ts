// Social media promotion: a ready-to-post package for every published article (a caption per
// platform, hashtags, a trackable link and the article's sharing image) and a queue to review,
// approve and record them.
//
// Nothing here posts to an outside service. Automatic posting needs each platform's own
// credentials and permission, which have not been set up; until then the queue is worked by hand
// (copy the caption, open the platform, mark it published). The settings a platform would need are
// listed so the screen can say exactly what is missing.
import { randomUUID } from 'node:crypto';
import { all, one, run, transaction } from './db.ts';
import { siteBaseUrl } from './seo.ts';

export const PLATFORMS = ['facebook', 'instagram', 'linkedin', 'x', 'threads'] as const;
export type Platform = typeof PLATFORMS[number];
const NAME: Record<Platform, string> = { facebook: 'Facebook', instagram: 'Instagram', linkedin: 'LinkedIn', x: 'X', threads: 'Threads' };
// The longest caption each platform accepts (X counts any link as 23 characters).
const LIMIT: Record<Platform, number> = { facebook: 2000, instagram: 2200, linkedin: 3000, x: 280, threads: 500 };
const TAGS: Record<Platform, number> = { facebook: 2, instagram: 8, linkedin: 3, x: 2, threads: 2 };
const NEEDS: Record<Platform, string[]> = { facebook: ['FACEBOOK_PAGE_ID', 'FACEBOOK_PAGE_TOKEN'], instagram: ['INSTAGRAM_ACCOUNT_ID', 'INSTAGRAM_TOKEN'], linkedin: ['LINKEDIN_ORGANIZATION_ID', 'LINKEDIN_TOKEN'], x: ['X_API_KEY', 'X_API_SECRET', 'X_ACCESS_TOKEN', 'X_ACCESS_SECRET'], threads: ['THREADS_USER_ID', 'THREADS_TOKEN'] };
const STATUSES = ['pending', 'approved', 'published', 'failed'];
const fail = (message: string, status = 400) => Object.assign(new Error(message), { status });
const clean = (value: unknown, max: number) => String(value ?? '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);
const parse = (value: string) => { try { return JSON.parse(value || '[]'); } catch { return []; } };

/** The article's address with tracking added, so visits from each platform can be told apart. */
export function trackedLink(slug: string, platform: Platform) {
  const url = new URL(`${siteBaseUrl().replace(/\/+$/, '')}/blog/${slug}`);
  url.searchParams.set('utm_source', platform === 'x' ? 'x' : platform);
  url.searchParams.set('utm_medium', 'social');
  url.searchParams.set('utm_campaign', 'article');
  url.searchParams.set('utm_content', slug.slice(0, 60));
  return url.toString();
}

/** "web design", "A.I." → #WebDesign, #AI. Anything that would not make a valid hashtag is dropped. */
function hashtag(value: string) {
  const words = String(value || '').replace(/[^\p{L}\p{N} ]+/gu, ' ').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '';
  const tag = words.map((word) => (word.length <= 3 && word === word.toUpperCase() ? word : word[0].toUpperCase() + word.slice(1))).join('');
  return tag.length >= 2 && tag.length <= 30 && !/^\d+$/.test(tag) ? `#${tag}` : '';
}
function hashtagsFor(post: any, platform: Platform, extra: unknown = []) {
  const pool = [...(Array.isArray(extra) ? extra : []), ...parse(post.tags_json), ...parse(post.categories_json), 'Tech'].map((item) => hashtag(String(item).replace(/^#/, ''))).filter(Boolean);
  return [...new Map(pool.map((tag) => [tag.toLowerCase(), tag])).values()].slice(0, TAGS[platform]).join(' ');
}
const sentence = (text: string, max: number) => { const value = String(text || '').replace(/\s+/g, ' ').trim(); if (value.length <= max) return value; const cut = value.slice(0, max - 1); return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max - 40)).replace(/[,;:.\s]+$/, '')}…`; };

/** A plain, accurate caption made from the article's own title and summary. */
function templateCaption(post: any, platform: Platform) {
  const title = String(post.title).trim(); const summary = String(post.excerpt || '').trim();
  if (platform === 'x') return sentence(title, 200);
  if (platform === 'threads') return `${title}\n\n${sentence(summary, 260)}`;
  if (platform === 'instagram') return `${title}\n\n${sentence(summary, 400)}\n\nRead the full article: link in bio.`;
  if (platform === 'linkedin') return `${title}\n\n${sentence(summary, 500)}\n\nFull article:`;
  return `${title}\n\n${sentence(summary, 320)}`;
}
const xLength = (caption: string, hashtags: string) => caption.length + (hashtags ? hashtags.length + 1 : 0) + 24;      // caption, a space, hashtags, a space and a 23-character link

function checkCaption(platform: Platform, caption: string, hashtags: string) {
  if (caption.length < 12) throw fail(`The ${NAME[platform]} caption is too short.`);
  if (/https?:\/\//i.test(caption)) throw fail(`Leave the link out of the ${NAME[platform]} caption: the tracked article link is added for you.`);
  const length = platform === 'x' ? xLength(caption, hashtags) : caption.length + hashtags.length + 1;
  if (length > LIMIT[platform]) throw fail(`The ${NAME[platform]} post is ${length} characters with its hashtags${platform === 'x' ? ' and link' : ''}; the limit is ${LIMIT[platform]}.`);
}

const postRow = (postId: string) => one("SELECT * FROM blog_posts WHERE id = ?", [postId]) as any;

/**
 * Makes sure an article has a post waiting for each platform. Captions supplied by the AI writer
 * replace the plain ones, but never one the owner has already approved, edited or published.
 */
export function createSocialPack(postId: string, written: any = null) {
  const post = postRow(postId);
  if (!post) throw fail('That article no longer exists.', 404);
  const stamp = new Date().toISOString(); const made: string[] = [];
  transaction(() => {
    for (const platform of PLATFORMS) {
      const supplied = written?.[platform]; const fromWriter = typeof supplied === 'string' && supplied.trim().length > 0;
      const hashtags = hashtagsFor(post, platform, written?.hashtags?.[platform] ?? written?.hashtags);
      let caption = fromWriter ? clean(supplied, LIMIT[platform]) : templateCaption(post, platform);
      if (fromWriter) checkCaption(platform, caption, hashtags);
      else if (platform === 'x' && xLength(caption, hashtags) > LIMIT.x) caption = sentence(caption, Math.max(40, LIMIT.x - 25 - hashtags.length));
      const existing: any = one('SELECT * FROM social_posts WHERE post_id = ? AND platform = ?', [postId, platform]);
      const values = [caption, hashtags, trackedLink(post.slug, platform), post.social_image || post.cover_image || '', fromWriter ? 'writer' : 'template', stamp];
      if (!existing) { run('INSERT INTO social_posts (caption, hashtags, link, image, written_by, updated_at, id, post_id, platform, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [...values, randomUUID(), postId, platform, 'pending', stamp]); made.push(platform); }
      else if (existing.status === 'pending' && existing.written_by !== 'admin' && (fromWriter || existing.written_by === 'template')) run('UPDATE social_posts SET caption = ?, hashtags = ?, link = ?, image = ?, written_by = ?, updated_at = ? WHERE id = ?', [...values, existing.id]);
      // The banner may have arrived after the captions were written: waiting posts always carry the current picture.
      else if (['pending', 'approved'].includes(existing.status)) run('UPDATE social_posts SET image = ? WHERE id = ?', [post.social_image || post.cover_image || '', existing.id]);
    }
  });
  return { created: made, posts: listSocialPosts({ postId }).items };
}

/** Published articles that somehow have no posts waiting (for example ones published by hand) get them. */
export function ensureSocialPacks() {
  const missing = all(`SELECT p.id FROM blog_posts p WHERE p.status = 'published' AND (p.published_at IS NULL OR julianday(p.published_at) <= julianday('now'))
    AND (SELECT COUNT(*) FROM social_posts s WHERE s.post_id = p.id) < ? ORDER BY COALESCE(p.published_at, p.created_at) DESC LIMIT 40`, [PLATFORMS.length]) as any[];
  for (const row of missing) { try { createSocialPack(row.id); } catch { /* One article failing must not stop the rest. */ } }
  return missing.length;
}

const shareUrl = (platform: Platform, text: string, link: string) => platform === 'facebook' ? `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(link)}`
  : platform === 'linkedin' ? `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(link)}`
  : platform === 'x' ? `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(link)}`
  : platform === 'threads' ? `https://www.threads.net/intent/post?text=${encodeURIComponent(`${text} ${link}`)}` : '';
function mapPost(row: any) {
  const text = [row.caption, row.hashtags].filter(Boolean).join(row.platform === 'x' ? ' ' : '\n\n');
  return { id: row.id, postId: row.post_id, article: row.title || '(deleted article)', slug: row.slug || '', articleStatus: row.article_status || '', platform: row.platform, platformName: NAME[row.platform as Platform] || row.platform, caption: row.caption, hashtags: row.hashtags, link: row.link, image: row.image, writtenBy: row.written_by, status: row.status, error: row.error, externalUrl: row.external_url, createdAt: row.created_at, updatedAt: row.updated_at, publishedAt: row.published_at,
    // What to paste, and where to open it, for posting by hand.
    fullText: row.platform === 'instagram' ? text : `${text}${row.platform === 'x' ? ' ' : '\n\n'}${row.link}`, composeUrl: shareUrl(row.platform, text, row.link), length: row.platform === 'x' ? xLength(row.caption, row.hashtags) : text.length, limit: LIMIT[row.platform as Platform] };
}

export function listSocialPosts({ status = '', platform = '', postId = '', limit = 300 }: { status?: string; platform?: string; postId?: string; limit?: number } = {}) {
  const where: string[] = []; const values: unknown[] = [];
  if (STATUSES.includes(status)) { where.push('s.status = ?'); values.push(status); }
  if ((PLATFORMS as readonly string[]).includes(platform)) { where.push('s.platform = ?'); values.push(platform); }
  if (postId) { where.push('s.post_id = ?'); values.push(postId); }
  const rows = all(`SELECT s.*, p.title, p.slug, p.status AS article_status FROM social_posts s LEFT JOIN blog_posts p ON p.id = s.post_id ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY s.created_at DESC, s.platform LIMIT ?`, [...values, Math.min(600, limit)]) as any[];
  const counts: Record<string, number> = { pending: 0, approved: 0, published: 0, failed: 0 };
  for (const row of all('SELECT status, COUNT(*) AS total FROM social_posts GROUP BY status') as any[]) counts[row.status] = Number(row.total);
  return { items: rows.map(mapPost), counts };
}

/** The owner edits, approves or records the outcome of one post. */
export function updateSocialPost(id: string, input: any) {
  const row: any = one('SELECT * FROM social_posts WHERE id = ?', [id]);
  if (!row) throw fail('That post no longer exists.', 404);
  const platform = row.platform as Platform; const stamp = new Date().toISOString();
  let { caption, hashtags, status, error, external_url: externalUrl, published_at: publishedAt, written_by: writtenBy } = row;
  if (input?.caption !== undefined || input?.hashtags !== undefined) {
    if (row.status === 'published') throw fail('A post that has been published cannot be edited here.', 409);
    caption = input.caption !== undefined ? clean(input.caption, LIMIT[platform]) : caption;
    hashtags = input.hashtags !== undefined ? String(input.hashtags).split(/[\s,]+/).map((item) => hashtag(item.replace(/^#/, ''))).filter(Boolean).slice(0, 12).join(' ') : hashtags;
    checkCaption(platform, caption, hashtags); writtenBy = 'admin';
  }
  if (input?.status !== undefined) {
    if (!STATUSES.includes(input.status)) throw fail('Choose pending, approved, published or failed.');
    status = input.status;
    if (status === 'published') { publishedAt = stamp; error = ''; const link = String(input.externalUrl || '').trim(); if (link) { try { if (new URL(link).protocol !== 'https:') throw new Error(); externalUrl = link.slice(0, 500); } catch { throw fail('The link to the published post should be a full https address.'); } } }
    else if (status === 'failed') error = clean(input.error, 300) || 'Marked as failed.';
    else { error = ''; if (status !== 'published') publishedAt = ''; }
  }
  run('UPDATE social_posts SET caption = ?, hashtags = ?, status = ?, error = ?, external_url = ?, published_at = ?, written_by = ?, updated_at = ? WHERE id = ?', [caption, hashtags, status, error, externalUrl, publishedAt, writtenBy, stamp, id]);
  return listSocialPosts({ postId: row.post_id }).items.find((item) => item.id === id);
}

/**
 * Where each platform stands. "configured" means its settings are present on the server; it does
 * not mean posting has been tested. Automatic posting stays off: no connector is active in this
 * version, so the queue is always worked by hand whatever is configured.
 */
export function socialPlatforms() {
  return PLATFORMS.map((platform) => {
    const missing = NEEDS[platform].filter((key) => !String(process.env[key] || '').trim());
    return { platform, name: NAME[platform], configured: missing.length === 0, needs: NEEDS[platform], missing, automatic: false, note: missing.length ? `Not connected. To prepare it, set ${missing.join(', ')} on the server.` : 'Settings are present, but automatic posting is not switched on in this version. Post by hand from the queue.' };
  });
}
