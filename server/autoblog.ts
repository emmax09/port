// Auto-blog: an MCP server (Model Context Protocol, streamable HTTP at POST /mcp) that lets an
// AI client such as Codex or ChatGPT research, write and publish articles on this site.
//
// The AI does the writing; this file is the gatekeeper. Every article is checked before it is
// saved (length, structure, sources, links, duplicates, SEO score) and a daily maximum is enforced
// here on the server, so a misbehaving client cannot flood the blog or publish thin pages.
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { all, one, run } from './db.ts';
import { getSetting } from './content.ts';
import { saveResource } from './resources.ts';
import { composeCovers, createCovers } from './covers.ts';
import sharp from 'sharp';
import { analyseContent, changedPaths, notifySearchEngines, siteBaseUrl } from './seo.ts';

const SETTINGS_KEY = 'autoblog';
const TOKEN_KEY = 'autoblog_token';
const STATE_KEY = 'autoblog_state';
export const ARTICLE_KINDS = ['news', 'tutorial', 'how-to', 'tips', 'explainer'] as const;
const DEFAULT_TOPICS = ['Artificial intelligence news and new AI tools', 'Web development tutorials (HTML, CSS, JavaScript, React)', 'WordPress how-tos and fixes', 'Tech tips and tricks for everyday users', 'Web design and user experience', 'Technology industry updates', 'SEO and website performance'];
const DEFAULT_BRIEF = 'Write for curious readers and business owners, in plain, confident English. Every article must teach something a reader can use today: explain the why, then show the steps, with concrete examples. For news, report only what the linked sources say, name the source in the text, and add what it means for the reader. No filler introductions, no invented facts, quotes, statistics or product features.';

const fail = (message: string, status = 400) => Object.assign(new Error(message), { status });
const saveSetting = (key: string, value: unknown) => run(`INSERT INTO site_settings (key, value_json, updated_at) VALUES (?, ?, ?)
  ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`, [key, JSON.stringify(value), new Date().toISOString()]);
const clean = (value: unknown, max: number) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const whole = (value: unknown, fallback: number, min: number, max: number) => { const number = Math.round(Number(value)); return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback; };
const sha = (value: string) => createHash('sha256').update(value).digest('hex');

/* ------------------------------------------------------------------ settings */

export function getAutoblogSettings() {
  const saved: any = getSetting(SETTINGS_KEY, {});
  const maxPerDay = whole(saved.maxPerDay, 10, 1, 24);
  let timezone = clean(saved.timezone, 60) || 'Africa/Lagos';
  try { new Intl.DateTimeFormat('en', { timeZone: timezone }); } catch { timezone = 'UTC'; }
  return {
    enabled: saved.enabled !== false,
    mode: saved.mode === 'draft' ? 'draft' : 'publish',
    minPerDay: Math.min(maxPerDay, whole(saved.minPerDay, 5, 0, 24)), maxPerDay,
    minWords: whole(saved.minWords, 900, 300, 4000), minScore: whole(saved.minScore, 75, 40, 95),
    author: clean(saved.author, 120), timezone,
    topics: (Array.isArray(saved.topics) ? saved.topics : DEFAULT_TOPICS).map((item) => clean(item, 120)).filter(Boolean).slice(0, 30),
    brief: String(saved.brief ?? DEFAULT_BRIEF).trim().slice(0, 4000),
  };
}

export function saveAutoblogSettings(input: any) {
  const current = getAutoblogSettings();
  const next: any = { ...current };
  if (typeof input?.enabled === 'boolean') next.enabled = input.enabled;
  if (input?.mode !== undefined) { if (!['publish', 'draft'].includes(input.mode)) throw fail('Choose publish automatically or save as drafts.'); next.mode = input.mode; }
  for (const [key, min, max, label] of [['minPerDay', 0, 24, 'Minimum per day'], ['maxPerDay', 1, 24, 'Maximum per day'], ['minWords', 300, 4000, 'Minimum words'], ['minScore', 40, 95, 'Minimum SEO score']] as [string, number, number, string][]) {
    if (input?.[key] === undefined) continue;
    const number = Number(input[key]);
    if (!Number.isInteger(number) || number < min || number > max) throw fail(`${label} must be a whole number from ${min} to ${max}.`);
    next[key] = number;
  }
  if (next.minPerDay > next.maxPerDay) throw fail('The daily minimum cannot be higher than the daily maximum.');
  if (input?.author !== undefined) next.author = clean(input.author, 120);
  if (input?.timezone !== undefined) { const zone = clean(input.timezone, 60); try { new Intl.DateTimeFormat('en', { timeZone: zone }); } catch { throw fail('That time zone is not recognised. Use a name like Africa/Lagos.'); } next.timezone = zone; }
  if (input?.topics !== undefined) {
    const topics = (Array.isArray(input.topics) ? input.topics : String(input.topics).split('\n')).map((item) => clean(item, 120)).filter(Boolean);
    if (!topics.length) throw fail('Add at least one topic to write about.');
    if (topics.length > 30) throw fail('Keep the list to 30 topics at most.');
    next.topics = topics;
  }
  if (input?.brief !== undefined) { const brief = String(input.brief).trim(); if (brief.length > 4000) throw fail('The writing brief is too long (4,000 characters at most).'); next.brief = brief; }
  saveSetting(SETTINGS_KEY, next);
  return getAutoblogSettings();
}

/* ------------------------------------------------------------------ access key */

/** Creates (or replaces) the access key. The key itself is returned once and only its fingerprint is stored. */
export function createAutoblogToken() {
  const token = `csmcp_${randomBytes(30).toString('base64url')}`;
  saveSetting(TOKEN_KEY, { hash: sha(token), hint: `${token.slice(0, 10)}…${token.slice(-4)}`, createdAt: new Date().toISOString() });
  return token;
}
export function revokeAutoblogToken() { saveSetting(TOKEN_KEY, {}); }
export function autoblogTokenInfo() {
  const saved: any = getSetting(TOKEN_KEY, {});
  return { exists: Boolean(saved.hash), hint: saved.hint || '', createdAt: saved.createdAt || '' };
}
function tokenMatches(token: string) {
  const saved: any = getSetting(TOKEN_KEY, {});
  if (!saved.hash || !token) return false;
  const given = Buffer.from(sha(token), 'hex'); const wanted = Buffer.from(String(saved.hash), 'hex');
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}

