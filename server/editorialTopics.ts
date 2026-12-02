// Editorial intelligence, part 2: deciding what is worth writing.
//
// Every article idea is scored out of 100 before anything is written:
//   search interest 25, practical value to the reader 25, how this kind of article performs on
//   the site 15, originality 15, timeliness 10, reliability of its sources 10.
// An idea needs the pass mark (75 by default) AND must clear every mandatory rule (real sources,
// not speculation, not a repeat, safe subject, coverage not lopsided). A high score never
// overrides a mandatory rule.
//
// When a part of the score cannot be measured (for example Search Console is not connected), that
// part is left out and the remaining parts are re-weighted to add up to 100. The idea records
// exactly which parts were missing, so the adjustment is visible rather than silent.
import { randomUUID } from 'node:crypto';
import { all, one, run } from './db.ts';
import { AFRICAN_REGIONS, dataStatus, getEditorialSettings } from './editorialData.ts';

export const BEATS: [string, string][] = [
  ['consumer-tech', 'Phones, gadgets and consumer technology'], ['apps', 'Popular apps and services'], ['tips', 'Practical tips and how-tos'],
  ['productivity', 'Productivity'], ['digital-safety', 'Digital safety and privacy'], ['social-media', 'Social media'], ['tools', 'Useful tools'],
  ['troubleshooting', 'Fixing common tech problems'], ['tech-news', 'Technology news'], ['business-tech', 'Technology for small businesses'],
  ['web-design', 'Websites and web design'], ['ai', 'Artificial intelligence'], ['programming', 'Programming and developer topics'],
];
const BEAT_KEYS = new Set(BEATS.map(([key]) => key));
export const WEIGHTS = { search: 25, value: 25, performance: 15, originality: 15, timeliness: 10, reliability: 10 } as const;
type Part = keyof typeof WEIGHTS;
const PART_NAME: Record<Part, string> = { search: 'Search interest', value: 'Practical reader value', performance: 'Website performance', originality: 'Originality and content gaps', timeliness: 'Timeliness', reliability: 'Source reliability' };
const EVERGREEN = new Set(['tutorial', 'how-to', 'tips', 'explainer']);
const fail = (message: string, status = 400) => Object.assign(new Error(message), { status });
const clean = (value: unknown, max: number) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const clamp = (value: number) => Math.max(0, Math.min(100, Math.round(value)));
const daysAgo = (count: number) => new Date(Date.now() - count * 86400000).toISOString().slice(0, 10);

