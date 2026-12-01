// The admin's Editorial section: what to write next and why. It brings together what people search
// for (Google Search Console), what they read (the site's own counts and Google Analytics), what
// is trending, and the ideas the AI writer has put forward with their scores.
//
// One rule runs through every screen here: a figure that is not known is shown as "Not available"
// with the reason, never as 0.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { adminRequest, prettyDate } from './api.ts';
import { AdminActionButton, AdminLoadingState } from './AdminUI.tsx';
import { BarList, Card, Change, Icon, TrendChart } from './AdminAnalytics.tsx';

const RANGES: [number, string][] = [[7, '7 days'], [30, '30 days'], [90, '90 days']];
const TABS: [string, string][] = [['overview', 'Overview'], ['topics', 'Topics'], ['search', 'Search'], ['content', 'Content'], ['improve', 'Improve'], ['connect', 'Connections']];
const PER_PAGE = 10;
const number = (value: number) => Math.round(value || 0).toLocaleString();
const when = (value: string) => (value ? prettyDate(value, { dateStyle: 'medium', timeStyle: 'short' }) : 'never');
const STATE: Record<string, [string, string]> = { 'not-set-up': ['Not set up', 'is-plain'], 'never-run': ['Set up, not fetched yet', 'is-wait'], connected: ['Connected', 'is-good'], stale: ['Last fetch failed', 'is-bad'], failing: ['Not working', 'is-bad'] };
const COUNTRIES: [string, string][] = [['NG', 'Nigeria'], ['ZA', 'South Africa'], ['KE', 'Kenya'], ['GH', 'Ghana'], ['EG', 'Egypt'], ['US', 'United States'], ['GB', 'United Kingdom'], ['IN', 'India'], ['CA', 'Canada'], ['AU', 'Australia']];
const SCOPE: Record<string, string> = { nigeria: 'Nigeria', africa: 'Africa', global: 'Worldwide' };

