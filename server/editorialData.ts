// Editorial intelligence, part 1: bringing in outside data.
//
// Three sources, each optional and each read-only:
//  - Google Search Console: how the site appears in Google search (clicks, impressions, position).
//  - Google Analytics 4: visits as Google Analytics counts them.
//  - Google's public "trending now" feed: what people are searching for, by country.
//
// A source that is not set up, or whose last fetch failed, is reported as UNAVAILABLE. It is never
// shown as zero: "no data" and "no activity" are different things and the screens say which it is.
import { randomUUID } from 'node:crypto';
import { all, one, run, transaction } from './db.ts';
import { getSetting } from './content.ts';
import { googleAccountStatus, googleReport } from './google.ts';

const SETTINGS_KEY = 'editorial';
export const SOURCES = ['search-console', 'analytics', 'trends'] as const;
export type Source = typeof SOURCES[number];
const SOURCE_NAME: Record<Source, string> = { 'search-console': 'Google Search Console', analytics: 'Google Analytics 4', trends: 'Google Trends' };
// Countries the trending feed is read for. NG is Nigeria; ZA, KE, GH and EG stand for the wider continent.
export const AFRICAN_REGIONS = ['NG', 'ZA', 'KE', 'GH', 'EG'];
const KNOWN_REGIONS = new Set([...AFRICAN_REGIONS, 'US', 'GB', 'IN', 'CA', 'AU']);

const fail = (message: string, status = 400) => Object.assign(new Error(message), { status });
const saveSetting = (key: string, value: unknown) => run(`INSERT INTO site_settings (key, value_json, updated_at) VALUES (?, ?, ?)
  ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`, [key, JSON.stringify(value), new Date().toISOString()]);
const clean = (value: unknown, max: number) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const isoDay = (date: Date) => date.toISOString().slice(0, 10);
const daysAgo = (count: number) => isoDay(new Date(Date.now() - count * 86400000));

/* ------------------------------------------------------------------ settings */

