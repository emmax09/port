// The admin's SEO section: a site-wide audit, search settings for every page and
// article, redirects, broken links, and monitoring (score history, crawler visits
// and a check of the live site).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { adminRequest, prettyDate } from './api.ts';
import { AdminActionButton, AdminLoadingState } from './AdminUI.tsx';

type Navigate = (section: string) => void;
type OpenSettings = (tab: string) => void;

const TABS: [string, string][] = [['overview', 'Overview'], ['content', 'Pages & articles'], ['settings', 'Site pages'], ['redirects', 'Redirects'], ['broken', 'Broken links'], ['monitor', 'Monitoring']];
const KIND_LABEL = { page: 'Page', project: 'Project', post: 'Article' };
const tone = (score: number) => (score >= 85 ? 'good' : score >= 60 ? 'warning' : 'error');
const day = (value: string) => { try { return new Date(`${value}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); } catch { return value; } };

function Icon({ name, size = 18 }: { name: string; size?: number }) {
  const paths = {
    check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
    alert: <><path d="M12 4 2.8 19.5h18.4L12 4Z" /><path d="M12 10v4.5M12 17.2v.3" /></>,
    cross: <path d="M6 6l12 12M18 6 6 18" />,
    info: <><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5M12 7.8v.3" /></>,
    arrow: <path d="M5 12h14m-5-5 5 5-5 5" />,
    chevron: <path d="m8 10 4 4 4-4" />,
    external: <path d="M14 5h5v5M19 5l-8 8M10 6H6a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1v-4" />,
    trash: <path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12M10 11v5M14 11v5" />,
    refresh: <path d="M19 12a7 7 0 1 1-2.1-5M19 5v4h-4" />,
    search: <><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4 4" /></>,
    pulse: <path d="M3 12h4l2.2-6 4.2 12 2.2-6H21" />,
  };
  return <svg className="seo-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

function ScoreRing({ score, size = 132, label = 'SEO score' }: { score: number; size?: number; label?: string }) {
  const radius = 52; const circumference = 2 * Math.PI * radius;
  return <div className={`seo-ring is-${tone(score)}`} style={{ width: size, height: size }} role="img" aria-label={`${label}: ${score} out of 100`}>
    <svg viewBox="0 0 120 120"><circle className="seo-ring-track" cx="60" cy="60" r={radius} /><circle className="seo-ring-value" cx="60" cy="60" r={radius} strokeDasharray={circumference} strokeDashoffset={circumference * (1 - Math.max(0, Math.min(100, score)) / 100)} /></svg>
    <div><strong>{score}</strong><span>/ 100</span></div>
  </div>;
}

function ScoreChip({ score }: { score: number }) {
  return <span className={`seo-chip is-${tone(score)}`}>{score}</span>;
}

/** How the page appears in a Google result. */
function SearchPreview({ url, title, description, site = 'codecSTUDIO' }: { url: string; title: string; description: string; site?: string }) {
  let host = url; let trail = '';
  try { const parsed = new URL(url); host = parsed.host; trail = parsed.pathname.split('/').filter(Boolean).join(' › '); } catch { /* shown as typed */ }
  const cut = (value: string, max: number) => (value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value);
  return <div className="seo-preview" aria-label="Search result preview">
    <div className="seo-preview-site"><img className="seo-preview-favicon" src="/favicon-96.png" alt="" width="28" height="28" /><div><strong>{site}</strong><small>{host}{trail ? ` › ${trail}` : ''}</small></div></div>
    <p className="seo-preview-title">{cut(title || 'Page title', 62)}</p>
    <p className="seo-preview-description">{cut(description || 'Add a description to control what appears here.', 160)}</p>
  </div>;
}

function Counter({ value, min, max }: { value: string; min: number; max: number }) {
  const length = value.length;
  const state = !length ? 'empty' : length < min ? 'short' : length > max ? 'long' : 'good';
  return <small className={`seo-counter is-${state}`}>{length} / {max}{state === 'short' ? ' · a little short' : state === 'long' ? ' · too long' : ''}</small>;
}

function Sparkline({ points, height = 120 }: { points: { day: string; score: number }[]; height?: number }) {
  if (points.length < 2) return <p className="seo-muted">The trend appears here once there are a few days of history. A score is recorded each day you open this section.</p>;
  const width = 640; const pad = 10;
  const x = (index: number) => pad + (index / (points.length - 1)) * (width - pad * 2);
  const y = (score: number) => pad + (1 - score / 100) * (height - pad * 2);
  const line = points.map((point, index) => `${index ? 'L' : 'M'}${x(index).toFixed(1)} ${y(point.score).toFixed(1)}`).join(' ');
  const last = points[points.length - 1];
  return <div className="seo-trend">
    <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label={`SEO score from ${day(points[0].day)} to ${day(last.day)}`}>
      {[25, 50, 75].map((mark) => <line key={mark} className="seo-trend-grid" x1={pad} x2={width - pad} y1={y(mark)} y2={y(mark)} />)}
      <path className="seo-trend-area" d={`${line} L${x(points.length - 1).toFixed(1)} ${height - pad} L${pad} ${height - pad} Z`} />
      <path className="seo-trend-line" d={line} />
      <circle className="seo-trend-dot" cx={x(points.length - 1)} cy={y(last.score)} r="4.5" />
    </svg>
    <div className="seo-trend-axis"><span>{day(points[0].day)}</span><span>{day(last.day)}</span></div>
  </div>;
}

/* ------------------------------------------------------------------ overview */

function OverviewTab({ data, go, setTab, onNavigate, onOpenSettings }) {
  const fixFirst = useMemo(() => {
    const items = [];
    for (const check of data.siteChecks) if (!check.ok && !check.optional) items.push({ key: `site-${check.key}`, level: 'error', title: check.label, text: check.message, action: () => go(check.edit) });
    for (const page of data.pages) for (const issue of page.issues) if (issue.level === 'error') items.push({ key: `${page.path}-${issue.message}`, level: 'error', title: page.name, text: `${issue.message} ${issue.fix}`, action: () => setTab('content', page.path) });
    for (const page of data.pages) for (const issue of page.issues) if (issue.level === 'warning') items.push({ key: `${page.path}-${issue.message}`, level: 'warning', title: page.name, text: `${issue.message} ${issue.fix}`, action: () => setTab('content', page.path) });
    return items.slice(0, 8);
  }, [data]);
  const previous = data.history.length > 1 ? data.history[data.history.length - 2].score : null;
  const change = previous === null ? null : data.score - previous;
  return <div className="seo-stack">
    <div className="seo-hero sec-card">
      <ScoreRing score={data.score} />
      <div className="seo-hero-copy">
        <h2>{data.score >= 85 ? 'Your site is in good shape for search.' : data.score >= 60 ? 'A solid base, with clear things to improve.' : 'Search engines are missing key information.'}</h2>
        <p>{data.summary.pages} public pages checked. {data.summary.good} need nothing, {data.summary.warnings} could be improved{data.summary.errors ? `, and ${data.summary.errors} have problems` : ''}.{change ? ` The score is ${change > 0 ? 'up' : 'down'} ${Math.abs(change)} since the last check.` : ''}</p>
        {!data.liveAddress && <p className="seo-callout is-warn"><Icon name="alert" />The site address is still a local one, so search engines can’t reach it yet.</p>}
        <div className="seo-hero-actions"><button type="button" className="admin-primary" onClick={() => setTab('content')}>Review pages &amp; articles</button><button type="button" className="admin-secondary" onClick={() => setTab('monitor')}>Open monitoring</button></div>
      </div>
      <div className="seo-tiles">
        <button type="button" className="seo-tile is-good" onClick={() => setTab('content')}><strong>{data.summary.good}</strong><span>Healthy pages</span></button>
        <button type="button" className="seo-tile is-warning" onClick={() => setTab('content')}><strong>{data.summary.warnings}</strong><span>Could improve</span></button>
        <button type="button" className="seo-tile is-error" onClick={() => setTab('content')}><strong>{data.summary.errors}</strong><span>Have problems</span></button>
        <button type="button" className="seo-tile" onClick={() => setTab('broken')}><strong>{data.counts.notFound}</strong><span>Broken links</span></button>
      </div>
    </div>

    <div className="seo-columns">
      <section className="sec-card">
        <div className="seo-card-head"><h3>Fix these first</h3><p>The changes that will help most, in order.</p></div>
        {fixFirst.length ? <ul className="seo-list">{fixFirst.map((item) => <li key={item.key} className={`is-${item.level}`}>
          <span className="seo-list-icon"><Icon name={item.level === 'error' ? 'cross' : 'alert'} size={15} /></span>
          <div><strong>{item.title}</strong><p>{item.text}</p></div>
          <button type="button" className="admin-quiet" onClick={item.action}>Fix<Icon name="arrow" size={14} /></button>
        </li>)}</ul> : <p className="seo-empty"><Icon name="check" />Nothing urgent. Every page has what search engines need.</p>}
      </section>

      <section className="sec-card">
        <div className="seo-card-head"><h3>Site foundations</h3><p>Things set once for the whole site.</p></div>
        <ul className="seo-list">{data.siteChecks.map((check) => <li key={check.key} className={check.ok ? 'is-good' : check.optional ? 'is-info' : 'is-error'}>
          <span className="seo-list-icon"><Icon name={check.ok ? 'check' : check.optional ? 'info' : 'cross'} size={15} /></span>
          <div><strong>{check.label}{check.optional && !check.ok ? <em> optional</em> : null}</strong><p>{check.message}</p></div>
          {!check.ok && <button type="button" className="admin-quiet" onClick={() => go(check.edit)}>Set up<Icon name="arrow" size={14} /></button>}
        </li>)}</ul>
      </section>
    </div>

    <section className="sec-card">
      <div className="seo-card-head"><h3>Files search engines read</h3><p>These are generated for you and update whenever you publish.</p></div>
      <div className="seo-files">{[['Sitemap', data.files.sitemap, 'Every public page, with images and last-changed dates. Submit this in Google Search Console.'], ['Blog feed (RSS)', data.files.rss, 'Lets readers and news apps follow new articles.'], ['Robots file', data.files.robots, 'Tells crawlers what they may read and where the sitemap is.'], ['llms.txt', data.files.llms, 'A plain summary of the site for AI assistants and AI search.']].map(([name, url, note]) => <a key={name} className="seo-file" href={new URL(url).pathname} target="_blank" rel="noreferrer"><strong>{name}<Icon name="external" size={14} /></strong><code>{new URL(url).pathname}</code><span>{note}</span></a>)}</div>
    </section>
  </div>;
}

/* ------------------------------------------------------------------ pages & articles */

function ContentEditor({ page, brand, csrfToken, onSaved }) {
  const item = page.content;
  const [form, setForm] = useState({ focusKeyword: item.focusKeyword, seoTitle: item.seoTitle, seoDescription: item.seoDescription, coverAlt: item.coverAlt });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<[string, string] | null>(null);
  // Reset only when a different page is opened, so the "Saved" message survives the refresh that follows a save.
  useEffect(() => { setForm({ focusKeyword: item.focusKeyword, seoTitle: item.seoTitle, seoDescription: item.seoDescription, coverAlt: item.coverAlt }); setNotice(null); }, [item.id]);
  const dirty = form.focusKeyword !== item.focusKeyword || form.seoTitle !== item.seoTitle || form.seoDescription !== item.seoDescription || form.coverAlt !== item.coverAlt;
  const shownTitle = (() => { const title = form.seoTitle.trim() || item.defaultTitle; return title.toLowerCase().includes(brand.toLowerCase()) ? title : `${title} — ${brand}`; })();
  const shownDescription = form.seoDescription.trim() || item.defaultDescription;
  async function save(event) {
    event.preventDefault(); setBusy(true); setNotice(null);
    try {
      await adminRequest(`/seo/content/${page.kind}/${encodeURIComponent(item.id)}`, { method: 'PUT', body: form, csrfToken });
      await onSaved();
      setForm((current) => ({ focusKeyword: current.focusKeyword.replace(/\s+/g, ' ').trim(), seoTitle: current.seoTitle.replace(/\s+/g, ' ').trim(), seoDescription: current.seoDescription.replace(/\s+/g, ' ').trim(), coverAlt: current.coverAlt.replace(/\s+/g, ' ').trim() }));
      setNotice(['ok', 'Saved. The checks have been run again.']);
    } catch (reason) { setNotice(['error', reason.message]); }
    finally { setBusy(false); }
  }
  const passed = item.analysis.checks.filter((check) => check.ok).length;
  return <div className="seo-editor">
    <form className="seo-editor-form" onSubmit={save}>
      <label className="admin-field"><span>Focus keyword</span><input value={form.focusKeyword} onChange={(event) => setForm((current) => ({ ...current, focusKeyword: event.target.value }))} placeholder={page.kind === 'post' ? 'e.g. wordpress site speed' : 'e.g. woocommerce booking website'} maxLength={80} /><small className="seo-muted">The search phrase this {page.kind === 'post' ? 'article' : 'project'} should rank for. One phrase per page.</small></label>
      <label className="admin-field"><span>SEO title</span><input value={form.seoTitle} onChange={(event) => setForm((current) => ({ ...current, seoTitle: event.target.value }))} placeholder={item.defaultTitle} maxLength={180} /><Counter value={shownTitle} min={25} max={60} /></label>
      <label className="admin-field"><span>SEO description</span><textarea rows={3} value={form.seoDescription} onChange={(event) => setForm((current) => ({ ...current, seoDescription: event.target.value }))} placeholder={item.defaultDescription} maxLength={400} /><Counter value={shownDescription} min={70} max={160} /></label>
      <label className="admin-field"><span>Cover image description (alt text)</span><input value={form.coverAlt} onChange={(event) => setForm((current) => ({ ...current, coverAlt: event.target.value }))} placeholder="Describe what the cover image shows" maxLength={300} disabled={!item.coverImage} />{!item.coverImage && <small className="seo-muted">This page has no cover image yet. Add one in its editor.</small>}</label>
      <div className="seo-editor-actions"><AdminActionButton className="admin-primary" type="submit" loading={busy} loadingLabel="Saving…" disabled={!dirty}>Save search settings</AdminActionButton>{notice && <p className={`admin-notice${notice[0] === 'error' ? ' error' : ''}`} role="status">{notice[1]}</p>}</div>
    </form>
    <div className="seo-editor-side">
      <p className="seo-label">How it looks in Google</p>
      <SearchPreview url={page.url} title={shownTitle} description={shownDescription} site={brand} />
      <div className="seo-analysis-head"><p className="seo-label">Content checks</p><span><ScoreChip score={item.analysis.score} /> {passed} of {item.analysis.checks.length} passed · {item.analysis.wordCount} words · {item.analysis.readingMinutes} min read</span></div>
      <ul className="seo-checks">{item.analysis.checks.map((check) => <li key={check.key} className={check.ok ? 'is-good' : 'is-warning'}><span className="seo-list-icon"><Icon name={check.ok ? 'check' : 'alert'} size={14} /></span><div><strong>{check.label}</strong><p>{check.detail}</p></div></li>)}</ul>
    </div>
  </div>;
}

function ContentTab({ data, csrfToken, reload, focusPath, go }) {
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(focusPath || '');
  useEffect(() => { if (focusPath) { setOpen(focusPath); setFilter('all'); window.setTimeout(() => document.getElementById(`seo-row-${focusPath}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 80); } }, [focusPath]);
  const counts = { all: data.pages.length, post: data.pages.filter((page) => page.kind === 'post').length, project: data.pages.filter((page) => page.kind === 'project').length, page: data.pages.filter((page) => page.kind === 'page').length, work: data.pages.filter((page) => page.score < 85).length };
  const rows = data.pages.filter((page) => (filter === 'all' || (filter === 'work' ? page.score < 85 : page.kind === filter)) && (!search.trim() || `${page.name} ${page.path} ${page.content?.focusKeyword || ''}`.toLowerCase().includes(search.trim().toLowerCase())));
  return <div className="seo-stack">
    <div className="seo-toolbar">
      <div className="seo-filters" role="tablist" aria-label="Filter pages">{[['all', 'All'], ['post', 'Articles'], ['project', 'Projects'], ['page', 'Pages'], ['work', 'Needs work']].map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={filter === key} className={filter === key ? 'active' : ''} onClick={() => setFilter(key)}>{label}<em>{counts[key]}</em></button>)}</div>
      <label className="seo-search"><Icon name="search" size={16} /><span className="sr-only">Search pages</span><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search by title, address or keyword" /></label>
    </div>
    <div className="seo-rows">{rows.length ? rows.map((page) => {
      const expanded = open === page.path;
      const problems = page.issues.filter((issue) => issue.level !== 'info').length + (page.content ? page.content.analysis.checks.filter((check) => !check.ok).length : 0);
      return <article key={page.path} id={`seo-row-${page.path}`} className={`seo-row sec-card${expanded ? ' is-open' : ''}`}>
        <button type="button" className="seo-row-head" aria-expanded={expanded} onClick={() => setOpen(expanded ? '' : page.path)}>
          <ScoreChip score={page.score} />
          <span className="seo-row-main"><strong>{page.name}</strong><small><span className={`seo-kind is-${page.kind}`}>{KIND_LABEL[page.kind]}</span>{page.path}{page.content?.focusKeyword ? <> · keyword: <b>{page.content.focusKeyword}</b></> : page.content ? <> · <i>no focus keyword</i></> : null}</small></span>
          <span className="seo-row-meta">{problems ? `${problems} to improve` : 'Looks good'}</span>
          <span className="seo-row-toggle"><Icon name="chevron" /></span>
        </button>
        {expanded && <div className="seo-row-body">
          {page.issues.length > 0 && <ul className="seo-list is-compact">{page.issues.map((issue) => <li key={issue.message} className={`is-${issue.level}`}><span className="seo-list-icon"><Icon name={issue.level === 'error' ? 'cross' : issue.level === 'warning' ? 'alert' : 'info'} size={14} /></span><div><strong>{issue.message}</strong><p>{issue.fix}</p></div></li>)}</ul>}
          {page.content ? <ContentEditor page={page} brand={data.brand} csrfToken={csrfToken} onSaved={reload} /> : <div className="seo-static">
            <div><p className="seo-label">How it looks in Google</p><SearchPreview url={page.url} title={page.title} description={page.description} site={data.brand} /></div>
            <button type="button" className="admin-secondary" onClick={() => go(page.edit)}>Edit this page’s title and description<Icon name="arrow" size={15} /></button>
          </div>}
        </div>}
      </article>;
    }) : <p className="seo-empty sec-card">No pages match this view.</p>}</div>
  </div>;
}

