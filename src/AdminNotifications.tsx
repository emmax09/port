import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { adminRequest, prettyDate } from './api.ts';
import { AdminActionButton, AdminLoadingState } from './AdminUI.tsx';
import { timeAgo } from './AdminSecurity.tsx';

/* ------------------------------------------------------------------ look and feel per type */

const typeStyle = {
  inquiry: { tone: 'blue', icon: 'mail', label: 'Enquiry' },
  chat_started: { tone: 'green', icon: 'chat', label: 'New chat' },
  chat_handoff: { tone: 'red', icon: 'hand', label: 'Wants you' },
  chat_message: { tone: 'green', icon: 'chat', label: 'Live chat' },
  comment: { tone: 'amber', icon: 'comment', label: 'Comment' },
  security: { tone: 'red', icon: 'shield', label: 'Security' },
  signin: { tone: 'neutral', icon: 'login', label: 'Sign-in' },
};
const emailLabels = { sent: 'Emailed', queued: 'Sending email…', failed: 'Email failed', grouped: 'Included in an earlier email', off: '', not_configured: '', no_recipient: '', skipped: '' };

export function NoteIcon({ name, size = 18 }) {
  const paths = {
    bell: <><path d="M6 9a6 6 0 1 1 12 0c0 6.5 2.5 8 2.5 8h-17S6 15.5 6 9Z" /><path d="M10 20.5a2.2 2.2 0 0 0 4 0" /></>,
    mail: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m4 7 8 6 8-6" /></>,
    chat: <><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H6l-2.5 1.5.8-4A7.5 7.5 0 1 1 20 11.5Z" /></>,
    hand: <><path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V11M11 10V4.5a1.5 1.5 0 0 1 3 0V11M14 10.5V6a1.5 1.5 0 0 1 3 0v7.5a7 7 0 0 1-7 7h-.5a6 6 0 0 1-4.8-2.4L3 15.5a1.6 1.6 0 0 1 2.4-2.1L8 15.5" /></>,
    comment: <><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H6l-2.5 1.5.8-4A7.5 7.5 0 1 1 20 11.5Z" /><path d="M8 10h8M8 13.5h5" /></>,
    shield: <><path d="M12 3 4.5 6v5.5c0 4.5 3.2 8.4 7.5 9.5 4.3-1.1 7.5-5 7.5-9.5V6L12 3Z" /><path d="M12 9v4M12 16h.01" /></>,
    login: <><path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4" /><path d="M10 16l4-4-4-4M14 12H4" /></>,
    check: <><path d="m5 12.5 4.5 4.5L19 7.5" /></>,
    trash: <><path d="M4.5 7h15M10 11v6M14 11v6M6 7l1 12.5a1.5 1.5 0 0 0 1.5 1.5h7a1.5 1.5 0 0 0 1.5-1.5L18 7M9 7V4.5h6V7" /></>,
    send: <><path d="M21 3 10 14M21 3l-7 18-4-7-7-4 18-7Z" /></>,
    x: <><path d="M6 6l12 12M18 6 6 18" /></>,
  };
  return <svg className="admin-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{paths[name] || paths.bell}</svg>;
}

/* ------------------------------------------------------------------ live feed (polling) */

export function useNotificationFeed() {
  const [summary, setSummary] = useState({ unread: 0, latest: [] });
  const [toasts, setToasts] = useState([]);
  const seen = useRef<Set<string> | null>(null);
  const refresh = useCallback(async () => {
    try {
      const result = await adminRequest('/notifications/summary');
      setSummary(result);
      const ids = new Set<string>(result.latest.map((item) => item.id));
      if (seen.current) {
        const fresh = result.latest.filter((item) => !seen.current.has(item.id) && !item.readAt).slice(0, 3);
        if (fresh.length) setToasts((current) => [...fresh.reverse(), ...current].slice(0, 3));
      }
      seen.current = new Set([...(seen.current || []), ...ids]);
    } catch { /* Offline for a moment; the next poll catches up. */ }
  }, []);
  useEffect(() => {
    void refresh();
    const interval = window.setInterval(() => { if (document.visibilityState === 'visible') void refresh(); }, 10000);
    const onFocus = () => void refresh();
    window.addEventListener('focus', onFocus);
    return () => { window.clearInterval(interval); window.removeEventListener('focus', onFocus); };
  }, [refresh]);
  // Unread count in the browser tab title.
  useEffect(() => {
    const base = 'Admin · codecSTUDIO';
    document.title = summary.unread ? `(${summary.unread}) ${base}` : base;
  }, [summary.unread]);
  // Toasts fade away on their own.
  useEffect(() => {
    if (!toasts.length) return undefined;
    const timer = window.setTimeout(() => setToasts((current) => current.slice(0, -1)), 7000);
    return () => window.clearTimeout(timer);
  }, [toasts]);
  const dismissToast = (id) => setToasts((current) => current.filter((item) => item.id !== id));
  return { summary, setSummary, refresh, toasts, dismissToast };
}

