// The admin's Analytics section: how much traffic the site gets and where it comes from (Site),
// and how each article is doing (Articles). The numbers are daily totals; no individual visitor
// is recorded.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { adminRequest, prettyDate } from './api.ts';
import { AdminActionButton, AdminLoadingState } from './AdminUI.tsx';

const RANGES: [number, string][] = [[7, '7 days'], [30, '30 days'], [90, '90 days'], [365, '12 months']];
const number = (value: number) => Math.round(value || 0).toLocaleString();
const compact = (value: number) => { const n = Math.round(value || 0); return n < 10_000 ? n.toLocaleString() : n < 1_000_000 ? `${(n / 1000).toFixed(n < 100_000 ? 1 : 0).replace(/\.0$/, '')}K` : `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`; };
const dayLabel = (day: string, long = false) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, long ? { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short' });

export function Icon({ name, size = 17 }: { name: string; size?: number }) {
  const paths = {
    up: <path d="M6 15l6-6 6 6" />, down: <path d="M6 9l6 6 6-6" />, flat: <path d="M6 12h12" />,
    eye: <><path d="M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12Z" /><circle cx="12" cy="12" r="2.800" /></>,
    users: <><circle cx="9" cy="8.500" r="3.200" /><path d="M3 19.500c.600-3.200 3-5 6-5s5.400 1.800 6 5M16 5.700a3.200 3.200 0 0 1 0 5.600M17.500 14.800c1.900.600 3.100 2.200 3.500 4.700" /></>,
    heart: <path d="M12 20.300S3.500 15.300 3.500 9.200A4.700 4.700 0 0 1 12 6.500a4.700 4.700 0 0 1 8.500 2.700c0 6.100-8.500 11.100-8.500 11.100Z" />,
    share: <><circle cx="6.500" cy="12" r="2.500" /><circle cx="17.500" cy="6" r="2.500" /><circle cx="17.500" cy="18" r="2.500" /><path d="m8.700 10.800 6.600-3.600M8.700 13.200l6.600 3.600" /></>,
    chart: <><path d="M4 19.500h16" /><path d="M7 16v-4M12 16V7.500M17 16v-6.500" /></>,
    info: <><circle cx="12" cy="12" r="8.500" /><path d="M12 11v5M12 8v.300" /></>,
    table: <><rect x="3.500" y="5" width="17" height="14" rx="2" /><path d="M3.500 10h17M9.500 10v9" /></>,
    sort: <path d="M8 9l4-4 4 4M8 15l4 4 4-4" />,
    link: <path d="M10 14a4 4 0 0 0 5.700 0l3-3a4 4 0 0 0-5.700-5.700l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700l1-1" />,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{paths[name]}</svg>;
}

/** "+12.4% vs the 30 days before". A change is shown with an arrow and words, never by colour alone. */
export function Change({ value, days }: { value: number | null; days: number }) {
  if (value === null) return <span className="an-change is-new" title="There was nothing to compare with in the period before">New</span>;
  const tone = value > 0.05 ? 'up' : value < -0.05 ? 'down' : 'flat';
  return <span className={`an-change is-${tone}`} title={`Compared with the ${days} days before`}><Icon name={tone} size={13} />{tone === 'flat' ? 'No change' : `${Math.abs(value).toLocaleString(undefined, { maximumFractionDigits: 1 })}%`}<span className="sr-only">{tone === 'up' ? ' more' : tone === 'down' ? ' fewer' : ''} than the {days} days before</span></span>;
}

export function Tile({ icon, label, value, change, days, hint }: { icon: string; label: string; value: string; change?: number | null; days?: number; hint?: string }) {
  return <div className="an-tile"><span className="an-tile-icon"><Icon name={icon} size={18} /></span><p className="an-tile-label">{label}</p><strong>{value}</strong><div className="an-tile-foot">{change !== undefined && days ? <Change value={change} days={days} /> : null}{hint && <small>{hint}</small>}</div></div>;
}

/* ------------------------------------------------------------------ line chart */

type Series = { key: string; name: string };
/** Clean axis steps: 0, 5, 10 … or 0, 200, 400 … */
function axisTicks(max: number) {
  if (max <= 4) return Array.from({ length: Math.max(1, max) + 1 }, (_, index) => index);
  const rough = max / 4; const power = 10 ** Math.floor(Math.log10(rough)); const unit = [1, 2, 2.5, 5, 10].find((step) => step * power >= rough)! * power;
  const top = Math.ceil(max / unit) * unit;
  return Array.from({ length: Math.round(top / unit) + 1 }, (_, index) => index * unit);
}

export function TrendChart({ data, series, label, emptyText = 'No visits recorded in this period yet.' }: { data: any[]; series: Series[]; label: string; emptyText?: string }) {
  const box = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(720);
  const [hover, setHover] = useState<number | null>(null);
  const [asTable, setAsTable] = useState(false);
  useLayoutEffect(() => {
    const element = box.current; if (!element) return undefined;
    const measure = () => setWidth(Math.max(280, Math.round(element.getBoundingClientRect().width)));
    measure();
    const observer = new ResizeObserver(measure); observer.observe(element);
    return () => observer.disconnect();
  }, [asTable]);
  const height = width < 520 ? 220 : 280;
  const pad = { top: 16, right: 18, bottom: 30, left: 44 };
  const max = Math.max(1, ...data.flatMap((row) => series.map((item) => row[item.key] || 0)));
  const ticks = axisTicks(max); const top = ticks[ticks.length - 1];
  const innerWidth = width - pad.left - pad.right; const innerHeight = height - pad.top - pad.bottom;
  const x = (index: number) => pad.left + (data.length > 1 ? (index / (data.length - 1)) * innerWidth : innerWidth / 2);
  const y = (value: number) => pad.top + innerHeight - (value / top) * innerHeight;
  const line = (key: string) => data.map((row, index) => `${index ? 'L' : 'M'}${x(index).toFixed(1)} ${y(row[key] || 0).toFixed(1)}`).join(' ');
  // About six date labels, always including the first and the last day.
  const every = Math.max(1, Math.ceil(data.length / (width < 520 ? 4 : 7)));
  const labelled = data.map((_, index) => index).filter((index) => index === data.length - 1 || (index % every === 0 && data.length - 1 - index >= every / 2));
  const move = (event: React.PointerEvent) => { const rect = box.current!.getBoundingClientRect(); const ratio = (event.clientX - rect.left - pad.left) / innerWidth; setHover(Math.min(data.length - 1, Math.max(0, Math.round(ratio * (data.length - 1))))); };
  const shown = hover === null ? null : data[hover];
  const empty = data.every((row) => series.every((item) => !row[item.key]));

  return <div className="an-chart">
    <div className="an-chart-head">
      {series.length > 1 ? <ul className="an-legend" aria-label="What the lines show">{series.map((item, index) => <li key={item.key}><i className={`an-swatch is-${index + 1}`} aria-hidden="true" />{item.name}</li>)}</ul> : <span />}
      <button type="button" className="an-table-toggle" onClick={() => setAsTable(!asTable)} aria-pressed={asTable}><Icon name={asTable ? 'chart' : 'table'} size={14} />{asTable ? 'Show as chart' : 'Show as table'}</button>
    </div>
    {asTable ? <div className="an-table-wrap"><table className="an-table"><caption className="sr-only">{label}</caption><thead><tr><th scope="col">Day</th>{series.map((item) => <th scope="col" key={item.key}>{item.name}</th>)}</tr></thead><tbody>{[...data].reverse().map((row) => <tr key={row.day}><th scope="row">{dayLabel(row.day, true)}</th>{series.map((item) => <td key={item.key}>{number(row[item.key])}</td>)}</tr>)}</tbody></table></div>
      : <div className="an-plot" ref={box} onPointerMove={move} onPointerLeave={() => setHover(null)}>
        <svg width={width} height={height} role="img" aria-label={`${label}. ${series.map((item) => `${item.name}: ${number(data.reduce((total, row) => total + (row[item.key] || 0), 0))} in total`).join('. ')}. Use “Show as table” for the figures.`}>
          {ticks.map((tick) => <g key={tick}><line className="an-grid" x1={pad.left} x2={width - pad.right} y1={y(tick)} y2={y(tick)} /><text className="an-axis" x={pad.left - 8} y={y(tick) + 4} textAnchor="end">{compact(tick)}</text></g>)}
          {labelled.map((index) => <text className="an-axis" key={index} x={x(index)} y={height - 8} textAnchor={index === 0 ? 'start' : index === data.length - 1 ? 'end' : 'middle'}>{dayLabel(data[index].day)}</text>)}
          {!empty && <path className="an-area" d={`${line(series[0].key)} L${x(data.length - 1).toFixed(1)} ${y(0)} L${x(0).toFixed(1)} ${y(0)} Z`} />}
          {!empty && series.map((item, index) => <path key={item.key} className={`an-line is-${index + 1}`} d={line(item.key)} />)}
          {!empty && hover === null && series.map((item, index) => <circle key={item.key} className={`an-dot is-${index + 1}`} cx={x(data.length - 1)} cy={y(data[data.length - 1][item.key] || 0)} r="4" />)}
          {shown && <><line className="an-cross" x1={x(hover!)} x2={x(hover!)} y1={pad.top} y2={pad.top + innerHeight} />{series.map((item, index) => <circle key={item.key} className={`an-dot is-${index + 1}`} cx={x(hover!)} cy={y(shown[item.key] || 0)} r="4.500" />)}</>}
        </svg>
        {empty && <p className="an-plot-empty">{emptyText}</p>}
        {shown && <div className="an-tip" style={{ left: Math.min(Math.max(x(hover!), 92), width - 92), top: pad.top }} role="status"><strong>{dayLabel(shown.day, true)}</strong>{series.map((item, index) => <span key={item.key}><i className={`an-swatch is-${index + 1}`} aria-hidden="true" />{item.name}<b>{number(shown[item.key])}</b></span>)}</div>}
      </div>}
  </div>;
}

/* ------------------------------------------------------------------ bar list */

export function BarList({ items, unit = 'views', empty, link }: { items: { key: string; name: string; views: number; note?: string }[]; unit?: string; empty: string; link?: (item: any) => string | null }) {
  if (!items.length) return <p className="an-empty">{empty}</p>;
  const max = Math.max(...items.map((item) => item.views), 1); const total = items.reduce((sum, item) => sum + item.views, 0) || 1;
  return <ol className="an-bars">{items.map((item) => { const href = link?.(item); return <li key={item.key} title={`${item.name}: ${number(item.views)} ${unit} (${Math.round((item.views / total) * 100)}% of those listed)`}>
    <div className="an-bar-row"><span className="an-bar-name">{href ? <a href={href} target="_blank" rel="noreferrer">{item.name}</a> : item.name}{item.note && <small>{item.note}</small>}</span><b>{number(item.views)}</b></div>
    <div className="an-bar-track" aria-hidden="true"><i style={{ width: `${Math.max(2, (item.views / max) * 100)}%` }} /></div>
  </li>; })}</ol>;
}

export const Card = ({ title, note, children, wide = false }: { title: string; note?: string; children: React.ReactNode; wide?: boolean }) => <section className={`sec-card an-card${wide ? ' is-wide' : ''}`}><div className="seo-card-head"><h3>{title}</h3>{note && <p>{note}</p>}</div>{children}</section>;

/* ------------------------------------------------------------------ Site */

function SiteView({ data }: { data: any }) {
  const { totals, days } = data;
  if (!data.hasData) return <div className="sec-card an-start"><span className="an-tile-icon"><Icon name="chart" size={22} /></span><h3>Collecting starts now</h3><p>Visits are counted from the moment this screen was added, so there is no history yet. Open your site in another browser (not this one: your own visits while signed in are left out) and the first numbers will appear here within a minute.</p></div>;
  return <>
    <div className="an-tiles">
      <Tile icon="eye" label="Page views" value={number(totals.views)} change={totals.viewsChange} days={days} />
      <Tile icon="users" label="Visitors" value={number(totals.visitors)} change={totals.visitorsChange} days={days} />
      <Tile icon="chart" label="Pages per visitor" value={totals.viewsPerVisitor.toLocaleString()} hint="How far people look around" />
      <Tile icon="link" label="Got in touch" value={`${totals.conversion.toLocaleString()}%`} hint="Visitors who enquired or booked a call" />
    </div>
    <Card title="Traffic" note={`Page views and visitors each day, ${dayLabel(data.from)} to ${dayLabel(data.to)}.${data.bestDay ? ` Busiest day: ${dayLabel(data.bestDay.day, true)} with ${number(data.bestDay.views)} views.` : ''}`} wide>
      <TrendChart data={data.series} series={[{ key: 'views', name: 'Page views' }, { key: 'visitors', name: 'Visitors' }]} label={`Page views and visitors over the last ${days} days`} />
      <p className="an-foot">Today so far: <strong>{number(data.today.views)}</strong> views from <strong>{number(data.today.visitors)}</strong> visitors.</p>
    </Card>
    <div className="an-grid">
      <Card title="Most visited pages" note="What people open most."><BarList items={data.pages.map((item) => ({ key: item.path, name: item.name, views: item.views, note: item.name === item.path ? '' : item.path }))} empty="No pages visited yet in this period." link={(item) => (item.key.startsWith('/') ? item.key : null)} /></Card>
      <Card title="Where visitors come from" note="How each visit arrived."><BarList items={data.sources} unit="visits" empty="No visits yet in this period." />{data.referrers.length > 0 && <><p className="seo-label an-sub">Sites that sent people</p><BarList items={data.referrers} unit="visits" empty="" /></>}</Card>
      <Card title="Devices" note="What people browse on."><BarList items={data.devices} empty="No visits yet in this period." /><p className="seo-label an-sub">Browsers</p><BarList items={data.browsers} empty="No visits yet in this period." /></Card>
      <Card title="What visits turned into" note="Counted from your enquiries, bookings, chats and comments.">
        <ul className="an-outcomes">{data.outcomes.map((item) => <li key={item.key}><span>{item.name}</span><strong>{number(item.count)}</strong><Change value={item.change} days={days} /></li>)}</ul>
      </Card>
      <Card title="Search engines and AI readers" note="Robots that read your site. They are not counted as visitors." wide>
        {data.crawlers.length ? <BarList items={data.crawlers.map((item) => ({ key: item.name, name: item.name, views: item.hits, note: item.lastSeenAt ? `last seen ${prettyDate(item.lastSeenAt, { dateStyle: 'medium' })}` : '' }))} unit="pages read" empty="" /> : <p className="an-empty">No robots have read the site in this period.</p>}
      </Card>
    </div>
    <p className="seo-muted an-note"><Icon name="info" size={15} />Only daily totals are kept: no names, emails or addresses. Your own visits while signed in to the admin, and visits by robots, are left out. Counting began on {dayLabel(data.collectingSince, true)}.</p>
  </>;
}

/* ------------------------------------------------------------------ Articles */

const COLUMNS: [string, string, string][] = [['periodViews', 'Views', 'in this period'], ['views', 'All views', 'since publishing'], ['likes', 'Likes', ''], ['shares', 'Shares', ''], ['comments', 'Comments', ''], ['engagement', 'Engagement', 'likes and shares per 100 views']];

function ArticlesView({ data }: { data: any }) {
  const { totals, days } = data;
  const [sort, setSort] = useState('periodViews');
  const [show, setShow] = useState('published');
  const rows = useMemo(() => data.articles.filter((item) => show === 'all' || item.status === show).sort((a, b) => (b[sort] - a[sort]) || (b.views - a.views)), [data.articles, sort, show]);
  const top = [...data.articles].filter((item) => item.status === 'published').sort((a, b) => b.periodViews - a.periodViews)[0];
  return <>
    <div className="an-tiles">
      <Tile icon="eye" label="Article views" value={number(totals.views)} change={totals.viewsChange} days={days} hint={`${compact(totals.allTimeViews)} all time`} />
      <Tile icon="heart" label="Likes" value={number(totals.likes)} change={totals.likesChange} days={days} hint={`${compact(totals.allTimeLikes)} all time`} />
      <Tile icon="share" label="Shares" value={number(totals.shares)} change={totals.sharesChange} days={days} hint={`${compact(totals.allTimeShares)} all time`} />
      <Tile icon="chart" label="Published articles" value={number(totals.published)} hint={top && top.periodViews ? `Most read: ${top.title}` : 'No reads in this period yet'} />
    </div>
    <Card title="Readers" note={`Article views each day, ${dayLabel(data.from)} to ${dayLabel(data.to)}. A view is one reader opening one article in a day.`} wide>
      <TrendChart data={data.series} series={[{ key: 'views', name: 'Article views' }]} label={`Article views over the last ${days} days`} />
    </Card>
    <Card title="Every article" note="Click a column heading to sort by it." wide>
      <div className="an-table-tools"><div className="ab-filters" role="group" aria-label="Show">{[['published', 'Published'], ['draft', 'Drafts'], ['all', 'All']].map(([key, label]) => <button key={key} type="button" className={show === key ? 'active' : ''} aria-pressed={show === key} onClick={() => setShow(key)}>{label}</button>)}</div><span className="seo-muted">{rows.length} article{rows.length === 1 ? '' : 's'}</span></div>
      {rows.length ? <div className="an-table-wrap"><table className="an-table an-articles">
        <thead><tr><th scope="col">Article</th>{COLUMNS.map(([key, label, hint]) => <th scope="col" key={key} aria-sort={sort === key ? 'descending' : 'none'}><button type="button" className={sort === key ? 'active' : ''} onClick={() => setSort(key)} title={hint ? `${label}: ${hint}. Sort by this` : `Sort by ${label.toLowerCase()}`}>{label}<Icon name={sort === key ? 'down' : 'sort'} size={12} /></button></th>)}</tr></thead>
        <tbody>{rows.map((item) => <tr key={item.id}>
          <th scope="row"><div className="an-article">{item.coverImage ? <img src={item.coverImage} alt="" loading="lazy" /> : <span className="an-article-blank" aria-hidden="true" />}<div><a href={`/blog/${item.slug}`} target="_blank" rel="noreferrer">{item.title}</a><small>{[item.category, item.publishedAt ? prettyDate(item.publishedAt, { dateStyle: 'medium' }) : 'Not published', item.writer === 'auto' ? 'Auto-blog' : ''].filter(Boolean).join(' · ')}</small></div></div></th>
          <td>{number(item.periodViews)}</td><td>{number(item.views)}</td><td>{number(item.likes)}</td><td>{number(item.shares)}</td><td>{number(item.comments)}</td><td>{item.views ? `${item.engagement.toLocaleString()}%` : '–'}</td>
        </tr>)}</tbody>
      </table></div> : <p className="an-empty">No articles in this list.</p>}
    </Card>
    <div className="an-grid">
      <Card title="By topic" note="All-time views of published articles, by their first category."><BarList items={data.categories.map((item) => ({ key: item.name, name: item.name, views: item.views, note: `${item.articles} article${item.articles === 1 ? '' : 's'}` }))} empty="No published articles yet." /></Card>
      <Card title="Who wrote it" note="How your own articles compare with the auto-blog's.">
        <ul className="an-outcomes">{data.writers.map((item) => <li key={item.key}><span>{item.name}<small>{item.articles} article{item.articles === 1 ? '' : 's'}</small></span><strong>{number(item.views)}</strong><em>{item.articles ? `${number(item.averageViews)} views each` : 'none yet'}</em></li>)}</ul>
      </Card>
    </div>
  </>;
}

/* ------------------------------------------------------------------ the section */

export function AnalyticsCenter() {
  const [tab, setTab] = useState(() => { try { return window.localStorage.getItem('codec-admin-analytics-tab') === 'articles' ? 'articles' : 'site'; } catch { return 'site'; } });
  const [days, setDays] = useState(30);
  const [data, setData] = useState<{ site?: any; articles?: any }>({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const load = useCallback(async (which: string, range: number) => {
    setLoading(true);
    try { const result = await adminRequest(`/analytics/${which}?days=${range}`); setData((current) => ({ ...current, [which]: result })); setError(''); }
    catch (reason: any) { setError(reason.message); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(tab, days); }, [tab, days, load]);
  const choose = (next: string) => { setTab(next); try { window.localStorage.setItem('codec-admin-analytics-tab', next); } catch { /* Not remembered; still switches. */ } };
  const current = data[tab]; const stale = current && current.days !== days;

  return <section className="admin-section seo-section leads-section bookings-section autoblog-section analytics-section">
    <div className="admin-section-heading"><div><p className="admin-kicker">INSIGHTS</p><h1>Analytics</h1><p>How much traffic your site gets, where it comes from, and how each article is doing.</p></div><AdminActionButton className="admin-secondary" type="button" onClick={() => void load(tab, days)} loading={loading && Boolean(current)} loadingLabel="Refreshing…">Refresh</AdminActionButton></div>
    {error && <p className="admin-notice error" role="alert">{error}</p>}
    <div className="an-controls">
      <div className="sec-tabs seo-tabs" role="tablist" aria-label="Analytics">{[['site', 'Site'], ['articles', 'Articles']].map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? 'active' : ''} onClick={() => choose(key)}>{label}</button>)}</div>
      <div className="ab-filters an-range" role="group" aria-label="Period">{RANGES.map(([value, label]) => <button key={value} type="button" className={days === value ? 'active' : ''} aria-pressed={days === value} onClick={() => setDays(value)}>{label}</button>)}</div>
    </div>
    {!current ? <div className="sec-card"><AdminLoadingState label="Loading analytics" variant="rows" count={5} /></div>
      : <div className={`seo-stack an-body${stale || loading ? ' is-loading' : ''}`} aria-busy={loading}>{tab === 'site' ? <SiteView data={current} /> : <ArticlesView data={current} />}</div>}
  </section>;
}
