// The admin's Leads section: one record per person who has contacted the site,
// gathered from enquiries, live chats and blog comments, with a stage, a private
// note and a spreadsheet export.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { adminRequest, prettyDate } from './api.ts';
import { AdminActionButton, AdminLoadingState } from './AdminUI.tsx';

const SOURCE_SECTION = { enquiry: 'inquiries', chat: 'chat', comment: 'comments' };
const SOURCE_OPEN = { enquiry: 'Open in Inquiries', chat: 'Open in Live chat', comment: 'Open in Comments' };

function LeadIcon({ name, size = 17 }: { name: string; size?: number }) {
  const paths = {
    download: <path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 19.5h14" />,
    chevron: <path d="m8 10 4 4 4-4" />,
    search: <><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4 4" /></>,
    mail: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m4 7 8 6 8-6" /></>,
    arrow: <path d="M5 12h14m-5-5 5 5-5 5" />,
    copy: <><rect x="8.5" y="8.5" width="11" height="11" rx="2" /><path d="M5.5 15.500v-9a2 2 0 0 1 2-2h8" /></>,
    users: <><circle cx="9" cy="8.5" r="3.3" /><path d="M2.800 19.500c.700-3.200 3.100-5.200 6.200-5.200s5.500 2 6.200 5.200M16 5.600a3.200 3.200 0 0 1 0 5.800M17.800 14.600c1.800.600 3 2.300 3.500 4.900" /></>,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

function LeadDetail({ lead, stages, csrfToken, onSaved, onNavigate }) {
  const [note, setNote] = useState(lead.note);
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState<[string, string] | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => { setNote(lead.note); setNotice(null); }, [lead.email]);
  async function save(body, key) {
    setBusy(key); setNotice(null);
    try { await adminRequest(`/leads/${encodeURIComponent(lead.email)}`, { method: 'PUT', body, csrfToken }); await onSaved(); if (key === 'note') setNotice(['ok', 'Note saved.']); }
    catch (reason) { setNotice(['error', reason.message]); }
    finally { setBusy(''); }
  }
  async function copyEmail() {
    try { await navigator.clipboard.writeText(lead.email); setCopied(true); window.setTimeout(() => setCopied(false), 1600); } catch { /* Clipboard may be blocked; the address is still visible. */ }
  }
  return <div className="lead-detail">
    <div className="lead-detail-main">
      <div className="lead-facts">
        <div><span>Email</span><p><a href={`mailto:${lead.email}`}>{lead.email}</a></p></div>
        <div><span>First contact</span><p>{prettyDate(lead.firstContactAt, { year: 'numeric', month: 'short', day: 'numeric' })}</p></div>
        <div><span>Project type</span><p>{lead.projectType || 'Not given'}</p></div>
        <div><span>Budget</span><p>{lead.budget || 'Not given'}</p></div>
        <div><span>Timeline</span><p>{lead.timeline || 'Not given'}</p></div>
        <div><span>Contact history</span><p>{[lead.enquiries && `${lead.enquiries} enquir${lead.enquiries === 1 ? 'y' : 'ies'}`, lead.chats && `${lead.chats} chat${lead.chats === 1 ? '' : 's'}`, lead.comments && `${lead.comments} comment${lead.comments === 1 ? '' : 's'}`].filter(Boolean).join(', ')}</p></div>
      </div>
      <div className="lead-actions"><a className="admin-primary" href={`mailto:${lead.email}`}><LeadIcon name="mail" size={16} />Email {lead.name.split(' ')[0]}</a><button type="button" className="admin-secondary" onClick={copyEmail}><LeadIcon name="copy" size={16} />{copied ? 'Copied' : 'Copy email'}</button></div>
      <p className="seo-label">Stage</p>
      <div className="lead-stages" role="radiogroup" aria-label={`Stage for ${lead.name}`}>{stages.map((stage) => <button key={stage.key} type="button" role="radio" aria-checked={lead.stage === stage.key} className={`is-${stage.key}${lead.stage === stage.key ? ' active' : ''}`} disabled={busy === 'stage'} onClick={() => lead.stage !== stage.key && save({ stage: stage.key }, 'stage')}>{stage.label}</button>)}</div>
      <label className="admin-field lead-note"><span>Private note</span><textarea rows={3} value={note} onChange={(event) => setNote(event.target.value)} maxLength={2000} placeholder="Only you can see this. For example: called on Monday, wants a quote by Friday." /></label>
      <div className="seo-editor-actions"><AdminActionButton className="admin-secondary" type="button" loading={busy === 'note'} loadingLabel="Saving…" disabled={note.trim() === lead.note} onClick={() => save({ note }, 'note')}>Save note</AdminActionButton>{notice && <p className={`admin-notice${notice[0] === 'error' ? ' error' : ''}`} role="status">{notice[1]}</p>}</div>
    </div>
    <div className="lead-detail-side">
      <p className="seo-label">Activity</p>
      <ol className="lead-timeline">{lead.activity.map((item) => <li key={`${item.type}-${item.id}`} className={`is-${item.type}`}>
        <div className="lead-timeline-head"><strong>{item.title}</strong><time>{prettyDate(item.at, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</time></div>
        {item.text && <p>{item.text}</p>}
        <button type="button" className="seo-link" onClick={() => onNavigate(SOURCE_SECTION[item.type])}>{SOURCE_OPEN[item.type]}</button>
      </li>)}</ol>
    </div>
  </div>;
}

export function LeadsCenter({ csrfToken, onNavigate }: { csrfToken: string; onNavigate: (section: string) => void }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [source, setSource] = useState('');
  const [stage, setStage] = useState('');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState('');
  const reload = useCallback(async () => {
    try { setData(await adminRequest('/leads')); setError(''); }
    catch (reason) { setError(reason.message); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void reload(); }, [reload]);
  const rows = useMemo(() => {
    if (!data) return [];
    const query = search.trim().toLowerCase();
    return data.leads.filter((lead) => (!source || lead.sources.includes(source)) && (!stage || lead.stage === stage)
      && (!query || `${lead.name} ${lead.email} ${lead.projectType} ${lead.latestMessage} ${lead.note}`.toLowerCase().includes(query)));
  }, [data, source, stage, search]);
  // The export uses the same filters as the list, so the file matches what is on screen.
  const exportUrl = `/api/admin/leads/export.csv?${new URLSearchParams({ ...(source ? { source } : {}), ...(stage ? { stage } : {}), ...(search.trim() ? { q: search.trim() } : {}) }).toString()}`;
  const filtered = Boolean(source || stage || search.trim());
  const stageLabel = (key) => data?.stages.find((item) => item.key === key)?.label || key;
  const sourceLabel = (key) => data?.sources.find((item) => item.key === key)?.label || key;

  // The list, filters and tiles share their styles with the SEO section.
  return <section className="admin-section seo-section leads-section">
    <div className="admin-section-heading"><div><p className="admin-kicker">PEOPLE WHO GOT IN TOUCH</p><h1>Leads</h1><p>Everyone who sent an enquiry, started a chat or left a comment, merged into one record per person.</p></div>
      <div className="leads-heading-actions"><AdminActionButton className="admin-secondary" type="button" onClick={() => { setLoading(true); void reload(); }} loading={loading && Boolean(data)} loadingLabel="Refreshing…">Refresh</AdminActionButton>{data?.leads.length ? <a className="admin-primary leads-export" href={exportUrl} download><LeadIcon name="download" size={16} />Export {filtered ? `${rows.length} shown` : 'all leads'}</a> : null}</div>
    </div>
    {error && <p className="admin-notice error" role="alert">{error}</p>}
    {!data ? <div className="sec-card"><AdminLoadingState label="Gathering leads" variant="rows" count={5} /></div> : <div className="seo-stack">
      <div className="seo-tiles leads-tiles">
        <button type="button" className="seo-tile" onClick={() => { setSource(''); setStage(''); setSearch(''); }}><strong>{data.summary.total}</strong><span>Total leads</span></button>
        <div className="seo-tile is-good"><strong>{data.summary.thisWeek}</strong><span>New this week</span></div>
        <div className={`seo-tile${data.summary.needsReply ? ' is-warning' : ''}`}><strong>{data.summary.needsReply}</strong><span>Waiting for a reply</span></div>
        <button type="button" className="seo-tile" onClick={() => setSource('enquiry')}><strong>{data.summary.bySource.enquiry}</strong><span>From enquiries</span></button>
        <button type="button" className="seo-tile" onClick={() => setSource('chat')}><strong>{data.summary.bySource.chat}</strong><span>From chats</span></button>
        <button type="button" className="seo-tile is-good" onClick={() => setStage('won')}><strong>{data.summary.byStage.won}</strong><span>Won</span></button>
      </div>

      <div className="seo-toolbar">
        <div className="seo-filters" role="tablist" aria-label="Filter by source">{[['', 'All', data.summary.total], ...data.sources.map((item) => [item.key, `${item.label === 'Enquiry' ? 'Enquiries' : `${item.label}s`}`, data.summary.bySource[item.key]])].map(([key, label, count]) => <button key={key || 'all'} type="button" role="tab" aria-selected={source === key} className={source === key ? 'active' : ''} onClick={() => setSource(key)}>{label}<em>{count}</em></button>)}</div>
        <div className="leads-toolbar-right">
          <label className="leads-stage-filter"><span className="sr-only">Filter by stage</span><select value={stage} onChange={(event) => setStage(event.target.value)}><option value="">Any stage</option>{data.stages.map((item) => <option key={item.key} value={item.key}>{item.label} ({data.summary.byStage[item.key]})</option>)}</select></label>
          <label className="seo-search"><LeadIcon name="search" size={16} /><span className="sr-only">Search leads</span><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name, email, message" /></label>
        </div>
      </div>

      <div className="seo-rows">{rows.length ? rows.map((lead) => {
        const expanded = open === lead.email;
        return <article key={lead.email} className={`seo-row sec-card lead-row${expanded ? ' is-open' : ''}`}>
          <button type="button" className="seo-row-head" aria-expanded={expanded} onClick={() => setOpen(expanded ? '' : lead.email)}>
            <span className="lead-avatar" aria-hidden="true">{lead.name.trim().charAt(0).toUpperCase() || '?'}</span>
            <span className="seo-row-main"><strong>{lead.name}{lead.needsReply && <i className="lead-flag">Needs reply</i>}</strong><small>{lead.email}{lead.latestMessage ? <> · {lead.latestMessage}</> : null}</small></span>
            <span className="lead-row-tags">{lead.sources.map((key) => <span key={key} className={`seo-kind is-${key === 'enquiry' ? 'project' : key === 'chat' ? 'post' : 'social'}`}>{sourceLabel(key)}</span>)}<span className={`lead-stage is-${lead.stage}`}>{stageLabel(lead.stage)}</span><time>{prettyDate(lead.lastContactAt, { month: 'short', day: 'numeric' })}</time></span>
            <span className="seo-row-toggle"><LeadIcon name="chevron" size={18} /></span>
          </button>
          {expanded && <div className="seo-row-body"><LeadDetail lead={lead} stages={data.stages} csrfToken={csrfToken} onSaved={reload} onNavigate={onNavigate} /></div>}
        </article>;
      }) : <p className="seo-empty sec-card"><LeadIcon name="users" />{data.leads.length ? 'No leads match these filters.' : 'No leads yet. They appear here as soon as someone sends an enquiry, starts a chat or leaves a comment.'}</p>}</div>
    </div>}
  </section>;
}