async function markRead(csrfToken, body) {
  return adminRequest('/notifications/read', { method: 'POST', body, csrfToken });
}

function NotificationRow({ item, onOpen, compact = false }) {
  const style = typeStyle[item.type] || typeStyle.signin;
  return <button type="button" className={`note-row${item.readAt ? '' : ' is-unread'}${compact ? ' is-compact' : ''}`} onClick={() => onOpen(item)}>
    <span className={`note-icon is-${style.tone}`}><NoteIcon name={style.icon} /></span>
    <span className="note-main">
      <strong>{item.title}</strong>
      {item.body && <small>{item.body}</small>}
      <em><span className={`note-tag is-${style.tone}`}>{style.label}</span><time dateTime={item.createdAt} title={new Date(item.createdAt).toLocaleString()}>{timeAgo(item.createdAt)}</time>{!compact && emailLabels[item.emailStatus] ? <span className={`note-email is-${item.emailStatus}`} title={item.emailError || ''}>{emailLabels[item.emailStatus]}</span> : null}</em>
    </span>
    {!item.readAt && <i className="note-dot" aria-label="Unread" />}
  </button>;
}

/* ------------------------------------------------------------------ header bell */

export function NotificationBell({ feed, csrfToken, onOpenSection, onViewAll }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (event) => { if (event.type === 'keydown' ? event.key === 'Escape' : !wrap.current?.contains(event.target)) setOpen(false); };
    document.addEventListener('mousedown', close); document.addEventListener('keydown', close);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close); };
  }, [open]);
  async function openItem(item) {
    setOpen(false);
    if (!item.readAt) { try { feed.setSummary(await markRead(csrfToken, { ids: [item.id] })); } catch { /* still navigate */ } }
    onOpenSection(item.section || 'notifications');
  }
  const unread = feed.summary.unread;
  return <div className="note-bell" ref={wrap}>
    <button type="button" className={`admin-top-action note-bell-button${unread ? ' has-unread' : ''}`} aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'} aria-haspopup="dialog" aria-expanded={open} title="Notifications" onClick={() => { setOpen(!open); if (!open) void feed.refresh(); }}>
      <NoteIcon name="bell" size={19} />{unread > 0 && <b className="note-badge">{unread > 99 ? '99+' : unread}</b>}
    </button>
    {open && <div className="note-popover" role="dialog" aria-label="Notifications">
      <div className="note-popover-head"><strong>Notifications</strong>{unread > 0 && <button type="button" className="admin-inline-link" onClick={async () => feed.setSummary(await markRead(csrfToken, { all: true }))}>Mark all as read</button>}</div>
      <div className="note-popover-list">{feed.summary.latest.length ? feed.summary.latest.map((item) => <NotificationRow key={item.id} item={item} onOpen={openItem} compact />) : <div className="note-empty is-small"><NoteIcon name="bell" /><p>You’re all caught up.</p></div>}</div>
      <button type="button" className="note-popover-foot" onClick={() => { setOpen(false); onViewAll(); }}>View all notifications →</button>
    </div>}
  </div>;
}

export function NotificationToasts({ feed, csrfToken, onOpenSection }) {
  if (!feed.toasts.length) return null;
  return <div className="note-toasts" aria-live="polite">{feed.toasts.map((item) => {
    const style = typeStyle[item.type] || typeStyle.signin;
    return <div className="note-toast" key={item.id}>
      <span className={`note-icon is-${style.tone}`}><NoteIcon name={style.icon} /></span>
      <button type="button" className="note-toast-body" onClick={async () => { feed.dismissToast(item.id); try { feed.setSummary(await markRead(csrfToken, { ids: [item.id] })); } catch { /* ignore */ } onOpenSection(item.section || 'notifications'); }}>
        <strong>{item.title}</strong>{item.body && <small>{item.body}</small>}
      </button>
      <button type="button" className="note-toast-close" aria-label="Dismiss" onClick={() => feed.dismissToast(item.id)}><NoteIcon name="x" size={15} /></button>
    </div>;
  })}</div>;
}