/* ------------------------------------------------------------------ site pages & verification */

function SettingsTab({ data, csrfToken, reload, onOpenSettings }) {
  const [tools, setTools] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<[string, string] | null>(null);
  // A code saved in its DNS form is shown the way it was pasted.
  const shown = (value) => ({ ...value, verification: { ...value.verification, google: value.verification.google || (value.verification.googleDns ? `google-site-verification=${value.verification.googleDns}` : '') } });
  useEffect(() => { adminRequest('/seo/tools').then((result) => setTools(shown(result))).catch((reason) => setNotice(['error', reason.message])); }, []);
  if (!tools) return <div className="sec-card"><AdminLoadingState label="Loading SEO settings" variant="rows" count={4} />{notice && <p className="admin-notice error">{notice[1]}</p>}</div>;
  const setPage = (path, field, value) => setTools((current) => ({ ...current, pages: { ...current.pages, [path]: { ...current.pages[path], [field]: value } } }));
  async function save(event) {
    event.preventDefault(); setBusy(true); setNotice(null);
    try { const saved = await adminRequest('/seo/tools', { method: 'PUT', body: { pages: tools.pages, verification: tools.verification }, csrfToken }); setTools((current) => shown({ ...current, ...saved })); await reload(); setNotice(['ok', 'SEO settings saved.']); }
    catch (reason) { setNotice(['error', reason.message]); }
    finally { setBusy(false); }
  }
  return <form className="seo-stack" onSubmit={save}>
    <section className="sec-card">
      <div className="seo-card-head"><h3>Titles and descriptions for your main pages</h3><p>Leave a field empty to use the built-in wording shown in grey. The homepage is set under <button type="button" className="seo-link" onClick={() => onOpenSettings('seo')}>Site settings → Search &amp; sharing</button>.</p></div>
      <div className="seo-page-forms">{tools.editablePages.map(({ path, label }) => {
        const live = data.pages.find((page) => page.path === path);
        const title = tools.pages[path]?.title || ''; const description = tools.pages[path]?.description || '';
        const shownTitle = title.trim() ? (title.toLowerCase().includes(data.brand.toLowerCase()) ? title : `${title} — ${data.brand}`) : live?.title || '';
        return <div className="seo-page-form" key={path}>
          <div className="seo-page-fields">
            <h4>{label}<code>{path}</code></h4>
            <label className="admin-field"><span>Title</span><input value={title} onChange={(event) => setPage(path, 'title', event.target.value)} placeholder={live?.title?.replace(` — ${data.brand}`, '') || ''} maxLength={120} /><Counter value={shownTitle} min={25} max={60} /></label>
            <label className="admin-field"><span>Description</span><textarea rows={3} value={description} onChange={(event) => setPage(path, 'description', event.target.value)} placeholder={live?.description || ''} maxLength={320} /><Counter value={description.trim() || live?.description || ''} min={70} max={160} /></label>
          </div>
          <SearchPreview url={`${data.baseUrl}${path}`} title={shownTitle} description={description.trim() || live?.description || ''} site={data.brand} />
        </div>;
      })}</div>
    </section>
    <section className="sec-card">
      <div className="seo-card-head"><h3>Search engine verification</h3><p>Proves to Google and Bing that the site is yours, which unlocks their reports on how your pages are indexed. Paste the code or the whole meta tag they give you.</p></div>
      <div className="seo-verify">
        <label className="admin-field"><span>Google Search Console</span><input value={tools.verification.google} onChange={(event) => setTools((current) => ({ ...current, verification: { ...current.verification, google: event.target.value } }))} placeholder='<meta name="google-site-verification" content="…" />' /><small className="seo-muted">{tools.verification.googleDns ? 'This is a DNS record code. It is verified through your domain’s DNS, so no tag is added to your pages.' : 'Paste the HTML tag from Search Console, or a DNS record code (google-site-verification=…) if you verified through your domain.'}</small></label>
        <label className="admin-field"><span>Bing Webmaster Tools <em>optional</em></span><input value={tools.verification.bing} onChange={(event) => setTools((current) => ({ ...current, verification: { ...current.verification, bing: event.target.value } }))} placeholder='<meta name="msvalidate.01" content="…" />' /><small className="seo-muted">Bing also powers DuckDuckGo and ChatGPT search results.</small></label>
      </div>
    </section>
    <div className="seo-save"><AdminActionButton className="admin-primary" type="submit" loading={busy} loadingLabel="Saving…">Save SEO settings</AdminActionButton>{notice && <p className={`admin-notice${notice[0] === 'error' ? ' error' : ''}`} role="status">{notice[1]}</p>}</div>
  </form>;
}