/* ------------------------------------------------------------------ log and daily count */

const dayKey = (date: Date, timezone: string) => new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
function record(action: string, entry: { postId?: string; title?: string; kind?: string; score?: number; words?: number; detail?: string }) {
  run('INSERT INTO autoblog_log (id, post_id, title, action, kind, score, words, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [randomUUID(), entry.postId || '', clean(entry.title, 200), action, entry.kind || '', Math.round(entry.score || 0), Math.round(entry.words || 0), String(entry.detail || '').slice(0, 1500), new Date().toISOString()]);
}
export function autoblogLog(limit = 100) {
  return (all('SELECT l.*, p.slug, p.status FROM autoblog_log l LEFT JOIN blog_posts p ON p.id = l.post_id ORDER BY l.created_at DESC LIMIT ?', [Math.min(500, Math.max(1, limit))]) as any[])
    .map((row) => ({ id: row.id, postId: row.post_id, title: row.title, action: row.action, kind: row.kind, score: row.score, words: row.words, detail: row.detail, createdAt: row.created_at, slug: row.slug || '', status: row.status || '' }));
}
export function autoblogToday(settings = getAutoblogSettings()) {
  const today = dayKey(new Date(), settings.timezone);
  const rows = (all('SELECT action, created_at FROM autoblog_log WHERE created_at >= ? ORDER BY created_at DESC', [new Date(Date.now() - 36 * 3600000).toISOString()]) as any[])
    .filter((row) => dayKey(new Date(row.created_at), settings.timezone) === today);
  const count = (action: string) => rows.filter((row) => row.action === action).length;
  const published = count('published');
  return { date: today, published, drafted: count('drafted'), rejected: count('rejected'), minPerDay: settings.minPerDay, maxPerDay: settings.maxPerDay, stillNeeded: Math.max(0, settings.minPerDay - published), remaining: Math.max(0, settings.maxPerDay - published) };
}
const createdHere = (postId: string) => Boolean(one("SELECT 1 AS ok FROM autoblog_log WHERE post_id = ? AND action IN ('published', 'drafted') LIMIT 1", [postId]));
let lastSeenWrite = 0;
function touch(client = '') {
  if (!client && Date.now() - lastSeenWrite < 60000) return;
  lastSeenWrite = Date.now();
  const saved: any = getSetting(STATE_KEY, {});
  saveSetting(STATE_KEY, { lastSeenAt: new Date().toISOString(), client: client || saved.client || '' });
}
export const autoblogState = () => { const saved: any = getSetting(STATE_KEY, {}); return { lastSeenAt: saved.lastSeenAt || '', client: saved.client || '' }; };

/* ------------------------------------------------------------------ the quality gate */

const wordsOf = (text: string) => (text.replace(/```[\s\S]*?```/g, ' ').replace(/[#>*_`\[\]()!|-]/g, ' ').match(/[\p{L}\p{N}’']+/gu) || []).length;
const slugify = (value: string) => value.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 90).replace(/-$/, '');
const STOP = new Set('a an the and or of to in on for with from by at is are how what why your you my our vs versus guide best top new'.split(' '));
const titleWords = (title: string) => new Set(title.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter((word) => word.length > 1 && !STOP.has(word)));
function similarity(a: string, b: string) {
  const left = titleWords(a); const right = titleWords(b);
  if (!left.size || !right.size) return 0;
  let shared = 0; for (const word of left) if (right.has(word)) shared += 1;
  return shared / (left.size + right.size - shared);
}
const livePostsSql = "status = 'published' AND (published_at IS NULL OR julianday(published_at) <= julianday('now'))";

/** Pages an article may link to. Links to anything else on this site are treated as broken. */
function internalTargets() {
  const posts = (all(`SELECT slug, title, categories_json FROM blog_posts WHERE ${livePostsSql} ORDER BY published_at DESC LIMIT 400`) as any[])
    .map((row) => ({ url: `/blog/${row.slug}`, title: row.title, type: 'article' }));
  const projects = (all("SELECT slug, title FROM projects WHERE status = 'published' ORDER BY published_at DESC") as any[]).map((row) => ({ url: `/projects/${row.slug}`, title: row.title, type: 'project' }));
  const pages = [['/', 'Home'], ['/#services', 'Services'], ['/projects', 'Projects'], ['/about', 'About'], ['/blog', 'Blog'], ['/contact', 'Contact: start a project'], ['/book', 'Book a free call']].map(([url, title]) => ({ url, title, type: 'page' }));
  return [...pages, ...projects, ...posts];
}

function listOf(value: unknown, max: number, each = 40) {
  const items = (Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : []).map((item) => clean(item, each)).filter(Boolean);
  return [...new Set(items)].slice(0, max);
}
function sourcesOf(value: unknown) {
  return (Array.isArray(value) ? value : []).map((item: any) => ({ title: clean(item?.title, 160), url: String(item?.url || '').trim() }))
    .filter((item) => { try { return new URL(item.url).protocol === 'https:'; } catch { return false; } }).slice(0, 12);
}

/** Normalises what the AI sent and lists every reason it cannot be accepted. */
export function reviewArticle(input: any, settings = getAutoblogSettings(), excludeId = '') {
  const base = siteBaseUrl().replace(/\/+$/, '');
  const host = (() => { try { return new URL(base).host; } catch { return ''; } })();
  const kind = ARTICLE_KINDS.includes(input?.kind) ? input.kind : '';
  const title = clean(input?.title, 200);
  const excerpt = clean(input?.excerpt, 700);
  const sources = sourcesOf(input?.sources);
  // AI clients sometimes escape backticks (\`), which breaks every code sample: undo that.
  let body = String(input?.body_markdown ?? '').replace(/\r\n/g, '\n').replace(/\\`/g, '`').trim();
  // Links written with the full site address are stored as site-relative links.
  if (base) body = body.split(`](${base}/`).join('](/');
  if (sources.length && !/^#{2,3}\s+(sources|references|further reading)\b/im.test(body)) body += `\n\n## Sources\n\n${sources.map((item) => `- [${(item.title || item.url).replace(/[\[\]]/g, '')}](${item.url})`).join('\n')}`;
  const slug = slugify(clean(input?.slug, 120) || title);
  const focusKeyword = clean(input?.focus_keyword, 80).toLowerCase();
  const seoTitle = clean(input?.seo_title, 180);
  const seoDescription = clean(input?.seo_description, 400);
  const categories = listOf(input?.categories, 6); const tags = listOf(input?.tags, 12);
  const coverImage = clean(input?.cover_image, 300); const coverAlt = clean(input?.cover_alt, 300);
  const problems: string[] = []; const notes: string[] = [];

  if (!kind) problems.push(`kind must be one of: ${ARTICLE_KINDS.join(', ')}.`);
  if (title.length < 25 || title.length > 110) problems.push(`title is ${title.length} characters; use 25 to 110.`);
  if (excerpt.length < 80 || excerpt.length > 300) problems.push(`excerpt is ${excerpt.length} characters; use 80 to 300 (a plain summary shown on the blog page).`);
  if (!slug) problems.push('slug could not be made from the title.');
  if (focusKeyword.length < 3) problems.push('focus_keyword is required: the search phrase this article should rank for.');
  if (seoDescription.length < 70 || seoDescription.length > 165) problems.push(`seo_description is ${seoDescription.length} characters; use 70 to 165.`);
  if (seoTitle.length > 70) problems.push(`seo_title is ${seoTitle.length} characters; keep it to 60 or fewer, or leave it out.`);
  if (categories.length < 1 || categories.length > 3) problems.push('categories needs 1 to 3 entries. Reuse existing categories from get_briefing where they fit.');
  if (tags.length < 2 || tags.length > 8) problems.push('tags needs 2 to 8 entries.');
  if (coverImage && !/^\/uploads\/[\w.-]+$/.test(coverImage)) problems.push('cover_image must be a path returned by upload_image (it starts with /uploads/), or be left out.');
  if (coverImage && !coverAlt) problems.push('cover_alt is required when there is a cover image.');

  const words = wordsOf(body);
  const minimum = kind === 'news' ? Math.min(settings.minWords, Math.max(450, Math.round(settings.minWords * 0.6))) : settings.minWords;
  if (words < minimum) problems.push(`body_markdown has ${words} words; a ${kind || 'post'} needs at least ${minimum}. Add depth (examples, steps, context), not padding.`);
  if (/^#\s+\S/m.test(body.replace(/```[\s\S]*?```/g, ''))) problems.push('Do not use a level-1 heading (# ) in the body; the title is the page heading. Start sections with ##.');
  const headings = (body.match(/^#{2,3}\s+.+$/gm) || []).length;
  if (headings < 3) problems.push(`The body has ${headings} subheadings; use at least 3 (## or ###) so it can be scanned.`);
  if (/lorem ipsum|\[insert[^\]]*\]|\bTODO\b|\bTBD\b|as an ai (language )?model|i (cannot|can't) browse/i.test(`${title}\n${body}`)) problems.push('The text contains placeholder or assistant wording (for example “[insert…]”, “TODO”, “as an AI”). Remove it.');
  if ((body.match(/^\s*```/gm) || []).length % 2) problems.push('A code block is opened with ``` but never closed (or the other way round). Every code block needs an opening and a closing ``` line.');
  // Outside code blocks, raw HTML would be drawn as part of the page instead of shown to the reader.
  if (/<\/?(?:div|section|details|summary|h[1-6]|ul|ol|li|table|form|input|button|style|span|p)\b[^>]*>/i.test(body.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, ''))) problems.push('The body contains raw HTML tags outside a code block. Put example markup inside a fenced code block (```html … ```) and tag names inside `backticks`.');
  if (/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}]/u.test(`${title}\n${excerpt}\n${body}`)) problems.push('Remove every emoji and decorative symbol from the title, summary and body. The site does not use them.');
  if (/<script|<iframe|javascript:/i.test(body)) problems.push('Scripts and embedded frames are not allowed in the body.');

  const links = [...body.matchAll(/(?<!!)\[[^\]]*\]\(([^)\s]+)[^)]*\)/g)].map((match) => match[1]);
  const targets = new Set(internalTargets().map((item) => item.url));
  const internal = links.filter((href) => href.startsWith('/'));
  const broken = [...new Set(internal.filter((href) => !targets.has(href.split('?')[0]) && !targets.has(href.split(/[?#]/)[0])))];
  if (broken.length) problems.push(`These links point to pages that do not exist on this site: ${broken.slice(0, 6).join(', ')}. Use only urls from get_briefing → link_targets.`);
  const goodInternal = new Set(internal.filter((href) => !broken.includes(href))).size;
  if (goodInternal < 2) problems.push(`The body has ${goodInternal} working links to this site; add at least 2 to related pages or articles from get_briefing → link_targets, placed where they help the reader.`);
  const external = [...new Set(links.filter((href) => { try { const url = new URL(href); return url.protocol === 'https:' && url.host !== host; } catch { return false; } }))];
  if (links.some((href) => /^http:\/\//i.test(href))) problems.push('Use https links only.');
  const neededSources = kind === 'news' ? 2 : 1;
  if (external.length < neededSources) problems.push(`The body links to ${external.length} outside sources; a ${kind || 'post'} needs at least ${neededSources} (official documentation, the original announcement, or a reputable publication).`);
  // The sources list is asked for when a news article is first written; later corrections keep the links already in the text.
  if (kind === 'news' && !excludeId && sources.length < 2) problems.push('News needs a sources list with at least 2 entries ({title, url}) that you actually read while researching.');

  const existing = all('SELECT id, title, slug FROM blog_posts WHERE id != ?', [excludeId]) as any[];
  if (existing.some((row) => row.slug === slug)) problems.push(`An article already uses the address /blog/${slug}. Choose a different angle and title.`);
  const twin = existing.map((row) => ({ row, score: similarity(row.title, title) })).sort((a, b) => b.score - a.score)[0];
  if (twin && twin.score >= 0.7) problems.push(`This is too close to the existing article “${twin.row.title}”. Pick a topic the blog has not covered, or a clearly different angle.`);

  const analysis = analyseContent({ kind: 'post', title, seoTitle, description: seoDescription || excerpt, slug, markdown: body, keyword: focusKeyword, coverImage: coverImage || '/uploads/generated', coverAlt: coverAlt || 'Generated banner', brand: String((getSetting('profile', {}) as any).brandName || '') });
  const failed = analysis.checks.filter((check: any) => !check.ok).map((check: any) => `${check.label}: ${check.detail}`);
  if (analysis.score < settings.minScore) problems.push(`SEO score is ${analysis.score}; it must be ${settings.minScore} or higher. Fix: ${failed.join(' | ')}`);
  else if (failed.length) notes.push(...failed);
  if (!coverImage) notes.push('No cover image was sent, so the site draws branded cover artwork and a sharing banner for this article.');

  return { ok: problems.length === 0, problems, notes, score: analysis.score, words, readingMinutes: analysis.readingMinutes,
    article: { kind, title, excerpt, body, slug, focusKeyword, seoTitle, seoDescription, categories, tags, coverImage, coverAlt, sources } };
}

/* ------------------------------------------------------------------ what the tools do */

const postUrl = (slug: string) => `${siteBaseUrl().replace(/\/+$/, '')}/blog/${slug}`;
const DRAWN_ALT = 'Abstract artwork in the site’s colours';
/** An article without a cover gets one drawn for it: wordless artwork for the site, and a titled banner for sharing. */
function coverFor(article: { title: string; categories: string[]; kind: string; coverImage: string; coverAlt: string }) {
  if (article.coverImage) return { coverImage: article.coverImage, coverAlt: article.coverAlt, socialImage: '' };
  const host = (() => { try { return new URL(siteBaseUrl()).host; } catch { return ''; } })();
  const made = createCovers({ title: article.title, category: article.categories[0] || '', kind: article.kind, brand: String((getSetting('profile', {}) as any).brandName || 'codecSTUDIO'), domain: /localhost|127\.0\.0\.1/.test(host) ? '' : host });
  return { coverImage: made.cover, coverAlt: made.cover ? DRAWN_ALT : '', socialImage: made.social };
}
const setKeyword = (id: string, keyword: string) => run('UPDATE blog_posts SET focus_keyword = ? WHERE id = ?', [keyword, id]);

function briefing() {
  const settings = getAutoblogSettings();
  const profile: any = getSetting('profile', {});
  const rows = all('SELECT title, slug, status, categories_json, tags_json, published_at FROM blog_posts ORDER BY COALESCE(published_at, created_at) DESC LIMIT 300') as any[];
  const tally = (key: string) => { const counts = new Map<string, number>(); for (const row of rows) { try { for (const item of JSON.parse(row[key] || '[]')) counts.set(item, (counts.get(item) || 0) + 1); } catch { /* ignore a damaged list */ } } return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name); };
  return {
    site: { name: profile.brandName || 'codecSTUDIO', url: siteBaseUrl(), author: settings.author || profile.ownerName || '', about: clean(profile.role, 200) },
    switched_on: settings.enabled,
    publishing: settings.mode === 'publish' ? 'Articles that pass every check are published immediately.' : 'Articles are saved as drafts for the owner to review.',
    today: autoblogToday(settings),
    rules: {
      kinds: ARTICLE_KINDS, minimum_words: settings.minWords, minimum_words_news: Math.min(settings.minWords, Math.max(450, Math.round(settings.minWords * 0.6))), minimum_seo_score: settings.minScore,
      must: ['Research with web search before writing; never write news from memory.', 'Every factual claim about a product, release, price, date or statistic must come from a source you link.', 'At least 2 links to this site from link_targets, placed naturally in the text.', 'At least 1 outside https source (2 for news), plus the sources list.', 'At least 3 subheadings; short paragraphs; steps as numbered lists; code in fenced blocks.', 'A topic and angle not already in existing_titles.', 'Original wording: never copy sentences from a source.'],
      never: ['Invented quotes, numbers, features or release dates.', 'Medical, legal or financial advice.', 'Affiliate links, paid placements or link schemes.', 'Clickbait titles the article does not deliver on.', 'Emoji or decorative symbols anywhere in an article.'],
    },
    writing_brief: settings.brief,
    topics: settings.topics,
    // Articles from earlier runs whose banner never arrived (a failed image, an interrupted run).
    needs_banner: (all(`SELECT id, title, excerpt, categories_json FROM blog_posts WHERE cover_alt = ? AND status != 'archived' ORDER BY created_at DESC LIMIT 20`, [DRAWN_ALT]) as any[])
      .filter((row) => createdHere(row.id)).slice(0, 4).map((row) => ({ id: row.id, title: row.title, about: row.excerpt, category: parseList(row.categories_json)[0] || '' })),
    existing_categories: tally('categories_json').slice(0, 40),
    existing_tags: tally('tags_json').slice(0, 80),
    existing_titles: rows.map((row) => row.title),
    link_targets: internalTargets().slice(0, 250),
  };
}

function quotaBlock(settings: ReturnType<typeof getAutoblogSettings>) {
  if (!settings.enabled) return 'Auto-blog is switched off in the site admin. Nothing can be saved until it is switched on.';
  return '';
}

function createArticle(input: any) {
  const settings = getAutoblogSettings();
  const off = quotaBlock(settings); if (off) throw fail(off, 403);
  const review = reviewArticle(input, settings);
  if (input?.dry_run === true) return { saved: false, would_pass: review.ok, problems: review.problems, notes: review.notes, seo_score: review.score, words: review.words };
  if (!review.ok) {
    record('rejected', { title: review.article.title, kind: review.article.kind, score: review.score, words: review.words, detail: review.problems.join('\n') });
    return { saved: false, problems: review.problems, seo_score: review.score, words: review.words, next: 'Fix every problem and call create_article again with the full article.' };
  }
  const today = autoblogToday(settings);
  const publish = settings.mode === 'publish' && today.remaining > 0 && input?.save_as_draft !== true;
  const reason = settings.mode !== 'publish' ? 'The site is set to save drafts for review.' : today.remaining <= 0 ? `Today’s maximum of ${settings.maxPerDay} published articles has been reached, so this was saved as a draft. Stop writing for today.` : input?.save_as_draft === true ? 'Saved as a draft as requested.' : '';
  const article = review.article;
  const cover = coverFor(article);
  const saved: any = saveResource('posts', null, {
    title: article.title, slug: article.slug, excerpt: article.excerpt, bodyMarkdown: article.body, coverImage: cover.coverImage, coverAlt: cover.coverAlt, socialImage: cover.socialImage,
    author: settings.author || undefined, categories: article.categories, tags: article.tags, seoTitle: article.seoTitle, seoDescription: article.seoDescription,
    status: publish ? 'published' : 'draft',
  }, null);
  setKeyword(saved.id, article.focusKeyword);
  record(publish ? 'published' : 'drafted', { postId: saved.id, title: saved.title, kind: article.kind, score: review.score, words: review.words, detail: reason });
  if (article.coverImage) tidySuppliedCover(saved.id);
  if (publish) notifySearchEngines(changedPaths('posts', null, saved));
  return { saved: true, id: saved.id, status: saved.status, url: postUrl(saved.slug), seo_score: review.score, words: review.words, notes: [reason, ...review.notes].filter(Boolean), today: autoblogToday(settings) };
}

function ownedPost(id: unknown) {
  const post: any = one('SELECT * FROM blog_posts WHERE id = ? OR slug = ?', [String(id || ''), String(id || '')]);
  if (!post) throw fail('No article has that id.', 404);
  if (!createdHere(post.id)) throw fail('That article was not created through this connection, so it cannot be changed from here.', 403);
  return post;
}
const parseList = (value: string) => { try { return JSON.parse(value || '[]'); } catch { return []; } };

function updateArticle(input: any) {
  const settings = getAutoblogSettings();
  const off = quotaBlock(settings); if (off) throw fail(off, 403);
  const post = ownedPost(input?.id);
  if (post.status === 'archived') throw fail('That article has been archived by the owner and cannot be changed.', 403);
  const merged = {
    kind: input?.kind || (one("SELECT kind FROM autoblog_log WHERE post_id = ? AND kind != '' ORDER BY created_at DESC LIMIT 1", [post.id]) as any)?.kind || 'explainer',
    title: input?.title ?? post.title, excerpt: input?.excerpt ?? post.excerpt, body_markdown: input?.body_markdown ?? post.body_markdown,
    // A published article keeps its address so links to it never break.
    slug: post.status === 'published' ? post.slug : input?.slug ?? post.slug,
    focus_keyword: input?.focus_keyword ?? post.focus_keyword, seo_title: input?.seo_title ?? post.seo_title, seo_description: input?.seo_description ?? post.seo_description,
    categories: input?.categories ?? parseList(post.categories_json), tags: input?.tags ?? parseList(post.tags_json),
    cover_image: input?.cover_image ?? post.cover_image, cover_alt: input?.cover_alt ?? post.cover_alt, sources: input?.sources ?? [],
  };
  const review = reviewArticle(merged, settings, post.id);
  if (!review.ok) return { saved: false, problems: review.problems, seo_score: review.score, words: review.words };
  const article = review.article;
  // Images drawn by the site are redrawn when the title changes, because the sharing banner carries the title.
  const drawn = Boolean(post.cover_image) && input?.cover_image === undefined && (post.cover_alt === DRAWN_ALT || /^Banner for the article /.test(post.cover_alt || ''));
  const redraw = drawn && (article.title !== post.title || post.cover_alt !== DRAWN_ALT || !post.social_image);
  const cover = coverFor(redraw ? { ...article, coverImage: '', coverAlt: '' } : article);
  const saved: any = saveResource('posts', post.id, {
    title: article.title, slug: article.slug, excerpt: article.excerpt, bodyMarkdown: article.body, coverImage: cover.coverImage, coverAlt: cover.coverAlt,
    author: post.author, categories: article.categories, tags: article.tags, seoTitle: article.seoTitle, seoDescription: article.seoDescription,
    canonicalUrl: post.canonical_url, socialImage: cover.socialImage || post.social_image, status: post.status, publishedAt: post.published_at || undefined,
  }, null);
  setKeyword(saved.id, article.focusKeyword);
  record('updated', { postId: saved.id, title: saved.title, kind: article.kind, score: review.score, words: review.words });
  if (input?.cover_image) tidySuppliedCover(saved.id);
  if (saved.status === 'published') notifySearchEngines(changedPaths('posts', { slug: post.slug, status: post.status }, saved));
  return { saved: true, id: saved.id, status: saved.status, url: postUrl(saved.slug), seo_score: review.score, words: review.words, notes: review.notes };
}

function publishArticle(input: any) {
  const settings = getAutoblogSettings();
  const off = quotaBlock(settings); if (off) throw fail(off, 403);
  if (settings.mode !== 'publish') throw fail('The site is set to save drafts for the owner to review, so articles cannot be published from here.', 403);
  const post = ownedPost(input?.id);
  if (post.status === 'published') return { saved: true, id: post.id, status: 'published', url: postUrl(post.slug) };
  if (post.status !== 'draft') throw fail('Only drafts can be published.', 409);
  const today = autoblogToday(settings);
  if (today.remaining <= 0) throw fail(`Today’s maximum of ${settings.maxPerDay} published articles has been reached. Try again tomorrow.`, 429);
  const kind = (one("SELECT kind FROM autoblog_log WHERE post_id = ? AND kind != '' ORDER BY created_at DESC LIMIT 1", [post.id]) as any)?.kind || 'explainer';
  const review = reviewArticle({ kind, title: post.title, excerpt: post.excerpt, body_markdown: post.body_markdown, slug: post.slug, focus_keyword: post.focus_keyword, seo_title: post.seo_title, seo_description: post.seo_description, categories: parseList(post.categories_json), tags: parseList(post.tags_json), cover_image: post.cover_image, cover_alt: post.cover_alt, sources: [] }, settings, post.id);
  if (!review.ok) return { saved: false, problems: review.problems, seo_score: review.score, next: 'Fix the draft with update_article, then publish again.' };
  run("UPDATE blog_posts SET status = 'published', published_at = ?, updated_at = ? WHERE id = ?", [new Date().toISOString(), new Date().toISOString(), post.id]);
  record('published', { postId: post.id, title: post.title, kind, score: review.score, words: review.words, detail: 'Published from a draft.' });
  notifySearchEngines(changedPaths('posts', { slug: post.slug, status: 'draft' }, { slug: post.slug, status: 'published' }));
  return { saved: true, id: post.id, status: 'published', url: postUrl(post.slug), today: autoblogToday(settings) };
}

function listArticles(input: any) {
  const status = ['draft', 'published', 'archived'].includes(input?.status) ? input.status : '';
  const search = clean(input?.search, 80).toLowerCase();
  const limit = whole(input?.limit, 30, 1, 100);
  const rows = (all(`SELECT id, title, slug, status, excerpt, categories_json, published_at, updated_at FROM blog_posts ${status ? 'WHERE status = ?' : ''} ORDER BY COALESCE(published_at, updated_at) DESC LIMIT 400`, status ? [status] : []) as any[])
    .filter((row) => !search || `${row.title} ${row.excerpt}`.toLowerCase().includes(search)).slice(0, limit);
  return { articles: rows.map((row) => ({ id: row.id, title: row.title, url: `/blog/${row.slug}`, status: row.status, categories: parseList(row.categories_json), published_at: row.published_at, editable_here: createdHere(row.id) })) };
}

function getArticle(input: any) {
  const post: any = one('SELECT * FROM blog_posts WHERE id = ? OR slug = ?', [String(input?.id || ''), String(input?.id || '')]);
  if (!post) throw fail('No article has that id.', 404);
  return { id: post.id, title: post.title, url: `/blog/${post.slug}`, status: post.status, excerpt: post.excerpt, body_markdown: post.body_markdown, categories: parseList(post.categories_json), tags: parseList(post.tags_json), focus_keyword: post.focus_keyword || '', seo_title: post.seo_title, seo_description: post.seo_description, cover_image: post.cover_image, cover_alt: post.cover_alt, published_at: post.published_at, editable_here: createdHere(post.id) };
}

const IMAGE_TYPES: Record<string, [string, (bytes: Buffer) => boolean]> = {
  'image/png': ['png', (bytes) => bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))],
  'image/jpeg': ['jpg', (bytes) => bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff],
  'image/webp': ['webp', (bytes) => bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP'],
};
async function uploadImage(input: any) {
  const settings = getAutoblogSettings();
  const off = quotaBlock(settings); if (off) throw fail(off, 403);
  const type = IMAGE_TYPES[String(input?.mime_type || '')];
  if (!type) throw fail('mime_type must be image/png, image/jpeg or image/webp.');
  const raw = String(input?.data_base64 || '').replace(/^data:[^,]+,/, '').replace(/\s+/g, '');
  if (!raw || !/^[A-Za-z0-9+/]+=*$/.test(raw)) throw fail('data_base64 must be the image file encoded as base64.');
  const bytes = Buffer.from(raw, 'base64');
  if (bytes.length < 200 || bytes.length > 6 * 1024 * 1024) throw fail('The image must be between 200 bytes and 6 MB.');
  if (!type[1](bytes)) throw fail('The file content does not match its mime_type.');
  // Sent for a particular article: finish it as that article's banner straight away.
  if (input?.article_id) {
    const post = ownedPost(input.article_id);
    if (post.status === 'archived') throw fail('That article has been archived by the owner and cannot be changed.', 403);
    const made = await attachCover(post, bytes, String(input?.inscription || ''), String(input?.alt || ''));
    return { attached: true, id: post.id, ...made };
  }
  // Otherwise keep a light copy (large originals slow the page down).
  let stored = bytes; let extension = type[0];
  try { stored = await sharp(bytes).rotate().resize({ width: 1600, withoutEnlargement: true }).webp({ quality: 84 }).toBuffer(); extension = 'webp'; } catch { /* keep the original if it cannot be re-encoded */ }
  const filename = `${randomUUID()}.${extension}`;
  writeFileSync(resolve(uploadsDirectory(), filename), stored, { flag: 'wx', mode: 0o644 });
  record('image', { title: filename, detail: `${Math.round(stored.length / 1024)} KB image uploaded` });
  return { url: `/uploads/${filename}`, use_as: 'Place it in the body as ![description](url). For an article banner, call upload_image again with article_id instead.' };
}

/* ------------------------------------------------------------------ the MCP surface */

const text = { type: 'string' }; const textList = { type: 'array', items: { type: 'string' } };
const articleFields = {
  kind: { type: 'string', enum: [...ARTICLE_KINDS], description: 'news = something that just happened (needs 2+ sources); tutorial = a guided build; how-to = steps to do one thing; tips = tricks and shortcuts; explainer = what something is and why it matters.' },
  title: { ...text, description: 'Headline, 25 to 110 characters. Specific and honest.' },
  excerpt: { ...text, description: 'Plain summary, 80 to 300 characters, shown on the blog page.' },
  body_markdown: { ...text, description: 'The full article in Markdown. No level-1 heading. At least 3 subheadings (##). Include 2+ links to this site (from get_briefing link_targets) and outside https sources.' },
  focus_keyword: { ...text, description: 'The search phrase to rank for, lower case. Use it in the title, the opening paragraph, one subheading and the seo_description.' },
  seo_description: { ...text, description: 'Search result description, 70 to 165 characters, containing the focus keyword.' },
  seo_title: { ...text, description: 'Optional search title, 60 characters or fewer. Leave out to use the title.' },
  categories: { ...textList, description: '1 to 3 categories. Prefer existing ones from get_briefing.' },
  tags: { ...textList, description: '2 to 8 tags.' },
  sources: { type: 'array', description: 'Pages you actually read while researching. Required for news (2+). Added as a Sources section if the body has none.', items: { type: 'object', properties: { title: text, url: text }, required: ['url'] } },
  cover_image: { ...text, description: 'Optional. A /uploads/… path returned by upload_image. Leave out and the site draws branded cover artwork and a sharing banner itself.' },
  cover_alt: { ...text, description: 'Describes the cover image. Required when cover_image is set.' },
  slug: { ...text, description: 'Optional address. Made from the title when left out.' },
};
const TOOLS = [
  { name: 'get_briefing', description: 'Call this first, every session. Returns the site, the writing brief and rules, the topics to cover, how many articles are still needed today and the daily maximum, existing titles (to avoid repeats), existing categories and tags, the pages you may link to, and any earlier articles that still need a banner.', inputSchema: { type: 'object', properties: {} }, run: briefing },
  { name: 'create_article', description: 'Check and save one finished article. It is published immediately when it passes every check (or saved as a draft if the site is set to drafts or today’s maximum is reached). If it fails, nothing is saved and the problems are listed: fix them all and call again. Set dry_run to true to check without saving.', inputSchema: { type: 'object', properties: { ...articleFields, dry_run: { type: 'boolean', description: 'Only check; do not save.' }, save_as_draft: { type: 'boolean', description: 'Save as a draft even when publishing is allowed.' } }, required: ['kind', 'title', 'excerpt', 'body_markdown', 'focus_keyword', 'seo_description', 'categories', 'tags'] }, run: createArticle },
  { name: 'update_article', description: 'Correct or improve an article that was created through this connection. Send only the fields that change. The result is checked like a new article.', inputSchema: { type: 'object', properties: { id: { ...text, description: 'The article id.' }, ...articleFields }, required: ['id'] }, run: updateArticle },
  { name: 'publish_article', description: 'Publish a draft that was created through this connection, if the site allows publishing and today’s maximum has not been reached.', inputSchema: { type: 'object', properties: { id: text }, required: ['id'] }, run: publishArticle },
  { name: 'list_articles', description: 'List articles on the blog, newest first. Use it to find related articles to link to, or to check what exists on a subject.', inputSchema: { type: 'object', properties: { status: { type: 'string', enum: ['draft', 'published', 'archived'] }, search: { ...text, description: 'Words to look for in titles and summaries.' }, limit: { type: 'integer', minimum: 1, maximum: 100 } } }, run: listArticles },
  { name: 'get_article', description: 'Read one article in full, by id or by the last part of its address.', inputSchema: { type: 'object', properties: { id: text }, required: ['id'] }, run: getArticle },
  { name: 'upload_image', description: 'Upload an image that you created or have the right to use (PNG, JPEG or WebP, up to 6 MB). With article_id it becomes that article’s banner: the site resizes it, adds the inscription and makes the sharing banner. Without article_id it returns a path for use inside an article body.', inputSchema: { type: 'object', properties: { data_base64: { ...text, description: 'The image file as base64.' }, mime_type: { type: 'string', enum: Object.keys(IMAGE_TYPES) }, article_id: { ...text, description: 'The article this is the banner for.' }, inscription: { ...text, description: 'Banner only: 2 to 4 plain words naming the topic.' }, alt: { ...text, description: 'Banner only: one plain sentence describing the image.' } }, required: ['data_base64', 'mime_type'] }, run: uploadImage },
];
const INSTRUCTIONS = 'This server publishes articles to a real, public website. Call get_briefing first and follow its rules. Research every article with web search and link your sources; never invent facts. Write one article at a time and save it with create_article. Stop when today.remaining is 0. You cannot delete articles or change ones you did not create.';
const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];

const calls = new Map<string, number[]>();
function tooMany(key: string) {
  const now = Date.now(); const recent = (calls.get(key) || []).filter((at) => now - at < 10 * 60000);
  recent.push(now); calls.set(key, recent);
  return recent.length > 240;
}

async function answer(message: any): Promise<any> {
  const id = message?.id;
  const reply = (result: unknown) => ({ jsonrpc: '2.0', id, result });
  const error = (code: number, text: string) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message: text } });
  if (!message || message.jsonrpc !== '2.0' || typeof message.method !== 'string') return error(-32600, 'Invalid request.');
  // Notifications carry no id and get no reply.
  if (id === undefined || id === null) return null;
  switch (message.method) {
    case 'initialize': {
      const wanted = String(message.params?.protocolVersion || '');
      touch(clean(`${message.params?.clientInfo?.name || ''} ${message.params?.clientInfo?.version || ''}`, 80) || 'MCP client');
      return reply({ protocolVersion: PROTOCOLS.includes(wanted) ? wanted : PROTOCOLS[0], capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'codecstudio-autoblog', title: 'codecSTUDIO auto-blog', version: '1.0.0' }, instructions: INSTRUCTIONS });
    }
    case 'ping': return reply({});
    case 'tools/list': return reply({ tools: TOOLS.map(({ run: _run, ...tool }) => tool) });
    case 'resources/list': return reply({ resources: [] });
    case 'prompts/list': return reply({ prompts: [] });
    case 'tools/call': {
      const tool = TOOLS.find((item) => item.name === message.params?.name);
      if (!tool) return error(-32602, `Unknown tool: ${String(message.params?.name || '')}`);
      touch();
      try {
        const result: any = await (tool.run as (input: any) => any)(message.params?.arguments || {});
        return reply({ content: [{ type: 'text', text: JSON.stringify(result, null, 1) }], isError: result?.saved === false && !('would_pass' in result) });
      } catch (problem: any) {
        if (!problem?.status) console.error('Auto-blog tool failed:', problem);
        return reply({ content: [{ type: 'text', text: problem?.status ? problem.message : 'The site could not complete that. Try again shortly.' }], isError: true });
      }
    }
    default: return error(-32601, `Method not found: ${message.method}`);
  }
}

/** Express handler for POST /mcp. */
export async function handleMcp(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store');
  const token = String(req.headers.authorization || '').match(/^Bearer\s+(\S+)$/i)?.[1] || '';
  if (!tokenMatches(token)) {
    res.setHeader('WWW-Authenticate', 'Bearer realm="autoblog"');
    return res.status(401).json({ jsonrpc: '2.0', id: null, error: { code: -32001, message: 'A valid access key is required. Create one in the site admin under Auto-blog.' } });
  }
  if (tooMany(sha(token).slice(0, 16))) return res.status(429).json({ jsonrpc: '2.0', id: null, error: { code: -32002, message: 'Too many requests. Wait a few minutes.' } });
  const body = req.body;
  if (!body || typeof body !== 'object') return res.status(400).json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Send a JSON-RPC message.' } });
  const replies = (await Promise.all((Array.isArray(body) ? body.slice(0, 20) : [body]).map(answer))).filter(Boolean);
  if (!replies.length) return res.status(202).end();
  return res.json(Array.isArray(body) ? replies : replies[0]);
}

const uploadsDirectory = () => { const directory = resolve(process.env.UPLOAD_DIR || 'uploads'); mkdirSync(directory, { recursive: true }); return directory; };

/**
 * Finishes artwork for an article and attaches it: the cover for the site (resized), the few
 * words shown over it, and the sharing banner (the artwork behind the title in the site's own type).
 */
async function attachCover(post: any, bytes: Buffer, label: string, alt: string) {
  if (bytes.length < 2000) throw fail('Send the image file itself (PNG, JPEG or WebP).');
  if (!Object.values(IMAGE_TYPES).some(([, matches]) => matches(bytes))) throw fail('The file is not a PNG, JPEG or WebP image.');
  const details = await sharp(bytes).metadata();
  if ((details.width || 0) < 900 || (details.height || 0) < 500) throw fail('The image is too small for a banner. Use at least 1200 × 630 pixels.');
  if ((details.width || 0) / (details.height || 1) < 1.2) throw fail('The image must be landscape (wider than it is tall), ideally 16:9.');
  const host = (() => { try { return new URL(siteBaseUrl()).host; } catch { return ''; } })();
  const kind = (one("SELECT kind FROM autoblog_log WHERE post_id = ? AND kind != '' ORDER BY created_at DESC LIMIT 1", [post.id]) as any)?.kind || '';
  const { cover, social } = await composeCovers(bytes, { title: post.title, label: clean(label, 40), kind, category: parseList(post.categories_json)[0] || '', brand: String((getSetting('profile', {}) as any).brandName || 'codecSTUDIO'), domain: /localhost|127\.0\.0\.1/.test(host) ? '' : host });
  const directory = uploadsDirectory();
  const coverPath = `/uploads/${randomUUID()}.webp`; const socialPath = `/uploads/${randomUUID()}.jpg`;
  writeFileSync(resolve(directory, coverPath.slice(9)), cover, { flag: 'wx', mode: 0o644 });
  writeFileSync(resolve(directory, socialPath.slice(9)), social, { flag: 'wx', mode: 0o644 });
  const coverAlt = clean(alt, 300) || `Illustration for the article “${post.title}”`.slice(0, 300);
  const coverLabel = clean(label, 40).replace(/[<>|]/g, '');
  run("UPDATE blog_posts SET cover_image = ?, cover_alt = ?, social_image = ?, cover_label = CASE WHEN ? != '' THEN ? ELSE cover_label END, updated_at = ? WHERE id = ?", [coverPath, coverAlt, socialPath, coverLabel, coverLabel, new Date().toISOString(), post.id]);
  record('image', { postId: post.id, title: post.title, detail: `Banner attached (${Math.round(cover.length / 1024)} KB).` });
  if (post.status === 'published') notifySearchEngines([`/blog/${post.slug}`]);
  return { cover_image: coverPath, social_image: socialPath };
}

/**
 * When the AI writer sets a cover itself (an uploaded file) instead of sending artwork to be
 * finished, the file is finished here afterwards: resized, and given its sharing banner.
 */
function tidySuppliedCover(postId: string) {
  setImmediate(async () => {
    try {
      const post: any = one('SELECT * FROM blog_posts WHERE id = ?', [postId]);
      if (!post?.cover_image || post.cover_alt === DRAWN_ALT || !/^\/uploads\/[\w.-]+$/.test(post.cover_image)) return;
      const file = resolve(uploadsDirectory(), post.cover_image.slice(9));
      if (!existsSync(file)) return;
      const bytes = readFileSync(file);
      // Already finished by this site: a light WebP with a sharing banner beside it.
      if (post.social_image && /\.webp$/.test(post.cover_image) && bytes.length < 400 * 1024) return;
      await attachCover(post, bytes, '', post.cover_alt);
    } catch (problem) { console.error('A supplied cover could not be finished:', problem); }
  });
}

/**
 * Express handler for POST /mcp/cover/:id. The body is an image file: the artwork the AI writer
 * made for one of its articles. The site finishes it (a small inscription on the cover, the title
 * set in the site's type on the sharing banner), saves both and attaches them.
 */
export async function handleCoverUpload(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store');
  const token = String(req.headers.authorization || '').match(/^Bearer\s+(\S+)$/i)?.[1] || '';
  if (!tokenMatches(token)) { res.setHeader('WWW-Authenticate', 'Bearer realm="autoblog"'); return res.status(401).json({ error: 'A valid access key is required.' }); }
  if (tooMany(sha(token).slice(0, 16))) return res.status(429).json({ error: 'Too many requests. Wait a few minutes.' });
  try {
    if (!getAutoblogSettings().enabled) throw fail('Auto-blog is switched off in the site admin.', 403);
    const post = ownedPost(req.params.id);
    if (post.status === 'archived') throw fail('That article has been archived by the owner and cannot be changed.', 403);
    const bytes: Buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const made = await attachCover(post, bytes, String(req.query?.label || ''), String(req.query?.alt || ''));
    return res.status(201).json({ ok: true, id: post.id, ...made });
  } catch (problem: any) {
    if (!problem?.status) console.error('A banner could not be attached:', problem);
    return res.status(problem?.status || 400).json({ error: problem?.status ? problem.message : 'That image could not be read. Send a PNG, JPEG or WebP file.' });
  }
}

/** Everything the admin screen shows. */
export function autoblogOverview() {
  const settings = getAutoblogSettings();
  return { settings, token: autoblogTokenInfo(), today: autoblogToday(settings), state: autoblogState(), log: autoblogLog(500), kinds: ARTICLE_KINDS,
    endpoint: `${String(process.env.APP_ORIGIN || 'http://localhost:5100').replace(/\/+$/, '')}/mcp`, tools: TOOLS.map((tool) => ({ name: tool.name, description: tool.description })) };
}