/* ------------------------------------------------------------------ notifications page */

const filters = [['all', 'All'], ['unread', 'Unread'], ['inquiries', 'Enquiries'], ['chats', 'Chats'], ['comments', 'Comments'], ['security', 'Security']];

function dayLabel(value) {
  const date = new Date(value); const today = new Date(); today.setHours(0, 0, 0, 0);
  const day = new Date(date); day.setHours(0, 0, 0, 0);
  const diff = Math.round((today.getTime() - day.getTime()) / 86400000);
  return diff === 0 ? 'Today' : diff === 1 ? 'Yesterday' : prettyDate(value, { weekday: 'long', month: 'long', day: 'numeric' });
}

export function NotificationsPage({ csrfToken, feed, onOpenSection }) {
  const [filter, setFilter] = useState('all');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const load = useCallback(() => adminRequest(`/notifications?filter=${filter}`).then((result) => { setData(result); setError(''); }).catch((reason) => setError(reason.message)), [filter]);
  useEffect(() => { void load(); }, [load, feed.summary.unread, feed.summary.latest[0]?.id]);
  async function openItem(item) {
    if (!item.readAt) { try { feed.setSummary(await markRead(csrfToken, { ids: [item.id] })); } catch { /* still open */ } }
    onOpenSection(item.section || 'overview');
  }
  async function act(kind) {
    setBusy(kind);
    try {
      const result = kind === 'read' ? await markRead(csrfToken, { all: true }) : await adminRequest('/notifications/delete', { method: 'POST', body: { read: true }, csrfToken });
      feed.setSummary(result); await load();
    } catch (reason) { setError(reason.message); }
    finally { setBusy(''); }
  }
  const groups = useMemo(() => {
    const out = [];
    for (const item of data?.items || []) { const label = dayLabel(item.createdAt); if (out[out.length - 1]?.[0] !== label) out.push([label, []]); out[out.length - 1][1].push(item); }
    return out;
  }, [data]);
  return <section className="admin-section note-page">
    <div className="admin-section-heading"><div><p className="admin-kicker">STAY IN THE LOOP</p><h1>Notifications</h1><p>Every enquiry, chat, comment and security event, as it happens. Choose what also arrives by email below.</p></div>
      <div className="act-heading-actions"><AdminActionButton className="admin-secondary" type="button" loading={busy === 'clear'} loadingLabel="Clearing…" disabled={!data?.counts?.all || data.counts.all === data.counts.unread} onClick={() => act('clear')}>Clear read</AdminActionButton><AdminActionButton className="admin-primary" type="button" loading={busy === 'read'} loadingLabel="Updating…" disabled={!data?.counts?.unread} onClick={() => act('read')}><NoteIcon name="check" size={16} />Mark all as read</AdminActionButton></div></div>
    <div className="note-layout">
      <div className="admin-card sec-card note-feed">
        <div className="sec-filter act-filter note-filter" role="group" aria-label="Filter notifications">{filters.map(([key, label]) => <button key={key} type="button" className={filter === key ? 'active' : ''} aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}<span>{data?.counts?.[key] ?? 0}</span></button>)}</div>
        {error && <p className="admin-notice error">{error}</p>}
        {!data ? <AdminLoadingState label="Loading notifications" variant="rows" count={5} /> : groups.length ? groups.map(([label, items]) => <section className="note-day" key={label}><h3 className="act-day-label"><span>{label}</span></h3><div className="note-list">{items.map((item) => <NotificationRow key={item.id} item={item} onOpen={openItem} />)}</div></section>)
          : <div className="note-empty"><NoteIcon name="bell" size={22} /><strong>{filter === 'unread' ? 'You’re all caught up' : 'Nothing here yet'}</strong><small>New enquiries, chats, comments and security alerts will appear here the moment they happen.</small></div>}
      </div>
      <EmailAlertsCard csrfToken={csrfToken} />
    </div>
  </section>;
}

