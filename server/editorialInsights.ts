// Editorial intelligence, part 3: reading the numbers and learning from them.
//
// Reports for the admin dashboard, suggestions for improving published articles (which change
// nothing until the owner approves them), the weekly and monthly analyses, and the cut-down
// summary the AI writer is given. Wherever a figure depends on a source that is not connected the
// report says "unavailable" with the reason; it never fills the gap with a zero or a guess.
import { randomUUID } from 'node:crypto';
import { all, one, run } from './db.ts';
import { dataStatus, getEditorialSettings, syncHistory } from './editorialData.ts';
import { BEATS, coverageBalance, guessBeat, listTopics, trendingOpportunities } from './editorialTopics.ts';
import { flushAnalytics, siteDay } from './analytics.ts';

const PERIODS = new Set([7, 30, 90]);
const fail = (message: string, status = 400) => Object.assign(new Error(message), { status });
const shift = (day: string, offset: number) => { const date = new Date(`${day}T12:00:00Z`); date.setUTCDate(date.getUTCDate() + offset); return date.toISOString().slice(0, 10); };
const change = (now: number, before: number) => (before ? Math.round(((now - before) / before) * 1000) / 10 : now ? null : 0);
const round1 = (value: number) => Math.round(value * 10) / 10;
const parse = (value: string, fallback: any) => { try { return JSON.parse(value || ''); } catch { return fallback; } };
const STOP = new Set('a an the and or of to in on for with from by at is are how what why your you my our vs guide best top new this that it'.split(' '));
const tokens = (text: string) => new Set(String(text || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter((word) => word.length > 2 && !STOP.has(word)));
const within = (needle: Set<string>, haystack: Set<string>) => { if (!needle.size) return 0; let shared = 0; for (const word of needle) if (haystack.has(word)) shared += 1; return shared / needle.size; };
// Roughly the share of searchers who click a result at each position, used to spot headlines that underperform.
const expectedCtr = (position: number) => [0.28, 0.15, 0.1, 0.07, 0.05, 0.04, 0.03, 0.025, 0.02, 0.018][Math.max(0, Math.min(9, Math.round(position) - 1))] ?? 0.01;
const livePosts = () => all("SELECT * FROM blog_posts WHERE status = 'published' AND (published_at IS NULL OR julianday(published_at) <= julianday('now'))") as any[];

/* ------------------------------------------------------------------ search performance */

export function searchReport(daysInput: unknown) {
  const days = PERIODS.has(Number(daysInput)) ? Number(daysInput) : 30;
  const status = dataStatus().searchConsole;
  if (!status.available) return { available: false as const, reason: status.message || 'Google Search Console is not connected.', days };
  if (!status.hasRows) return { available: true as const, empty: true, reason: status.message || 'Google has no search data for this site yet.', days };
  // Search Console runs two or three days behind, so the period ends on the last day it has reported.
  const to = status.lastDay; const from = shift(to, -(days - 1)); const previousFrom = shift(from, -days); const previousTo = shift(from, -1);
  const total = (a: string, b: string): any => one('SELECT COALESCE(SUM(clicks), 0) AS clicks, COALESCE(SUM(impressions), 0) AS impressions, COALESCE(SUM(position_sum), 0) AS position FROM search_pages_daily WHERE day BETWEEN ? AND ?', [a, b]);
  const now = total(from, to); const before = total(previousFrom, previousTo);
  const figures = (row: any) => ({ clicks: Number(row.clicks), impressions: Number(row.impressions), ctr: row.impressions ? round1((row.clicks / row.impressions) * 100) : 0, position: row.impressions ? round1(row.position / row.impressions) : 0 });
  const current = figures(now); const earlier = figures(before);
  const byDay = new Map((all('SELECT day, SUM(clicks) AS clicks, SUM(impressions) AS impressions FROM search_pages_daily WHERE day BETWEEN ? AND ? GROUP BY day', [from, to]) as any[]).map((row) => [row.day, row]));
  const titles = new Map(livePosts().map((post) => [`/blog/${post.slug}`, post.title]));
  const list = (sql: string, name: (row: any) => string) => (all(sql, [from, to]) as any[]).map((row) => ({ key: row.key, name: name(row), page: row.page || '', clicks: Number(row.clicks), impressions: Number(row.impressions), ctr: row.impressions ? round1((row.clicks / row.impressions) * 100) : 0, position: row.impressions ? round1(row.position / row.impressions) : 0 }));
  return {
    available: true as const, empty: false, reason: '', days, from, to,
    totals: { ...current, clicksChange: change(current.clicks, earlier.clicks), impressionsChange: change(current.impressions, earlier.impressions), ctrChange: earlier.impressions ? round1(current.ctr - earlier.ctr) : null, positionChange: earlier.impressions ? round1(current.position - earlier.position) : null },
    series: Array.from({ length: days }, (_, index) => { const day = shift(from, index); const row: any = byDay.get(day); return { day, clicks: Number(row?.clicks) || 0, impressions: Number(row?.impressions) || 0 }; }),
    queries: list('SELECT query AS key, SUM(clicks) AS clicks, SUM(impressions) AS impressions, SUM(position_sum) AS position FROM search_queries_daily WHERE day BETWEEN ? AND ? GROUP BY query ORDER BY clicks DESC, impressions DESC LIMIT 50', (row) => row.key),
    pages: list('SELECT page AS key, page, SUM(clicks) AS clicks, SUM(impressions) AS impressions, SUM(position_sum) AS position FROM search_pages_daily WHERE day BETWEEN ? AND ? GROUP BY page ORDER BY clicks DESC, impressions DESC LIMIT 25', (row) => titles.get(row.key) || (row.key === '/' ? 'Home' : row.key)),
  };
}

/* ------------------------------------------------------------------ articles, categories, engagement */

export function contentReport(daysInput: unknown) {
  const days = PERIODS.has(Number(daysInput)) ? Number(daysInput) : 30;
  flushAnalytics();
  const status = dataStatus(); const to = siteDay(); const from = shift(to, -(days - 1));
  const own = new Map((all('SELECT post_id, SUM(views) AS views, SUM(likes) AS likes, SUM(shares) AS shares FROM analytics_posts_daily WHERE day BETWEEN ? AND ? GROUP BY post_id', [from, to]) as any[]).map((row) => [row.post_id, row]));
  const hasOwn = Boolean(one('SELECT 1 AS ok FROM analytics_posts_daily LIMIT 1'));
  const search = status.searchConsole.available && status.searchConsole.hasRows;
  const searchTo = status.searchConsole.lastDay; const searchFrom = search ? shift(searchTo, -(days - 1)) : '';
  const bySearch = search ? new Map((all('SELECT page, SUM(clicks) AS clicks, SUM(impressions) AS impressions, SUM(position_sum) AS position FROM search_pages_daily WHERE day BETWEEN ? AND ? GROUP BY page', [searchFrom, searchTo]) as any[]).map((row) => [row.page, row])) : new Map();
  const comments = new Map((all("SELECT post_id, COUNT(*) AS total FROM blog_comments WHERE status = 'approved' GROUP BY post_id") as any[]).map((row) => [row.post_id, Number(row.total)]));
  const beatOf = new Map((all("SELECT post_id, beat FROM editorial_topics WHERE post_id != '' AND beat != ''") as any[]).map((row) => [row.post_id, row.beat]));
  const articles = livePosts().map((post) => {
    const mine: any = own.get(post.id) || {}; const found: any = bySearch.get(`/blog/${post.slug}`);
    const views = Number(mine.views) || 0; const likes = Math.max(0, Number(mine.likes) || 0); const shares = Number(mine.shares) || 0;
    return {
      id: post.id, title: post.title, slug: post.slug, category: parse(post.categories_json, [])[0] || 'Uncategorised', beat: beatOf.get(post.id) || guessBeat(`${post.title} ${post.categories_json} ${post.tags_json}`), publishedAt: post.published_at || '',
      views, likes, shares, comments: comments.get(post.id) || 0, engagement: views ? round1(((likes + shares) / views) * 100) : 0,
      // null means "not known", which is different from zero.
      searchClicks: search ? Number(found?.clicks) || 0 : null, searchImpressions: search ? Number(found?.impressions) || 0 : null,
      searchCtr: search && found?.impressions ? round1((found.clicks / found.impressions) * 100) : search ? 0 : null, searchPosition: search && found?.impressions ? round1(found.position / found.impressions) : null,
    };
  });
  const rank = (item: any) => item.views + (item.searchClicks || 0) * 2;
  const groups = new Map<string, any>();
  for (const item of articles) { const group = groups.get(item.category) || { name: item.category, articles: 0, views: 0, likes: 0, shares: 0, searchClicks: search ? 0 : null }; group.articles += 1; group.views += item.views; group.likes += item.likes; group.shares += item.shares; if (search) group.searchClicks += item.searchClicks || 0; groups.set(item.category, group); }
  const totals = articles.reduce((sum, item) => ({ views: sum.views + item.views, likes: sum.likes + item.likes, shares: sum.shares + item.shares, comments: sum.comments + item.comments }), { views: 0, likes: 0, shares: 0, comments: 0 });
  return {
    days, from, to,
    readers: { available: hasOwn, reason: hasOwn ? '' : 'The site has not recorded any article reading yet. Figures appear once visitors start reading.' },
    engagement: { ...totals, rate: totals.views ? round1(((totals.likes + totals.shares) / totals.views) * 100) : 0 },
    topArticles: [...articles].sort((a, b) => rank(b) - rank(a)).slice(0, 12),
    categories: [...groups.values()].map((group) => ({ ...group, viewsPerArticle: group.articles ? Math.round(group.views / group.articles) : 0 })).sort((a, b) => b.views - a.views || b.articles - a.articles),
    published: articles.length,
  };
}

/** What Google Analytics 4 recorded: pages read, time spent and how visitors arrived. */
export function googleAnalyticsReport(daysInput: unknown) {
  const days = PERIODS.has(Number(daysInput)) ? Number(daysInput) : 30;
  const status = dataStatus().analytics;
  if (!status.available) return { available: false as const, reason: status.message || 'Google Analytics is not connected.', days };
  if (!status.hasRows) return { available: true as const, empty: true, reason: status.message || 'Analytics has recorded no visits yet.', days };
  const to = status.lastDay; const from = shift(to, -(days - 1));
  const total: any = one('SELECT COALESCE(SUM(views), 0) AS views, COALESCE(SUM(users), 0) AS users, COALESCE(SUM(engaged_seconds), 0) AS seconds FROM ga_pages_daily WHERE day BETWEEN ? AND ?', [from, to]);
  const titles = new Map(livePosts().map((post) => [`/blog/${post.slug}`, post.title]));
  return {
    available: true as const, empty: false, reason: '', days, from, to,
    // Users are added up per page and per day, so someone who reads three pages counts three times: it is labelled as visits to pages, not people.
    totals: { views: Number(total.views), pageVisitors: Number(total.users), secondsPerVisit: total.users ? Math.round(total.seconds / total.users) : 0 },
    pages: (all('SELECT page, SUM(views) AS views, SUM(users) AS users, SUM(engaged_seconds) AS seconds FROM ga_pages_daily WHERE day BETWEEN ? AND ? GROUP BY page ORDER BY views DESC LIMIT 15', [from, to]) as any[]).map((row) => ({ key: row.page, name: titles.get(row.page) || (row.page === '/' ? 'Home' : row.page), views: Number(row.views), secondsPerVisit: row.users ? Math.round(row.seconds / row.users) : 0 })),
    channels: (all('SELECT channel, SUM(sessions) AS sessions FROM ga_channels_daily WHERE day BETWEEN ? AND ? GROUP BY channel ORDER BY sessions DESC LIMIT 12', [from, to]) as any[]).map((row) => ({ key: row.channel, name: row.channel, views: Number(row.sessions) })),
  };
}

/* ------------------------------------------------------------------ gaps and things to improve */

/** Subjects readers want that the site has not answered. */
export function contentGaps() {
  const status = dataStatus(); const gaps: any[] = [];
  const posts = livePosts().map((post) => ({ words: tokens(`${post.title} ${post.focus_keyword || ''}`), slug: post.slug }));
  if (status.searchConsole.available && status.searchConsole.hasRows) {
    const from = shift(status.searchConsole.lastDay, -27);
    const rows = all('SELECT query, SUM(clicks) AS clicks, SUM(impressions) AS impressions, SUM(position_sum) AS position FROM search_queries_daily WHERE day >= ? GROUP BY query HAVING SUM(impressions) >= 30 ORDER BY impressions DESC LIMIT 400', [from]) as any[];
    for (const row of rows) {
      const position = row.position / row.impressions; const words = tokens(row.query);
      if (words.size < 2 || position <= 12) continue;
      if (posts.some((post) => within(words, post.words) >= 0.75)) continue;     // an article already targets it
      gaps.push({ kind: 'search', title: row.query, detail: `${Number(row.impressions).toLocaleString()} people saw this site for this search in 28 days, at about position ${round1(position)}, and no article is written for it.`, weight: Number(row.impressions) });
      if (gaps.length >= 12) break;
    }
  }
  const trending = trendingOpportunities(40);
  if (trending.available) for (const item of trending.items.filter((entry) => !entry.covered).slice(0, 8)) gaps.push({ kind: 'trend', title: item.title, detail: `Trending now in ${item.regions.join(', ')} (about ${item.traffic.toLocaleString()}+ searches) and not covered on the site.`, weight: item.traffic });
  const balance = coverageBalance();
  if (balance.total >= 8) for (const beat of balance.beats.filter((item) => item.articles === 0 && !['programming', 'ai'].includes(item.key)).slice(0, 5)) gaps.push({ kind: 'subject', title: beat.name, detail: 'Nothing has been published on this subject in the last 30 days.', weight: 0 });
  return {
    items: gaps,
    sources: { search: status.searchConsole.available && status.searchConsole.hasRows ? 'used' : `unavailable: ${status.searchConsole.message || 'not connected'}`, trends: trending.available ? 'used' : `unavailable: ${trending.reason}`, coverage: balance.total >= 8 ? 'used' : 'too few recent articles to judge coverage' },
  };
}

/** Works out what could be improved. Returns findings only; saving them as tasks is a separate step. */
export function improvementFindings() {
  const status = dataStatus(); const posts = livePosts(); const findings: { postId: string; type: string; summary: string; detail: any }[] = [];
  const opportunities: any[] = []; const notes: string[] = [];
  const search = status.searchConsole.available && status.searchConsole.hasRows;
  if (search) {
    const from = shift(status.searchConsole.lastDay, -27);
    const bySlug = new Map(posts.map((post) => [`/blog/${post.slug}`, post]));
    for (const row of all('SELECT page, SUM(clicks) AS clicks, SUM(impressions) AS impressions, SUM(position_sum) AS position FROM search_pages_daily WHERE day >= ? GROUP BY page HAVING SUM(impressions) >= 150', [from]) as any[]) {
      const post = bySlug.get(row.page); if (!post) continue;
      const position = row.position / row.impressions; const ctr = row.clicks / row.impressions; const expected = expectedCtr(position);
      if (position <= 12 && ctr < expected * 0.5) {
        const queries = (all('SELECT query, SUM(impressions) AS impressions FROM search_queries_daily WHERE day >= ? AND page = ? GROUP BY query ORDER BY impressions DESC LIMIT 5', [from, row.page]) as any[]).map((item) => item.query);
        findings.push({ postId: post.id, type: 'headline', summary: `Seen ${Number(row.impressions).toLocaleString()} times in search at about position ${round1(position)}, but clicked ${round1(ctr * 100)}% of the time (around ${round1(expected * 100)}% is typical there). A clearer headline and description could win more clicks.`, detail: { impressions: Number(row.impressions), clicks: Number(row.clicks), position: round1(position), ctr: round1(ctr * 100), expectedCtr: round1(expected * 100), currentTitle: post.seo_title || post.title, currentDescription: post.seo_description || post.excerpt, topQueries: queries } });
      }
    }
    for (const row of all('SELECT query, page, SUM(clicks) AS clicks, SUM(impressions) AS impressions, SUM(position_sum) AS position FROM search_queries_daily WHERE day >= ? GROUP BY query, page HAVING SUM(impressions) >= 100 ORDER BY impressions DESC LIMIT 300', [from]) as any[]) {
      const position = row.position / row.impressions; const ctr = row.clicks / row.impressions;
      if (position <= 15 && ctr < expectedCtr(position) * 0.5) opportunities.push({ query: row.query, page: row.page, title: bySlug.get(row.page)?.title || row.page, impressions: Number(row.impressions), clicks: Number(row.clicks), ctr: round1(ctr * 100), position: round1(position) });
      if (opportunities.length >= 15) break;
    }
    // Two of the site's own articles competing for the same search.
    const byQuery = new Map<string, any[]>();
    for (const row of all('SELECT query, page, SUM(impressions) AS impressions FROM search_queries_daily WHERE day >= ? GROUP BY query, page HAVING SUM(impressions) >= 25', [from]) as any[]) { if (!bySlug.has(row.page)) continue; byQuery.set(row.query, [...(byQuery.get(row.query) || []), row]); }
    for (const [query, rows] of byQuery) {
      const total = rows.reduce((sum, row) => sum + Number(row.impressions), 0); const rivals = rows.filter((row) => Number(row.impressions) / total >= 0.2).sort((a, b) => b.impressions - a.impressions);
      if (rivals.length < 2 || total < 100) continue;
      const main = bySlug.get(rivals[0].page); const other = bySlug.get(rivals[1].page);
      findings.push({ postId: other.id, type: 'cannibalization', summary: `Competes with “${main.title}” for the search “${query}”. Give this article a different focus, or link it clearly to the other one, so Google knows which to show.`, detail: { query, impressions: total, competingWith: { id: main.id, title: main.title, slug: main.slug } } });
    }
  } else notes.push(`Headline, low click-through and competing-article checks need Google Search Console (${status.searchConsole.message || 'not connected'}).`);

  // The same target phrase on two articles is a clash whether or not search data exists yet.
  const byKeyword = new Map<string, any[]>();
  for (const post of posts) { const keyword = String(post.focus_keyword || '').trim().toLowerCase(); if (keyword) byKeyword.set(keyword, [...(byKeyword.get(keyword) || []), post]); }
  for (const [keyword, group] of byKeyword) if (group.length > 1) { const [main, ...rest] = [...group].sort((a, b) => (b.view_count || 0) - (a.view_count || 0)); for (const post of rest) if (!findings.some((item) => item.postId === post.id && item.type === 'cannibalization')) findings.push({ postId: post.id, type: 'cannibalization', summary: `Targets the same search phrase (“${keyword}”) as “${main.title}”. Two articles aimed at one phrase hold each other back.`, detail: { query: keyword, competingWith: { id: main.id, title: main.title, slug: main.slug } } }); }

  // Out of date: news ages fast, everything else slowly. Recent readers show whether it still matters.
  const recent = new Map((all('SELECT post_id, SUM(views) AS views FROM analytics_posts_daily WHERE day >= ? GROUP BY post_id', [shift(siteDay(), -29)]) as any[]).map((row) => [row.post_id, Number(row.views)]));
  const kinds = new Map((all("SELECT post_id, kind FROM autoblog_log WHERE post_id != '' AND kind != '' ORDER BY created_at") as any[]).map((row) => [row.post_id, row.kind]));
  for (const post of posts) {
    const age = (Date.now() - new Date(post.published_at || post.created_at).getTime()) / 86400000; const sinceEdit = (Date.now() - new Date(post.updated_at).getTime()) / 86400000;
    const news = kinds.get(post.id) === 'news'; const limit = news ? 60 : 240;
    if (age > limit && sinceEdit > limit) findings.push({ postId: post.id, type: 'refresh', summary: `${news ? 'A news article' : 'Published'} ${Math.round(age)} days ago and not revised since. ${recent.get(post.id) ? `It still drew ${recent.get(post.id)} readers in the last 30 days, so it is worth bringing up to date.` : 'Check the facts, versions and links are still right.'}`, detail: { ageDays: Math.round(age), recentViews: recent.get(post.id) || 0, kind: kinds.get(post.id) || '' } });
  }

  // Related articles that are not linked to each other.
  for (const post of posts) {
    const body = String(post.body_markdown || ''); const linked = new Set([...body.matchAll(/\]\(\/blog\/([^)\s#?]+)/g)].map((match) => match[1]));
    if (linked.size >= 2) continue;
    const mine = new Set([...parse(post.categories_json, []), ...parse(post.tags_json, [])].map((item: string) => String(item).toLowerCase()));
    const related = posts.filter((other) => other.id !== post.id && !linked.has(other.slug)).map((other) => ({ other, shared: [...parse(other.categories_json, []), ...parse(other.tags_json, [])].filter((item: string) => mine.has(String(item).toLowerCase())).length + within(tokens(other.title), tokens(post.title)) * 2 })).filter((item) => item.shared >= 2).sort((a, b) => b.shared - a.shared).slice(0, 3);
    if (related.length) findings.push({ postId: post.id, type: 'internal-links', summary: `Links to ${linked.size ? 'only one other article' : 'no other articles'}. ${related.length} related article${related.length === 1 ? '' : 's'} could be linked where they help the reader.`, detail: { suggestions: related.map((item) => ({ id: item.other.id, title: item.other.title, url: `/blog/${item.other.slug}` })) } });
  }
  return { findings, opportunities, notes };
}

/** Saves new findings as suggestions awaiting a decision. Ones the owner dismissed are not raised again for 60 days. */
export function refreshTasks() {
  const { findings } = improvementFindings(); const stamp = new Date().toISOString(); let added = 0;
  for (const finding of findings) {
    if (one("SELECT 1 AS ok FROM editorial_tasks WHERE post_id = ? AND type = ? AND (status IN ('proposed', 'approved') OR (status IN ('dismissed', 'done') AND updated_at > ?))", [finding.postId, finding.type, new Date(Date.now() - 60 * 86400000).toISOString()])) continue;
    run('INSERT INTO editorial_tasks (id, post_id, type, summary, detail_json, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [randomUUID(), finding.postId, finding.type, finding.summary.slice(0, 600), JSON.stringify(finding.detail), 'proposed', stamp, stamp]);
    added += 1;
  }
  return added;
}
const TASK_NAME: Record<string, string> = { headline: 'Improve the headline', refresh: 'Bring up to date', 'internal-links': 'Add links to related articles', cannibalization: 'Competing articles' };
const mapTask = (row: any) => ({ id: row.id, postId: row.post_id, title: row.title || '(deleted article)', slug: row.slug || '', type: row.type, typeName: TASK_NAME[row.type] || row.type, summary: row.summary, detail: parse(row.detail_json, {}), status: row.status, createdAt: row.created_at, updatedAt: row.updated_at });
export function listTasks(status = 'open') {
  const where = status === 'open' ? "t.status IN ('proposed', 'approved')" : ['proposed', 'approved', 'dismissed', 'done'].includes(status) ? `t.status = '${status}'` : '1 = 1';
  return (all(`SELECT t.*, p.title, p.slug FROM editorial_tasks t LEFT JOIN blog_posts p ON p.id = t.post_id WHERE ${where} ORDER BY CASE t.status WHEN 'approved' THEN 0 ELSE 1 END, t.created_at DESC LIMIT 200`) as any[]).map(mapTask);
}
export function decideTask(id: string, decision: unknown, adminId: string) {
  const row: any = one('SELECT * FROM editorial_tasks WHERE id = ?', [id]);
  if (!row) throw fail('That suggestion no longer exists.', 404);
  if (!['approved', 'dismissed', 'proposed', 'done'].includes(String(decision))) throw fail('Choose approve, dismiss, done or put back.');
  run('UPDATE editorial_tasks SET status = ?, decided_by = ?, updated_at = ? WHERE id = ?', [decision, adminId || '', new Date().toISOString(), id]);
  return mapTask(one('SELECT t.*, p.title, p.slug FROM editorial_tasks t LEFT JOIN blog_posts p ON p.id = t.post_id WHERE t.id = ?', [id]));
}
/** An approved suggestion is what allows a published article to be changed. */
export const approvedTaskFor = (postId: string) => one("SELECT * FROM editorial_tasks WHERE post_id = ? AND status = 'approved' ORDER BY updated_at LIMIT 1", [postId]) as any;
export const completeTask = (id: string) => run("UPDATE editorial_tasks SET status = 'done', updated_at = ? WHERE id = ?", [new Date().toISOString(), id]);

/* ------------------------------------------------------------------ weekly and monthly analyses */

const isoWeek = (date: Date) => { const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())); const day = d.getUTCDay() || 7; d.setUTCDate(d.getUTCDate() + 4 - day); const start = new Date(Date.UTC(d.getUTCFullYear(), 0, 1)); return `${d.getUTCFullYear()}-W${String(Math.ceil(((d.getTime() - start.getTime()) / 86400000 + 1) / 7)).padStart(2, '0')}`; };

/** Recommended priorities by category, from what has actually been read and found in search. */
export function categoryRecommendations(days = 30) {
  const content = contentReport(days); const balance = coverageBalance();
  if (!content.readers.available && content.categories.every((item) => item.searchClicks === null)) return { available: false, reason: 'There is no reading or search data yet to base recommendations on.', items: [] as any[] };
  // A handful of views says nothing about which subjects readers prefer, so no advice is given until there is enough to compare.
  const totalViews = content.categories.reduce((sum, item) => sum + item.views, 0);
  if (totalViews < 50) return { available: false, reason: `Only ${totalViews} article view${totalViews === 1 ? ' has' : 's have'} been recorded in this period, which is too few to compare categories fairly (it needs at least 50).`, items: [] as any[] };
  const average = content.categories.length ? content.categories.reduce((sum, item) => sum + item.viewsPerArticle, 0) / content.categories.length : 0;
  const items = content.categories.map((item) => {
    const strong = average > 0 && item.viewsPerArticle >= average * 1.25; const weak = average > 0 && item.articles >= 3 && item.viewsPerArticle <= average * 0.6;
    return { name: item.name, articles: item.articles, views: item.views, viewsPerArticle: item.viewsPerArticle, searchClicks: item.searchClicks, advice: strong ? 'write more' : weak ? 'write less, or change the angle' : 'keep steady', reason: strong ? `Each article draws ${item.viewsPerArticle} views against an average of ${Math.round(average)}.` : weak ? `Each article draws ${item.viewsPerArticle} views against an average of ${Math.round(average)}, across ${item.articles} articles.` : 'Close to the site average.' };
  });
  return { available: true, reason: '', items, limited: balance.limited, uncovered: balance.total >= 8 ? balance.beats.filter((beat) => beat.articles === 0).map((beat) => beat.name) : [] };
}

/** Builds and saves the analysis for the current week or month. Running it again replaces that period's copy. */
export function saveReport(kind: 'weekly' | 'monthly') {
  const days = kind === 'weekly' ? 7 : 30; const now = new Date(); const period = kind === 'weekly' ? isoWeek(now) : now.toISOString().slice(0, 7);
  const search = searchReport(days); const content = contentReport(days); const improve = improvementFindings();
  const data = {
    period, days, generatedAt: now.toISOString(),
    availability: { search: search.available ? ((search as any).empty ? 'connected, no data yet' : 'available') : `unavailable: ${search.reason}`, readers: content.readers.available ? 'available' : `unavailable: ${content.readers.reason}` },
    search: search.available && !(search as any).empty ? { totals: (search as any).totals, topQueries: (search as any).queries.slice(0, 10) } : null,
    engagement: content.readers.available ? content.engagement : null,
    topArticles: content.topArticles.slice(0, 5).map((item) => ({ title: item.title, slug: item.slug, views: item.views, searchClicks: item.searchClicks })),
    published: (one('SELECT COUNT(*) AS total FROM blog_posts WHERE status = ? AND COALESCE(published_at, created_at) >= ?', ['published', new Date(Date.now() - days * 86400000).toISOString()]) as any)?.total || 0,
    lowClickThrough: improve.opportunities.slice(0, 8),
    suggestionsRaised: refreshTasks(),
    categories: kind === 'monthly' ? categoryRecommendations(30) : undefined,
    notes: improve.notes,
  };
  run('INSERT INTO editorial_reports (id, kind, period, data_json, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(kind, period) DO UPDATE SET data_json = excluded.data_json, created_at = excluded.created_at', [randomUUID(), kind, period, JSON.stringify(data), now.toISOString()]);
  return data;
}
export const listReports = (limit = 16) => (all('SELECT * FROM editorial_reports ORDER BY created_at DESC LIMIT ?', [limit]) as any[]).map((row) => ({ id: row.id, kind: row.kind, period: row.period, createdAt: row.created_at, data: parse(row.data_json, {}) }));
/** Which analyses are due: one per ISO week and one per calendar month. */
export function reportsDue() {
  const now = new Date(); const due: ('weekly' | 'monthly')[] = [];
  if (!one("SELECT 1 AS ok FROM editorial_reports WHERE kind = 'weekly' AND period = ?", [isoWeek(now)])) due.push('weekly');
  if (!one("SELECT 1 AS ok FROM editorial_reports WHERE kind = 'monthly' AND period = ?", [now.toISOString().slice(0, 7)])) due.push('monthly');
  return due;
}

/* ------------------------------------------------------------------ what the screens and the writer are given */

/** Everything the admin's Editorial screen shows for a period. */
export function editorialDashboard(daysInput: unknown) {
  const days = PERIODS.has(Number(daysInput)) ? Number(daysInput) : 30;
  const improve = improvementFindings();
  return {
    days, status: dataStatus(), settings: getEditorialSettings(), beats: BEATS.map(([key, name]) => ({ key, name })),
    search: searchReport(days), content: contentReport(days), googleAnalytics: googleAnalyticsReport(days), trending: trendingOpportunities(24), gaps: contentGaps(),
    topics: listTopics({ limit: 120 }), balance: coverageBalance(),
    tasks: listTasks('open'), lowClickThrough: { available: dataStatus().searchConsole.available && dataStatus().searchConsole.hasRows, items: improve.opportunities, notes: improve.notes },
    categoryAdvice: categoryRecommendations(days), reports: listReports(8), history: syncHistory(30),
  };
}

const PRIVATE = /[\w.+-]+@[\w-]+\.[\w.]+|\+?\d[\d\s().-]{7,}\d|\b\d{6,}\b/;
/**
 * The part of all this the AI writer may see. No credentials, no property names, no visitor
 * details; search phrases that look like an email address, phone number or account number are
 * left out. Unavailable data is labelled as such so the writer does not treat it as "nothing".
 */
export function editorialBriefing() {
  const status = dataStatus(); const search = searchReport(30); const content = contentReport(30); const trending = trendingOpportunities(20); const balance = coverageBalance(); const settings = getEditorialSettings();
  const usable = search.available && !(search as any).empty;
  return {
    pass_mark: settings.threshold, topic_required: settings.requireTopic,
    scoring: 'Each topic is scored out of 100: search interest 25, practical reader value 25, how this subject performs on the site 15, originality 15, timeliness 10, source reliability 10. A part that cannot be measured is left out and the rest re-weighted; the result says which.',
    data_available: { search_console: usable ? 'yes' : `no (${search.reason || status.searchConsole.message || 'not connected'})`, reader_analytics: content.readers.available ? 'yes' : `no (${content.readers.reason})`, trends: trending.available ? 'yes' : `no (${trending.reason})` },
    recommended_topics: listTopics({ status: 'open', limit: 40 }).filter((topic) => topic.eligible).slice(0, 12).map((topic) => ({ id: topic.id, title: topic.title, angle: topic.angle, beat: topic.beat, kind: topic.kind, region: topic.region, score: topic.score, approved_by_owner: topic.status === 'approved' })),
    trending_now: trending.available ? trending.items.filter((item) => !item.covered).slice(0, 12).map((item) => ({ search: item.title, where: item.scope, countries: item.regions, approximate_searches: item.traffic, headlines: (item.news || []).slice(0, 2).map((news: any) => ({ title: news.title, url: news.url, source: news.source })) })) : [],
    what_readers_search_for: usable ? (search as any).queries.filter((item: any) => !PRIVATE.test(item.name)).slice(0, 25).map((item: any) => ({ phrase: item.name, clicks: item.clicks, impressions: item.impressions, position: item.position })) : [],
    recent_performance: { best: content.topArticles.slice(0, 6).map((item) => ({ title: item.title, beat: item.beat, views_30d: item.views, likes: item.likes, shares: item.shares, search_clicks: item.searchClicks })), note: content.readers.available ? '' : 'No reading figures yet, so nothing can be learned from past articles.' },
    content_gaps: contentGaps().items.slice(0, 12).map((gap) => ({ kind: gap.kind, subject: gap.title, why: gap.detail })),
    subject_balance: { last_30_days: balance.beats.filter((beat) => beat.articles > 0).map((beat) => ({ beat: beat.key, articles: beat.articles, share_percent: beat.share })), at_limit_do_not_propose: balance.limited, never_covered_recently: balance.total >= 8 ? balance.beats.filter((beat) => beat.articles === 0).map((beat) => beat.key) : [], beats: BEATS.map(([key, name]) => ({ key, name })) },
    approved_improvements: listTasks('approved').slice(0, 10).map((task) => ({ task_id: task.id, article_id: task.postId, article: task.title, what: task.typeName, why: task.summary, detail: task.detail })),
  };
}