/* ------------------------------------------------------------------ redirects */

function RedirectsTab({ csrfToken, prefill, clearPrefill, reload }) {
  const [items, setItems] = useState(null);
  const [form, setForm] = useState({ from: prefill || '', to: '', status: 301 });
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState<[string, string] | null>(null);
  const load = useCallback(() => adminRequest('/seo/redirects').then((result) => setItems(result.items)).catch((reason) => setNotice(['error', reason.message])), []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (prefill) { setForm((current) => ({ ...current, from: prefill })); clearPrefill(); } }, [prefill, clearPrefill]);
  async function add(event) {
    event.preventDefault(); setBusy('add'); setNotice(null);
    try { const saved = await adminRequest('/seo/redirects', { method: 'POST', body: form, csrfToken }); setForm({ from: '', to: '', status: 301 }); await load(); void reload(); setNotice(['ok', `${saved.from} now goes to ${saved.to}.`]); }
    catch (reason) { setNotice(['error', reason.message]); }
    finally { setBusy(''); }
  }
  async function remove(item) {
    if (!window.confirm(`Remove the redirect from ${item.from}? That address will show “page not found” again.`)) return;
    setBusy(item.id);
    try { await adminRequest(`/seo/redirects/${encodeURIComponent(item.id)}`, { method: 'DELETE', csrfToken }); await load(); void reload(); }
    catch (reason) { setNotice(['error', reason.message]); }
    finally { setBusy(''); }
  }
  return <div className="seo-stack">
    <section className="sec-card">
      <div className="seo-card-head"><h3>Send an old address to a new page</h3><p>Use this when you rename or remove a page, so visitors and search engines land somewhere useful and the page keeps its ranking.</p></div>
      <form className="seo-redirect-form" onSubmit={add}>
        <label className="admin-field"><span>Old address</span><input value={form.from} onChange={(event) => setForm((current) => ({ ...current, from: event.target.value }))} placeholder="/old-page" required /></label>
        <span className="seo-redirect-arrow" aria-hidden="true"><Icon name="arrow" /></span>
        <label className="admin-field"><span>Goes to</span><input value={form.to} onChange={(event) => setForm((current) => ({ ...current, to: event.target.value }))} placeholder="/projects" required /></label>
        <label className="admin-field seo-redirect-type"><span>Type</span><select value={form.status} onChange={(event) => setForm((current) => ({ ...current, status: Number(event.target.value) }))}><option value={301}>Permanent</option><option value={302}>Temporary</option></select></label>
        <AdminActionButton className="admin-primary" type="submit" loading={busy === 'add'} loadingLabel="Adding…">Add redirect</AdminActionButton>
      </form>
      {notice && <p className={`admin-notice${notice[0] === 'error' ? ' error' : ''}`} role="status">{notice[1]}</p>}
    </section>
    <section className="sec-card">
      <div className="seo-card-head"><h3>Active redirects</h3><p>{items ? `${items.length} in place.` : 'Loading…'} Redirects take effect on the live site.</p></div>
      {!items ? <AdminLoadingState label="Loading redirects" variant="rows" count={3} /> : items.length ? <div className="seo-table" role="table">
        <div className="seo-table-head" role="row"><span>Old address</span><span>Goes to</span><span>Type</span><span>Visits</span><span /></div>
        {items.map((item) => <div className="seo-table-row" role="row" key={item.id}><code>{item.from}</code><code>{item.to}</code><span>{item.status === 301 ? 'Permanent' : 'Temporary'}</span><span>{item.hits}{item.lastHitAt ? <small> · last {prettyDate(item.lastHitAt, { month: 'short', day: 'numeric' })}</small> : null}</span><button type="button" className="seo-icon-button" onClick={() => remove(item)} disabled={busy === item.id} aria-label={`Remove redirect from ${item.from}`}><Icon name="trash" size={16} /></button></div>)}
      </div> : <p className="seo-empty"><Icon name="info" />No redirects yet. You only need one when an address changes.</p>}
    </section>
  </div>;
}