function EmailAlertsCard({ csrfToken }) {
  const [settings, setSettings] = useState(null);
  const [recipients, setRecipients] = useState('');
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState<[string, string] | null>(null);
  useEffect(() => { adminRequest('/notifications/settings').then((result) => { setSettings(result); setRecipients(result.recipients.join(', ')); }).catch((reason) => setNotice(['error', reason.message])); }, []);
  if (!settings) return <div className="admin-card sec-card note-settings"><AdminLoadingState label="Loading email settings" variant="rows" count={3} /></div>;
  const list = recipients.split(/[,;\s]+/).map((item) => item.trim()).filter(Boolean);
  const dirty = list.join(',') !== settings.recipients.join(',');
  async function save(next = {}) {
    setBusy('save'); setNotice(null);
    try {
      const result = await adminRequest('/notifications/settings', { method: 'PUT', body: { recipients: list, email: settings.email, ...next }, csrfToken });
      setSettings((current) => ({ ...current, ...result })); setRecipients(result.recipients.join(', '));
      setNotice(['ok', 'Email alert settings saved.']);
    } catch (reason) { setNotice(['error', reason.message]); }
    finally { setBusy(''); }
  }
  async function test() {
    setBusy('test'); setNotice(null);
    try { const result = await adminRequest('/notifications/test', { method: 'POST', body: {}, csrfToken }); setNotice(['ok', `Test email sent to ${result.sentTo.join(', ')}. Check your inbox (and spam folder).`]); }
    catch (reason) { setNotice(['error', reason.message]); }
    finally { setBusy(''); }
  }
  const mail = settings.mail;
  return <aside className="admin-card sec-card note-settings">
    <div className="note-settings-head"><h2>Email alerts</h2><span className={`lab-mode${mail.configured ? ' is-ai' : ''}`}><i />{mail.configured ? 'Connected' : 'Not connected'}</span></div>
    <p className="note-settings-copy">{mail.configured ? <>Sending through <strong>{mail.provider === 'resend' ? 'Resend' : mail.host}</strong> as <strong>{mail.from}</strong>.</> : mail.missing === 'RESEND_FROM' ? <>Your Resend key is set. Add <code>RESEND_FROM</code> (a sender on your verified domain) to the server’s <code>.env</code> file and restart the site.</> : <>To send emails, add <code>RESEND_API_KEY</code> and <code>RESEND_FROM</code> from your Resend account to the server’s <code>.env</code> file, then restart the site. Notifications still appear here in the meantime.</>}</p>
    <label className="admin-field"><span>Send alerts to</span><input type="text" inputMode="email" value={recipients} onChange={(event) => setRecipients(event.target.value)} placeholder="you@example.com" autoComplete="email" /><small>Separate up to 5 addresses with commas.</small></label>
    <div className="note-toggles">{settings.types.map((type) => <label className="note-toggle" key={type.key}>
      <span><strong>{type.label}</strong><small>{type.hint}</small></span>
      <span className={`sec-switch${settings.email[type.key] ? ' is-on' : ''}`}><input type="checkbox" role="switch" checked={Boolean(settings.email[type.key])} onChange={(event) => { const email = { ...settings.email, [type.key]: event.target.checked }; setSettings((current) => ({ ...current, email })); void save({ email }); }} aria-label={`Email me about ${type.label.toLowerCase()}`} /><span aria-hidden="true" /></span>
    </label>)}
      <label className="note-toggle">
        <span><strong>Auto-reply to enquiries</strong><small>Visitors get a branded email confirming their enquiry was received.</small></span>
        <span className={`sec-switch${settings.autoReply ? ' is-on' : ''}`}><input type="checkbox" role="switch" checked={Boolean(settings.autoReply)} onChange={(event) => { const autoReply = event.target.checked; setSettings((current) => ({ ...current, autoReply })); void save({ autoReply }); }} aria-label="Send visitors a confirmation email when they submit an enquiry" /><span aria-hidden="true" /></span>
      </label>
    </div>
    <div className="note-settings-actions">
      <AdminActionButton className="admin-primary" type="button" loading={busy === 'save'} loadingLabel="Saving…" disabled={!dirty} onClick={() => save()}>Save addresses</AdminActionButton>
      <AdminActionButton className="admin-secondary" type="button" loading={busy === 'test'} loadingLabel="Sending…" disabled={!mail.configured || !settings.recipients.length || dirty} onClick={test}><NoteIcon name="send" size={15} />Send test email</AdminActionButton>
    </div>
    {notice && <p className={`admin-notice${notice[0] === 'error' ? ' error' : ''}`} role="status">{notice[1]}</p>}
  </aside>;
}
