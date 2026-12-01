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

function LogRow({ item, expanded, onToggle }) {
  const [label, tone] = ACTIONS[item.action] || [item.action, 'is-plain'];
  const hasDetail = Boolean(item.detail);
  return <article className={`seo-row ab-row${expanded ? ' is-open' : ''}`}>
    <button type="button" className="seo-row-head" onClick={hasDetail ? onToggle : undefined} aria-expanded={hasDetail ? expanded : undefined} disabled={!hasDetail}>
      <span className={`ab-badge ${tone}`}>{label}</span>
      <span className="seo-row-main"><strong>{item.title || 'Untitled'}</strong><small>{[KIND_LABEL[item.kind], item.words ? `${item.words.toLocaleString()} words` : '', item.score ? `SEO ${item.score}` : ''].filter(Boolean).join(' · ')}</small></span>
      <span className="seo-muted ab-when">{prettyDate(item.createdAt, { dateStyle: 'medium', timeStyle: 'short' })}</span>
    </button>
    {expanded && hasDetail && <div className="seo-row-body"><p className="seo-label">{item.action === 'rejected' ? 'Why it was turned away' : 'Note'}</p><ul className="ab-detail">{item.detail.split('\n').filter(Boolean).map((line, index) => <li key={index}>{line}</li>)}</ul></div>}
    {item.slug && item.status === 'published' && item.action !== 'image' && <a className="ab-view" href={`/blog/${item.slug}`} target="_blank" rel="noreferrer">View article ↗︎</a>}
  </article>;
}

export function AutoblogCenter({ csrfToken }: { csrfToken: string }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('activity');
  const [filter, setFilter] = useState('all');
  const [open, setOpen] = useState('');
  const reload = useCallback(async () => {
    try { setData(await adminRequest('/autoblog')); setError(''); }
    catch (reason) { setError(reason.message); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void reload(); }, [reload]);
  // Saving returns the whole screen's data. A newly created key is shown once by the Connect tab and never kept here.
  const apply = useCallback((saved) => { const { newToken: _secret, ...rest } = saved; setData(rest); }, []);

  const rows = useMemo(() => (data?.log || []).filter((item) => filter === 'all' ? item.action !== 'image' : item.action === filter), [data, filter]);
  const tabs: [string, string][] = [['activity', 'Activity'], ['settings', 'Settings'], ['connect', 'Connect']];
  const filters: [string, string][] = [['all', 'Everything'], ['published', 'Published'], ['drafted', 'Drafts'], ['rejected', 'Turned away']];
  const today = data?.today;

  return <section className="admin-section seo-section leads-section bookings-section autoblog-section">
    <div className="admin-section-heading"><div><p className="admin-kicker">AI WRITER</p><h1>Auto-blog</h1><p>An AI writer researches, writes and publishes articles to your blog through a secure connection, inside the limits you set here.</p></div><AdminActionButton className="admin-secondary" type="button" onClick={() => { setLoading(true); void reload(); }} loading={loading && Boolean(data)} loadingLabel="Refreshing…">Refresh</AdminActionButton></div>
    {error && <p className="admin-notice error" role="alert">{error}</p>}
    {!data ? <div className="sec-card"><AdminLoadingState label="Loading auto-blog" variant="rows" count={4} /></div> : <div className="seo-stack">
      {!data.settings.enabled ? <p className="seo-callout is-warn"><Icon name="alert" />Auto-blog is switched off, so the AI writer cannot save anything. Turn it on under Settings.</p>
        : !data.token.exists ? <p className="seo-callout is-warn"><Icon name="alert" />No AI writer is connected yet. Create an access key under Connect to get started.</p>
        : data.settings.mode === 'publish' ? <p className="seo-callout"><Icon name="pen" />Articles that pass every check are published straight away, up to {data.settings.maxPerDay} a day. Read a few each week: you are responsible for what appears under your name.</p> : null}
      <div className="seo-tiles leads-tiles bookings-tiles">
        <div className={`seo-tile${today.published >= today.minPerDay && today.minPerDay ? ' is-good' : ''}`}><strong>{today.published}<em> / {today.maxPerDay}</em></strong><span>Published today</span></div>
        <div className={`seo-tile${today.stillNeeded ? ' is-warning' : ' is-good'}`}><strong>{today.stillNeeded}</strong><span>Still needed today (goal {today.minPerDay})</span></div>
        <div className="seo-tile"><strong>{today.drafted}</strong><span>Saved as drafts today</span></div>
        <div className={`seo-tile${today.rejected ? ' is-warning' : ''}`}><strong>{today.rejected}</strong><span>Turned away today</span></div>
      </div>
      <p className="seo-muted ab-seen">{data.state.lastSeenAt ? <>Last contact from the AI writer{data.state.client ? ` (${data.state.client})` : ''}: {prettyDate(data.state.lastSeenAt, { dateStyle: 'medium', timeStyle: 'short' })}.</> : 'The AI writer has not connected yet.'}</p>
      <div className="sec-tabs seo-tabs" role="tablist" aria-label="Auto-blog">{tabs.map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}>{label}</button>)}</div>
      {tab === 'settings' ? <SettingsTab data={data} csrfToken={csrfToken} apply={apply} /> : tab === 'connect' ? <ConnectTab data={data} csrfToken={csrfToken} apply={apply} /> : <>
        <div className="ab-filters" role="group" aria-label="Show">{filters.map(([key, label]) => <button key={key} type="button" className={filter === key ? 'active' : ''} aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}</button>)}</div>
        <div className="seo-rows">{rows.length ? rows.map((item) => <LogRow key={item.id} item={item} expanded={open === item.id} onToggle={() => setOpen(open === item.id ? '' : item.id)} />)
          : <p className="seo-empty sec-card"><Icon name="pen" />{filter === 'all' ? 'Nothing yet. Everything the AI writer publishes, drafts or has turned away will be listed here.' : 'Nothing in this list yet.'}</p>}</div>
      </>}
    </div>}
  </section>;
}