/* ------------------------------------------------------------------ broken links */

function BrokenTab({ csrfToken, onRedirect, reload }) {
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => adminRequest('/seo/not-found').then((result) => setItems(result.items)).catch((reason) => setError(reason.message)), []);
  useEffect(() => { void load(); }, [load]);
  async function clear(path = '') {
    if (!path && !window.confirm('Clear the whole list? New broken addresses will still be recorded.')) return;
    try { await adminRequest('/seo/not-found/clear', { method: 'POST', body: { path }, csrfToken }); await load(); void reload(); } catch (reason) { setError(reason.message); }
  }
  return <section className="sec-card">
    <div className="seo-card-head has-action"><div><h3>Addresses that led nowhere</h3><p>Pages people or other sites asked for that don’t exist. Redirect the ones that matter to a real page; automated probes are filtered out.</p></div>{items?.length ? <button type="button" className="admin-quiet" onClick={() => clear()}>Clear list</button> : null}</div>
    {error && <p className="admin-notice error" role="alert">{error}</p>}
    {!items ? <AdminLoadingState label="Loading broken links" variant="rows" count={3} /> : items.length ? <div className="seo-table is-broken" role="table">
      <div className="seo-table-head" role="row"><span>Address</span><span>Requests</span><span>Came from</span><span>Last seen</span><span /></div>
      {items.map((item) => <div className="seo-table-row" role="row" key={item.path}><code>{item.path}</code><span>{item.hits}</span><span className="seo-clip">{item.referrer || 'Typed in or unknown'}</span><span>{prettyDate(item.lastSeenAt, { month: 'short', day: 'numeric' })}</span><span className="seo-row-actions"><button type="button" className="admin-quiet" onClick={() => onRedirect(item.path)}>Redirect</button><button type="button" className="seo-icon-button" onClick={() => clear(item.path)} aria-label={`Dismiss ${item.path}`}><Icon name="cross" size={15} /></button></span></div>)}
    </div> : <p className="seo-empty"><Icon name="check" />No broken addresses recorded. They are logged on the live site as they happen.</p>}
  </section>;
}

