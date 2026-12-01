// The admin's Auto-blog section: the connection that lets an AI writer (Codex, ChatGPT)
// research, write and publish articles, with the rules it must follow and a record of what it did.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { adminRequest, prettyDate } from './api.ts';
import { AdminActionButton, AdminLoadingState } from './AdminUI.tsx';

const ACTIONS = { published: ['Published', 'is-good'], drafted: ['Saved as draft', 'is-wait'], rejected: ['Turned away', 'is-bad'], updated: ['Updated', 'is-plain'], image: ['Image uploaded', 'is-plain'] };
const KIND_LABEL = { news: 'News', tutorial: 'Tutorial', 'how-to': 'How-to', tips: 'Tips', explainer: 'Explainer' };

function Icon({ name, size = 17 }: { name: string; size?: number }) {
  const paths = {
    alert: <><path d="M12 4 2.800 19.500h18.400L12 4Z" /><path d="M12 10v4.500M12 17.200v.300" /></>,
    copy: <><rect x="8.500" y="8.500" width="11" height="11" rx="2" /><path d="M5.500 15.500v-9a2 2 0 0 1 2-2h8" /></>,
    check: <path d="m5 12.500 4.500 4.500L19 7.500" />,
    key: <><circle cx="8" cy="15" r="4" /><path d="m11 12 8.500-8.500M16 7l2.500 2.500M13.500 9.500 15 11" /></>,
    pen: <path d="M4 20h4L19 9l-4-4L4 16v4ZM13.500 6.500l4 4" />,
    info: <><circle cx="12" cy="12" r="8.500" /><path d="M12 11v5M12 8v.300" /></>,
    search: <><circle cx="10.800" cy="10.800" r="6.300" /><path d="m15.500 15.500 4.500 4.500" /></>,
    external: <path d="M14 5h5v5M19 5l-8 8M11 6H7a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-4" />,
    chevronDown: <path d="m7 10 5 5 5-5" />, chevronUp: <path d="m7 14 5-5 5 5" />, chevronLeft: <path d="m14 7-5 5 5 5" />, chevronRight: <path d="m10 7 5 5-5 5" />,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

function Copyable({ text, label = 'Copy', block = false }: { text: string; label?: string; block?: boolean }) {
  const [copied, setCopied] = useState(false);
  async function copy() { try { await navigator.clipboard.writeText(text); setCopied(true); window.setTimeout(() => setCopied(false), 1600); } catch { /* The text is visible to copy by hand. */ } }
  return <span className={`booking-uri ab-copy${block ? ' is-block' : ''}`}><code>{text}</code><button type="button" className="admin-quiet" onClick={copy}><Icon name={copied ? 'check' : 'copy'} size={14} />{copied ? 'Copied' : label}</button></span>;
}

function ConnectTab({ data, csrfToken, apply }) {
  const [busy, setBusy] = useState('');
  const [fresh, setFresh] = useState('');
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState('');
  async function create() {
    setBusy('create'); setError('');
    try { const saved = await adminRequest('/autoblog/token', { method: 'POST', csrfToken }); setFresh(saved.newToken); apply(saved); setConfirming(''); }
    catch (reason) { setError(reason.message); } finally { setBusy(''); }
  }
  async function remove() {
    setBusy('remove'); setError('');
    try { apply(await adminRequest('/autoblog/token', { method: 'DELETE', csrfToken })); setFresh(''); setConfirming(''); }
    catch (reason) { setError(reason.message); } finally { setBusy(''); }
  }
  const local = /localhost|127\.0\.0\.1/.test(data.endpoint);
  return <div className="seo-stack">
    <section className="sec-card">
      <div className="seo-card-head"><h3>Access key</h3><p>The AI writer proves who it is with this key. Anyone holding it can publish to your blog, so treat it like a password.</p></div>
      {error && <p className="admin-notice error" role="alert">{error}</p>}
      {fresh && <div className="seo-callout ab-fresh"><Icon name="key" /><div><strong>Copy this key now. It is shown only once.</strong><Copyable text={fresh} label="Copy key" block /></div></div>}
      {data.token.exists ? <>
        <p className="ab-keyline"><Icon name="key" size={16} /><code>{data.token.hint}</code><span className="seo-muted">created {prettyDate(data.token.createdAt, { dateStyle: 'medium' })}</span></p>
        {confirming ? <div className="booking-cancel"><p className="seo-muted">{confirming === 'replace' ? 'Replacing the key stops the old one working at once. The AI writer will need the new key.' : 'Removing the key disconnects the AI writer until you create a new one.'}</p><div className="booking-cancel-actions"><AdminActionButton type="button" className="admin-primary" onClick={confirming === 'replace' ? create : remove} loading={Boolean(busy)} loadingLabel="Working…">{confirming === 'replace' ? 'Replace key' : 'Remove key'}</AdminActionButton><button type="button" className="admin-secondary" onClick={() => setConfirming('')}>Keep it</button></div></div>
          : <div className="booking-cancel-actions"><button type="button" className="admin-secondary" onClick={() => setConfirming('replace')}>Replace key</button><button type="button" className="admin-quiet danger" onClick={() => setConfirming('remove')}>Remove key</button></div>}
      </> : <AdminActionButton type="button" className="admin-primary" onClick={create} loading={busy === 'create'} loadingLabel="Creating…">Create access key</AdminActionButton>}
    </section>

    <section className="sec-card">
      <div className="seo-card-head"><h3>Connect the writer</h3><p>Do this once on the machine that will write the articles. The writer is Codex, using your ChatGPT account.</p></div>
      <ol className="ab-steps">
        <li><strong>Sign Codex in</strong> on the machine that will do the writing (the server itself, or your own computer). On a server with no browser:<Copyable text="codex login --device-auth" block /></li>
        <li><strong>Save the key</strong> in the writer’s settings file on that machine: <code>.env</code> in the project folder, or a separate file named by <code>AUTOBLOG_ENV_FILE</code>. Your key goes in place of the dots:<Copyable text="AUTOBLOG_MCP_TOKEN=…" block /></li>
        <li><strong>Connect and check.</strong> From the project folder, this checks everything and connects Codex to the site:<Copyable text="./scripts/autoblog-setup.sh" block /></li>
        <li><strong>Try one session.</strong> This writes and publishes one batch of articles with their banners:<Copyable text="./scripts/autoblog-run.sh" block /></li>
        <li><strong>Make it automatic.</strong> This schedules three sessions a day (08:00, 13:00 and 18:00). Use <code>--unschedule</code> to stop it:<Copyable text="./scripts/autoblog-setup.sh --schedule" block /></li>
      </ol>
      <p className="seo-muted">The writer only talks to the site over this connection. It never starts the site or touches its database, so it is safe to run beside the live site. The README has the exact steps for the production server.</p>
      <p className="seo-muted">Address of this connection: <code>{data.endpoint}</code></p>
      {local && <p className="seo-callout"><Icon name="alert" />This address only works on this computer. The ChatGPT app can connect only after the site is live on your domain; Codex on this computer works now.</p>}
    </section>

    <section className="sec-card">
      <div className="seo-card-head"><h3>What the AI writer can do</h3><p>It can create, correct and publish its own articles. It cannot delete anything or change articles you wrote.</p></div>
      <ul className="ab-tools">{data.tools.map((tool) => <li key={tool.name}><code>{tool.name}</code><span>{tool.description}</span></li>)}</ul>
    </section>
  </div>;
}

function SettingsTab({ data, csrfToken, apply }) {
  const [form, setForm] = useState(() => ({ ...data.settings, topicsText: data.settings.topics.join('\n') }));
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<[string, string] | null>(null);
  const zones = useMemo(() => { try { return (Intl as any).supportedValuesOf('timeZone') as string[]; } catch { return [data.settings.timezone, 'UTC']; } }, [data.settings.timezone]);
  const set = (key: string, value: unknown) => { setForm((current) => ({ ...current, [key]: value })); setNotice(null); };
  async function save(event) {
    event.preventDefault(); setBusy(true); setNotice(null);
    try {
      const { topicsText, ...rest } = form;
      const saved = await adminRequest('/autoblog/settings', { method: 'PUT', body: { ...rest, topics: topicsText.split('\n').map((item) => item.trim()).filter(Boolean) }, csrfToken });
      apply(saved); setForm({ ...saved.settings, topicsText: saved.settings.topics.join('\n') }); setNotice(['ok', 'Auto-blog settings saved.']);
    } catch (reason) { setNotice(['error', reason.message]); }
    finally { setBusy(false); }
  }
  const numbers = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => from + index);
  return <form className="seo-stack" onSubmit={save}>
    <section className="sec-card">
      <div className="seo-card-head"><h3>Publishing</h3><p>How much the AI writer may publish, and whether you check articles first.</p></div>
      <div className="note-toggles booking-toggles">
        <label className="note-toggle"><span><strong>Auto-blog on</strong><small>Switch off to stop the AI writer saving anything, without removing its key.</small></span><span className={`sec-switch${form.enabled ? ' is-on' : ''}`}><input type="checkbox" role="switch" checked={form.enabled} onChange={(event) => set('enabled', event.target.checked)} aria-label="Auto-blog on" /><span aria-hidden="true" /></span></label>
        <label className="note-toggle"><span><strong>Publish automatically</strong><small>On: articles that pass every check go live at once. Off: they are saved as drafts for you to approve in Blog.</small></span><span className={`sec-switch${form.mode === 'publish' ? ' is-on' : ''}`}><input type="checkbox" role="switch" checked={form.mode === 'publish'} onChange={(event) => set('mode', event.target.checked ? 'publish' : 'draft')} aria-label="Publish automatically" /><span aria-hidden="true" /></span></label>
      </div>
      <div className="booking-settings-grid">
        <label className="admin-field"><span>Fewest articles a day</span><select value={form.minPerDay} onChange={(event) => set('minPerDay', Number(event.target.value))}>{numbers(0, 24).map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
        <label className="admin-field"><span>Most articles a day <em>never exceeded</em></span><select value={form.maxPerDay} onChange={(event) => set('maxPerDay', Number(event.target.value))}>{numbers(1, 24).map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
        <label className="admin-field"><span>Time zone for the daily count</span><select value={form.timezone} onChange={(event) => set('timezone', event.target.value)}>{zones.map((zone) => <option key={zone} value={zone}>{zone.replace(/_/g, ' ')}</option>)}</select></label>
        <label className="admin-field"><span>Author name on articles <em>blank uses yours</em></span><input value={form.author} onChange={(event) => set('author', event.target.value)} maxLength={120} /></label>
      </div>
    </section>
    <section className="sec-card">
      <div className="seo-card-head"><h3>Quality bar</h3><p>An article that falls short is turned away and the AI writer is told what to fix. Nothing below the bar is saved.</p></div>
      <div className="booking-settings-grid">
        <label className="admin-field"><span>Shortest article <em>news may be shorter</em></span><select value={form.minWords} onChange={(event) => set('minWords', Number(event.target.value))}>{[300, 500, 700, 900, 1200, 1500, 2000, 2500].map((value) => <option key={value} value={value}>{value.toLocaleString()} words</option>)}</select></label>
        <label className="admin-field"><span>Lowest SEO score allowed</span><select value={form.minScore} onChange={(event) => set('minScore', Number(event.target.value))}>{[60, 65, 70, 75, 80, 85, 90].map((value) => <option key={value} value={value}>{value} out of 100</option>)}</select></label>
      </div>
      <p className="seo-muted ab-always">Always required: sources linked for every factual claim (two for news), two links to your own pages, three subheadings, a focus keyword, and a topic the blog has not already covered.</p>
    </section>
    <section className="sec-card">
      <div className="seo-card-head"><h3>What to write</h3><p>The AI writer reads this before every session.</p></div>
      <div className="booking-settings-grid">
        <label className="admin-field is-wide"><span>Topics to cover <em>one per line</em></span><textarea rows={7} value={form.topicsText} onChange={(event) => set('topicsText', event.target.value)} /></label>
        <label className="admin-field is-wide"><span>Writing brief <em>tone, audience, what to avoid</em></span><textarea rows={6} value={form.brief} onChange={(event) => set('brief', event.target.value)} maxLength={4000} /></label>
      </div>
    </section>
    <div className="seo-save">{notice && <p className={`admin-notice ${notice[0] === 'ok' ? 'success' : 'error'}`} role={notice[0] === 'ok' ? 'status' : 'alert'}>{notice[1]}</p>}<AdminActionButton className="admin-primary" type="submit" loading={busy} loadingLabel="Saving…">Save settings</AdminActionButton></div>
  </form>;
}

/* ------------------------------------------------------------------ activity */

const STATUS: Record<string, [string, string]> = { published: ['Published', 'is-good'], draft: ['Draft', 'is-wait'], rejected: ['Turned away', 'is-bad'], archived: ['In the bin', 'is-plain'], deleted: ['Deleted', 'is-plain'] };
const STEP_LABEL = { published: 'Published', drafted: 'Saved as a draft', rejected: 'Turned away', updated: 'Corrected', image: 'Banner attached' };
const PER_PAGE = 10;

/**
 * The log is a list of events (drafted, published, corrected, banner attached…). People think in
 * articles, so events are folded into one row per article showing where it stands now, with its
 * history a click away. An article that was turned away never became an article, so each of those
 * stays a row of its own.
 */
function foldIntoArticles(log: any[]) {
  const rows: any[] = []; const byPost = new Map<string, any>();
  for (const event of [...log].reverse()) {           // oldest first, so the latest event wins
    if (event.action === 'image' && !event.postId) continue;        // a loose upload, not an article
    if (!event.postId) { rows.push({ key: event.id, title: event.title || 'Untitled', kind: event.kind, words: event.words, score: event.score, status: 'rejected', slug: '', firstAt: event.createdAt, lastAt: event.createdAt, hasBanner: false, reasons: (event.detail || '').split('\n').filter(Boolean), steps: [event] }); continue; }
    let row = byPost.get(event.postId);
    if (!row) { row = { key: event.postId, title: '', kind: '', words: 0, score: 0, status: 'deleted', slug: '', firstAt: event.createdAt, lastAt: event.createdAt, hasBanner: false, reasons: [], steps: [] }; byPost.set(event.postId, row); rows.push(row); }
    if (event.action !== 'image') { row.title = event.title || row.title; row.kind = event.kind || row.kind; row.words = event.words || row.words; row.score = event.score || row.score; }
    if (event.action === 'image') row.hasBanner = true;
    row.status = event.status || 'deleted'; row.slug = event.slug || ''; row.lastAt = event.createdAt; row.steps.push(event);
  }
  return rows.sort((a, b) => (a.lastAt < b.lastAt ? 1 : -1));
}

function Pager({ page, pages, total, onChange }: { page: number; pages: number; total: number; onChange: (page: number) => void }) {
  const from = (page - 1) * PER_PAGE + 1; const to = Math.min(total, page * PER_PAGE);
  // 1 … 4 5 6 … 12: the first, the last, and the ones around the current page.
  const shown = [...new Set([1, pages, page - 1, page, page + 1].filter((item) => item >= 1 && item <= pages))].sort((a, b) => a - b);
  return <nav className="ab-pager" aria-label="Pages">
    <p>Showing <strong>{from}–{to}</strong> of <strong>{total}</strong></p>
    {pages > 1 && <div className="ab-pager-buttons">
      <button type="button" onClick={() => onChange(page - 1)} disabled={page <= 1} aria-label="Previous page"><Icon name="chevronLeft" size={15} /></button>
      {shown.map((item, index) => <span key={item}>{index > 0 && item - shown[index - 1] > 1 && <i aria-hidden="true">…</i>}<button type="button" className={item === page ? 'active' : ''} aria-current={item === page ? 'page' : undefined} aria-label={`Page ${item}`} onClick={() => onChange(item)}>{item}</button></span>)}
      <button type="button" onClick={() => onChange(page + 1)} disabled={page >= pages} aria-label="Next page"><Icon name="chevronRight" size={15} /></button>
    </div>}
  </nav>;
}

function ActivityTable({ log }: { log: any[] }) {
  const all = useMemo(() => foldIntoArticles(log), [log]);
  const [status, setStatus] = useState('all');
  const [kind, setKind] = useState('');
  const [period, setPeriod] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState('');
  const counts = useMemo(() => { const tally: Record<string, number> = { all: all.length }; for (const row of all) tally[row.status] = (tally[row.status] || 0) + 1; return tally; }, [all]);
  const kinds = useMemo(() => [...new Set(all.map((row) => row.kind).filter(Boolean))], [all]);
  const rows = useMemo(() => {
    const words = search.trim().toLowerCase();
    const since = period ? Date.now() - Number(period) * 86400000 : 0;
    return all.filter((row) => (status === 'all' || row.status === status) && (!kind || row.kind === kind) && (!since || new Date(row.lastAt).getTime() >= since) && (!words || row.title.toLowerCase().includes(words)));
  }, [all, status, kind, period, search]);
  const pages = Math.max(1, Math.ceil(rows.length / PER_PAGE)); const current = Math.min(page, pages);
  const visible = rows.slice((current - 1) * PER_PAGE, current * PER_PAGE);
  // Any change to the filters starts again from the first page.
  const filtering = status !== 'all' || Boolean(kind) || Boolean(period) || Boolean(search.trim());
  const change = (setter: (value: any) => void) => (value: any) => { setter(value); setPage(1); setOpen(''); };
  const clear = () => { setStatus('all'); setKind(''); setPeriod(''); setSearch(''); setPage(1); };

  if (!all.length) return <p className="seo-empty sec-card"><Icon name="pen" />Nothing yet. Every article the AI writer publishes, drafts or has turned away will be listed here.</p>;
  return <section className="sec-card ab-activity">
    <div className="ab-toolbar">
      <div className="ab-filters" role="group" aria-label="Show">{[['all', 'All'], ['published', 'Published'], ['draft', 'Drafts'], ['rejected', 'Turned away']].map(([key, label]) => <button key={key} type="button" className={status === key ? 'active' : ''} aria-pressed={status === key} onClick={() => change(setStatus)(key)}>{label}<em>{counts[key] || 0}</em></button>)}</div>
      <div className="ab-toolbar-fields">
        <label className="ab-search"><span className="sr-only">Search articles by title</span><Icon name="search" size={15} /><input type="search" value={search} onChange={(event) => change(setSearch)(event.target.value)} placeholder="Search by title" /></label>
        <label><span className="sr-only">Type of article</span><select value={kind} onChange={(event) => change(setKind)(event.target.value)}><option value="">All types</option>{kinds.map((item) => <option key={item} value={item}>{KIND_LABEL[item] || item}</option>)}</select></label>
        <label><span className="sr-only">Period</span><select value={period} onChange={(event) => change(setPeriod)(event.target.value)}><option value="">Any time</option><option value="1">Last 24 hours</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option></select></label>
      </div>
    </div>
    {visible.length ? <div className="ab-table-wrap"><table className="ab-table">
      <thead><tr><th scope="col">Article</th><th scope="col">Type</th><th scope="col" className="is-number">Words</th><th scope="col" className="is-number">SEO</th><th scope="col">Status</th><th scope="col">Last change</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
      <tbody>{visible.map((row) => { const [label, tone] = STATUS[row.status] || [row.status, 'is-plain']; const expanded = open === row.key; return [
        <tr key={row.key} className={expanded ? 'is-open' : ''}>
          <th scope="row"><span className="ab-title">{row.title || 'Untitled'}</span>{row.status !== 'rejected' && !row.hasBanner && row.status !== 'deleted' && <small>Plain artwork (no banner attached)</small>}</th>
          <td>{KIND_LABEL[row.kind] || '–'}</td>
          <td className="is-number">{row.words ? row.words.toLocaleString() : '–'}</td>
          <td className="is-number">{row.score ? <span className={`ab-score${row.score >= 90 ? ' is-high' : row.score >= 75 ? '' : ' is-low'}`}>{row.score}</span> : '–'}</td>
          <td><span className={`ab-badge ${tone}`}>{label}</span></td>
          <td className="ab-when-cell">{prettyDate(row.lastAt, { dateStyle: 'medium', timeStyle: 'short' })}</td>
          <td className="ab-actions">
            {row.slug && row.status === 'published' && <a href={`/blog/${row.slug}`} target="_blank" rel="noreferrer" title="Open the article on the site"><Icon name="external" size={15} /><span className="sr-only">View {row.title}</span></a>}
            <button type="button" onClick={() => setOpen(expanded ? '' : row.key)} aria-expanded={expanded} title={expanded ? 'Hide details' : row.status === 'rejected' ? 'Why it was turned away' : 'History'}><Icon name={expanded ? 'chevronUp' : 'chevronDown'} size={15} /><span className="sr-only">{expanded ? 'Hide' : 'Show'} details for {row.title}</span></button>
          </td>
        </tr>,
        expanded && <tr key={`${row.key}-detail`} className="ab-detail-row"><td colSpan={7}>
          {row.status === 'rejected' ? <><p className="seo-label">Why it was turned away</p><ul className="ab-detail">{row.reasons.length ? row.reasons.map((line, index) => <li key={index}>{line}</li>) : <li>No reason was recorded.</li>}</ul></>
            : <><p className="seo-label">History</p><ol className="ab-steps-list">{row.steps.map((step) => <li key={step.id}><strong>{STEP_LABEL[step.action] || step.action}</strong><span>{prettyDate(step.createdAt, { dateStyle: 'medium', timeStyle: 'short' })}</span>{step.detail && step.action !== 'image' && <small>{step.detail}</small>}</li>)}</ol></>}
        </td></tr>,
      ]; })}</tbody>
    </table></div> : <div className="ab-none"><p>No articles match these filters.</p><button type="button" className="admin-secondary" onClick={clear}>Clear filters</button></div>}
    {rows.length > 0 && <Pager page={current} pages={pages} total={rows.length} onChange={(next) => { setPage(Math.min(pages, Math.max(1, next))); setOpen(''); }} />}
    {filtering && rows.length > 0 && <button type="button" className="ab-clear" onClick={clear}>Clear filters</button>}
  </section>;
}

export function AutoblogCenter({ csrfToken }: { csrfToken: string }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('activity');
  const reload = useCallback(async () => {
    try { setData(await adminRequest('/autoblog')); setError(''); }
    catch (reason) { setError(reason.message); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void reload(); }, [reload]);
  // Saving returns the whole screen's data. A newly created key is shown once by the Connect tab and never kept here.
  const apply = useCallback((saved) => { const { newToken: _secret, ...rest } = saved; setData(rest); }, []);

  const tabs: [string, string][] = [['activity', 'Activity'], ['settings', 'Settings'], ['connect', 'Connect']];
  const today = data?.today;

  return <section className="admin-section seo-section leads-section bookings-section autoblog-section">
    <div className="admin-section-heading"><div><p className="admin-kicker">AI WRITER</p><h1>Auto-blog</h1><p>An AI writer researches, writes and publishes articles to your blog through a secure connection, inside the limits you set here.</p></div><AdminActionButton className="admin-secondary" type="button" onClick={() => { setLoading(true); void reload(); }} loading={loading && Boolean(data)} loadingLabel="Refreshing…">Refresh</AdminActionButton></div>
    {error && <p className="admin-notice error" role="alert">{error}</p>}
    {!data ? <div className="sec-card"><AdminLoadingState label="Loading auto-blog" variant="rows" count={4} /></div> : <div className="seo-stack">
      {!data.settings.enabled ? <p className="seo-callout is-warn"><Icon name="alert" />Auto-blog is switched off, so the AI writer cannot save anything. Turn it on under Settings.</p>
        : !data.token.exists ? <p className="seo-callout is-warn"><Icon name="alert" />No AI writer is connected yet. Create an access key under Connect to get started.</p> : null}
      <div className="ab-summary">
        <div className="sec-card ab-today">
          <div className="ab-today-head"><p className="seo-label">Published today</p><span className={`ab-state${!data.settings.enabled ? ' is-off' : data.settings.mode === 'publish' ? ' is-on' : ' is-draft'}`}><i aria-hidden="true" />{!data.settings.enabled ? 'Switched off' : data.settings.mode === 'publish' ? 'Publishing automatically' : 'Saving drafts for review'}</span></div>
          <p className="ab-today-count"><strong>{today.published}</strong><span>of {today.maxPerDay} at most</span></p>
          <div className="ab-meter" role="img" aria-label={`${today.published} of ${today.maxPerDay} published today. The goal is ${today.minPerDay}.`}><i style={{ width: `${Math.min(100, (today.published / Math.max(1, today.maxPerDay)) * 100)}%` }} />{today.minPerDay > 0 && today.minPerDay < today.maxPerDay && <b style={{ left: `${(today.minPerDay / today.maxPerDay) * 100}%` }} title={`Goal: ${today.minPerDay}`} />}</div>
          <p className="ab-today-note">{today.stillNeeded ? <>{today.stillNeeded} more to reach today’s goal of {today.minPerDay}.</> : today.minPerDay ? <>Today’s goal of {today.minPerDay} is met.</> : <>No daily goal is set.</>} {today.remaining ? `Room for ${today.remaining} more.` : 'The daily maximum is reached.'}</p>
        </div>
        <div className="ab-facts">
          <div className="ab-fact"><span>Written today, still drafts</span><strong>{today.drafted}</strong></div>
          <div className={`ab-fact${today.rejected ? ' is-warn' : ''}`}><span>Turned away today</span><strong>{today.rejected}</strong></div>
          <div className="ab-fact is-wide"><span>Last contact from the writer</span><strong className="is-text">{data.state.lastSeenAt ? prettyDate(data.state.lastSeenAt, { dateStyle: 'medium', timeStyle: 'short' }) : 'Not connected yet'}</strong>{data.state.client && <small>{data.state.client}</small>}</div>
        </div>
      </div>
      {data.settings.enabled && data.token.exists && data.settings.mode === 'publish' && <p className="seo-muted ab-reminder"><Icon name="info" size={15} />Articles that pass every check go live at once. Read a few each week: you are responsible for what appears under your name.</p>}
      <div className="sec-tabs seo-tabs" role="tablist" aria-label="Auto-blog">{tabs.map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}>{label}</button>)}</div>
      {tab === 'settings' ? <SettingsTab data={data} csrfToken={csrfToken} apply={apply} /> : tab === 'connect' ? <ConnectTab data={data} csrfToken={csrfToken} apply={apply} /> : <>
        <ActivityTable log={data.log} />
      </>}
    </div>}
  </section>;
}