export function getEditorialSettings() {
  const saved: any = getSetting(SETTINGS_KEY, {});
  const number = (value: unknown, fallback: number, min: number, max: number) => { const n = Math.round(Number(value)); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback; };
  const regions = (Array.isArray(saved.trendRegions) ? saved.trendRegions : ['NG', 'ZA', 'KE', 'US']).map((item: unknown) => clean(item, 2).toUpperCase()).filter((item: string) => KNOWN_REGIONS.has(item));
  return {
    // Which Google properties to read. Set here, or with GSC_SITE_URL / GA4_PROPERTY_ID on the server.
    searchConsoleSite: clean(saved.searchConsoleSite, 200) || clean(process.env.GSC_SITE_URL, 200),
    analyticsProperty: clean(saved.analyticsProperty, 40).replace(/^properties\//, '') || clean(process.env.GA4_PROPERTY_ID, 40).replace(/^properties\//, ''),
    trendRegions: [...new Set<string>(regions.length ? regions : ['NG'])].slice(0, 6),
    trendsEnabled: saved.trendsEnabled !== false,
    autoSync: saved.autoSync !== false,
    // An idea must score at least this much before it may be written.
    threshold: number(saved.threshold, 70, 50, 95),
    requireTopic: saved.requireTopic !== false,
    // No more than this share of recent articles may be about programming, or about AI.
    maxShareProgramming: number(saved.maxShareProgramming, 30, 10, 100),
    maxShareAi: number(saved.maxShareAi, 25, 10, 100),
  };
}

export function saveEditorialSettings(input: any) {
  const current = getEditorialSettings();
  const saved: any = getSetting(SETTINGS_KEY, {});
  const next: any = { ...saved };
  if (input?.searchConsoleSite !== undefined) {
    const site = clean(input.searchConsoleSite, 200);
    if (site && !/^(sc-domain:[a-z0-9.-]+|https?:\/\/[^\s]+\/)$/i.test(site)) throw fail('The Search Console property should look like sc-domain:example.com or https://example.com/ (with the final slash), exactly as Search Console shows it.');
    next.searchConsoleSite = site;
  }
  if (input?.analyticsProperty !== undefined) {
    const property = clean(input.analyticsProperty, 40).replace(/^properties\//, '');
    if (property && !/^\d{5,15}$/.test(property)) throw fail('The Analytics property ID is a number, for example 412345678. It is not the G- measurement ID.');
    next.analyticsProperty = property;
  }
  if (input?.trendRegions !== undefined) {
    const regions = (Array.isArray(input.trendRegions) ? input.trendRegions : []).map((item: unknown) => clean(item, 2).toUpperCase());
    if (regions.some((item: string) => !KNOWN_REGIONS.has(item))) throw fail('One of those countries is not available for trends.');
    if (!regions.length) throw fail('Choose at least one country for trends.');
    next.trendRegions = [...new Set(regions)].slice(0, 6);
  }
  for (const key of ['trendsEnabled', 'autoSync', 'requireTopic']) if (typeof input?.[key] === 'boolean') next[key] = input[key];
  for (const [key, min, max, label] of [['threshold', 50, 95, 'The score needed'], ['maxShareProgramming', 10, 100, 'The programming limit'], ['maxShareAi', 10, 100, 'The AI limit']] as [string, number, number, string][]) {
    if (input?.[key] === undefined) continue;
    const value = Number(input[key]);
    if (!Number.isInteger(value) || value < min || value > max) throw fail(`${label} must be a whole number from ${min} to ${max}.`);
    next[key] = value;
  }
  saveSetting(SETTINGS_KEY, next);
  void current;
  return getEditorialSettings();
}

/* ------------------------------------------------------------------ the record of every fetch */

function logSync(source: Source, status: 'ok' | 'failed' | 'skipped', detail: string, rows: number, trigger: string, startedAt: string) {
  run('INSERT INTO analytics_sync_log (id, source, status, detail, rows, trigger, started_at, finished_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [randomUUID(), source, status, detail.slice(0, 600), rows, trigger, startedAt, new Date().toISOString()]);
  // Keep the history useful, not endless.
  run("DELETE FROM analytics_sync_log WHERE started_at < ?", [new Date(Date.now() - 120 * 86400000).toISOString()]);
}
export function syncHistory(limit = 40) {
  return (all('SELECT * FROM analytics_sync_log ORDER BY started_at DESC LIMIT ?', [Math.min(200, Math.max(1, limit))]) as any[])
    .map((row) => ({ id: row.id, source: row.source, name: SOURCE_NAME[row.source as Source] || row.source, status: row.status, detail: row.detail, rows: row.rows, trigger: row.trigger, startedAt: row.started_at, finishedAt: row.finished_at }));
}
const lastSync = (source: Source, status?: string) => one(`SELECT * FROM analytics_sync_log WHERE source = ?${status ? ' AND status = ?' : ''} ORDER BY started_at DESC LIMIT 1`, status ? [source, status] : [source]) as any;

/* ------------------------------------------------------------------ Google Search Console */

const gscBase = () => (process.env.GSC_API_BASE || 'https://searchconsole.googleapis.com').replace(/\/+$/, '');
const pathOf = (page: string) => { try { const url = new URL(page); return (url.pathname.replace(/\/+$/, '') || '/') + ''; } catch { return clean(page, 300) || '/'; } };

async function gscRows(site: string, startDate: string, endDate: string, dimensions: string[], cap: number) {
  const rows: any[] = [];
  for (let startRow = 0; startRow < cap; startRow += 25000) {
    const body = await googleReport(`${gscBase()}/webmasters/v3/sites/${encodeURIComponent(site)}/searchAnalytics/query`, { startDate, endDate, dimensions, rowLimit: 25000, startRow, dataState: 'final' });
    const batch = Array.isArray(body.rows) ? body.rows : [];
    rows.push(...batch);
    if (batch.length < 25000) break;
  }
  return rows;
}

async function syncSearchConsole(trigger: string) {
  const startedAt = new Date().toISOString();
  const { searchConsoleSite: site } = getEditorialSettings();
  if (!googleAccountStatus().configured) return logSync('search-console', 'skipped', 'No Google service account key is set on the server.', 0, trigger, startedAt);
  if (!site) return logSync('search-console', 'skipped', 'No Search Console property has been chosen.', 0, trigger, startedAt);
  try {
    // Search Console's figures settle after two or three days, so recent days are fetched again each time.
    const first = !one('SELECT 1 AS ok FROM search_pages_daily LIMIT 1');
    const startDate = daysAgo(first ? 92 : 12); const endDate = daysAgo(1);
    const [pages, queries] = await Promise.all([gscRows(site, startDate, endDate, ['date', 'page'], 50000), gscRows(site, startDate, endDate, ['date', 'query', 'page'], 75000)]);
    transaction(() => {
      run('DELETE FROM search_pages_daily WHERE day BETWEEN ? AND ?', [startDate, endDate]);
      run('DELETE FROM search_queries_daily WHERE day BETWEEN ? AND ?', [startDate, endDate]);
      const pageTotals = new Map<string, [number, number, number]>();
      for (const row of pages) { const key = `${row.keys[0]}\u0001${pathOf(row.keys[1])}`; const sum = pageTotals.get(key) || [0, 0, 0]; sum[0] += Number(row.clicks) || 0; sum[1] += Number(row.impressions) || 0; sum[2] += (Number(row.position) || 0) * (Number(row.impressions) || 0); pageTotals.set(key, sum); }
      for (const [key, [clicks, impressions, position]] of pageTotals) { const [day, page] = key.split('\u0001'); run('INSERT OR REPLACE INTO search_pages_daily (day, page, clicks, impressions, position_sum) VALUES (?, ?, ?, ?, ?)', [day, page, clicks, impressions, position]); }
      const queryTotals = new Map<string, [number, number, number]>();
      for (const row of queries) { const key = `${row.keys[0]}\u0001${clean(row.keys[1], 200).toLowerCase()}\u0001${pathOf(row.keys[2])}`; const sum = queryTotals.get(key) || [0, 0, 0]; sum[0] += Number(row.clicks) || 0; sum[1] += Number(row.impressions) || 0; sum[2] += (Number(row.position) || 0) * (Number(row.impressions) || 0); queryTotals.set(key, sum); }
      for (const [key, [clicks, impressions, position]] of queryTotals) { const [day, query, page] = key.split('\u0001'); if (query) run('INSERT OR REPLACE INTO search_queries_daily (day, query, page, clicks, impressions, position_sum) VALUES (?, ?, ?, ?, ?, ?)', [day, query, page, clicks, impressions, position]); }
      run('DELETE FROM search_pages_daily WHERE day < ?', [daysAgo(480)]); run('DELETE FROM search_queries_daily WHERE day < ?', [daysAgo(200)]);
    });
    logSync('search-console', 'ok', pages.length ? `Read ${startDate} to ${endDate}.` : `Connected, but Google has no search data for ${startDate} to ${endDate} yet. A new site can take a few days to appear.`, pages.length + queries.length, trigger, startedAt);
  } catch (error: any) { logSync('search-console', 'failed', error?.message || 'The request failed.', 0, trigger, startedAt); }
}

/* ------------------------------------------------------------------ Google Analytics 4 */

const gaBase = () => (process.env.GA4_API_BASE || 'https://analyticsdata.googleapis.com').replace(/\/+$/, '');
const gaDay = (value: string) => (/^\d{8}$/.test(value) ? `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6)}` : value);

async function syncAnalytics(trigger: string) {
  const startedAt = new Date().toISOString();
  const { analyticsProperty: property } = getEditorialSettings();
  if (!googleAccountStatus().configured) return logSync('analytics', 'skipped', 'No Google service account key is set on the server.', 0, trigger, startedAt);
  if (!property) return logSync('analytics', 'skipped', 'No Analytics property has been chosen.', 0, trigger, startedAt);
  try {
    const first = !one('SELECT 1 AS ok FROM ga_pages_daily LIMIT 1');
    const startDate = daysAgo(first ? 92 : 5); const endDate = daysAgo(0);
    const url = `${gaBase()}/v1beta/properties/${encodeURIComponent(property)}:runReport`;
    const [pages, channels] = await Promise.all([
      googleReport(url, { dateRanges: [{ startDate, endDate }], dimensions: [{ name: 'date' }, { name: 'pagePath' }], metrics: [{ name: 'screenPageViews' }, { name: 'activeUsers' }, { name: 'userEngagementDuration' }], limit: 100000 }),
      googleReport(url, { dateRanges: [{ startDate, endDate }], dimensions: [{ name: 'date' }, { name: 'sessionDefaultChannelGroup' }], metrics: [{ name: 'sessions' }, { name: 'activeUsers' }], limit: 10000 }),
    ]);
    const pageRows = Array.isArray(pages.rows) ? pages.rows : []; const channelRows = Array.isArray(channels.rows) ? channels.rows : [];
    transaction(() => {
      run('DELETE FROM ga_pages_daily WHERE day BETWEEN ? AND ?', [startDate, endDate]);
      run('DELETE FROM ga_channels_daily WHERE day BETWEEN ? AND ?', [startDate, endDate]);
      const totals = new Map<string, [number, number, number]>();
      for (const row of pageRows) { const key = `${gaDay(row.dimensionValues[0].value)}\u0001${pathOf(`https://x${String(row.dimensionValues[1].value || '/').split('?')[0]}`)}`; const sum = totals.get(key) || [0, 0, 0]; sum[0] += Number(row.metricValues[0].value) || 0; sum[1] += Number(row.metricValues[1].value) || 0; sum[2] += Number(row.metricValues[2].value) || 0; totals.set(key, sum); }
      for (const [key, [views, users, seconds]] of totals) { const [day, page] = key.split('\u0001'); run('INSERT OR REPLACE INTO ga_pages_daily (day, page, views, users, engaged_seconds) VALUES (?, ?, ?, ?, ?)', [day, page, views, users, Math.round(seconds)]); }
      for (const row of channelRows) run('INSERT OR REPLACE INTO ga_channels_daily (day, channel, sessions, users) VALUES (?, ?, ?, ?)', [gaDay(row.dimensionValues[0].value), clean(row.dimensionValues[1].value, 80) || '(not set)', Number(row.metricValues[0].value) || 0, Number(row.metricValues[1].value) || 0]);
      run('DELETE FROM ga_pages_daily WHERE day < ?', [daysAgo(480)]); run('DELETE FROM ga_channels_daily WHERE day < ?', [daysAgo(480)]);
    });
    logSync('analytics', 'ok', pageRows.length ? `Read ${startDate} to ${endDate}.` : `Connected, but Analytics has recorded no visits for ${startDate} to ${endDate}. Check the Analytics tag is installed on the site.`, pageRows.length + channelRows.length, trigger, startedAt);
  } catch (error: any) { logSync('analytics', 'failed', error?.message || 'The request failed.', 0, trigger, startedAt); }
}

/* ------------------------------------------------------------------ Google Trends (public feed) */

// Words that mark a search as being about technology. Kept to names and unmistakable terms: everyday
// words such as "update", "down" or "online" turn up in sports and celebrity headlines all the time.
const TECH = /\b(ai|a\.i\.|chatgpt|gpt|gemini|copilot|openai|claude|llm|app|apps|android|ios|iphone|ipad|samsung|galaxy|pixel|tecno|infinix|xiaomi|redmi|oppo|huawei|nokia|phone|smartphone|laptop|macbook|windows|microsoft|google|facebook|instagram|whatsapp|tiktok|twitter|x\.com|telegram|snapchat|youtube|netflix|spotify|starlink|mtn|airtel|9mobile|safaricom|vodacom|mpesa|m-pesa|opay|palmpay|moniepoint|flutterwave|paystack|fintech|crypto|bitcoin|ethereum|binance|blockchain|cyber|cybersecurity|hacked|hackers?|scam|phishing|malware|ransomware|password|data breach|outage|software|browser|chrome|firefox|internet|5g|wifi|wi-fi|broadband|nvidia|intel|amd|tesla|robot|drone|gadget|playstation|xbox|nintendo|gaming|vpn|aws|azure|startup|tech|technology|website|email|gmail|outlook|canva|figma|wordpress|shopify|jumia|konga|uber)\b/i;
// A fixture ("arsenal vs brentford") is sport whatever its headlines mention.
const NOT_TECH = /\b(vs?\.?|fc|united|league|cup|match|fixtures?|highlights|lotto|lottery|horoscope)\b/i;
/** A trending search counts as technology when the search itself says so, or when most of its headlines do. */
function aboutTech(title: string, headlines: string[]) {
  if (NOT_TECH.test(title)) return false;
  if (TECH.test(title)) return true;
  return headlines.length >= 2 && headlines.filter((headline) => TECH.test(headline)).length >= Math.ceil(headlines.length * 0.67);
}
function parseTraffic(value: string) { const match = String(value || '').match(/([\d.,]+)\s*([KkMm]?)/); if (!match) return 0; const number = Number(match[1].replace(/,/g, '')) || 0; return Math.round(number * (/[Mm]/.test(match[2]) ? 1_000_000 : /[Kk]/.test(match[2]) ? 1000 : 1)); }
const unescape = (text: string) => text.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'");
const tag = (xml: string, name: string) => unescape(xml.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`))?.[1] || '').trim();

async function syncTrends(trigger: string) {
  const startedAt = new Date().toISOString();
  const settings = getEditorialSettings();
  if (!settings.trendsEnabled) return logSync('trends', 'skipped', 'Trends are switched off in the settings.', 0, trigger, startedAt);
  const feed = process.env.TRENDS_FEED_URL || 'https://trends.google.com/trending/rss';
  let saved = 0; const problems: string[] = [];
  for (const region of settings.trendRegions) {
    try {
      const response = await fetch(`${feed}?geo=${encodeURIComponent(region)}`, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; site-editorial/1.0)', Accept: 'application/rss+xml, text/xml' }, signal: AbortSignal.timeout(20_000) });
      if (!response.ok) throw new Error(`the feed answered ${response.status}`);
      const xml = await response.text();
      const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((match) => match[1]).slice(0, 40);
      if (!items.length && !/<rss/i.test(xml)) throw new Error('the feed was not in the expected format');
      transaction(() => { for (const item of items) {
        const title = clean(tag(item, 'title'), 160); if (!title) continue;
        const published = new Date(tag(item, 'pubDate')); const day = Number.isNaN(published.getTime()) ? isoDay(new Date()) : isoDay(published);
        const news = [...item.matchAll(/<ht:news_item>([\s\S]*?)<\/ht:news_item>/g)].slice(0, 3).map((match) => ({ title: clean(tag(match[1], 'ht:news_item_title'), 200), url: clean(tag(match[1], 'ht:news_item_url'), 500), source: clean(tag(match[1], 'ht:news_item_source'), 80) })).filter((entry) => /^https:\/\//.test(entry.url));
        const isTech = aboutTech(title, news.map((entry) => entry.title)) ? 1 : 0;
        run(`INSERT INTO trend_items (id, day, region, title, traffic, news_json, is_tech, seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(day, region, title) DO UPDATE SET traffic = MAX(traffic, excluded.traffic), news_json = excluded.news_json, is_tech = excluded.is_tech, seen_at = excluded.seen_at`, [randomUUID(), day, region, title, parseTraffic(tag(item, 'ht:approx_traffic')), JSON.stringify(news), isTech, new Date().toISOString()]);
        saved += 1;
      } });
    } catch (error: any) { problems.push(`${region}: ${error?.message || 'could not be read'}`); }
  }
  run('DELETE FROM trend_items WHERE day < ?', [daysAgo(45)]);
  if (saved) logSync('trends', 'ok', problems.length ? `Some countries could not be read (${problems.join('; ')}).` : `Read ${settings.trendRegions.join(', ')}.`, saved, trigger, startedAt);
  else logSync('trends', 'failed', problems.join('; ') || 'The feed returned nothing.', 0, trigger, startedAt);
}

/* ------------------------------------------------------------------ running and reporting */

let running: Promise<void> | null = null;
/** Fetches fresh data. Only one run at a time: a second request waits for the first. */
export function runSync(sources: Source[] = [...SOURCES], trigger: 'schedule' | 'manual' = 'manual') {
  running ||= (async () => {
    for (const source of sources) {
      try { if (source === 'search-console') await syncSearchConsole(trigger); else if (source === 'analytics') await syncAnalytics(trigger); else await syncTrends(trigger); }
      catch (error) { console.error(`Editorial sync (${source}) failed:`, error); }
    }
  })().finally(() => { running = null; });
  return running;
}

/** Which sources are overdue for a scheduled fetch: daily for the Google reports, every six hours for trends. */
export function overdueSources() {
  if (!getEditorialSettings().autoSync) return [] as Source[];
  const due = (source: Source, hours: number) => { const last = lastSync(source); return !last || Date.now() - new Date(last.started_at).getTime() > hours * 3600000; };
  return SOURCES.filter((source) => due(source, source === 'trends' ? 6 : 24));
}

/** Where each source stands. `available` means real figures exist to show; it does not mean they are non-zero. */
export function dataStatus() {
  const settings = getEditorialSettings(); const key = googleAccountStatus();
  const describe = (source: Source, configured: boolean, missing: string, table: string) => {
    const ok = lastSync(source, 'ok'); const last = lastSync(source);
    const range: any = one(`SELECT MIN(day) AS first, MAX(day) AS last, COUNT(*) AS total FROM ${table}`) || {};
    const hasRows = Number(range.total) > 0;
    const state = !configured ? 'not-set-up' : !last ? 'never-run' : ok && (!last || last.status !== 'failed' || ok.started_at >= last.started_at) ? 'connected' : ok ? 'stale' : 'failing';
    return {
      source, name: SOURCE_NAME[source], state, configured,
      available: Boolean(ok) && configured,
      hasRows, firstDay: range.first || '', lastDay: range.last || '',
      lastSuccessAt: ok?.started_at || '', lastAttemptAt: last?.started_at || '', lastAttemptStatus: last?.status || '',
      message: !configured ? missing : !last ? 'Set up, but no data has been fetched yet. Press “Fetch now”.' : last.status === 'failed' ? last.detail : last.status === 'skipped' ? last.detail : ok && !hasRows ? ok.detail : '',
    };
  };
  return {
    key: { configured: key.configured, email: key.email, problem: key.problem },
    searchConsole: describe('search-console', key.configured && Boolean(settings.searchConsoleSite), !key.configured ? (key.problem || 'No Google service account key is set on the server.') : 'No Search Console property has been chosen.', 'search_pages_daily'),
    analytics: describe('analytics', key.configured && Boolean(settings.analyticsProperty), !key.configured ? (key.problem || 'No Google service account key is set on the server.') : 'No Analytics property has been chosen.', 'ga_pages_daily'),
    trends: describe('trends', settings.trendsEnabled, 'Trends are switched off in the settings.', 'trend_items'),
  };
}
