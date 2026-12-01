// Site analytics: how much traffic the site gets, where it comes from, what people read.
//
// Only daily totals are kept. A visit adds one to a handful of counters (the day, the page, the
// kind of source, the device); nothing about the individual is written down. Visitors are told
// apart for the "unique visitors" number by a random id their browser makes up, and that id is
// only held in memory for the day as a one-way fingerprint.
//
// Counters are collected in memory and written in batches, because the database file is rewritten
// in full on every change.
import { createHash } from 'node:crypto';
import { all, one, run, transaction } from './db.ts';
import { getSetting } from './content.ts';

const fail = (message: string, status = 400) => Object.assign(new Error(message), { status });
const fingerprint = (visitor: string) => createHash('sha256').update(`codec-visitor:${visitor}`).digest('hex').slice(0, 24);

/** The site's own calendar day, so "today" matches the owner's day rather than UTC. */
export function siteDay(date = new Date()) {
  let zone = String((getSetting('booking', {}) as any).timezone || 'UTC');
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date); }
  catch { zone = 'UTC'; return date.toISOString().slice(0, 10); }
}
const dayOffset = (day: string, offset: number) => { const date = new Date(`${day}T12:00:00Z`); date.setUTCDate(date.getUTCDate() + offset); return date.toISOString().slice(0, 10); };

/* ------------------------------------------------------------------ what counts as what */

const BOTS = /bot|crawl|spider|slurp|preview|headless|lighthouse|pingdom|uptime|monitor|curl|wget|python|scrapy|facebookexternalhit|whatsapp|telegram|slackbot|discordbot|linkedinbot|embedly|gptbot|claudebot|perplexity|bytespider|ahrefs|semrush/i;
const SEARCH = /(^|\.)(google|bing|duckduckgo|yahoo|yandex|baidu|ecosia|brave|startpage|qwant)\./i;
const SOCIAL = /(^|\.)(facebook|instagram|threads|t\.co|twitter|x\.com|linkedin|lnkd\.in|whatsapp|wa\.me|tiktok|youtube|youtu\.be|reddit|pinterest|telegram|t\.me|snapchat|medium)\b/i;
const AI = /(^|\.)(chatgpt|openai|perplexity|claude|anthropic|gemini|copilot|you\.com|phind|poe)\b/i;

