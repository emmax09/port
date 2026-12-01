// The SEO system behind the admin's "SEO" section:
//   - an audit that scores every public page and explains what to fix
//   - titles and descriptions for the fixed pages, and search-engine verification codes
//   - redirects for moved pages, and a log of broken addresses people asked for
//   - the sitemap (with images), the blog's RSS feed and llms.txt for AI search
import { randomUUID } from 'node:crypto';
import { resolveTxt } from 'node:dns/promises';
import { all, one, run } from './db.ts';
import { contentBlocksToMarkdown, getPublicContent, getSetting, mapPost, mapProject } from './content.ts';
import { getAdminPath } from './adminPath.ts';
import { pageTitle, plainSummary, staticPageMeta } from '../src/seo.ts';

const TOOLS_KEY = 'seo_tools';
export const EDITABLE_PAGES: [string, string][] = [['/projects', 'Projects'], ['/about', 'About'], ['/blog', 'Blog'], ['/contact', 'Contact'], ['/book', 'Book a call']];
const fail = (message: string) => Object.assign(new Error(message), { status: 400 });
const clean = (value: unknown, max: number) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/* ------------------------------------------------------------------ settings */

export function getSeoTools() {
  const saved: any = getSetting(TOOLS_KEY, {});
  const pages: Record<string, { title: string; description: string }> = {};
  for (const [path] of EDITABLE_PAGES) {
    const item = saved.pages?.[path] || {};
    pages[path] = { title: clean(item.title, 120), description: clean(item.description, 320) };
  }
  // Google can be verified with a tag in the page (google) or with a record in the domain's DNS (googleDns).
  return { pages, verification: { google: clean(saved.verification?.google, 120), googleDns: clean(saved.verification?.googleDns, 120), bing: clean(saved.verification?.bing, 120) } };
}

// People usually paste the whole <meta> tag a search engine gives them; only its code is kept.
function verificationCode(value: unknown, label: string) {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  const code = (raw.match(/content\s*=\s*["']([^"']+)["']/i)?.[1] || raw).trim();
  if (!/^[A-Za-z0-9_-]{8,120}$/.test(code)) throw fail(`${label} verification code doesn’t look right. Paste the code, or the whole meta tag, exactly as given.`);
  return code;
}