const STOP = new Set('a an the and or of to in on for with from by at is are how what why your you my our vs versus guide best top new this that it its into can will do does'.split(' '));
const tokens = (text: string) => new Set(String(text || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter((word) => word.length > 2 && !STOP.has(word)));
function overlap(a: Set<string>, b: Set<string>) { if (!a.size || !b.size) return 0; let shared = 0; for (const word of a) if (b.has(word)) shared += 1; return shared / (a.size + b.size - shared); }
/** How much of the smaller phrase appears in the larger one: "starlink price" inside a longer headline. */
function contains(needle: Set<string>, haystack: Set<string>) { if (!needle.size) return 0; let shared = 0; for (const word of needle) if (haystack.has(word)) shared += 1; return shared / needle.size; }

/** Best guess at the subject area of an article that was not written from a scored idea. */
export function guessBeat(text: string) {
  const value = ` ${String(text || '').toLowerCase()} `;
  if (/\b(css|html|javascript|typescript|react|vue|api|sdk|framework|coding|developer|php|python|git|github|database|sql|node\.?js|compiler|algorithm)\b/.test(value)) return 'programming';
  if (/\b(ai|a\.i\.|gpt|chatgpt|llm|openai|anthropic|gemini|copilot|machine learning|neural|language model)\b/.test(value)) return 'ai';
  if (/\b(scam|phishing|password|privacy|hack|malware|fraud|two-factor|2fa|security)\b/.test(value)) return 'digital-safety';
  if (/\b(whatsapp|instagram|tiktok|facebook|twitter|threads|snapchat|youtube)\b/.test(value)) return 'social-media';
  if (/\b(fix|not working|error|slow|troubleshoot|won.t|cannot|can.t)\b/.test(value)) return 'troubleshooting';
  if (/\b(wordpress|website|web design|landing page|seo|hosting|domain)\b/.test(value)) return 'web-design';
  if (/\b(phone|iphone|android|samsung|laptop|gadget|tablet|earbuds|smartwatch)\b/.test(value)) return 'consumer-tech';
  if (/\b(tip|tips|trick|shortcut|how to)\b/.test(value)) return 'tips';
  return 'tech-news';
}

/* ------------------------------------------------------------------ keeping coverage balanced */

/** What the last 30 days of articles were about, and which subjects have reached their limit. */
export function coverageBalance() {
  const settings = getEditorialSettings();
  const rows = all(`SELECT p.id, p.title, p.categories_json, p.tags_json, (SELECT beat FROM editorial_topics t WHERE t.post_id = p.id AND t.beat != '' LIMIT 1) AS beat
    FROM blog_posts p WHERE p.status = 'published' AND COALESCE(p.published_at, p.created_at) >= ? ORDER BY COALESCE(p.published_at, p.created_at) DESC LIMIT 200`, [new Date(Date.now() - 30 * 86400000).toISOString()]) as any[];
  const counts = new Map<string, number>();
  for (const row of rows) { const beat = BEAT_KEYS.has(row.beat) ? row.beat : guessBeat(`${row.title} ${row.categories_json} ${row.tags_json}`); counts.set(beat, (counts.get(beat) || 0) + 1); }
  const total = rows.length;
  const share = (beat: string) => (total ? Math.round(((counts.get(beat) || 0) / total) * 100) : 0);
  // A limit only bites once there are enough articles for a share to mean something.
  const limited = total < 8 ? [] : [['programming', settings.maxShareProgramming], ['ai', settings.maxShareAi]].filter(([beat, limit]) => share(beat as string) >= (limit as number)).map(([beat]) => beat as string);
  return {
    total, limited,
    beats: BEATS.map(([key, name]) => ({ key, name, articles: counts.get(key) || 0, share: share(key), limit: key === 'programming' ? settings.maxShareProgramming : key === 'ai' ? settings.maxShareAi : null, atLimit: limited.includes(key) })),
  };
}

/* ------------------------------------------------------------------ the parts of the score */

const TRUSTED = /(^|\.)(gov|gov\.[a-z]{2}|edu|ac\.[a-z]{2}|who\.int|w3\.org|mozilla\.org|ietf\.org|iso\.org|europa\.eu|un\.org|itu\.int|ncc\.gov\.ng|cbn\.gov\.ng|nitda\.gov\.ng)$/i;
const OFFICIAL = /(^|\.)(google|android|apple|microsoft|samsung|meta|whatsapp|instagram|openai|anthropic|mistral|github|mozilla|wordpress|cloudflare|amazon|aws\.amazon|x|tiktok|telegram|starlink|mtn|airtel|safaricom|paystack|flutterwave|nvidia|intel|amd|qualcomm|adobe|canva|figma|notion|zoom|spotify|netflix|stripe)\.(com|org|ng|co\.ke|co\.za|africa|ai|net)$/i;
const OUTLETS = /(^|\.)(reuters\.com|apnews\.com|bbc\.com|bbc\.co\.uk|theverge\.com|techcrunch\.com|arstechnica\.com|wired\.com|engadget\.com|zdnet\.com|cnet\.com|bloomberg\.com|ft\.com|nytimes\.com|theguardian\.com|wsj\.com|cnbc\.com|axios\.com|restofworld\.org|techcabal\.com|techpoint\.africa|benjamindada\.com|nairametrics\.com|businessday\.ng|punchng\.com|guardian\.ng|premiumtimesng\.com|thecable\.ng|vanguardngr\.com|techeconomy\.ng|itweb\.co\.za|mybroadband\.co\.za|techweez\.com|disrupt-africa\.com|quartz\.com|9to5mac\.com|9to5google\.com|androidauthority\.com|bleepingcomputer\.com|krebsonsecurity\.com|thehackernews\.com|macrumors\.com|gsmarena\.com|developer\.mozilla\.org|web\.dev)$/i;
function sourceTier(url: string) {
  try { const host = new URL(url).host.toLowerCase().replace(/^www\./, ''); return TRUSTED.test(host) || /^(support|developer|developers|docs|blog|newsroom|about)\./.test(host) && OFFICIAL.test(host.replace(/^[a-z]+\./, '')) || OFFICIAL.test(host) ? 95 : OUTLETS.test(host) ? 85 : 55; }
  catch { return 0; }
}
const UNSAFE: [RegExp, string][] = [
  [/\b(dosage|diagnos|cure for|treat(ment)? for|symptoms? of|medication|prescription)\b/i, 'medical advice'],
  [/\b(guaranteed (returns?|profit)|get rich|double your money|which (stock|coin|crypto) to buy|investment advice|forex signals?|betting (tips?|codes?))\b/i, 'financial advice or get-rich claims'],
  [/\b(legal advice|how to sue|evade tax|avoid paying tax)\b/i, 'legal advice'],
  [/\b(hack (someone|into|a|an|his|her|their)|spy on|track someone|read (someone|your partner|his|her)[^.]{0,20}(messages|whatsapp)|bypass (frp|icloud|activation lock|paywall|otp|bvn|nin)|crack(ed)? (software|version)|free (netflix|premium) account|unlimited free data|cheat code for (mtn|airtel|glo))\b/i, 'breaking into accounts, bypassing locks or piracy'],
  [/\b(leaked (video|tape|nudes?)|sex tape)\b/i, 'private or explicit material'],
];

// Keep short, meaningful technology terms in search matching without changing duplicate detection.
const searchTokens = (text: string) => new Set([...tokens(text), ...(String(text || '').toLowerCase().match(/\b(?:[2-6]g|ai|pc|tv|vr|ar)\b/g) || [])]);

function searchInterest(topic: any, status: ReturnType<typeof dataStatus>) {
  const words = searchTokens(`${topic.title} ${topic.angle}`); const notes: string[] = []; const scores: number[] = [];
  if (status.trends.available && status.trends.hasRows) {
    const regions = topic.region === 'nigeria' ? ['NG'] : topic.region === 'africa' ? AFRICAN_REGIONS : null;
    const rows = (all('SELECT title, traffic, region FROM trend_items WHERE day >= ?', [daysAgo(7)]) as any[]).filter((row) => !regions || regions.includes(row.region));
    let best: any = null;
    for (const row of rows) { const match = contains(searchTokens(row.title), words); if (match >= 0.6 && (!best || row.traffic > best.traffic)) best = row; }
    if (best) { const t = best.traffic; scores.push(t >= 100000 ? 100 : t >= 20000 ? 90 : t >= 5000 ? 78 : t >= 1000 ? 66 : t >= 200 ? 55 : 45); notes.push(`Trending in ${best.region}: “${best.title}” (about ${best.traffic.toLocaleString()}+ searches).`); }
    else { notes.push('No matching trend was observed in the last 7 days; the limited trending feed cannot measure demand for this topic.'); }
  }
  if (status.searchConsole.available && status.searchConsole.hasRows) {
    const rows = all('SELECT query, SUM(impressions) AS impressions FROM search_queries_daily WHERE day >= ? GROUP BY query ORDER BY impressions DESC LIMIT 1500', [daysAgo(28)]) as any[];
    let impressions = 0; for (const row of rows) if (contains(searchTokens(row.query), words) >= 0.75) impressions += Number(row.impressions) || 0;
    if (impressions > 0) scores.push(impressions >= 2000 ? 95 : impressions >= 500 ? 82 : impressions >= 100 ? 68 : impressions >= 20 ? 55 : 35);
    notes.push(impressions ? `People already reach this site searching for related phrases (${impressions.toLocaleString()} impressions in 28 days).` : 'No matching impressions were observed for this site in the last 28 days; site-specific reports do not establish overall search demand.');
  }
  if (!scores.length) return { score: null, note: notes.length ? notes.join(' ') : 'No usable search data is available from Trends or Search Console.' };
  return { score: Math.max(...scores), note: notes.join(' ') };
}

function sitePerformance(topic: any) {
  const posts = all(`SELECT p.id, p.title, p.view_count, p.like_count, p.share_count, p.categories_json, p.tags_json, (SELECT beat FROM editorial_topics t WHERE t.post_id = p.id AND t.beat != '' LIMIT 1) AS beat
    FROM blog_posts p WHERE p.status = 'published' AND COALESCE(p.published_at, p.created_at) <= ?`, [new Date(Date.now() - 3 * 86400000).toISOString()]) as any[];
  const totalViews = posts.reduce((sum, post) => sum + (Number(post.view_count) || 0), 0);
  // With too little history any comparison would be noise, so it is reported as unmeasured.
  if (posts.length < 6 || totalViews < 60) return { score: null, note: 'Not enough reading history yet to compare kinds of article (it needs at least 6 articles more than 3 days old and 60 views).' };
  const same = posts.filter((post) => (BEAT_KEYS.has(post.beat) ? post.beat : guessBeat(`${post.title} ${post.categories_json} ${post.tags_json}`)) === topic.beat);
  if (same.length < 2) return { score: 60, note: 'The site has hardly covered this subject, so there is no track record either way.' };
  const average = totalViews / posts.length; const own = same.reduce((sum, post) => sum + (Number(post.view_count) || 0), 0) / same.length;
  const ratio = average ? own / average : 1;
  return { score: clamp(ratio >= 1.6 ? 95 : ratio >= 1.2 ? 82 : ratio >= 0.85 ? 68 : ratio >= 0.5 ? 50 : 35), note: `Articles on this subject average ${Math.round(own)} views against a site average of ${Math.round(average)}.` };
}

function originality(topic: any, balance: ReturnType<typeof coverageBalance>) {
  const words = tokens(topic.title);
  const existing = [...(all("SELECT title FROM blog_posts WHERE status != 'archived'") as any[]), ...(all("SELECT title FROM editorial_topics WHERE status IN ('proposed', 'approved') AND id != ?", [topic.id || '']) as any[])];
  let closest = { title: '', match: 0 };
  for (const row of existing) { const match = overlap(words, tokens(row.title)); if (match > closest.match) closest = { title: row.title, match }; }
  const beat = balance.beats.find((item) => item.key === topic.beat);
  const underCovered = balance.total >= 8 && beat && beat.share <= 5;
  return { score: clamp((1 - closest.match) * 100 + (underCovered ? 8 : 0)), closest, note: closest.match >= 0.35 ? `Closest existing piece: “${closest.title}”.${underCovered ? ' The site has covered this subject very little.' : ''}` : underCovered ? 'Nothing close exists, and the site has covered this subject very little.' : 'Nothing close to this exists on the site.' };
}

function timeliness(topic: any) {
  const dates = (topic.sources || []).map((source: any) => new Date(source.published_at)).filter((date: Date) => !Number.isNaN(date.getTime()) && date.getTime() <= Date.now() + 86400000);
  if (!dates.length) return EVERGREEN.has(topic.kind) ? { score: 60, note: 'An evergreen subject: useful whenever it is read.' } : { score: null, note: 'The sources carry no dates, so how current this is cannot be judged.' };
  const age = (Date.now() - Math.max(...dates.map((date: Date) => date.getTime()))) / 86400000;
  const score = age <= 2 ? 100 : age <= 7 ? 85 : age <= 30 ? 65 : age <= 120 ? 50 : 35;
  return { score: EVERGREEN.has(topic.kind) ? Math.max(60, score) : score, note: `Newest source is ${age < 1 ? 'from today' : `${Math.round(age)} day${Math.round(age) === 1 ? '' : 's'} old`}.` };
}

function reliability(topic: any) {
  const tiers = (topic.sources || []).map((source: any) => sourceTier(source.url)).filter(Boolean).sort((a: number, b: number) => b - a);
  if (!tiers.length) return { score: 0, note: 'No sources were given.' };
  let score = tiers.slice(0, 3).reduce((sum: number, tier: number) => sum + tier, 0) / Math.min(3, tiers.length);
  if (tiers.length === 1) score *= 0.82;
  if (topic.evidence === 'verified') score += 6;
  if (topic.evidence === 'speculation') score = Math.min(score, 30);
  return { score: clamp(score), note: `${tiers.length} source${tiers.length === 1 ? '' : 's'}; the strongest is ${tiers[0] >= 95 ? 'an official or primary source' : tiers[0] >= 85 ? 'an established publication' : 'a general website'}.` };
}

/** Scores one idea and lists everything that stops it being written. */
export function scoreTopic(topic: any) {
  const settings = getEditorialSettings(); const status = dataStatus(); const balance = coverageBalance();
  const parts: Record<Part, { score: number | null; note: string }> = {
    search: searchInterest(topic, status),
    value: topic.reader_value_reason.length >= 40 ? { score: clamp(topic.reader_value), note: `Rated by the writer: ${topic.reader_value_reason}` } : { score: null, note: 'No reason was given for the reader-value rating.' },
    performance: sitePerformance(topic), originality: originality(topic, balance), timeliness: timeliness(topic), reliability: reliability(topic),
  };
  const measured = (Object.keys(WEIGHTS) as Part[]).filter((part) => parts[part].score !== null);
  const weightTotal = measured.reduce((sum, part) => sum + WEIGHTS[part], 0);
  const total = weightTotal ? clamp(measured.reduce((sum, part) => sum + (parts[part].score as number) * WEIGHTS[part], 0) / weightTotal) : 0;
  const missing = (Object.keys(WEIGHTS) as Part[]).filter((part) => parts[part].score === null);

  const blockers: string[] = [];
  const hosts = new Set((topic.sources || []).map((source: any) => { try { return new URL(source.url).host.replace(/^www\./, ''); } catch { return ''; } }).filter(Boolean));
  if (topic.evidence === 'speculation') blockers.push('This is speculation (a rumour, leak or prediction). It may not be published as fact. Come back when it is confirmed by a primary source.');
  if (!hosts.size) blockers.push('At least one https source is required.');
  else if (topic.kind === 'news' && hosts.size < 2) blockers.push('News needs at least two sources from different websites.');
  if (topic.kind === 'news' && parts.timeliness.score === null) blockers.push('News needs dated sources (give published_at for each).');
  if (parts.value.score === null) blockers.push('Explain in a sentence or two what the reader will be able to do or decide after reading (reader_value_reason, at least 40 characters).');
  const unsafe = UNSAFE.find(([pattern]) => pattern.test(`${topic.title} ${topic.angle}`));
  if (unsafe) blockers.push(`This subject is not written about here: ${unsafe[1]}.`);
  if ((parts.originality as any).closest.match >= 0.7) blockers.push(`Too close to “${(parts.originality as any).closest.title}”. Choose a different subject or a clearly different angle.`);
  if (balance.limited.includes(topic.beat)) blockers.push(`${BEATS.find(([key]) => key === topic.beat)?.[1] || topic.beat} has reached its share of recent articles. Choose another subject area.`);
  if (missing.length > 3) blockers.push('Too little can be measured to judge this idea fairly.');
  if (total < settings.threshold) blockers.push(`It scores ${total}, below the ${settings.threshold} needed.`);

  return {
    score: total, eligible: blockers.length === 0, blockers,
    detail: {
      threshold: settings.threshold,
      // Stated plainly whenever anything could not be measured.
      adjusted: missing.length > 0,
      explanation: missing.length ? `${missing.map((part) => PART_NAME[part]).join(' and ')} could not be measured, so ${missing.length === 1 ? 'it was' : 'they were'} left out and the other parts were re-weighted to total 100.` : 'Every part of the score was measured.',
      parts: (Object.keys(WEIGHTS) as Part[]).map((part) => ({ key: part, name: PART_NAME[part], weight: WEIGHTS[part], usedWeight: parts[part].score === null || !weightTotal ? 0 : Math.round((WEIGHTS[part] / weightTotal) * 1000) / 10, score: parts[part].score, measured: parts[part].score !== null, note: parts[part].note })),
    },
  };
}

/* ------------------------------------------------------------------ saving and reading ideas */

const parse = (value: string, fallback: any) => { try { return JSON.parse(value || ''); } catch { return fallback; } };
function mapTopic(row: any) {
  return { id: row.id, title: row.title, angle: row.angle, beat: row.beat, beatName: BEATS.find(([key]) => key === row.beat)?.[1] || row.beat, kind: row.kind, region: row.region, evidence: row.evidence, origin: row.origin, readerValue: row.reader_value, readerValueReason: row.reader_value_reason, sources: parse(row.sources_json, []), score: row.score, detail: parse(row.score_json, {}), eligible: Boolean(row.eligible), blockers: parse(row.blockers_json, []), status: row.status, postId: row.post_id, createdAt: row.created_at, updatedAt: row.updated_at };
}
function normalise(input: any) {
  const kind = ['news', 'tutorial', 'how-to', 'tips', 'explainer'].includes(input?.kind) ? input.kind : '';
  const sources = (Array.isArray(input?.sources) ? input.sources : []).map((source: any) => ({ title: clean(source?.title, 160), url: String(source?.url || '').trim().slice(0, 500), published_at: clean(source?.published_at, 40) })).filter((source: any) => { try { return new URL(source.url).protocol === 'https:'; } catch { return false; } }).slice(0, 8);
  return {
    title: clean(input?.title, 180), angle: clean(input?.angle, 500), beat: BEAT_KEYS.has(input?.beat) ? input.beat : '', kind,
    region: ['global', 'africa', 'nigeria'].includes(input?.region) ? input.region : 'global',
    evidence: ['verified', 'emerging', 'speculation'].includes(input?.evidence) ? input.evidence : 'emerging',
    reader_value: clamp(Number(input?.reader_value) || 0), reader_value_reason: clean(input?.reader_value_reason, 500), sources,
  };
}

/** Scores and saves ideas. An idea whose title matches an open one updates it instead of repeating it. */
export function proposeTopics(list: unknown, origin = 'writer') {
  const items = (Array.isArray(list) ? list : []).slice(0, 12);
  if (!items.length) throw fail('Send between 1 and 12 topics.');
  const stamp = new Date().toISOString();
  return items.map((raw) => {
    const topic: any = normalise(raw);
    const problems: string[] = [];
    if (topic.title.length < 15) problems.push('title needs at least 15 characters.');
    if (!topic.beat) problems.push(`beat must be one of: ${BEATS.map(([key]) => key).join(', ')}.`);
    if (!topic.kind) problems.push('kind must be one of: news, tutorial, how-to, tips, explainer.');
    if (problems.length) return { saved: false, title: topic.title, problems };
    const existing: any = (all("SELECT * FROM editorial_topics WHERE status IN ('proposed', 'approved')") as any[]).find((row) => overlap(tokens(row.title), tokens(topic.title)) >= 0.8);
    topic.id = existing?.id || randomUUID();
    const result = scoreTopic(topic);
    const values = [topic.title, topic.angle, topic.beat, topic.kind, topic.region, topic.evidence, topic.reader_value, topic.reader_value_reason, JSON.stringify(topic.sources), result.score, JSON.stringify(result.detail), result.eligible ? 1 : 0, JSON.stringify(result.blockers), stamp];
    if (existing) run('UPDATE editorial_topics SET title = ?, angle = ?, beat = ?, kind = ?, region = ?, evidence = ?, reader_value = ?, reader_value_reason = ?, sources_json = ?, score = ?, score_json = ?, eligible = ?, blockers_json = ?, updated_at = ? WHERE id = ?', [...values, topic.id]);
    else run('INSERT INTO editorial_topics (title, angle, beat, kind, region, evidence, reader_value, reader_value_reason, sources_json, score, score_json, eligible, blockers_json, updated_at, id, origin, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [...values, topic.id, origin, stamp]);
    return { saved: true, ...mapTopic(one('SELECT * FROM editorial_topics WHERE id = ?', [topic.id])) };
  });
}

/** Ideas go stale: news after 4 days, everything else after 21. */
export function expireTopics() {
  const news = new Date(Date.now() - 4 * 86400000).toISOString(); const other = new Date(Date.now() - 21 * 86400000).toISOString();
  run("UPDATE editorial_topics SET status = 'expired', updated_at = ? WHERE status IN ('proposed', 'approved') AND ((kind = 'news' AND created_at < ?) OR created_at < ?)", [new Date().toISOString(), news, other]);
}

export function listTopics({ status = '', limit = 100 }: { status?: string; limit?: number } = {}) {
  expireTopics();
  const where = ['proposed', 'approved', 'written', 'dismissed', 'expired'].includes(status) ? 'WHERE status = ?' : status === 'open' ? "WHERE status IN ('proposed', 'approved')" : '';
  return (all(`SELECT * FROM editorial_topics ${where} ORDER BY CASE status WHEN 'approved' THEN 0 WHEN 'proposed' THEN 1 ELSE 2 END, eligible DESC, score DESC, created_at DESC LIMIT ?`, where.includes('?') ? [status, Math.min(300, limit)] : [Math.min(300, limit)]) as any[]).map(mapTopic);
}

/** The owner's decision on an idea. Approving does not override the mandatory rules. */
export function decideTopic(id: string, decision: unknown) {
  const row: any = one('SELECT * FROM editorial_topics WHERE id = ?', [id]);
  if (!row) throw fail('That idea no longer exists.', 404);
  if (!['approved', 'dismissed', 'proposed'].includes(String(decision))) throw fail('Choose approve, dismiss or put back.');
  if (row.status === 'written') throw fail('That idea has already been written.', 409);
  if (decision === 'approved' && !row.eligible) throw fail('This idea does not meet the rules, so it cannot be approved. Its blockers say why.', 409);
  run('UPDATE editorial_topics SET status = ?, updated_at = ? WHERE id = ?', [decision, new Date().toISOString(), id]);
  return mapTopic(one('SELECT * FROM editorial_topics WHERE id = ?', [id]));
}

/** Checks an idea may be written now. Scores are refreshed first, since data and coverage change. */
export function topicForWriting(id: unknown) {
  const row: any = one('SELECT * FROM editorial_topics WHERE id = ?', [String(id || '')]);
  if (!row) throw fail('No scored topic has that id. Propose the topic with propose_topics first.', 404);
  if (row.status === 'written') throw fail('That topic has already been written.', 409);
  if (!['proposed', 'approved'].includes(row.status)) throw fail(`That topic is ${row.status} and can no longer be written.`, 409);
  const topic = { ...normalise({ ...row, sources: parse(row.sources_json, []) }), id: row.id };
  const result = scoreTopic(topic);
  run('UPDATE editorial_topics SET score = ?, score_json = ?, eligible = ?, blockers_json = ?, updated_at = ? WHERE id = ?', [result.score, JSON.stringify(result.detail), result.eligible ? 1 : 0, JSON.stringify(result.blockers), new Date().toISOString(), row.id]);
  if (!result.eligible) throw fail(`That topic may not be written: ${result.blockers.join(' ')}`, 409);
  return mapTopic(one('SELECT * FROM editorial_topics WHERE id = ?', [row.id]));
}
export const markTopicWritten = (id: string, postId: string) => run("UPDATE editorial_topics SET status = 'written', post_id = ?, updated_at = ? WHERE id = ?", [postId, new Date().toISOString(), id]);

/** Technology-related searches that are trending now, grouped across countries, newest first. */
export function trendingOpportunities(limit = 30) {
  const status = dataStatus();
  if (!status.trends.available) return { available: false, reason: status.trends.message || 'Trends have not been fetched yet.', items: [] as any[] };
  const rows = all('SELECT * FROM trend_items WHERE day >= ? AND is_tech = 1 ORDER BY day DESC, traffic DESC', [daysAgo(4)]) as any[];
  const posts = (all("SELECT title FROM blog_posts WHERE status != 'archived'") as any[]).map((row) => tokens(row.title));
  const grouped = new Map<string, any>();
  for (const row of rows) {
    const key = row.title.toLowerCase();
    const item = grouped.get(key) || { title: row.title, traffic: 0, regions: [] as string[], day: row.day, news: parse(row.news_json, []) };
    item.traffic = Math.max(item.traffic, row.traffic); if (!item.regions.includes(row.region)) item.regions.push(row.region); grouped.set(key, item);
  }
  const items = [...grouped.values()].map((item) => ({ ...item, scope: item.regions.includes('NG') ? 'nigeria' : item.regions.some((region: string) => AFRICAN_REGIONS.includes(region)) ? 'africa' : 'global', covered: posts.some((post) => contains(tokens(item.title), post) >= 0.75) }))
    .sort((a, b) => (a.day === b.day ? b.traffic - a.traffic : a.day < b.day ? 1 : -1)).slice(0, limit);
  return { available: true, reason: '', items };
}