function sourceOf(referrer: string, ownHost: string): { source: string; site: string } {
  let host = '';
  try { host = new URL(referrer).host.toLowerCase().replace(/^www\./, ''); } catch { host = ''; }
  if (!host) return { source: 'direct', site: '' };
  if (host === ownHost) return { source: 'internal', site: '' };
  if (AI.test(host)) return { source: 'ai', site: host };
  if (SEARCH.test(host)) return { source: 'search', site: host };
  if (SOCIAL.test(host)) return { source: 'social', site: host };
  return { source: 'referral', site: host };
}
const deviceOf = (width: number) => (!width ? 'unknown' : width < 768 ? 'phone' : width < 1100 ? 'tablet' : 'desktop');
function browserOf(agent: string) {
  if (/edg\//i.test(agent)) return 'Edge';
  if (/opr\/|opera/i.test(agent)) return 'Opera';
  if (/samsungbrowser/i.test(agent)) return 'Samsung Internet';
  if (/firefox|fxios/i.test(agent)) return 'Firefox';
  if (/chrome|crios/i.test(agent)) return 'Chrome';
  if (/safari/i.test(agent)) return 'Safari';
  return 'Other';
}
/** Only real pages of the site are counted, without their query string. */
function cleanPath(value: unknown) {
  let path = String(value ?? '').split(/[?#]/)[0].trim();
  if (!path.startsWith('/') || path.length > 160 || /[\s<>"'`\\]/.test(path)) return '';
  if (path.length > 1) path = path.replace(/\/+$/, '');
  if (/^\/(api|uploads|assets|mcp)(\/|$)/.test(path)) return '';
  return path || '/';
}

/* ------------------------------------------------------------------ collecting (in memory, batched) */

type Pair = { views: number; visitors: number };
type PostCount = { views: number; likes: number; shares: number };
const pending = { site: new Map<string, Pair>(), pages: new Map<string, Pair>(), dimensions: new Map<string, number>(), posts: new Map<string, PostCount>() };
let seenDay = ''; let seenVisitors = new Set<string>(); let seenPages = new Set<string>();
const SEEN_LIMIT = 300_000; const PAGES_PER_DAY = 600;
let pathsToday = new Set<string>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;

const bumpPair = (map: Map<string, Pair>, key: string, views: number, visitors: number) => { const current = map.get(key) || { views: 0, visitors: 0 }; current.views += views; current.visitors += visitors; map.set(key, current); };
const SEP = '\u0001';
function scheduleFlush() {
  if (flushTimer) return;
  flushTimer = setTimeout(() => { flushTimer = null; flushAnalytics(); }, 30_000);
  flushTimer.unref?.();
}

/** Writes everything counted since the last flush. Safe to call at any time. */
export function flushAnalytics() {
  if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; }
  if (!pending.site.size && !pending.pages.size && !pending.dimensions.size && !pending.posts.size) return 0;
  const batch = { site: [...pending.site], pages: [...pending.pages], dimensions: [...pending.dimensions], posts: [...pending.posts] };
  pending.site.clear(); pending.pages.clear(); pending.dimensions.clear(); pending.posts.clear();
  try {
    transaction(() => {
      for (const [day, count] of batch.site) run('INSERT INTO analytics_site_daily (day, views, visitors) VALUES (?, ?, ?) ON CONFLICT(day) DO UPDATE SET views = views + excluded.views, visitors = visitors + excluded.visitors', [day, count.views, count.visitors]);
      for (const [key, count] of batch.pages) { const [day, path] = key.split(SEP); run('INSERT INTO analytics_pages_daily (day, path, views, visitors) VALUES (?, ?, ?, ?) ON CONFLICT(day, path) DO UPDATE SET views = views + excluded.views, visitors = visitors + excluded.visitors', [day, path, count.views, count.visitors]); }
      for (const [key, views] of batch.dimensions) { const [day, kind, value] = key.split(SEP); run('INSERT INTO analytics_dimensions_daily (day, kind, value, views) VALUES (?, ?, ?, ?) ON CONFLICT(day, kind, value) DO UPDATE SET views = views + excluded.views', [day, kind, value, views]); }
      for (const [key, count] of batch.posts) { const [day, postId] = key.split(SEP); run('INSERT INTO analytics_posts_daily (day, post_id, views, likes, shares) VALUES (?, ?, ?, ?, ?) ON CONFLICT(day, post_id) DO UPDATE SET views = views + excluded.views, likes = MAX(0, likes + excluded.likes), shares = shares + excluded.shares', [day, postId, count.views, count.likes, count.shares]); }
    });
  } catch (error) {
    // Put the numbers back and try again at the next flush.
    for (const [key, count] of batch.site) bumpPair(pending.site, key, count.views, count.visitors);
    for (const [key, count] of batch.pages) bumpPair(pending.pages, key, count.views, count.visitors);
    for (const [key, views] of batch.dimensions) pending.dimensions.set(key, (pending.dimensions.get(key) || 0) + views);
    for (const [key, count] of batch.posts) { const current = pending.posts.get(key) || { views: 0, likes: 0, shares: 0 }; pending.posts.set(key, { views: current.views + count.views, likes: current.likes + count.likes, shares: current.shares + count.shares }); }
    console.error('Analytics could not be saved yet:', error);
    return 0;
  }
  return batch.site.length + batch.pages.length + batch.dimensions.length + batch.posts.length;
}

/**
 * Counts one page view. Returns whether it was counted (visits by search-engine and preview
 * robots, and by a signed-in admin, are not).
 */
export function trackPageView(input: { visitor: unknown; path: unknown; referrer?: unknown; width?: unknown; agent?: string; ownHost?: string; isAdmin?: boolean }) {
  const visitor = String(input.visitor ?? '').trim();
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(visitor)) throw fail('This browser could not be recognised.');
  const path = cleanPath(input.path);
  if (!path) throw fail('That page cannot be counted.');
  if (input.isAdmin || BOTS.test(input.agent || '') || !(input.agent || '').trim()) return { counted: false };
  const day = siteDay();
  if (day !== seenDay) { seenDay = day; seenVisitors = new Set(); seenPages = new Set(); pathsToday = new Set(); }
  // A flood of made-up addresses must not fill the database: beyond a generous daily limit, new ones are grouped.
  const counted = pathsToday.has(path) || pathsToday.size < PAGES_PER_DAY ? path : '(other)';
  pathsToday.add(counted);
  const who = fingerprint(visitor);
  if (seenVisitors.size >= SEEN_LIMIT) seenVisitors = new Set();
  if (seenPages.size >= SEEN_LIMIT) seenPages = new Set();
  const newVisitor = !seenVisitors.has(who); seenVisitors.add(who);
  const pageKey = `${who}${SEP}${counted}`; const newOnPage = !seenPages.has(pageKey); seenPages.add(pageKey);
  bumpPair(pending.site, day, 1, newVisitor ? 1 : 0);
  bumpPair(pending.pages, `${day}${SEP}${counted}`, 1, newOnPage ? 1 : 0);
  const { source, site } = sourceOf(String(input.referrer ?? '').slice(0, 500), (input.ownHost || '').toLowerCase().replace(/^www\./, ''));
  const dimension = (kind: string, value: string) => { const key = `${day}${SEP}${kind}${SEP}${value.slice(0, 80)}`; pending.dimensions.set(key, (pending.dimensions.get(key) || 0) + 1); };
  // Where a visit came from is recorded when it arrives, not on every page it then opens.
  if (source !== 'internal') { dimension('source', source); if (site) dimension('referrer', site); }
  dimension('device', deviceOf(Math.round(Number(input.width) || 0)));
  dimension('browser', browserOf(input.agent || ''));
  scheduleFlush();
  return { counted: true };
}

/** Called by the article engagement code so articles get a daily history as well as a running total. */
export function trackPostEvent(postId: string, kind: 'views' | 'likes' | 'shares', amount = 1) {
  const key = `${siteDay()}${SEP}${postId}`;
  const current = pending.posts.get(key) || { views: 0, likes: 0, shares: 0 };
  current[kind] += amount; pending.posts.set(key, current);
  scheduleFlush();
}

/* ------------------------------------------------------------------ reporting */

// Other counters that are also written in batches (article views) register here, so a report
// always reads numbers that are fully up to date.
const beforeReport: (() => unknown)[] = [];
export const beforeAnalyticsReport = (flush: () => unknown) => { beforeReport.push(flush); };
const settle = () => { for (const flush of beforeReport) { try { flush(); } catch { /* A report is still shown with what is saved. */ } } flushAnalytics(); };

const RANGES = new Set([7, 14, 30, 90, 365]);
const SOURCE_LABEL: Record<string, string> = { direct: 'Direct', search: 'Search engines', social: 'Social media', ai: 'AI assistants', referral: 'Other websites' };
const DEVICE_LABEL: Record<string, string> = { desktop: 'Computer', tablet: 'Tablet', phone: 'Phone', unknown: 'Unknown' };
const change = (now: number, before: number) => (before ? Math.round(((now - before) / before) * 1000) / 10 : now ? null : 0);
const sum = (rows: any[], key: string) => rows.reduce((total, row) => total + (Number(row[key]) || 0), 0);

function pageName(path: string, titles: Map<string, string>) {
  const fixed: Record<string, string> = { '/': 'Home', '/blog': 'Blog', '/projects': 'Projects', '/about': 'About', '/contact': 'Contact', '/book': 'Book a call', '/privacy': 'Privacy notice', '/terms': 'Terms', '(other)': 'Other pages' };
  return fixed[path] || titles.get(path) || path;
}

function window(days: number) {
  const to = siteDay(); const from = dayOffset(to, -(days - 1));
  return { from, to, previousFrom: dayOffset(from, -days), previousTo: dayOffset(from, -1), list: Array.from({ length: days }, (_, index) => dayOffset(from, index)) };
}

/** Everything the Site screen shows for the last `days` days. */
export function siteAnalytics(daysInput: unknown) {
  const days = RANGES.has(Number(daysInput)) ? Number(daysInput) : 30;
  settle();
  const range = window(days);
  const rows = all('SELECT day, views, visitors FROM analytics_site_daily WHERE day BETWEEN ? AND ? ORDER BY day', [range.from, range.to]) as any[];
  const byDay = new Map(rows.map((row) => [row.day, row]));
  const series = range.list.map((day) => ({ day, views: Number(byDay.get(day)?.views) || 0, visitors: Number(byDay.get(day)?.visitors) || 0 }));
  const before = one('SELECT COALESCE(SUM(views), 0) AS views, COALESCE(SUM(visitors), 0) AS visitors FROM analytics_site_daily WHERE day BETWEEN ? AND ?', [range.previousFrom, range.previousTo]) as any;
  const views = sum(series, 'views'); const visitors = sum(series, 'visitors');

  const titles = new Map<string, string>();
  for (const row of all("SELECT slug, title FROM blog_posts WHERE status = 'published'") as any[]) titles.set(`/blog/${row.slug}`, row.title);
  for (const row of all("SELECT slug, title FROM projects WHERE status = 'published'") as any[]) titles.set(`/projects/${row.slug}`, row.title);
  const pages = (all('SELECT path, SUM(views) AS views, SUM(visitors) AS visitors FROM analytics_pages_daily WHERE day BETWEEN ? AND ? GROUP BY path ORDER BY views DESC LIMIT 12', [range.from, range.to]) as any[])
    .map((row) => ({ path: row.path, name: pageName(row.path, titles), views: Number(row.views), visitors: Number(row.visitors) }));
  const dimension = (kind: string, limit: number, label: (value: string) => string = (value) => value) => (all('SELECT value, SUM(views) AS views FROM analytics_dimensions_daily WHERE kind = ? AND day BETWEEN ? AND ? GROUP BY value ORDER BY views DESC LIMIT ?', [kind, range.from, range.to, limit]) as any[])
    .map((row) => ({ key: row.value, name: label(row.value), views: Number(row.views) }));

  // What the traffic turned into, from records the site already keeps.
  const since = `${range.from}T00:00:00.000Z`; const prior = `${range.previousFrom}T00:00:00.000Z`;
  const countSince = (table: string) => { try { return Number((one(`SELECT COUNT(*) AS total FROM ${table} WHERE created_at >= ?`, [since]) as any)?.total) || 0; } catch { return 0; } };
  const countPrior = (table: string) => { try { return Number((one(`SELECT COUNT(*) AS total FROM ${table} WHERE created_at >= ? AND created_at < ?`, [prior, since]) as any)?.total) || 0; } catch { return 0; } };
  const outcomes = [['inquiries', 'Enquiries'], ['bookings', 'Calls booked'], ['chat_conversations', 'Chats started'], ['blog_comments', 'Comments']].map(([table, name]) => ({ key: table, name, count: countSince(table), change: change(countSince(table), countPrior(table)) }));
  const enquiries = outcomes[0].count + outcomes[1].count;

  const crawlers = (all("SELECT bot, SUM(hits) AS hits, MAX(last_seen_at) AS lastSeenAt FROM seo_crawls WHERE day >= ? GROUP BY bot ORDER BY hits DESC LIMIT 8", [range.from]) as any[]).map((row) => ({ name: row.bot, hits: Number(row.hits), lastSeenAt: row.lastSeenAt }));
  const today = byDay.get(range.to) as any;
  const best = [...series].sort((a, b) => b.views - a.views)[0];
  const firstDay = (one('SELECT MIN(day) AS day FROM analytics_site_daily') as any)?.day || '';
  return {
    days, from: range.from, to: range.to, collectingSince: firstDay, hasData: Boolean(firstDay),
    totals: { views, visitors, viewsPerVisitor: visitors ? Math.round((views / visitors) * 10) / 10 : 0, viewsChange: change(views, Number(before.views)), visitorsChange: change(visitors, Number(before.visitors)), conversion: visitors ? Math.round((enquiries / visitors) * 1000) / 10 : 0 },
    today: { views: Number(today?.views) || 0, visitors: Number(today?.visitors) || 0 },
    bestDay: best && best.views ? best : null,
    series, pages,
    sources: dimension('source', 6, (value) => SOURCE_LABEL[value] || value),
    referrers: dimension('referrer', 8),
    devices: dimension('device', 4, (value) => DEVICE_LABEL[value] || value),
    browsers: dimension('browser', 6),
    outcomes, crawlers,
  };
}

/** Everything the Articles screen shows for the last `days` days. */
export function articleAnalytics(daysInput: unknown) {
  const days = RANGES.has(Number(daysInput)) ? Number(daysInput) : 30;
  settle();
  const range = window(days);
  const daily = all('SELECT day, SUM(views) AS views, SUM(likes) AS likes, SUM(shares) AS shares FROM analytics_posts_daily WHERE day BETWEEN ? AND ? GROUP BY day ORDER BY day', [range.from, range.to]) as any[];
  const byDay = new Map(daily.map((row) => [row.day, row]));
  const series = range.list.map((day) => ({ day, views: Number(byDay.get(day)?.views) || 0, likes: Number(byDay.get(day)?.likes) || 0, shares: Number(byDay.get(day)?.shares) || 0 }));
  const before = one('SELECT COALESCE(SUM(views), 0) AS views, COALESCE(SUM(likes), 0) AS likes, COALESCE(SUM(shares), 0) AS shares FROM analytics_posts_daily WHERE day BETWEEN ? AND ?', [range.previousFrom, range.previousTo]) as any;
  const period = new Map((all('SELECT post_id, SUM(views) AS views, SUM(likes) AS likes, SUM(shares) AS shares FROM analytics_posts_daily WHERE day BETWEEN ? AND ? GROUP BY post_id', [range.from, range.to]) as any[]).map((row) => [row.post_id, row]));
  let written = new Set<string>();
  try { written = new Set((all("SELECT DISTINCT post_id FROM autoblog_log WHERE action IN ('published', 'drafted') AND post_id != ''") as any[]).map((row) => row.post_id)); } catch { written = new Set(); }
  const comments = new Map((all("SELECT post_id, COUNT(*) AS total FROM blog_comments WHERE status = 'approved' GROUP BY post_id") as any[]).map((row) => [row.post_id, Number(row.total)]));
  const parse = (value: string) => { try { return JSON.parse(value || '[]'); } catch { return []; } };
  const articles = (all("SELECT id, title, slug, status, cover_image, categories_json, published_at, view_count, like_count, share_count FROM blog_posts WHERE status != 'archived' ORDER BY COALESCE(published_at, created_at) DESC") as any[]).map((row) => {
    const recent: any = period.get(row.id) || {};
    const viewsTotal = Number(row.view_count) || 0; const likesTotal = Number(row.like_count) || 0; const sharesTotal = Number(row.share_count) || 0;
    return {
      id: row.id, title: row.title, slug: row.slug, status: row.status, coverImage: row.cover_image || '', category: parse(row.categories_json)[0] || '', publishedAt: row.published_at || '',
      views: viewsTotal, likes: likesTotal, shares: sharesTotal, comments: comments.get(row.id) || 0,
      periodViews: Number(recent.views) || 0, periodLikes: Math.max(0, Number(recent.likes) || 0), periodShares: Number(recent.shares) || 0,
      // Of the people who read it, how many liked or shared it.
      engagement: viewsTotal ? Math.round(((likesTotal + sharesTotal) / viewsTotal) * 1000) / 10 : 0,
      writer: written.has(row.id) ? 'auto' : 'you',
    };
  });
  const live = articles.filter((item) => item.status === 'published');
  const categories = new Map<string, { name: string; articles: number; views: number }>();
  for (const item of live) { const name = item.category || 'Uncategorised'; const current = categories.get(name) || { name, articles: 0, views: 0 }; current.articles += 1; current.views += item.views; categories.set(name, current); }
  const writers = ['you', 'auto'].map((writer) => { const group = live.filter((item) => item.writer === writer); const viewsTotal = sum(group, 'views'); return { key: writer, name: writer === 'auto' ? 'Auto-blog' : 'Written by you', articles: group.length, views: viewsTotal, averageViews: group.length ? Math.round(viewsTotal / group.length) : 0 }; });
  const views = sum(series, 'views'); const likes = Math.max(0, sum(series, 'likes')); const shares = sum(series, 'shares');
  return {
    days, from: range.from, to: range.to,
    totals: { views, likes, shares, viewsChange: change(views, Number(before.views)), likesChange: change(likes, Math.max(0, Number(before.likes))), sharesChange: change(shares, Number(before.shares)), published: live.length, allTimeViews: sum(live, 'views'), allTimeLikes: sum(live, 'likes'), allTimeShares: sum(live, 'shares') },
    series, articles,
    categories: [...categories.values()].sort((a, b) => b.views - a.views).slice(0, 8),
    writers,
  };
}