/* ------------------------------------------------------------------ monitoring */

const BOT_KINDS = { search: 'Search engine', ai: 'AI assistant', social: 'Link preview', seo: 'SEO tool' };

function MonitorTab({ data, csrfToken }) {
  const [live, setLive] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function runCheck() {
    setBusy(true); setError('');
    try { setLive(await adminRequest('/seo/live-check', { method: 'POST', body: {}, csrfToken })); } catch (reason) { setError(reason.message); }
    finally { setBusy(false); }
  }
  const crawl = data.crawlers;
  const peak = Math.max(1, ...crawl.daily.map((item) => item.hits));
  const history = data.history;
  const best = history.length ? Math.max(...history.map((item) => item.score)) : data.score;
  return <div className="seo-stack">
    <section className="sec-card">
      <div className="seo-card-head has-action"><div><h3>Live site check</h3><p>Looks at <strong>{data.baseUrl.replace(/^https?:\/\//, '')}</strong> from the outside, the way a search engine does.</p></div><AdminActionButton className="admin-primary" type="button" loading={busy} loadingLabel="Checking…" onClick={runCheck}><Icon name="refresh" size={16} />{live ? 'Check again' : 'Run check'}</AdminActionButton></div>
      {error && <p className="admin-notice error" role="alert">{error}</p>}
      {live ? <>
        {live.ran && live.notDeployed && <p className="seo-callout is-warn"><Icon name="alert" />One thing to fix: this portfolio is not live at {live.baseUrl.replace(/^https?:\/\//, '')} yet. The address is showing a different page, so {live.waiting} checks are waiting until the portfolio is deployed there.</p>}
        {live.ran && !live.notDeployed && <p className={`seo-callout ${live.passed === live.total ? 'is-good' : 'is-warn'}`}><Icon name={live.passed === live.total ? 'check' : 'alert'} />{live.passed} of {live.total} checks passed{live.checkedAt ? ` · checked ${prettyDate(live.checkedAt, { hour: 'numeric', minute: '2-digit' })}` : ''}</p>}
        <ul className="seo-list is-compact">{live.checks.map((check) => <li key={check.key} className={check.pending ? 'is-info' : check.ok ? 'is-good' : 'is-error'}><span className="seo-list-icon"><Icon name={check.pending ? 'info' : check.ok ? 'check' : 'cross'} size={14} /></span><div><strong>{check.label}{check.pending ? <em> waiting</em> : null}</strong><p>{check.detail}</p></div></li>)}</ul>
      </> : <p className="seo-muted">Run the check after you deploy or change your domain. It confirms the site answers, is secure, can be indexed, and that the sitemap and robots file are reachable.</p>}
    </section>

    <section className="sec-card">
      <div className="seo-card-head"><h3>Keeping search engines up to date</h3><p>Nothing to do here: both of these happen on their own whenever you publish, edit, archive or delete a project or article.</p></div>
      <ul className="seo-list is-compact">
        <li className="is-good"><span className="seo-list-icon"><Icon name="check" size={14} /></span><div><strong>The sitemap updates itself</strong><p>It is rebuilt from your content every time a search engine asks for it, so a new page is listed the moment it is published and a removed page disappears at once.</p></div></li>
        <li className={data.indexing.lastStatus === 'sent' ? 'is-good' : data.indexing.lastStatus === 'failed' ? 'is-error' : 'is-info'}><span className="seo-list-icon"><Icon name={data.indexing.lastStatus === 'sent' ? 'check' : data.indexing.lastStatus === 'failed' ? 'cross' : 'info'} size={14} /></span><div><strong>Search engines are told about each change</strong><p>{data.indexing.lastAt ? <>{data.indexing.lastDetail} Last change: {prettyDate(data.indexing.lastAt, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}{data.indexing.lastUrls.length ? <>, {data.indexing.lastUrls.map((url) => { try { return new URL(url).pathname; } catch { return url; } }).join(', ')}</> : null}.</> : data.indexing.active ? 'Bing, Yandex and other engines that support instant notices are told as soon as you publish. Nothing has been published since this was switched on.' : 'Bing, Yandex and others will be told the moment you publish, once the site is live on its real address.'} Google does not accept notices; it re-reads your sitemap on its own schedule after you submit it in Search Console.</p></div></li>
      </ul>
    </section>

    <section className="sec-card">
      <div className="seo-card-head"><h3>SEO score over time</h3><p>One point per day. Now {data.score}, best {best}, across {history.length} day{history.length === 1 ? '' : 's'} of history.</p></div>
      <Sparkline points={history} />
    </section>

    <section className="sec-card">
      <div className="seo-card-head"><h3>Crawler visits, last {crawl.days} days</h3><p>Which search engines, AI assistants and link-preview services have read the live site. {crawl.total ? `${crawl.total} visits recorded.` : ''}</p></div>
      {crawl.total ? <>
        <div className="seo-bars" role="img" aria-label="Crawler visits per day">{crawl.daily.map((item) => <span key={item.day} title={`${day(item.day)}: ${item.hits} visits`} style={{ height: `${Math.max(6, (item.hits / peak) * 100)}%` }} />)}</div>
        <div className="seo-table is-crawlers" role="table">
          <div className="seo-table-head" role="row"><span>Crawler</span><span>Type</span><span>Visits</span><span>Last page read</span><span>Last seen</span></div>
          {crawl.bots.map((bot) => <div className="seo-table-row" role="row" key={bot.name}><strong>{bot.name}</strong><span className={`seo-kind is-${bot.kind}`}>{BOT_KINDS[bot.kind]}</span><span>{bot.hits}</span><code>{bot.lastPath || '/'}</code><span>{prettyDate(bot.lastSeenAt, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span></div>)}
        </div>
      </> : <p className="seo-empty"><Icon name="pulse" />No crawler visits recorded yet. They are counted on the live site, so this fills in after you deploy and submit your sitemap.</p>}
    </section>
  </div>;
}

/* ------------------------------------------------------------------ section */

export function SeoCenter({ csrfToken, onNavigate, onOpenSettings }: { csrfToken: string; onNavigate: Navigate; onOpenSettings: OpenSettings }) {
  const [tab, setTabState] = useState('overview');
  const [focusPath, setFocusPath] = useState('');
  const [prefill, setPrefill] = useState('');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const reload = useCallback(async () => {
    try { setData(await adminRequest('/seo/overview')); setError(''); }
    catch (reason) { setError(reason.message); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void reload(); }, [reload]);
  const setTab = (next: string, path = '') => { setFocusPath(path); setTabState(next); };
  const clearPrefill = useCallback(() => setPrefill(''), []);
  // "Fix" buttons either open a tab here or jump to another admin section.
  const go = (edit: { section: string; tab?: string }) => {
    if (!edit) return;
    if (edit.section === 'seo') setTab(edit.tab === 'pages' ? 'settings' : edit.tab || 'overview');
    else if (edit.section === 'settings' && edit.tab) onOpenSettings(edit.tab);
    else onNavigate(edit.section);
  };
  return <section className="admin-section seo-section">
    <div className="admin-section-heading"><div><p className="admin-kicker">SEARCH VISIBILITY</p><h1>SEO</h1><p>See how search engines read your site, improve every page and article, and keep watch on what changes.</p></div><AdminActionButton className="admin-secondary" type="button" onClick={() => { setLoading(true); void reload(); }} loading={loading && Boolean(data)} loadingLabel="Checking…">Run audit again</AdminActionButton></div>
    <div className="sec-tabs seo-tabs" role="tablist" aria-label="SEO sections">{TABS.map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}>{label}{key === 'broken' && data?.counts.notFound ? <em>{data.counts.notFound}</em> : null}{key === 'redirects' && data?.counts.redirects ? <em>{data.counts.redirects}</em> : null}</button>)}</div>
    {error && <p className="admin-notice error" role="alert">{error}</p>}
    {!data ? <div className="sec-card"><AdminLoadingState label="Auditing your site" variant="rows" count={5} /></div> : <div role="tabpanel">
      {tab === 'overview' && <OverviewTab data={data} go={go} setTab={setTab} onNavigate={onNavigate} onOpenSettings={onOpenSettings} />}
      {tab === 'content' && <ContentTab data={data} csrfToken={csrfToken} reload={reload} focusPath={focusPath} go={go} />}
      {tab === 'settings' && <SettingsTab data={data} csrfToken={csrfToken} reload={reload} onOpenSettings={onOpenSettings} />}
      {tab === 'redirects' && <RedirectsTab csrfToken={csrfToken} prefill={prefill} clearPrefill={clearPrefill} reload={reload} />}
      {tab === 'broken' && <BrokenTab csrfToken={csrfToken} onRedirect={(path) => { setPrefill(path); setTab('redirects'); }} reload={reload} />}
      {tab === 'monitor' && <MonitorTab data={data} csrfToken={csrfToken} />}
    </div>}
  </section>;
}