export function Glyph({ name, size = 15 }: { name: string; size?: number }) {
  const paths = {
    left: <path d="M15 6l-6 6 6 6" />, right: <path d="M9 6l6 6-6 6" />, check: <path d="m5 12.500 4.500 4.500L19 7.500" />, close: <path d="M6 6l12 12M18 6 6 18" />,
    copy: <><rect x="8.500" y="8.500" width="11" height="11" rx="2" /><path d="M5.500 15.500h-1a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v1" /></>,
    out: <><path d="M14 4.500h5.500V10M19.500 4.500 11 13" /><path d="M18.500 14v4a1.500 1.500 0 0 1-1.500 1.500H6A1.500 1.500 0 0 1 4.500 18V7A1.500 1.500 0 0 1 6 5.500h4" /></>,
    more: <path d="M6 9l6 6 6-6" />, less: <path d="M6 15l6-6 6 6" />,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{paths[name]}</svg>;
}

export function Pager({ page, total, onChange, perPage = PER_PAGE }: { page: number; total: number; onChange: (page: number) => void; perPage?: number }) {
  const pages = Math.max(1, Math.ceil(total / perPage));
  if (!total) return null;
  const from = (page - 1) * perPage + 1; const to = Math.min(total, page * perPage);
  const shown = [...new Set([1, pages, page - 1, page, page + 1].filter((item) => item >= 1 && item <= pages))].sort((a, b) => a - b);
  return <nav className="ab-pager" aria-label="Pages">
    <p>Showing <strong>{from}–{to}</strong> of <strong>{total}</strong></p>
    {pages > 1 && <div className="ab-pager-buttons">
      <button type="button" onClick={() => onChange(page - 1)} disabled={page <= 1} aria-label="Previous page"><Glyph name="left" /></button>
      {shown.map((item, index) => <span key={item}>{index > 0 && item - shown[index - 1] > 1 && <i aria-hidden="true">…</i>}<button type="button" className={item === page ? 'active' : ''} aria-current={item === page ? 'page' : undefined} aria-label={`Page ${item}`} onClick={() => onChange(item)}>{item}</button></span>)}
      <button type="button" onClick={() => onChange(page + 1)} disabled={page >= pages} aria-label="Next page"><Glyph name="right" /></button>
    </div>}
  </nav>;
}

/** Said in place of figures that do not exist, with the reason and where to fix it. */
function Unavailable({ what, reason, onConnect }: { what: string; reason: string; onConnect?: () => void }) {
  return <div className="ed-missing" role="note"><Icon name="info" size={17} /><div><strong>{what} not available</strong><p>{reason}</p>{onConnect && <button type="button" className="ed-link" onClick={onConnect}>Open Connections</button>}</div></div>;
}

/** A headline figure. `value` of null means unknown, which is shown in words. */
function Figure({ icon, label, value, change, days, hint }: { icon: string; label: string; value: string | null; change?: number | null; days?: number; hint?: string }) {
  return <div className={`an-tile${value === null ? ' ed-unknown' : ''}`}><span className="an-tile-icon"><Icon name={icon} size={18} /></span><p className="an-tile-label">{label}</p><strong>{value === null ? 'Not available' : value}</strong>
    <div className="an-tile-foot">{value !== null && change !== undefined && days ? <Change value={change} days={days} /> : null}{hint && <small>{hint}</small>}</div></div>;
}

const Badge = ({ tone, children }: { tone: string; children: React.ReactNode }) => <span className={`ab-badge ${tone}`}>{children}</span>;
const Score = ({ value, pass }: { value: number; pass: number }) => <span className={`ab-score ${value >= pass ? 'is-high' : 'is-low'}`} title={`${value} out of 100. ${pass} is needed.`}>{value}</span>;

/* ------------------------------------------------------------------ Overview */

function SourceStrip({ status, onConnect }: { status: any; onConnect: () => void }) {
  return <div className="ed-sources">{[status.searchConsole, status.analytics, status.trends].map((source) => { const [label, tone] = STATE[source.state] || [source.state, 'is-plain']; return <button type="button" key={source.source} className="ed-source" onClick={onConnect} title={source.message || `Last fetched ${when(source.lastSuccessAt)}`}>
    <span>{source.name}</span><Badge tone={tone}>{label}</Badge><small>{source.lastSuccessAt ? `Fetched ${when(source.lastSuccessAt)}` : source.message}</small></button>; })}</div>;
}

function SearchFigures({ search, days }: { search: any; days: number }) {
  const usable = search.available && !search.empty; const totals = search.totals || {};
  const hint = !search.available ? 'Search Console is not connected' : search.empty ? 'Connected, but Google has no data yet' : undefined;
  return <div className="an-tiles">
    <Figure icon="link" label="Search clicks" value={usable ? number(totals.clicks) : null} change={totals.clicksChange} days={days} hint={hint} />
    <Figure icon="eye" label="Search impressions" value={usable ? number(totals.impressions) : null} change={totals.impressionsChange} days={days} hint={hint} />
    <Figure icon="chart" label="Click-through rate" value={usable ? `${totals.ctr.toLocaleString()}%` : null} hint={hint || (totals.ctrChange === null ? 'Share of impressions that were clicked' : `${totals.ctrChange > 0 ? '+' : ''}${totals.ctrChange} points on the ${days} days before`)} />
    <Figure icon="sort" label="Average position" value={usable ? (totals.position ? totals.position.toLocaleString() : '–') : null} hint={hint || (totals.positionChange === null ? 'Lower is better' : totals.positionChange === 0 ? 'No change. Lower is better' : `${totals.positionChange < 0 ? 'Up' : 'Down'} ${Math.abs(totals.positionChange)} places. Lower is better`)} />
  </div>;
}

function TopicList({ topics, pass, empty }: { topics: any[]; pass: number; empty: string }) {
  if (!topics.length) return <p className="an-empty">{empty}</p>;
  return <ul className="ed-list">{topics.map((topic) => <li key={topic.id}><Score value={topic.score} pass={pass} /><div><strong>{topic.title}</strong><small>{[topic.beatName, topic.kind, SCOPE[topic.region], topic.status === 'approved' ? 'approved by you' : ''].filter(Boolean).join(' · ')}</small></div></li>)}</ul>;
}

function Trending({ trending, limit, onConnect }: { trending: any; limit: number; onConnect: () => void }) {
  if (!trending.available) return <Unavailable what="Trends" reason={trending.reason} onConnect={onConnect} />;
  if (!trending.items.length) return <p className="an-empty">No technology searches are trending in the countries you follow right now.</p>;
  return <ul className="ed-list">{trending.items.slice(0, limit).map((item) => <li key={item.title}><span className="ed-traffic" title="Approximate searches, as Google reports them">{item.traffic >= 1000 ? `${Math.round(item.traffic / 1000)}K+` : `${item.traffic}+`}</span><div><strong>{item.title}</strong>
    <small>{[SCOPE[item.scope], item.regions.join(', '), item.covered ? 'already covered on the site' : 'not covered yet'].join(' · ')}</small>
    {item.news?.[0] && <a href={item.news[0].url} target="_blank" rel="noreferrer noopener">{item.news[0].title}{item.news[0].source ? ` (${item.news[0].source})` : ''}</a>}</div>{!item.covered && <Badge tone="is-good">Opportunity</Badge>}</li>)}</ul>;
}

function Overview({ data, go }: { data: any; go: (tab: string) => void }) {
  const { search, content, days } = data; const pass = data.settings.threshold; const [metric, setMetric] = useState('clicks');
  const ready = data.topics.filter((topic) => topic.eligible && ['proposed', 'approved'].includes(topic.status));
  const connect = () => go('connect');
  return <>
    <SourceStrip status={data.status} onConnect={connect} />
    <SearchFigures search={search} days={days} />
    <Card title="Search performance" note={search.available && !search.empty ? `From Google Search Console, ${prettyDate(`${search.from}T12:00:00`, { dateStyle: 'medium' })} to ${prettyDate(`${search.to}T12:00:00`, { dateStyle: 'medium' })}. Google reports two or three days behind.` : 'Clicks and impressions from Google search, day by day.'} wide>
      {!search.available ? <Unavailable what="Search figures" reason={search.reason} onConnect={connect} /> : search.empty ? <Unavailable what="Search figures" reason={search.reason} />
        : <><div className="ab-filters ed-metric" role="group" aria-label="Show">{[['clicks', 'Clicks'], ['impressions', 'Impressions']].map(([key, label]) => <button key={key} type="button" className={metric === key ? 'active' : ''} aria-pressed={metric === key} onClick={() => setMetric(key)}>{label}</button>)}</div>
          <TrendChart data={search.series} series={[{ key: metric, name: metric === 'clicks' ? 'Search clicks' : 'Search impressions' }]} label={`${metric === 'clicks' ? 'Search clicks' : 'Search impressions'} over the last ${days} days`} emptyText={`No ${metric} in this period.`} /></>}
    </Card>
    <div className="an-grid">
      <Card title="Trending opportunities" note="Technology searches rising now in the countries you follow."><Trending trending={data.trending} limit={6} onConnect={connect} /></Card>
      <Card title="Recommended next topics" note={`Ideas that scored ${pass} or more and broke no rule.`}><TopicList topics={ready.slice(0, 6)} pass={pass} empty="No scored ideas are waiting. The AI writer proposes them at the start of each run." />{ready.length > 0 && <button type="button" className="ed-link" onClick={() => go('topics')}>See all {ready.length} and how they were scored</button>}</Card>
      <Card title="Reader engagement" note={`Counted by this site over the last ${days} days.`}>
        {content.readers.available ? <ul className="an-outcomes"><li><span>Article views</span><strong>{number(content.engagement.views)}</strong></li><li><span>Likes</span><strong>{number(content.engagement.likes)}</strong></li><li><span>Shares</span><strong>{number(content.engagement.shares)}</strong></li><li><span>Comments</span><strong>{number(content.engagement.comments)}</strong></li><li><span>Likes and shares per 100 views</span><strong>{content.engagement.views ? content.engagement.rate.toLocaleString() : '–'}</strong></li></ul>
          : <Unavailable what="Reading figures" reason={content.readers.reason} />}
      </Card>
      <Card title="Needs attention" note="Suggestions waiting for your decision.">
        {data.tasks.length ? <><ul className="ed-list">{data.tasks.slice(0, 5).map((task) => <li key={task.id}><Badge tone={task.status === 'approved' ? 'is-good' : 'is-wait'}>{task.typeName}</Badge><div><strong>{task.title}</strong></div></li>)}</ul><button type="button" className="ed-link" onClick={() => go('improve')}>Review {data.tasks.length} suggestion{data.tasks.length === 1 ? '' : 's'}</button></> : <p className="an-empty">Nothing is waiting. Suggestions appear as articles age and search data comes in.</p>}
      </Card>
    </div>
  </>;
}

/* ------------------------------------------------------------------ Topics */

function TopicsView({ data, act, busy }: { data: any; act: (key: string, run: () => Promise<unknown>, done?: string) => void; busy: string }) {
  const pass = data.settings.threshold; const [show, setShow] = useState('open'); const [open, setOpen] = useState(''); const [page, setPage] = useState(1);
  const counts = useMemo(() => { const tally: Record<string, number> = { open: 0, blocked: 0, written: 0, closed: 0 }; for (const topic of data.topics) tally[groupOf(topic)] += 1; return tally; }, [data.topics]);
  const rows = data.topics.filter((topic) => show === 'all' || groupOf(topic) === show);
  const pages = Math.max(1, Math.ceil(rows.length / PER_PAGE)); const current = Math.min(page, pages);
  const limited = data.balance.beats.filter((beat) => beat.articles > 0 || beat.limit !== null);
  return <>
    <Card title="How ideas are scored" note={`An idea needs ${pass} out of 100 and must break none of the rules below before it may be written.`} wide>
      <ul className="ed-weights">{[['Search interest', 25], ['Practical value to readers', 25], ['How this subject performs here', 15], ['Originality and gaps', 15], ['Timeliness', 10], ['Source reliability', 10]].map(([name, weight]) => <li key={name}><b>{weight}</b><span>{name}</span></li>)}</ul>
      <p className="seo-muted">When a part cannot be measured (for example search interest before Search Console is connected) it is left out, the rest is re-weighted to 100, and the idea says so. Rules that no score can override: no speculation presented as fact, real sources (two different websites for news), no medical, legal or financial advice, nothing that helps break into accounts, and no repeat of an existing article.</p>
    </Card>
    <Card title="Subject balance" note={`What the last 30 days of published articles were about (${data.balance.total} article${data.balance.total === 1 ? '' : 's'}).`} wide>
      {data.balance.total ? <ul className="ed-balance">{limited.map((beat) => <li key={beat.key} className={beat.atLimit ? 'is-over' : ''}><div className="an-bar-row"><span className="an-bar-name">{beat.name}{beat.limit !== null && <small>limit {beat.limit}%</small>}</span><b>{beat.share}%</b></div><div className="an-bar-track" aria-hidden="true"><i style={{ width: `${Math.max(2, beat.share)}%` }} />{beat.limit !== null && <em style={{ left: `${beat.limit}%` }} />}</div>{beat.atLimit && <small className="ed-over">At its limit: new ideas on this subject are held back until the share falls.</small>}</li>)}</ul> : <p className="an-empty">Nothing has been published in the last 30 days.</p>}
      {data.balance.total > 0 && data.balance.total < 8 && <p className="seo-muted">Limits start to apply once 8 articles have been published in 30 days; below that a share means little.</p>}
    </Card>
    <section className="sec-card ab-activity">
      <div className="ab-toolbar"><div className="ab-filters" role="group" aria-label="Show">{[['open', 'Ready to write'], ['blocked', 'Held back'], ['written', 'Written'], ['closed', 'Dismissed or expired'], ['all', 'All']].map(([key, label]) => <button key={key} type="button" className={show === key ? 'active' : ''} aria-pressed={show === key} onClick={() => { setShow(key); setPage(1); }}>{label}{key !== 'all' && <em>{counts[key]}</em>}</button>)}</div></div>
      {rows.length ? <div className="ab-table-wrap"><table className="ab-table"><thead><tr><th scope="col">Idea</th><th scope="col">Subject</th><th scope="col">Score</th><th scope="col">Status</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>{rows.slice((current - 1) * PER_PAGE, current * PER_PAGE).map((topic) => { const expanded = open === topic.id; const live = ['proposed', 'approved'].includes(topic.status); return [
          <tr key={topic.id} className={expanded ? 'is-open' : ''}>
            <th scope="row"><span className="ab-title">{topic.title}</span><small>{[topic.kind, SCOPE[topic.region], topic.evidence === 'verified' ? 'verified' : topic.evidence === 'speculation' ? 'speculation' : 'emerging', topic.origin === 'admin' ? 'added by you' : 'proposed by the AI writer', prettyDate(topic.createdAt, { dateStyle: 'medium' })].join(' · ')}</small></th>
            <td>{topic.beatName}</td><td><Score value={topic.score} pass={pass} />{topic.detail.adjusted && <span className="ed-adjusted" title={topic.detail.explanation}>adjusted</span>}</td>
            <td><Badge tone={topic.status === 'written' ? 'is-plain' : !live ? 'is-plain' : !topic.eligible ? 'is-bad' : topic.status === 'approved' ? 'is-good' : 'is-wait'}>{topic.status === 'written' ? 'Written' : topic.status === 'dismissed' ? 'Dismissed' : topic.status === 'expired' ? 'Expired' : !topic.eligible ? 'Held back' : topic.status === 'approved' ? 'Approved' : 'Ready'}</Badge></td>
            <td className="ab-actions">
              {live && topic.eligible && topic.status !== 'approved' && <button type="button" title="Approve: write this one first" disabled={busy === topic.id} onClick={() => act(topic.id, () => adminRequestWith('PUT', `/editorial/topics/${topic.id}`, { decision: 'approved' }), 'Approved. The AI writer will take it first.')}><Glyph name="check" /></button>}
              {live && <button type="button" title="Dismiss this idea" disabled={busy === topic.id} onClick={() => act(topic.id, () => adminRequestWith('PUT', `/editorial/topics/${topic.id}`, { decision: 'dismissed' }), 'Dismissed.')}><Glyph name="close" /></button>}
              <button type="button" onClick={() => setOpen(expanded ? '' : topic.id)} aria-expanded={expanded} title={expanded ? 'Hide the scoring' : 'How it was scored'}><Glyph name={expanded ? 'less' : 'more'} /></button>
            </td>
          </tr>,
          expanded && <tr key={`${topic.id}-detail`} className="ab-detail-row"><td colSpan={5}>
            {topic.angle && <p className="ed-angle">{topic.angle}</p>}
            {topic.blockers.length > 0 && <><p className="seo-label">Why it is held back</p><ul className="ab-detail">{topic.blockers.map((line, index) => <li key={index}>{line}</li>)}</ul></>}
            <p className="seo-label">How it was scored</p>
            <p className={`ed-explain${topic.detail.adjusted ? ' is-adjusted' : ''}`}>{topic.detail.explanation}</p>
            <ul className="ed-parts"><li className="ed-parts-head" aria-hidden="true"><span>Part</span><span>Weight</span><span>Weight used</span><span>Score</span><span>Why</span></li>
              {(topic.detail.parts || []).map((part) => <li key={part.key} className={part.measured ? '' : 'is-unmeasured'}><strong>{part.name}</strong><span data-label="Weight">{part.weight}</span><span data-label="Weight used">{part.measured ? part.usedWeight : '–'}</span><span data-label="Score">{part.measured ? part.score : 'Not measured'}</span><p>{part.note}</p></li>)}</ul>
            {topic.sources.length > 0 && <><p className="seo-label ed-gap">Sources given</p><ul className="ab-detail">{topic.sources.map((source, index) => <li key={index}><a href={source.url} target="_blank" rel="noreferrer noopener">{source.title || source.url}</a>{source.published_at ? ` (${source.published_at})` : ''}</li>)}</ul></>}
          </td></tr>]; })}</tbody></table></div>
        : <div className="ab-none"><p>{show === 'open' ? 'No ideas are ready to write. The AI writer researches and proposes them at the start of each run.' : 'Nothing in this list.'}</p></div>}
      <Pager page={current} total={rows.length} onChange={setPage} />
    </section>
  </>;
}
const groupOf = (topic: any) => (topic.status === 'written' ? 'written' : ['dismissed', 'expired'].includes(topic.status) ? 'closed' : topic.eligible ? 'open' : 'blocked');
let csrf = '';
const adminRequestWith = (method: string, path: string, body?: unknown) => adminRequest(path, { method, body, csrfToken: csrf });

/* ------------------------------------------------------------------ Search */

function PagedTable({ caption, columns, rows, empty }: { caption: string; columns: [string, string, (row: any) => React.ReactNode][]; rows: any[]; empty: string }) {
  const [page, setPage] = useState(1); const pages = Math.max(1, Math.ceil(rows.length / PER_PAGE)); const current = Math.min(page, pages);
  if (!rows.length) return <p className="an-empty">{empty}</p>;
  return <><div className="an-table-wrap"><table className="an-table ed-table"><caption className="sr-only">{caption}</caption><thead><tr>{columns.map(([key, label]) => <th scope="col" key={key}>{label}</th>)}</tr></thead>
    <tbody>{rows.slice((current - 1) * PER_PAGE, current * PER_PAGE).map((row, index) => <tr key={row.key || row.id || index}>{columns.map(([key, , render], column) => column === 0 ? <th scope="row" key={key}>{render(row)}</th> : <td key={key}>{render(row)}</td>)}</tr>)}</tbody></table></div>
    <Pager page={current} total={rows.length} onChange={setPage} /></>;
}
const SEARCH_COLUMNS = (first: string, name: (row: any) => React.ReactNode): [string, string, (row: any) => React.ReactNode][] => [['name', first, name], ['clicks', 'Clicks', (row) => number(row.clicks)], ['impressions', 'Impressions', (row) => number(row.impressions)], ['ctr', 'Click-through', (row) => `${row.ctr.toLocaleString()}%`], ['position', 'Position', (row) => (row.position ? row.position.toLocaleString() : '–')]];

function SearchView({ data, go }: { data: any; go: (tab: string) => void }) {
  const { search, days } = data;
  if (!search.available) return <><SearchFigures search={search} days={days} /><div className="sec-card"><Unavailable what="Search figures" reason={search.reason} onConnect={() => go('connect')} /></div></>;
  if (search.empty) return <><SearchFigures search={search} days={days} /><div className="sec-card"><Unavailable what="Search figures" reason={search.reason} /></div></>;
  return <>
    <SearchFigures search={search} days={days} />
    <Card title="Search queries" note="What people typed into Google before seeing or opening your site." wide><PagedTable caption="Search queries" columns={SEARCH_COLUMNS('Query', (row) => row.name)} rows={search.queries} empty="Google reported no queries in this period." /></Card>
    <Card title="Pages found in search" note="Which pages Google showed, and how often they were opened." wide><PagedTable caption="Pages found in search" columns={SEARCH_COLUMNS('Page', (row) => <a href={row.key} target="_blank" rel="noreferrer">{row.name}</a>)} rows={search.pages} empty="Google reported no pages in this period." /></Card>
    <Card title="Seen often, clicked rarely" note="Searches where your page is shown near the top but few people click. A clearer headline and description usually help. Last 28 days." wide>
      <PagedTable caption="High impressions with a low click-through rate" columns={[['query', 'Query', (row) => row.query], ['title', 'Page shown', (row) => <a href={row.page} target="_blank" rel="noreferrer">{row.title}</a>], ['impressions', 'Impressions', (row) => number(row.impressions)], ['ctr', 'Click-through', (row) => `${row.ctr.toLocaleString()}%`], ['position', 'Position', (row) => row.position.toLocaleString()]]} rows={data.lowClickThrough.items.map((item) => ({ ...item, key: `${item.query}|${item.page}` }))} empty="No searches stand out. That is good news, or there is not enough search data yet to tell." />
    </Card>
  </>;
}

/* ------------------------------------------------------------------ Content */

function ContentView({ data, go }: { data: any; go: (tab: string) => void }) {
  const { content, googleAnalytics: ga, days } = data; const unknown = <span className="ed-na" title="Not available: Search Console is not connected or has no data">n/a</span>;
  const advice = data.categoryAdvice;
  return <>
    <Card title="Top-performing articles" note={`Ranked by readers and search clicks over the last ${days} days.`} wide>
      {!content.readers.available && <Unavailable what="Reading figures" reason={content.readers.reason} />}
      <PagedTable caption="Top-performing articles" columns={[['title', 'Article', (row) => <><a href={`/blog/${row.slug}`} target="_blank" rel="noreferrer">{row.title}</a><small>{row.category}</small></>], ['views', 'Views', (row) => number(row.views)], ['likes', 'Likes', (row) => number(row.likes)], ['shares', 'Shares', (row) => number(row.shares)], ['engagement', 'Engagement', (row) => (row.views ? `${row.engagement.toLocaleString()}%` : '–')], ['searchClicks', 'Search clicks', (row) => (row.searchClicks === null ? unknown : number(row.searchClicks))], ['searchPosition', 'Position', (row) => (row.searchClicks === null ? unknown : row.searchPosition ? row.searchPosition.toLocaleString() : '–')]]} rows={content.topArticles.map((item) => ({ ...item, key: item.id }))} empty="No published articles yet." />
    </Card>
    <div className="an-grid">
      <Card title="Top-performing categories" note="Views in this period, by each article's first category."><BarList items={content.categories.map((item) => ({ key: item.name, name: item.name, views: item.views, note: `${item.articles} article${item.articles === 1 ? '' : 's'}${item.searchClicks === null ? '' : ` · ${number(item.searchClicks)} search clicks`}` }))} empty="No published articles yet." /></Card>
      <Card title="Category recommendations" note="Where to write more or less, from what was actually read.">
        {advice.available ? <ul className="ed-list">{advice.items.map((item) => <li key={item.name}><Badge tone={item.advice === 'write more' ? 'is-good' : item.advice === 'keep steady' ? 'is-plain' : 'is-wait'}>{item.advice}</Badge><div><strong>{item.name}</strong><small>{item.reason}</small></div></li>)}</ul> : <Unavailable what="Recommendations" reason={advice.reason} />}
        {advice.available && advice.uncovered?.length > 0 && <p className="seo-muted">Not covered in the last 30 days: {advice.uncovered.join(', ')}.</p>}
      </Card>
      <Card title="Content gaps" note="Subjects readers want that the site has not answered." wide>
        {data.gaps.items.length ? <ul className="ed-list">{data.gaps.items.map((gap, index) => <li key={index}><Badge tone="is-plain">{gap.kind === 'search' ? 'Search' : gap.kind === 'trend' ? 'Trending' : 'Subject'}</Badge><div><strong>{gap.title}</strong><small>{gap.detail}</small></div></li>)}</ul> : <p className="an-empty">No gaps found with the data available.</p>}
        <p className="seo-muted ed-used">Based on: search data ({data.gaps.sources.search}); trends ({data.gaps.sources.trends}); subject coverage ({data.gaps.sources.coverage}).</p>
      </Card>
      <Card title="Google Analytics" note="What Analytics recorded for the same period." wide>
        {!ga.available ? <Unavailable what="Google Analytics figures" reason={ga.reason} onConnect={() => go('connect')} /> : ga.empty ? <Unavailable what="Google Analytics figures" reason={ga.reason} />
          : <div className="ed-ga"><ul className="an-outcomes"><li><span>Page views</span><strong>{number(ga.totals.views)}</strong></li><li><span>Visits to pages<small>one person reading three pages counts three times</small></span><strong>{number(ga.totals.pageVisitors)}</strong></li><li><span>Engaged time per visit</span><strong>{ga.totals.secondsPerVisit >= 60 ? `${Math.floor(ga.totals.secondsPerVisit / 60)}m ${ga.totals.secondsPerVisit % 60}s` : `${ga.totals.secondsPerVisit}s`}</strong></li></ul>
            <div><p className="seo-label">How visitors arrived</p><BarList items={ga.channels} unit="sessions" empty="No sessions recorded." /></div>
            <div><p className="seo-label">Most read pages</p><BarList items={ga.pages.slice(0, 8).map((item) => ({ ...item, note: `${item.secondsPerVisit}s engaged per visit` }))} empty="No pages recorded." /></div></div>}
      </Card>
    </div>
  </>;
}

/* ------------------------------------------------------------------ Improve */

function ImproveView({ data, act, busy }: { data: any; act: (key: string, run: () => Promise<unknown>, done?: string) => void; busy: string }) {
  const [page, setPage] = useState(1); const tasks = data.tasks; const pages = Math.max(1, Math.ceil(tasks.length / PER_PAGE)); const current = Math.min(page, pages);
  const decide = (task: any, decision: string, done: string) => act(task.id, () => adminRequestWith('PUT', `/editorial/tasks/${task.id}`, { decision }), done);
  return <>
    <Card title="Articles that could be better" note="Nothing here changes an article by itself. Approving a suggestion allows the AI writer to make that one change on its next run; you can also make it yourself in Blog and mark it done." wide>
      <div className="ed-actions"><AdminActionButton className="admin-secondary" type="button" loading={busy === 'refresh'} loadingLabel="Looking…" onClick={() => act('refresh', async () => { const result: any = await adminRequestWith('POST', '/editorial/tasks/refresh'); return result; }, 'Checked every published article.')}>Look for improvements now</AdminActionButton></div>
      {data.lowClickThrough.notes.map((note, index) => <p className="seo-muted ed-used" key={index}><Icon name="info" size={14} /> {note}</p>)}
      {tasks.length ? <ul className="ed-tasks">{tasks.slice((current - 1) * PER_PAGE, current * PER_PAGE).map((task) => <li key={task.id}>
        <div className="ed-task-head"><Badge tone={task.status === 'approved' ? 'is-good' : 'is-wait'}>{task.status === 'approved' ? `Approved: ${task.typeName}` : task.typeName}</Badge><a href={`/blog/${task.slug}`} target="_blank" rel="noreferrer">{task.title}</a></div>
        <p>{task.summary}</p>
        {task.detail?.suggestions?.length > 0 && <p className="seo-muted">Could link to: {task.detail.suggestions.map((item) => item.title).join('; ')}.</p>}
        {task.detail?.queries?.length > 0 && <p className="seo-muted">Found for: {task.detail.queries.join(', ')}.</p>}
        <div className="ed-task-buttons">
          {task.status === 'proposed' ? <button type="button" className="admin-secondary" disabled={busy === task.id} onClick={() => decide(task, 'approved', 'Approved. The AI writer may now make this one change.')}>Approve</button>
            : <><button type="button" className="admin-secondary" disabled={busy === task.id} onClick={() => decide(task, 'done', 'Marked as done.')}>Mark as done</button><button type="button" className="admin-secondary" disabled={busy === task.id} onClick={() => decide(task, 'proposed', 'Approval withdrawn.')}>Withdraw approval</button></>}
          <button type="button" className="admin-secondary" disabled={busy === task.id} onClick={() => decide(task, 'dismissed', 'Dismissed. It will not be raised again for 60 days.')}>Dismiss</button>
        </div></li>)}</ul> : <p className="an-empty">No suggestions are waiting.</p>}
      <Pager page={current} total={tasks.length} onChange={setPage} />
    </Card>
    <Card title="Weekly and monthly analysis" note="A saved summary of each week and month, built from the figures available at the time. The site prepares them by itself; you can also run one now." wide>
      <div className="ed-actions"><AdminActionButton className="admin-secondary" type="button" loading={busy === 'weekly'} loadingLabel="Working…" onClick={() => act('weekly', () => adminRequestWith('POST', '/editorial/reports', { kind: 'weekly' }), 'This week’s analysis is ready.')}>Run this week’s analysis</AdminActionButton><AdminActionButton className="admin-secondary" type="button" loading={busy === 'monthly'} loadingLabel="Working…" onClick={() => act('monthly', () => adminRequestWith('POST', '/editorial/reports', { kind: 'monthly' }), 'This month’s analysis is ready.')}>Run this month’s analysis</AdminActionButton></div>
      {data.reports.length ? <ul className="ed-reports">{data.reports.map((report) => <li key={report.id}><details><summary><strong>{report.kind === 'weekly' ? 'Week' : 'Month'} {report.period}</strong><span>{report.data.published} published · prepared {when(report.createdAt)}</span></summary>
        <dl>
          <dt>Search</dt><dd>{report.data.search ? `${number(report.data.search.totals.clicks)} clicks from ${number(report.data.search.totals.impressions)} impressions (${report.data.search.totals.ctr}% clicked, average position ${report.data.search.totals.position}).` : `Not available (${report.data.availability.search}).`}</dd>
          <dt>Readers</dt><dd>{report.data.engagement ? `${number(report.data.engagement.views)} article views, ${number(report.data.engagement.likes)} likes, ${number(report.data.engagement.shares)} shares.` : `Not available (${report.data.availability.readers}).`}</dd>
          {report.data.topArticles?.some((item) => item.views || item.searchClicks) && <><dt>Best articles</dt><dd>{report.data.topArticles.filter((item) => item.views || item.searchClicks).map((item) => `${item.title} (${number(item.views)} views)`).join('; ')}.</dd></>}
          {report.data.lowClickThrough?.length > 0 && <><dt>Low click-through</dt><dd>{report.data.lowClickThrough.map((item) => `“${item.query}” (${item.ctr}% of ${number(item.impressions)})`).join('; ')}.</dd></>}
          {report.data.categories?.available && <><dt>Categories</dt><dd>{report.data.categories.items.map((item) => `${item.name}: ${item.advice}`).join('; ')}.</dd></>}
          {report.data.categories && !report.data.categories.available && <><dt>Categories</dt><dd>Not available ({report.data.categories.reason})</dd></>}
          <dt>Suggestions raised</dt><dd>{report.data.suggestionsRaised}</dd>
        </dl></details></li>)}</ul> : <p className="an-empty">No analysis has been saved yet.</p>}
    </Card>
  </>;
}

/* ------------------------------------------------------------------ Connections */

function ConnectView({ data, act, busy }: { data: any; act: (key: string, run: () => Promise<unknown>, done?: string) => void; busy: string }) {
  const { status, settings } = data;
  const [form, setForm] = useState(() => ({ ...settings }));
  const [page, setPage] = useState(1);
  const set = (key: string, value: unknown) => setForm((current) => ({ ...current, [key]: value }));
  const toggleRegion = (code: string) => set('trendRegions', form.trendRegions.includes(code) ? form.trendRegions.filter((item) => item !== code) : [...form.trendRegions, code].slice(0, 6));
  const save = (event: React.FormEvent) => { event.preventDefault(); act('settings', () => adminRequestWith('PUT', '/editorial/settings', form), 'Settings saved.'); };
  const history = data.history; const pages = Math.max(1, Math.ceil(history.length / PER_PAGE)); const current = Math.min(page, pages);
  return <>
    <Card title="Connection status" note="Read-only: the site can look at these figures and nothing else. It cannot change anything in your Google account." wide>
      <ul className="ed-status">{[status.searchConsole, status.analytics, status.trends].map((source) => { const [label, tone] = STATE[source.state] || [source.state, 'is-plain']; return <li key={source.source}>
        <div className="ed-status-head"><strong>{source.name}</strong><Badge tone={tone}>{label}</Badge></div>
        {source.message && <p className={source.state === 'stale' || source.state === 'failing' ? 'ed-problem' : ''}>{source.message}</p>}
        <small>{source.hasRows ? `Data held from ${source.firstDay} to ${source.lastDay}.` : 'No data held.'} Last successful fetch: {when(source.lastSuccessAt)}.{source.state === 'stale' ? ' The figures shown are from that fetch.' : ''}</small>
      </li>; })}</ul>
      <div className="ed-actions"><AdminActionButton className="admin-primary" type="button" loading={busy === 'sync'} loadingLabel="Fetching…" onClick={() => act('sync', () => adminRequestWith('POST', '/editorial/sync', {}), 'Fetched. See the history below for each source.')}>Fetch now</AdminActionButton><span className="seo-muted">{settings.autoSync ? 'Also fetched automatically: Google once a day, trends every six hours.' : 'Automatic fetching is off.'}</span></div>
    </Card>
    <Card title="Connect Google" note="Done once, on the server. The key never appears here and is never given to the AI writer." wide>
      <ol className="ed-steps">
        <li className={status.key.configured ? 'is-done' : ''}><strong>A Google service account key on the server.</strong> {status.key.configured ? <>Present. The account is <code>{status.key.email}</code>.</> : status.key.problem ? <span className="ed-problem">{status.key.problem}</span> : <>Not set. Create a service account in Google Cloud, enable the “Google Search Console API” and the “Google Analytics Data API”, download its JSON key, and set <code>GOOGLE_SERVICE_ACCOUNT_FILE</code> (or <code>GOOGLE_SERVICE_ACCOUNT_JSON</code>) in the server’s environment. The README has each step.</>}</li>
        <li className={status.searchConsole.configured ? 'is-done' : ''}><strong>Search Console.</strong> Add that account’s email as a user with <em>Restricted</em> permission on your property (Search Console → Settings → Users and permissions), then enter the property below.</li>
        <li className={status.analytics.configured ? 'is-done' : ''}><strong>Analytics.</strong> Add the same email as a <em>Viewer</em> (Admin → Property access management), then enter the numeric property ID below. Analytics only has figures if its tag is installed on the site.</li>
      </ol>
    </Card>
    <form className="seo-stack" onSubmit={save}>
      <section className="sec-card">
        <div className="seo-card-head"><h3>Sources</h3><p>Which properties to read and which countries to follow.</p></div>
        <div className="booking-settings-grid">
          <label className="admin-field"><span>Search Console property <em>exactly as Search Console shows it</em></span><input value={form.searchConsoleSite} onChange={(event) => set('searchConsoleSite', event.target.value)} placeholder="sc-domain:example.com" maxLength={200} /></label>
          <label className="admin-field"><span>Analytics property ID <em>a number, not the G- code</em></span><input value={form.analyticsProperty} onChange={(event) => set('analyticsProperty', event.target.value)} placeholder="412345678" inputMode="numeric" maxLength={40} /></label>
        </div>
        <fieldset className="ed-countries"><legend>Countries to follow for trends <em>up to 6</em></legend>{COUNTRIES.map(([code, name]) => <label key={code}><input type="checkbox" checked={form.trendRegions.includes(code)} onChange={() => toggleRegion(code)} disabled={!form.trendRegions.includes(code) && form.trendRegions.length >= 6} />{name}</label>)}</fieldset>
        <div className="note-toggles booking-toggles">
          <label className="note-toggle"><span><strong>Follow trends</strong><small>Reads Google’s public list of trending searches for the countries above. No account is needed.</small></span><span className={`sec-switch${form.trendsEnabled ? ' is-on' : ''}`}><input type="checkbox" role="switch" checked={form.trendsEnabled} onChange={(event) => set('trendsEnabled', event.target.checked)} aria-label="Follow trends" /><span aria-hidden="true" /></span></label>
          <label className="note-toggle"><span><strong>Fetch automatically</strong><small>Google once a day and trends every six hours, from inside the site itself.</small></span><span className={`sec-switch${form.autoSync ? ' is-on' : ''}`}><input type="checkbox" role="switch" checked={form.autoSync} onChange={(event) => set('autoSync', event.target.checked)} aria-label="Fetch automatically" /><span aria-hidden="true" /></span></label>
        </div>
      </section>
      <section className="sec-card">
        <div className="seo-card-head"><h3>Topic rules</h3><p>What an idea must reach before the AI writer may write it.</p></div>
        <div className="booking-settings-grid">
          <label className="admin-field"><span>Score needed <em>out of 100</em></span><select value={form.threshold} onChange={(event) => set('threshold', Number(event.target.value))}>{[60, 65, 70, 75, 80, 85, 90].map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
          <label className="admin-field"><span>Most programming articles <em>share of the last 30 days</em></span><select value={form.maxShareProgramming} onChange={(event) => set('maxShareProgramming', Number(event.target.value))}>{[10, 15, 20, 25, 30, 40, 50, 100].map((value) => <option key={value} value={value}>{value === 100 ? 'No limit' : `${value}%`}</option>)}</select></label>
          <label className="admin-field"><span>Most AI articles <em>share of the last 30 days</em></span><select value={form.maxShareAi} onChange={(event) => set('maxShareAi', Number(event.target.value))}>{[10, 15, 20, 25, 30, 40, 50, 100].map((value) => <option key={value} value={value}>{value === 100 ? 'No limit' : `${value}%`}</option>)}</select></label>
        </div>
        <div className="note-toggles booking-toggles">
          <label className="note-toggle"><span><strong>Only write scored topics</strong><small>On: the AI writer must have each topic scored and passed before writing. Off: it may write from the topic list alone, as before.</small></span><span className={`sec-switch${form.requireTopic ? ' is-on' : ''}`}><input type="checkbox" role="switch" checked={form.requireTopic} onChange={(event) => set('requireTopic', event.target.checked)} aria-label="Only write scored topics" /><span aria-hidden="true" /></span></label>
        </div>
      </section>
      <div className="seo-save"><AdminActionButton className="admin-primary" type="submit" loading={busy === 'settings'} loadingLabel="Saving…">Save settings</AdminActionButton></div>
    </form>
    <Card title="Fetch history" note="Every attempt to read each source, newest first." wide>
      <PagedHistory rows={history.slice((current - 1) * PER_PAGE, current * PER_PAGE)} />
      <Pager page={current} total={history.length} onChange={setPage} />
    </Card>
  </>;
}
function PagedHistory({ rows }: { rows: any[] }) {
  if (!rows.length) return <p className="an-empty">Nothing has been fetched yet.</p>;
  return <div className="an-table-wrap"><table className="an-table ed-table ed-history"><thead><tr><th scope="col">When</th><th scope="col">Source</th><th scope="col">Result</th><th scope="col">Rows read</th><th scope="col">Started by</th><th scope="col">Detail</th></tr></thead>
    <tbody>{rows.map((row) => <tr key={row.id}><th scope="row">{when(row.startedAt)}</th><td>{row.name}</td><td><Badge tone={row.status === 'ok' ? 'is-good' : row.status === 'failed' ? 'is-bad' : 'is-plain'}>{row.status === 'ok' ? 'Fetched' : row.status === 'failed' ? 'Failed' : 'Skipped'}</Badge></td><td>{row.status === 'ok' ? number(row.rows) : '–'}</td><td>{row.trigger === 'manual' ? 'You' : 'Schedule'}</td><td className="ed-why">{row.detail}</td></tr>)}</tbody></table></div>;
}

/* ------------------------------------------------------------------ the section */

export function EditorialCenter({ csrfToken }: { csrfToken: string }) {
  csrf = csrfToken;
  const [tab, setTab] = useState(() => { try { const saved = window.localStorage.getItem('codec-admin-editorial-tab') || ''; return TABS.some(([key]) => key === saved) ? saved : 'overview'; } catch { return 'overview'; } });
  const [days, setDays] = useState(30);
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const load = useCallback(async (range: number) => {
    setLoading(true);
    try { setData(await adminRequest(`/editorial?days=${range}`)); setError(''); }
    catch (reason: any) { setError(reason.message); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(days); }, [days, load]);
  const go = (next: string) => { setTab(next); setNotice(''); try { window.localStorage.setItem('codec-admin-editorial-tab', next); } catch { /* Not remembered; still switches. */ } };
  const act = async (key: string, run: () => Promise<unknown>, done = '') => {
    setBusy(key); setNotice(''); setError('');
    try { await run(); await load(days); setNotice(done); }
    catch (reason: any) { setError(reason.message); }
    finally { setBusy(''); }
  };
  const showRange = ['overview', 'search', 'content'].includes(tab);

  return <section className="admin-section seo-section leads-section bookings-section autoblog-section analytics-section editorial-section">
    <div className="admin-section-heading"><div><p className="admin-kicker">INSIGHTS</p><h1>Editorial</h1><p>What to write next and why: what people search for, what they read, what is trending, and how every idea scored.</p></div><AdminActionButton className="admin-secondary" type="button" onClick={() => void load(days)} loading={loading && Boolean(data)} loadingLabel="Refreshing…">Refresh</AdminActionButton></div>
    {error && <p className="admin-notice error" role="alert">{error}</p>}
    {notice && <p className="admin-notice success" role="status">{notice}</p>}
    <div className="an-controls">
      <div className="sec-tabs seo-tabs" role="tablist" aria-label="Editorial">{TABS.map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? 'active' : ''} onClick={() => go(key)}>{label}{key === 'improve' && data?.tasks.length ? <em className="ed-count">{data.tasks.length}</em> : null}</button>)}</div>
      {showRange && <div className="ab-filters an-range" role="group" aria-label="Period">{RANGES.map(([value, label]) => <button key={value} type="button" className={days === value ? 'active' : ''} aria-pressed={days === value} onClick={() => setDays(value)}>{label}</button>)}</div>}
    </div>
    {!data ? <div className="sec-card"><AdminLoadingState label="Loading editorial data" variant="rows" count={5} /></div>
      : <div className={`seo-stack an-body${loading ? ' is-loading' : ''}`} aria-busy={loading}>
        {tab === 'overview' && <Overview data={data} go={go} />}
        {tab === 'topics' && <TopicsView data={data} act={act} busy={busy} />}
        {tab === 'search' && <SearchView data={data} go={go} />}
        {tab === 'content' && <ContentView data={data} go={go} />}
        {tab === 'improve' && <ImproveView data={data} act={act} busy={busy} />}
        {tab === 'connect' && <ConnectView key={JSON.stringify(data.settings)} data={data} act={act} busy={busy} />}
      </div>}
  </section>;
}