export function saveSeoTools(input: any) {
  const current = getSeoTools();
  const pages = { ...current.pages };
  for (const [path, label] of EDITABLE_PAGES) {
    const item = input?.pages?.[path];
    if (!item) continue;
    const title = clean(item.title, 200); const description = clean(item.description, 500);
    if (title.length > 120) throw fail(`${label} page title is too long (120 characters at most).`);
    if (description.length > 320) throw fail(`${label} page description is too long (320 characters at most).`);
    pages[path] = { title, description };
  }
  // A value written as "google-site-verification=CODE" is the DNS record form: it belongs in
  // the domain's DNS, not in the page, so it is kept separately and no tag is added for it.
  const googleInput = input?.verification && 'google' in input.verification ? String(input.verification.google ?? '').trim().replace(/^["']+|["']+$/g, '') : null;
  const dnsForm = googleInput?.match(/^google-site-verification\s*=\s*(.+)$/i);
  const verification = {
    google: googleInput === null ? current.verification.google : dnsForm ? '' : verificationCode(googleInput, 'Google'),
    googleDns: googleInput === null ? current.verification.googleDns : dnsForm ? verificationCode(dnsForm[1], 'Google') : '',
    bing: input?.verification && 'bing' in input.verification ? verificationCode(input.verification.bing, 'Bing') : current.verification.bing,
  };
  run(`INSERT INTO site_settings (key, value_json, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`, [TOOLS_KEY, JSON.stringify({ pages, verification }), new Date().toISOString()]);
  return getSeoTools();
}

/** Extra tags for the first HTML response: verification codes and the blog feed. */
export function headExtras(baseUrl: string, brand: string) {
  const { verification } = getSeoTools();
  const attribute = (value: string) => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
  return [
    verification.google && `<meta name="google-site-verification" content="${attribute(verification.google)}" />`,
    verification.bing && `<meta name="msvalidate.01" content="${attribute(verification.bing)}" />`,
    `<link rel="alternate" type="application/rss+xml" title="${attribute(brand)} blog" href="${attribute(baseUrl)}/rss.xml" />`,
  ].filter(Boolean).join('\n');
}

/* ------------------------------------------------------------------ redirects */

const RESERVED_PREFIXES = ['/api', '/uploads', '/assets', '/fonts'];
const FIXED_PAGES = new Set(['/', '/projects', '/about', '/blog', '/contact', '/book', '/privacy', '/robots.txt', '/sitemap.xml', '/rss.xml', '/llms.txt']);

function sourcePath(value: unknown) {
  let path = String(value ?? '').trim();
  try { if (/^https?:\/\//i.test(path)) path = new URL(path).pathname; } catch { /* handled below */ }
  path = path.split(/[?#]/)[0].replace(/\/{2,}/g, '/');
  if (!path.startsWith('/')) path = `/${path}`;
  if (path.length > 1) path = path.replace(/\/+$/, '');
  if (path === '/' || path.length > 300 || /\s/.test(path)) throw fail('Enter the old address as a path, for example /old-page.');
  const lower = path.toLowerCase();
  if (RESERVED_PREFIXES.some((prefix) => lower === prefix || lower.startsWith(`${prefix}/`)) || lower === `/${getAdminPath()}` || lower.startsWith(`/${getAdminPath()}/`)) throw fail('That address is used by the site itself and can’t be redirected.');
  if (FIXED_PAGES.has(lower)) throw fail('That is a live page of the site. Redirect an old or broken address instead.');
  return path;
}

function targetPath(value: unknown) {
  const target = String(value ?? '').trim();
  if (!target || target.length > 500 || /\s/.test(target)) throw fail('Enter where the old address should go, for example /projects.');
  if (target.startsWith('/') && !target.startsWith('//')) return target.length > 1 ? target.replace(/\/+$/, '') || '/' : '/';
  try { const url = new URL(target); if (url.protocol === 'https:' || url.protocol === 'http:') return url.href; } catch { /* handled below */ }
  throw fail('The destination must be a page on this site (starting with /) or a full web address.');
}

const mapRedirect = (row) => ({ id: row.id, from: row.from_path, to: row.to_path, status: row.status, hits: row.hits, lastHitAt: row.last_hit_at, createdAt: row.created_at });
export const listRedirects = () => all('SELECT * FROM seo_redirects ORDER BY created_at DESC').map(mapRedirect);

export function saveRedirect(input: any) {
  const from = sourcePath(input?.from);
  const to = targetPath(input?.to);
  const status = Number(input?.status) === 302 ? 302 : 301;
  if (to.split(/[?#]/)[0].toLowerCase() === from.toLowerCase()) throw fail('The old and new addresses are the same.');
  if (one('SELECT id FROM seo_redirects WHERE lower(from_path) = lower(?)', [to.split(/[?#]/)[0]])) throw fail('The destination is itself redirected. Point straight at the final page.');
  if (all('SELECT id FROM seo_redirects').length >= 500) throw fail('You have reached the limit of 500 redirects. Remove ones you no longer need.');
  const existing: any = one('SELECT id FROM seo_redirects WHERE lower(from_path) = lower(?)', [from]);
  if (existing) run('UPDATE seo_redirects SET to_path = ?, status = ? WHERE id = ?', [to, status, existing.id]);
  else run('INSERT INTO seo_redirects (id, from_path, to_path, status, created_at) VALUES (?, ?, ?, ?, ?)', [randomUUID(), from, to, status, new Date().toISOString()]);
  // The address is no longer broken, so it leaves the broken-links list.
  run('DELETE FROM seo_not_found WHERE lower(path) = lower(?)', [from]);
  return mapRedirect(one('SELECT * FROM seo_redirects WHERE lower(from_path) = lower(?)', [from]));
}

export function deleteRedirect(id: string) {
  run('DELETE FROM seo_redirects WHERE id = ?', [String(id || '')]);
}

/** The redirect for a requested path, if there is one. Counts the visit. */
export function findRedirect(path: string) {
  const normal = path.length > 1 ? path.replace(/\/+$/, '') : path;
  const row: any = one('SELECT * FROM seo_redirects WHERE lower(from_path) = lower(?)', [normal]);
  if (!row) return null;
  run('UPDATE seo_redirects SET hits = hits + 1, last_hit_at = ? WHERE id = ?', [new Date().toISOString(), row.id]);
  return { to: row.to_path, status: row.status };
}

/* ------------------------------------------------------------------ broken addresses */

// Automated scanners probe for files this site never had; they are not worth listing.
const SCANNER_NOISE = /\.(php\d?|aspx?|jsp|cgi|env|git|sql|bak|old|zip|tar|gz|rar|ini|log|yml|yaml|conf|map|js|css|png|jpe?g|gif|ico|svg|webp|woff2?|txt|xml|json)$|\/\.|\/wp-|^\/wordpress|cgi-bin|phpmyadmin|xmlrpc|\/vendor\/|^\/(?:admin|administrator|login|signin|config|backup|shell|console)(?:\/|$)|%|\.\./i;

export function recordNotFound(path: string, referrer = '') {
  try {
    if (!path || path.length > 200 || SCANNER_NOISE.test(path)) return;
    const now = new Date().toISOString();
    const source = clean(referrer, 300);
    run(`INSERT INTO seo_not_found (path, hits, referrer, first_seen_at, last_seen_at) VALUES (?, 1, ?, ?, ?)
      ON CONFLICT(path) DO UPDATE SET hits = hits + 1, last_seen_at = excluded.last_seen_at, referrer = CASE WHEN excluded.referrer != '' THEN excluded.referrer ELSE referrer END`, [path, source, now, now]);
    if (Math.random() < 0.05) run('DELETE FROM seo_not_found WHERE path NOT IN (SELECT path FROM seo_not_found ORDER BY last_seen_at DESC LIMIT 300)');
  } catch { /* Logging a miss must never break the page. */ }
}

export const listNotFound = () => all('SELECT * FROM seo_not_found ORDER BY hits DESC, last_seen_at DESC LIMIT 300')
  .map((row) => ({ path: row.path, hits: row.hits, referrer: row.referrer, firstSeenAt: row.first_seen_at, lastSeenAt: row.last_seen_at }));

export function clearNotFound(path = '') {
  if (path) run('DELETE FROM seo_not_found WHERE path = ?', [path]);
  else run('DELETE FROM seo_not_found');
}

/* ------------------------------------------------------------------ content analysis */

type Check = { key: string; ok: boolean; label: string; detail: string; weight?: number };
const normal = (value: unknown) => String(value || '').toLowerCase().replace(/[’']/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const stripMarkdown = (value: string) => value.replace(/```[\s\S]*?```/g, ' ').replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/<[^>]+>/g, ' ').replace(/^[#>\-*+\d.\s]+/gm, '').replace(/[*_`~]+/g, '');

/**
 * Checks one article (or project) the way an editor would before publishing:
 * is the focus keyword where search engines look for it, is there enough to read,
 * is it structured and linked. Every check says what to do next.
 */
export function analyseContent({ kind, title, seoTitle = '', description = '', slug = '', markdown = '', keyword = '', coverImage = '', coverAlt = '', brand = '' }: { kind: 'post' | 'project'; title: string; seoTitle?: string; description?: string; slug?: string; markdown?: string; keyword?: string; coverImage?: string; coverAlt?: string; brand?: string }) {
  const checks: Check[] = [];
  // The title is the first thing on the page, so it counts as part of the text.
  const text = stripMarkdown(`${title}.\n\n${markdown}`);
  const wordCount = words(stripMarkdown(markdown));
  const key = normal(keyword);
  const has = (value: unknown) => Boolean(key) && ` ${normal(value)} `.includes(` ${key} `);
  const shownTitle = pageTitle(seoTitle || title, brand);
  const headings = (markdown.match(/^#{2,4}\s+.+$/gm) || []).map((line) => line.replace(/^#+\s+/, ''));
  const links = [...markdown.matchAll(/\[[^\]]*\]\(([^)\s]+)[^)]*\)/g)].map((match) => match[1]).filter((href) => !/^(mailto:|tel:|#)/i.test(href));
  const images = [...markdown.matchAll(/!\[([^\]]*)\]\([^)]*\)/g)];
  const sentences = text.split(/(?<=[.!?])\s+/).map((item) => item.trim()).filter((item) => words(item) > 2);
  const averageSentence = sentences.length ? Math.round(sentences.reduce((sum, item) => sum + words(item), 0) / sentences.length) : 0;
  const longParagraphs = markdown.split(/\n{2,}/).filter((block) => !/^#|^[-*>]|^\d+\./.test(block.trim()) && words(block) > 150).length;
  const minimum = kind === 'post' ? 300 : 150;
  const strong = kind === 'post' ? 600 : 250;

  // Without a keyword none of the keyword checks can pass, so the missing keyword carries
  // their combined weight. Choosing a keyword can then only raise the score.
  checks.push({ key: 'keyword', ok: Boolean(key), weight: key ? 2 : kind === 'post' ? 9 : 8, label: 'Focus keyword', detail: key ? `Targeting “${keyword.trim()}”.` : 'Choose the search phrase this page should rank for. The other keyword checks depend on it.' });
  if (key) {
    const occurrences = (` ${normal(text)} `.split(` ${key} `).length - 1);
    const density = wordCount ? (occurrences * key.split(' ').length / wordCount) * 100 : 0;
    checks.push({ key: 'kw-title', ok: has(seoTitle || title), weight: 2, label: 'Keyword in the title', detail: has(seoTitle || title) ? 'The title contains the focus keyword.' : 'Work the focus keyword into the title, ideally near the start.' });
    checks.push({ key: 'kw-description', ok: has(description), label: 'Keyword in the description', detail: has(description) ? 'The description contains the focus keyword.' : 'Mention the focus keyword in the description; search engines bold it in results.' });
    checks.push({ key: 'kw-slug', ok: has(slug.replace(/-/g, ' ')), label: 'Keyword in the address', detail: has(slug.replace(/-/g, ' ')) ? 'The page address contains the focus keyword.' : 'For new pages, use the focus keyword in the address. Don’t change the address of a page that already ranks.' });
    checks.push({ key: 'kw-intro', ok: has(text.split(/\s+/).slice(0, 120).join(' ')), label: 'Keyword in the opening', detail: has(text.split(/\s+/).slice(0, 120).join(' ')) ? 'The focus keyword appears in the opening paragraph.' : 'Use the focus keyword in the first paragraph, so readers and search engines know the topic at once.' });
    if (kind === 'post') checks.push({ key: 'kw-heading', ok: headings.some(has), label: 'Keyword in a subheading', detail: headings.some(has) ? 'A subheading contains the focus keyword.' : 'Use the focus keyword, or a close variation, in at least one subheading.' });
    checks.push({ key: 'kw-density', ok: occurrences >= 2 && density <= 3, label: 'Keyword use', detail: occurrences < 2 ? `The keyword appears ${occurrences} time${occurrences === 1 ? '' : 's'} in the text. Use it naturally a few more times.` : density > 3 ? `The keyword makes up ${density.toFixed(1)}% of the text, which reads as stuffing. Use it less.` : `The keyword appears ${occurrences} times (${density.toFixed(1)}% of the text).` });
  }
  checks.push({ key: 'title-length', ok: shownTitle.length >= 25 && shownTitle.length <= 65, label: 'Title length', detail: `The title shows as ${shownTitle.length} characters${shownTitle.length > 65 ? ' and will be cut off. Keep it under about 60.' : shownTitle.length < 25 ? '. Add a few descriptive words.' : ', which fits in search results.'}` });
  checks.push({ key: 'description-length', ok: description.length >= 70 && description.length <= 165, label: 'Description length', detail: !description ? 'Add a description of one or two sentences.' : `The description is ${description.length} characters${description.length > 165 ? ' and will be cut off. Aim for about 155.' : description.length < 70 ? '. Aim for 120 to 160.' : '.'}` });
  checks.push({ key: 'length', ok: wordCount >= minimum, weight: 2, label: 'Content length', detail: wordCount >= strong ? `${wordCount} words: a thorough page.` : wordCount >= minimum ? `${wordCount} words. Pages over ${strong} words tend to rank better.` : `${wordCount} words. Add detail until there are at least ${minimum}.` });
  if (kind === 'post') {
    checks.push({ key: 'headings', ok: headings.length >= 2 || wordCount < 300, label: 'Subheadings', detail: headings.length >= 2 ? `${headings.length} subheadings break the article into sections.` : 'Add subheadings to break the article into sections that are easy to scan.' });
    checks.push({ key: 'internal', ok: links.some((href) => href.startsWith('/')), label: 'Links to your own pages', detail: links.some((href) => href.startsWith('/')) ? 'The article links to other pages on your site.' : 'Link to a related project, article or the contact page, so readers and crawlers move through the site.' });
    checks.push({ key: 'external', ok: links.some((href) => /^https?:/i.test(href)), weight: 0.5, label: 'Links to other sites', detail: links.some((href) => /^https?:/i.test(href)) ? 'The article cites an outside source.' : 'Optional: link to a trustworthy outside source that supports a point.' });
    checks.push({ key: 'sentences', ok: averageSentence <= 22, label: 'Sentence length', detail: averageSentence ? `Sentences average ${averageSentence} words${averageSentence > 22 ? '. Shorter sentences are easier to read.' : '.'}` : 'No sentences found yet.' });
    checks.push({ key: 'paragraphs', ok: longParagraphs === 0, weight: 0.5, label: 'Paragraph length', detail: longParagraphs ? `${longParagraphs} paragraph${longParagraphs === 1 ? ' is' : 's are'} over 150 words. Split long paragraphs.` : 'Paragraphs are a comfortable length.' });
    if (images.length) checks.push({ key: 'image-alt', ok: images.every((image) => image[1].trim()), label: 'Image descriptions', detail: images.every((image) => image[1].trim()) ? 'Every image in the article has a description.' : 'Some images in the article have no description (alt text).' });
  }
  checks.push({ key: 'cover', ok: Boolean(coverImage) && Boolean(coverAlt), label: 'Cover image', detail: !coverImage ? 'Add a cover image; it is also the preview when the page is shared.' : !coverAlt ? 'Describe the cover image in a short sentence (alt text).' : 'The cover image has a description.' });

  const total = checks.reduce((sum, check) => sum + (check.weight ?? 1), 0);
  const passed = checks.reduce((sum, check) => sum + (check.ok ? check.weight ?? 1 : 0), 0);
  return { score: Math.round((passed / total) * 100), wordCount, readingMinutes: Math.max(1, Math.round(wordCount / 220)), checks: checks.map(({ weight: _weight, ...check }) => check) };
}

/** Saves the search fields of one article or project from the SEO section. */
export function updateContentSeo(kind: string, id: string, input: any) {
  const table = kind === 'post' ? 'blog_posts' : kind === 'project' ? 'projects' : '';
  if (!table) throw fail('Unknown content type.');
  const row: any = one(`SELECT id, title FROM ${table} WHERE id = ?`, [String(id || '')]);
  if (!row) throw Object.assign(new Error('That page no longer exists.'), { status: 404 });
  const seoTitle = clean(input?.seoTitle, 400); const seoDescription = clean(input?.seoDescription, 800);
  const focusKeyword = clean(input?.focusKeyword, 200); const coverAlt = clean(input?.coverAlt, 600);
  if (seoTitle.length > 180) throw fail('The SEO title is too long (180 characters at most).');
  if (seoDescription.length > 400) throw fail('The SEO description is too long (400 characters at most).');
  if (focusKeyword.length > 80) throw fail('The focus keyword is too long. Use a short search phrase.');
  if (coverAlt.length > 300) throw fail('The image description is too long (300 characters at most).');
  run(`UPDATE ${table} SET seo_title = ?, seo_description = ?, focus_keyword = ?, cover_alt = ?, updated_at = ? WHERE id = ?`, [seoTitle, seoDescription, focusKeyword, coverAlt, new Date().toISOString(), row.id]);
  return { id: row.id, title: row.title };
}

/* ------------------------------------------------------------------ monitoring */

export function siteBaseUrl() {
  const configured = String(getSetting('seo', {} as any).canonicalUrl || process.env.APP_ORIGIN || 'http://localhost:5100');
  try { return new URL(configured).origin; } catch { return 'http://localhost:5100'; }
}

/** One score per day, so the SEO section can show whether things are improving. */
export function recordSnapshot(audit: { score: number; summary: { pages: number; good: number; warnings: number; errors: number } }) {
  const day = new Date().toISOString().slice(0, 10);
  run(`INSERT INTO seo_snapshots (day, score, pages, good, warnings, errors, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(day) DO UPDATE SET score = excluded.score, pages = excluded.pages, good = excluded.good, warnings = excluded.warnings, errors = excluded.errors`,
    [day, audit.score, audit.summary.pages, audit.summary.good, audit.summary.warnings, audit.summary.errors, new Date().toISOString()]);
  if (Math.random() < 0.05) run("DELETE FROM seo_snapshots WHERE day < date('now', '-400 days')");
}
export const listSnapshots = (days = 90) => all('SELECT day, score, pages, good, warnings, errors FROM seo_snapshots ORDER BY day DESC LIMIT ?', [days]).reverse();

// Search engines, AI assistants and link-preview fetchers, recognised by how they identify themselves.
const CRAWLERS: [RegExp, string, 'search' | 'ai' | 'social' | 'seo'][] = [
  [/googlebot|google-inspectiontool|googleother/i, 'Google', 'search'], [/bingbot|msnbot/i, 'Bing', 'search'], [/duckduckbot/i, 'DuckDuckGo', 'search'],
  [/yandex/i, 'Yandex', 'search'], [/baiduspider/i, 'Baidu', 'search'], [/applebot/i, 'Apple', 'search'],
  [/oai-searchbot|chatgpt-user|gptbot/i, 'ChatGPT', 'ai'], [/claudebot|claude-web|anthropic/i, 'Claude', 'ai'], [/perplexitybot|perplexity-user/i, 'Perplexity', 'ai'],
  [/google-extended|gemini/i, 'Gemini', 'ai'], [/meta-externalagent/i, 'Meta AI', 'ai'],
  [/facebookexternalhit|facebot/i, 'Facebook', 'social'], [/twitterbot/i, 'X (Twitter)', 'social'], [/linkedinbot/i, 'LinkedIn', 'social'],
  [/whatsapp/i, 'WhatsApp', 'social'], [/slackbot/i, 'Slack', 'social'], [/telegrambot/i, 'Telegram', 'social'], [/discordbot/i, 'Discord', 'social'],
  [/ahrefsbot/i, 'Ahrefs', 'seo'], [/semrushbot/i, 'Semrush', 'seo'], [/mj12bot/i, 'Majestic', 'seo'],
];
const crawlerKind = Object.fromEntries(CRAWLERS.map(([, name, kind]) => [name, kind]));

export function recordCrawler(userAgent = '', path = '') {
  try {
    const match = CRAWLERS.find(([pattern]) => pattern.test(userAgent));
    if (!match) return;
    const now = new Date().toISOString();
    run(`INSERT INTO seo_crawls (day, bot, hits, last_path, last_seen_at) VALUES (?, ?, 1, ?, ?)
      ON CONFLICT(day, bot) DO UPDATE SET hits = hits + 1, last_path = excluded.last_path, last_seen_at = excluded.last_seen_at`, [now.slice(0, 10), match[1], clean(path, 200), now]);
    if (Math.random() < 0.02) run("DELETE FROM seo_crawls WHERE day < date('now', '-120 days')");
  } catch { /* Counting a crawler must never break the page. */ }
}

export function crawlerReport(days = 30) {
  const rows = all("SELECT * FROM seo_crawls WHERE day >= date('now', ?) ORDER BY day", [`-${days} days`]);
  const bots = new Map<string, any>();
  const daily = new Map<string, number>();
  for (const row of rows) {
    const item = bots.get(row.bot) || { name: row.bot, kind: crawlerKind[row.bot] || 'search', hits: 0, lastSeenAt: '', lastPath: '' };
    item.hits += row.hits;
    if (row.last_seen_at > item.lastSeenAt) { item.lastSeenAt = row.last_seen_at; item.lastPath = row.last_path; }
    bots.set(row.bot, item);
    daily.set(row.day, (daily.get(row.day) || 0) + row.hits);
  }
  return { days, total: rows.reduce((sum, row) => sum + row.hits, 0), bots: [...bots.values()].sort((a, b) => b.hits - a.hits), daily: [...daily.entries()].map(([day, hits]) => ({ day, hits })) };
}

/**
 * Looks at the live site from the outside, the way a search engine would: does the
 * address answer, is it this site, and are the sitemap and robots file reachable.
 */
export async function checkLiveSite() {
  const baseUrl = siteBaseUrl();
  const brand = String(getSetting('profile', {} as any).brandName || 'codecSTUDIO');
  if (isLocal(baseUrl) || !baseUrl.startsWith('http')) return { baseUrl, ran: false, checks: [{ key: 'address', ok: false, label: 'Site address', detail: 'Set your real site address under Site settings, then run this check again.' }] };
  const get = async (path: string) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    const started = Date.now();
    try {
      const response = await fetch(`${baseUrl}${path}`, { signal: controller.signal, redirect: 'follow', headers: { 'User-Agent': 'site-health-check/1.0' } });
      const body = (await response.text()).slice(0, 400000);
      return { ok: response.ok, status: response.status, body, ms: Date.now() - started, finalUrl: response.url, type: response.headers.get('content-type') || '' };
    } catch (error: any) {
      return { ok: false, status: 0, body: '', ms: Date.now() - started, finalUrl: '', type: '', error: error?.name === 'AbortError' ? 'It did not answer within 9 seconds.' : 'It could not be reached.' };
    } finally { clearTimeout(timer); }
  };
  const [home, sitemap, robots, missing] = await Promise.all([get('/'), get('/sitemap.xml'), get('/robots.txt'), get('/this-page-should-not-exist-seo-check')]);
  const dnsToken = getSeoTools().verification.googleDns;
  let dnsPublished = false;
  if (dnsToken) {
    try { dnsPublished = (await resolveTxt(new URL(baseUrl).hostname.replace(/^www\./, ''))).some((parts) => parts.join('').trim() === `google-site-verification=${dnsToken}`); } catch { dnsPublished = false; }
  }
  const title = home.body.match(/<title>([\s\S]*?)<\/title>/i)?.[1]?.trim() || '';
  const isThisSite = home.ok && home.body.toLowerCase().includes(brand.toLowerCase()) && /id="root"|application\/ld\+json/.test(home.body);
  const canonical = home.body.match(/<link\s+rel="canonical"\s+href="([^"]*)"/i)?.[1] || '';
  const sitemapUrls = (sitemap.body.match(/<loc>/g) || []).length;
  const checks = [
    { key: 'reachable', ok: home.ok, label: 'The site answers', detail: home.ok ? `${baseUrl} responded in ${home.ms} ms.` : `${baseUrl} ${home.error || `answered with error ${home.status}`}.` },
    { key: 'https', ok: home.ok && home.finalUrl.startsWith('https://'), label: 'Secure connection', detail: home.finalUrl.startsWith('https://') ? 'The site is served over https.' : 'The site is not served over https. Search engines mark it as not secure.' },
    { key: 'identity', ok: isThisSite, label: 'This site is what’s live', detail: isThisSite ? `The live homepage is this site (“${title.slice(0, 70)}”).` : home.ok ? `The address is serving a different page${title ? ` (“${title.slice(0, 60)}”)` : ''}. This portfolio has not been deployed there yet.` : 'Could not read the homepage.' },
    { key: 'indexable', ok: isThisSite && !/<meta\s+name="robots"\s+content="[^"]*noindex/i.test(home.body), label: 'Homepage can be indexed', detail: !isThisSite ? 'Checked once this site is live.' : /noindex/i.test(home.body.match(/<meta\s+name="robots"[^>]*>/i)?.[0] || '') ? 'The homepage tells search engines not to index it.' : 'The homepage allows indexing.' },
    { key: 'canonical', ok: isThisSite && canonical.startsWith(baseUrl), label: 'Canonical address', detail: !isThisSite ? 'Checked once this site is live.' : canonical ? `The homepage names ${canonical} as its address.` : 'The homepage has no canonical address.' },
    { key: 'sitemap', ok: sitemap.ok && sitemapUrls > 0, label: 'Sitemap', detail: sitemap.ok && sitemapUrls ? `The sitemap lists ${sitemapUrls} pages.` : 'The sitemap could not be read at /sitemap.xml.' },
    { key: 'robots', ok: robots.ok && /sitemap:/i.test(robots.body) && !/^disallow:\s*\/\s*$/im.test(robots.body), label: 'Robots file', detail: !robots.ok ? 'robots.txt could not be read.' : /^disallow:\s*\/\s*$/im.test(robots.body) ? 'robots.txt blocks the whole site from search engines.' : /sitemap:/i.test(robots.body) ? 'robots.txt allows crawling and points to the sitemap.' : 'robots.txt does not point to the sitemap.' },
    { key: 'not-found', ok: missing.status === 404, label: 'Missing pages', detail: missing.status === 404 ? 'A page that does not exist correctly answers “not found”.' : `A page that does not exist answered ${missing.status || 'nothing'} instead of “not found”, which can confuse search engines.` },
    ...(dnsToken ? [{ key: 'google-dns', ok: dnsPublished, label: 'Google verification record', detail: dnsPublished ? 'The Google verification record is published in your domain’s DNS.' : 'The Google verification record was not found in your domain’s DNS. Add it as a TXT record where the domain is managed.' }] : []),
    { key: 'speed', ok: home.ok && home.ms < 1500, label: 'Response time', detail: home.ok ? `The homepage answered in ${home.ms} ms${home.ms >= 1500 ? ', which is slow. Under 800 ms is good.' : '.'}` : 'Not measured.' },
  ];
  // When the address is serving something else, the checks that read this site's own pages
  // cannot be judged yet. They are marked as waiting, so one cause is not shown as five faults.
  const notDeployed = home.ok && !isThisSite;
  const waitsOnDeploy = new Set(['indexable', 'canonical', 'sitemap', 'robots']);
  const judged = checks.map((check) => (notDeployed && waitsOnDeploy.has(check.key) ? { ...check, pending: true, detail: 'Will be checked once this portfolio is live at the address.' } : { ...check, pending: false }));
  const counted = judged.filter((check) => !check.pending);
  return { baseUrl, ran: true, checkedAt: new Date().toISOString(), notDeployed, passed: counted.filter((check) => check.ok).length, total: counted.length, waiting: judged.length - counted.length, checks: judged };
}

/* ------------------------------------------------------------------ audit */

type Issue = { level: 'error' | 'warning' | 'info'; message: string; fix: string };
const words = (value: unknown) => (String(value || '').replace(/[#*_`>\[\]()!-]+/g, ' ').match(/[\p{L}\p{N}’']+/gu) || []).length;
const isLocal = (value: string) => !value || /\/\/(localhost|127\.0\.0\.1|\[::1\])/i.test(value);

const livePosts = () => all("SELECT * FROM blog_posts WHERE status = 'published' AND (published_at IS NULL OR julianday(published_at) <= julianday('now')) ORDER BY published_at DESC");
const liveProjects = () => all("SELECT * FROM projects WHERE status = 'published' ORDER BY published_at DESC");

export function auditSite(baseUrl: string) {
  const content = getPublicContent();
  const brand = content.profile.brandName || 'codecSTUDIO';
  const privacy: any = getSetting('privacy', {});
  const siteImage = content.seo.socialImage || '';
  const pages: any[] = [];
  const content_items = new Map<string, any>();

  const add = (page: { path: string; kind: string; name: string; title: string; description: string; image?: string; imageAlt?: string; needsImage?: boolean; wordCount?: number; minWords?: number; slug?: string; autoDescription?: boolean; autoTitle?: boolean; edit: { section: string; id?: string; tab?: string }; canonical?: string }) => {
    const issues: Issue[] = [];
    const fullTitle = pageTitle(page.title, brand);
    if (!page.title) issues.push({ level: 'error', message: 'This page has no title.', fix: 'Add a title that says what the page is about.' });
    else if (fullTitle.length > 65) issues.push({ level: 'warning', message: `The title is ${fullTitle.length} characters, so search results will cut it off.`, fix: 'Keep the title under about 60 characters, including the brand name.' });
    else if (fullTitle.length < 25) issues.push({ level: 'warning', message: `The title is only ${fullTitle.length} characters.`, fix: 'Add a few words that describe the page, such as the service or type of project.' });
    if (!page.description) issues.push({ level: 'error', message: 'This page has no description.', fix: 'Write one or two sentences that summarise the page for search results.' });
    else if (page.description.length < 70) issues.push({ level: 'warning', message: `The description is only ${page.description.length} characters.`, fix: 'Aim for 120 to 160 characters so the search result has a useful summary.' });
    else if (page.description.length > 165) issues.push({ level: 'warning', message: `The description is ${page.description.length} characters and will be cut off.`, fix: 'Shorten it to about 155 characters.' });
    if (page.autoDescription && page.description) issues.push({ level: 'info', message: 'The description is generated from the page’s summary.', fix: 'Optional: write a custom SEO description for more control over the search result.' });
    if (page.needsImage && !page.image) issues.push({ level: 'warning', message: 'No image is set for sharing.', fix: 'Add a cover image so links to this page show a preview on social media and in chat apps.' });
    if (page.image && /\.svg(\?|$)/i.test(page.image)) issues.push({ level: 'warning', message: 'The sharing image is an SVG, which social networks don’t display.', fix: 'Use a JPG or PNG image.' });
    if (page.needsImage && page.image && !page.imageAlt) issues.push({ level: 'warning', message: 'The cover image has no description (alt text).', fix: 'Describe the image in a short sentence. It helps image search and screen readers.' });
    if (page.minWords && (page.wordCount || 0) < page.minWords) issues.push({ level: 'warning', message: `The page has about ${page.wordCount || 0} words, which is thin for search.`, fix: `Add detail until it has at least ${page.minWords} words.` });
    if (page.slug && (page.slug.length > 60 || /[A-Z_]/.test(page.slug))) issues.push({ level: 'warning', message: 'The page address is long or uses capitals or underscores.', fix: 'Use a short, lowercase address with dashes between words.' });
    if (page.canonical && !page.canonical.startsWith(baseUrl)) issues.push({ level: 'info', message: 'A custom canonical address points search engines to another site.', fix: 'Remove it unless this page was first published elsewhere.' });
    pages.push({ path: page.path, kind: page.kind, name: page.name, title: fullTitle, description: page.description, image: page.image || siteImage, url: `${baseUrl}${page.path === '/' ? '/' : page.path}`, edit: page.edit, issues });
  };

  for (const [path, name] of [['/', 'Home'], ...EDITABLE_PAGES] as [string, string][]) {
    const meta = staticPageMeta(path, content) || { title: '', description: '' };
    add({ path, kind: 'page', name, title: meta.title, description: meta.description, image: siteImage, edit: path === '/' ? { section: 'settings', tab: 'seo' } : { section: 'seo', tab: 'pages' } });
  }
  add({ path: '/privacy', kind: 'page', name: 'Privacy', title: privacy.title || 'Privacy notice', description: 'How this site collects, uses and stores the details you send through project enquiries and the site assistant.', edit: { section: 'settings', tab: 'assistant' } });

  for (const row of liveProjects()) {
    const project = mapProject(row);
    content_items.set(`/projects/${project.slug}`, { id: project.id, seoTitle: project.seoTitle || '', seoDescription: project.seoDescription || '', focusKeyword: row.focus_keyword || '', coverAlt: project.coverAlt || '', coverImage: project.coverImage || '', defaultTitle: project.title, defaultDescription: plainSummary(project.summary), updatedAt: project.updatedAt,
      analysis: analyseContent({ kind: 'project', title: project.title, seoTitle: project.seoTitle, description: plainSummary(project.seoDescription || project.summary), slug: project.slug, keyword: row.focus_keyword, coverImage: project.coverImage, coverAlt: project.coverAlt, brand, markdown: [project.summary, project.problem, project.approach, project.decisions, project.deliverables, project.outcome, contentBlocksToMarkdown(project.contentBlocks || [])].filter(Boolean).join('\n\n') }) });
    add({
      path: `/projects/${project.slug}`, kind: 'project', name: project.title, title: project.seoTitle || project.title, autoTitle: !project.seoTitle,
      description: plainSummary(project.seoDescription || project.summary), autoDescription: !project.seoDescription,
      image: project.socialImage || project.coverImage, imageAlt: project.coverAlt, needsImage: true, slug: project.slug, canonical: project.canonicalUrl,
      wordCount: words([project.summary, project.problem, project.approach, project.decisions, project.deliverables, project.outcome, contentBlocksToMarkdown(project.contentBlocks || [])].join(' ')), minWords: 150,
      edit: { section: 'projects', id: project.id },
    });
  }
  for (const row of livePosts()) {
    const post = mapPost(row, true);
    content_items.set(`/blog/${post.slug}`, { id: post.id, seoTitle: post.seoTitle || '', seoDescription: post.seoDescription || '', focusKeyword: row.focus_keyword || '', coverAlt: post.coverAlt || '', coverImage: post.coverImage || '', defaultTitle: post.title, defaultDescription: plainSummary(post.excerpt), updatedAt: post.updatedAt, publishedAt: post.publishedAt,
      analysis: analyseContent({ kind: 'post', title: post.title, seoTitle: post.seoTitle, description: plainSummary(post.seoDescription || post.excerpt), slug: post.slug, keyword: row.focus_keyword, coverImage: post.coverImage, coverAlt: post.coverAlt, brand, markdown: post.contentBlocks?.length ? contentBlocksToMarkdown(post.contentBlocks) : post.bodyMarkdown || '' }) });
    add({
      path: `/blog/${post.slug}`, kind: 'post', name: post.title, title: post.seoTitle || post.title, autoTitle: !post.seoTitle,
      description: plainSummary(post.seoDescription || post.excerpt), autoDescription: !post.seoDescription,
      image: post.socialImage || post.coverImage, imageAlt: post.coverAlt, needsImage: true, slug: post.slug, canonical: post.canonicalUrl,
      wordCount: words(post.contentBlocks?.length ? contentBlocksToMarkdown(post.contentBlocks) : post.bodyMarkdown), minWords: 300,
      edit: { section: 'posts', id: post.id },
    });
  }

  // Two pages competing with the same title or description confuse search engines.
  for (const field of ['title', 'description'] as const) {
    const seen = new Map<string, any[]>();
    for (const page of pages) { const key = String(page[field] || '').toLowerCase(); if (key) seen.set(key, [...(seen.get(key) || []), page]); }
    for (const group of seen.values()) if (group.length > 1) for (const page of group) {
      const others = group.filter((item) => item !== page).map((item) => item.name).slice(0, 2).join(', ');
      page.issues.unshift({ level: 'error', message: `The ${field} is the same as on: ${others}.`, fix: `Give every page its own ${field}.` });
    }
  }
  for (const page of pages) {
    const item = content_items.get(page.path);
    if (item) Object.assign(page, { content: item });
    const errors = page.issues.filter((item) => item.level === 'error').length;
    const warnings = page.issues.filter((item) => item.level === 'warning').length;
    const technical = Math.max(0, 100 - errors * 25 - warnings * 10);
    // Articles and projects are judged on their writing as well as their tags.
    page.score = item ? Math.round(technical * 0.5 + item.analysis.score * 0.5) : technical;
    page.status = errors ? 'error' : warnings ? 'warning' : 'good';
  }

  const tools = getSeoTools();
  const configured = String(getSetting('seo', {} as any).canonicalUrl || '');
  const siteChecks = [
    { key: 'address', ok: Boolean(configured) && !isLocal(configured) && configured.startsWith('https://'), label: 'Site address', good: `Search engines are told the site lives at ${baseUrl}.`, bad: 'Set your real https:// site address, so links in the sitemap and in shared previews point to the live site.', edit: { section: 'settings', tab: 'seo' } },
    { key: 'image', ok: Boolean(siteImage), label: 'Default sharing image', good: 'Pages without their own image fall back to the site image when shared.', bad: 'Add a default sharing image. Without it the homepage and the fixed pages show no preview when a link is shared.', edit: { section: 'settings', tab: 'seo' } },
    { key: 'google', ok: Boolean(tools.verification.google || tools.verification.googleDns), label: 'Google Search Console', good: tools.verification.googleDns ? 'Google verification is set up through your domain’s DNS record, which covers the whole domain.' : 'The Google verification code is in place.', bad: 'Add your Google Search Console code, then submit the sitemap there. It is the only way to see how Google indexes the site.', edit: { section: 'seo', tab: 'pages' } },
    { key: 'bing', ok: Boolean(tools.verification.bing), label: 'Bing Webmaster Tools', good: 'The Bing verification code is in place.', bad: 'Optional: add a Bing Webmaster Tools code. Bing also feeds DuckDuckGo and ChatGPT search.', optional: true, edit: { section: 'seo', tab: 'pages' } },
    { key: 'owner', ok: Boolean(content.profile.ownerName), label: 'Your name', good: 'Search engines can connect the site to you as a person.', bad: 'Add your name in the profile, so the site can be linked to you in search.', edit: { section: 'settings', tab: 'profile' } },
    { key: 'socials', ok: (content.profile.socials || []).length > 0, label: 'Social profiles', good: 'Your social profiles are linked, which helps search engines confirm who you are.', bad: 'Add at least one social profile (LinkedIn, GitHub) in the profile.', edit: { section: 'settings', tab: 'profile' } },
    { key: 'portrait', ok: Boolean(content.profile.photoUrl), label: 'Portrait', good: 'A portrait is set for your profile.', bad: 'Optional: add a portrait in the profile.', optional: true, edit: { section: 'settings', tab: 'profile' } },
    { key: 'blog', ok: pages.filter((page) => page.kind === 'post').length >= 3, label: 'Published articles', good: 'The blog has enough articles to be worth indexing.', bad: 'Publish at least three articles. Regular, useful writing is the strongest long-term source of search traffic.', optional: true, edit: { section: 'posts' } },
  ].map(({ good, bad, ...check }) => ({ ...check, message: check.ok ? good : bad }));

  const pageScore = pages.length ? pages.reduce((sum, page) => sum + page.score, 0) / pages.length : 0;
  const missed = siteChecks.filter((check) => !check.ok);
  const score = Math.max(0, Math.round(pageScore - missed.filter((check) => !check.optional).length * 6 - missed.filter((check) => check.optional).length * 2));
  return {
    score,
    summary: { pages: pages.length, good: pages.filter((page) => page.status === 'good').length, warnings: pages.filter((page) => page.status === 'warning').length, errors: pages.filter((page) => page.status === 'error').length },
    siteChecks, pages,
    files: { sitemap: `${baseUrl}/sitemap.xml`, rss: `${baseUrl}/rss.xml`, robots: `${baseUrl}/robots.txt`, llms: `${baseUrl}/llms.txt` },
    baseUrl, brand, liveAddress: !isLocal(baseUrl),
  };
}

/* ------------------------------------------------------------------ telling search engines about changes */

// The sitemap is built from the database each time it is requested, so a published
// page is in it immediately. On top of that, IndexNow tells Bing, Yandex, Seznam and
// others the moment a page is published, changed or removed, so they do not have to
// wait for their next visit. (Google does not accept such notices; it re-reads the
// sitemap submitted in Search Console on its own schedule.)
const INDEXNOW_KEY = 'seo_indexnow';

function indexNowState() {
  const saved: any = getSetting(INDEXNOW_KEY, {});
  return { key: /^[a-f0-9]{32}$/.test(saved.key || '') ? saved.key : '', lastAt: saved.lastAt || '', lastStatus: saved.lastStatus || '', lastDetail: saved.lastDetail || '', lastUrls: Array.isArray(saved.lastUrls) ? saved.lastUrls.slice(0, 10) : [] };
}
function saveIndexNowState(state: Record<string, unknown>) {
  run(`INSERT INTO site_settings (key, value_json, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`, [INDEXNOW_KEY, JSON.stringify(state), new Date().toISOString()]);
}
/** The key that proves to search engines that a notice really comes from this site. */
export function getIndexNowKey() {
  const state = indexNowState();
  if (state.key) return state.key;
  const key = randomUUID().replace(/-/g, '');
  saveIndexNowState({ ...state, key });
  return key;
}

export function indexingStatus() {
  const { key: _key, ...state } = indexNowState();
  const baseUrl = siteBaseUrl();
  return { ...state, active: !isLocal(baseUrl) && (process.env.NODE_ENV === 'production' || Boolean(process.env.INDEXNOW_ENDPOINT)), sitemap: `${baseUrl}/sitemap.xml` };
}

/**
 * Tells search engines that these pages changed. Runs in the background and never
 * holds up or fails the save that triggered it. It only sends from the live site.
 */
export function notifySearchEngines(paths: string[]) {
  try {
    const baseUrl = siteBaseUrl();
    const unique = [...new Set(paths.filter((path) => typeof path === 'string' && path.startsWith('/')))].slice(0, 50);
    if (!unique.length) return false;
    const live = !isLocal(baseUrl) && (process.env.NODE_ENV === 'production' || Boolean(process.env.INDEXNOW_ENDPOINT));
    const key = getIndexNowKey();
    const urlList = unique.map((path) => `${baseUrl}${path}`);
    const record = (lastStatus: string, lastDetail: string) => saveIndexNowState({ key, lastAt: new Date().toISOString(), lastStatus, lastDetail, lastUrls: urlList.slice(0, 10) });
    if (!live) { record('waiting', 'Not sent: notices go out once the site is live on its real address.'); return false; }
    setImmediate(async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10000);
      try {
        const response = await fetch(process.env.INDEXNOW_ENDPOINT || 'https://api.indexnow.org/indexnow', {
          method: 'POST', signal: controller.signal, headers: { 'Content-Type': 'application/json; charset=utf-8' },
          body: JSON.stringify({ host: new URL(baseUrl).host, key, keyLocation: `${baseUrl}/${key}.txt`, urlList }),
        });
        record(response.ok ? 'sent' : 'failed', response.ok ? `Search engines accepted ${urlList.length} page${urlList.length === 1 ? '' : 's'}.` : `Search engines answered with error ${response.status}.`);
      } catch { record('failed', 'The notice could not be delivered. The sitemap is still up to date.'); }
      finally { clearTimeout(timer); }
    });
    return true;
  } catch { return false; }
}

/** The public addresses affected when one project or article is saved, removed or restored. */
export function changedPaths(resource: string, before: any, after: any) {
  const base = resource === 'projects' ? '/projects' : resource === 'posts' ? '/blog' : '';
  if (!base) return [];
  const wasLive = before?.status === 'published'; const isLive = after?.status === 'published';
  if (!wasLive && !isLive) return [];
  return [...new Set([before?.slug && wasLive ? `${base}/${before.slug}` : '', after?.slug && isLive ? `${base}/${after.slug}` : '', base, '/'].filter(Boolean))];
}

/* ------------------------------------------------------------------ files for crawlers */

const xml = (value: unknown) => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;');
const fullUrl = (value: string, baseUrl: string) => { try { const url = new URL(value, `${baseUrl}/`); return ['http:', 'https:'].includes(url.protocol) ? url.href : ''; } catch { return ''; } };
const isoDate = (value: unknown) => (value && !Number.isNaN(Date.parse(String(value))) ? new Date(String(value)).toISOString() : '');

export function buildSitemap(baseUrl: string) {
  const projects = liveProjects();
  const posts = livePosts();
  const newest = (rows) => rows.map((row) => row.updated_at).filter(Boolean).sort().at(-1) || '';
  const settingsUpdated = (key) => (one('SELECT updated_at FROM site_settings WHERE key = ?', [key]) as any)?.updated_at || '';
  const features: any = getSetting('features', {});
  const entries: { path: string; updated?: string; image?: string; caption?: string }[] = [
    { path: '/', updated: [newest(projects), newest(posts), settingsUpdated('homepage')].sort().at(-1) },
    { path: '/projects', updated: newest(projects) },
    { path: '/about', updated: settingsUpdated('profile') },
    { path: '/blog', updated: newest(posts) },
    { path: '/contact' },
    ...((getSetting('booking', {}) as any).enabled === false ? [] : [{ path: '/book' }]),
    { path: '/privacy', updated: settingsUpdated('privacy') },
    ...(features.termsEnabled && features.termsBody ? [{ path: '/terms' }] : []),
    ...projects.map((row) => ({ path: `/projects/${row.slug}`, updated: row.updated_at, image: row.cover_image, caption: row.cover_alt || row.title })),
    ...posts.map((row) => ({ path: `/blog/${row.slug}`, updated: row.updated_at, image: row.cover_image, caption: row.cover_alt || row.title })),
  ];
  const body = entries.map((entry) => {
    const lastmod = isoDate(entry.updated);
    const image = entry.image && !/\.svg(\?|$)/i.test(entry.image) ? fullUrl(entry.image, baseUrl) : '';
    return `<url><loc>${xml(`${baseUrl}${entry.path}`)}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ''}${image ? `<image:image><image:loc>${xml(image)}</image:loc>${entry.caption ? `<image:caption>${xml(entry.caption)}</image:caption>` : ''}</image:image>` : ''}</url>`;
  }).join('');
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">${body}</urlset>`;
}

export function buildRss(baseUrl: string) {
  const content = getPublicContent();
  const brand = content.profile.brandName || 'codecSTUDIO';
  const meta = staticPageMeta('/blog', content);
  const posts = livePosts().slice(0, 30).map((row) => mapPost(row));
  const items = posts.map((post) => `<item><title>${xml(post.title)}</title><link>${xml(`${baseUrl}/blog/${post.slug}`)}</link><guid isPermaLink="true">${xml(`${baseUrl}/blog/${post.slug}`)}</guid>${post.publishedAt ? `<pubDate>${new Date(post.publishedAt).toUTCString()}</pubDate>` : ''}<description>${xml(plainSummary(post.seoDescription || post.excerpt, 400))}</description>${(post.categories || []).map((category) => `<category>${xml(category)}</category>`).join('')}</item>`).join('');
  const updated = posts[0]?.publishedAt ? `<lastBuildDate>${new Date(posts[0].publishedAt).toUTCString()}</lastBuildDate>` : '';
  return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>${xml(`${brand} blog`)}</title><link>${xml(`${baseUrl}/blog`)}</link><description>${xml(meta?.description || '')}</description><language>en</language>${updated}<atom:link href="${xml(`${baseUrl}/rss.xml`)}" rel="self" type="application/rss+xml" />${items}</channel></rss>`;
}

/** A plain-text guide to the site for AI assistants and AI search (the llms.txt convention). */
export function buildLlmsTxt(baseUrl: string) {
  const content = getPublicContent();
  const { profile } = content;
  const brand = profile.brandName || 'codecSTUDIO';
  const home = staticPageMeta('/', content);
  const line = (title: string, url: string, note = '') => `- [${title.replace(/[\[\]]/g, '')}](${url})${note ? `: ${plainSummary(note, 200)}` : ''}`;
  const projects = liveProjects().map((row) => mapProject(row));
  const posts = livePosts().map((row) => mapPost(row));
  return [
    `# ${brand}`, '',
    `> ${home?.description || ''}`, '',
    [profile.ownerName && `${profile.ownerName} is the person behind ${brand}.`, profile.role && `Roles: ${String(profile.role).replace(/\s*·\s*/g, ', ')}.`, profile.location && `Based in ${profile.location}.`, profile.email && `Contact: ${profile.email}.`].filter(Boolean).join(' '), '',
    '## Pages',
    line('Home', `${baseUrl}/`, home?.description), line('Projects', `${baseUrl}/projects`, staticPageMeta('/projects', content)?.description),
    line('About', `${baseUrl}/about`, staticPageMeta('/about', content)?.description), line('Blog', `${baseUrl}/blog`, staticPageMeta('/blog', content)?.description),
    line('Contact', `${baseUrl}/contact`, staticPageMeta('/contact', content)?.description),
    line('Book a call', `${baseUrl}/book`, staticPageMeta('/book', content)?.description), '',
    ...(content.services.length ? ['## Services', ...content.services.map((service) => `- ${service.title}${service.summary ? `: ${plainSummary(service.summary, 200)}` : ''}`), ''] : []),
    ...(projects.length ? ['## Projects', ...projects.map((project) => line(project.title, `${baseUrl}/projects/${project.slug}`, project.summary)), ''] : []),
    ...(posts.length ? ['## Articles', ...posts.map((post) => line(post.title, `${baseUrl}/blog/${post.slug}`, post.excerpt)), ''] : []),
  ].join('\n');
}
