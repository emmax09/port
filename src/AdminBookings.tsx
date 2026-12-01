// The admin's Bookings section: calls scheduled from the public site, the hours
// they can be booked in, and the Google Calendar and Google Meet connection.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { adminRequest, prettyDate } from './api.ts';
import { AdminActionButton, AdminLoadingState } from './AdminUI.tsx';

const STATUS_LABEL = { pending: 'Needs confirming', confirmed: 'Confirmed', cancelled: 'Cancelled', completed: 'Completed', no_show: 'No-show' };
const DAY_ORDER = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const GOOGLE_RESULT = {
  connected: ['ok', 'Google Calendar is connected. New bookings will be added to your calendar with a Google Meet link.'],
  declined: ['error', 'Google access was not granted, so nothing was connected.'],
  expired: ['error', 'That Google sign-in link expired. Press “Connect Google Calendar” to try again.'],
  'no-permission': ['error', 'Google did not grant ongoing access. Remove this app under your Google account’s third-party access, then connect again.'],
  failed: ['error', 'Google could not be connected. Check the client ID and secret, then try again.'],
};

function Icon({ name, size = 17 }: { name: string; size?: number }) {
  const paths = {
    video: <><rect x="3" y="6.500" width="12.500" height="11" rx="2.500" /><path d="m15.500 10.500 5-3v9l-5-3" /></>,
    mail: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m4 7 8 6 8-6" /></>,
    chevron: <path d="m8 10 4 4 4-4" />,
    check: <path d="m5 12.500 4.500 4.500L19 7.500" />,
    alert: <><path d="M12 4 2.800 19.500h18.400L12 4Z" /><path d="M12 10v4.500M12 17.200v.300" /></>,
    calendar: <><rect x="3.500" y="5" width="17" height="15.500" rx="2.500" /><path d="M3.500 10h17M8 3v4M16 3v4" /></>,
    copy: <><rect x="8.500" y="8.500" width="11" height="11" rx="2" /><path d="M5.500 15.500v-9a2 2 0 0 1 2-2h8" /></>,
    link: <path d="M10 14a4 4 0 0 0 5.700 0l3-3a4 4 0 0 0-5.700-5.700l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700l1-1" />,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

const inZone = (iso: string, timeZone: string, options: Intl.DateTimeFormatOptions) => { try { return new Intl.DateTimeFormat(undefined, { timeZone, ...options }).format(new Date(iso)); } catch { return new Intl.DateTimeFormat(undefined, options).format(new Date(iso)); } };
const timeRange = (item, zone: string) => `${inZone(item.startsAt, zone, { hour: 'numeric', minute: '2-digit' })} – ${inZone(item.endsAt, zone, { hour: 'numeric', minute: '2-digit' })}`;

function BookingRow({ item, zone, expanded, onToggle, csrfToken, reload }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState('');
  const past = new Date(item.endsAt).getTime() < Date.now();
  const active = ['pending', 'confirmed'].includes(item.status);
  async function setStatus(status: string, extra = {}) {
    setBusy(status); setError('');
    try { await adminRequest(`/bookings/${encodeURIComponent(item.id)}`, { method: 'PUT', body: { status, ...extra }, csrfToken }); setCancelling(false); setReason(''); await reload(); }
    catch (reason_) { setError(reason_.message); }
    finally { setBusy(''); }
  }
  async function remove() {
    if (!window.confirm(`Delete the booking for ${item.name}? This removes it from your records.`)) return;
    setBusy('delete'); setError('');
    try { await adminRequest(`/bookings/${encodeURIComponent(item.id)}`, { method: 'DELETE', csrfToken }); await reload(); }
    catch (reason_) { setError(reason_.message); setBusy(''); }
  }
  const theirZone = item.visitorTimezone && item.visitorTimezone !== zone ? item.visitorTimezone : '';
  return <article className={`seo-row sec-card booking-row${expanded ? ' is-open' : ''}`}>
    <button type="button" className="seo-row-head" aria-expanded={expanded} onClick={onToggle}>
      <span className="booking-date" aria-hidden="true"><small>{inZone(item.startsAt, zone, { month: 'short' })}</small><strong>{inZone(item.startsAt, zone, { day: 'numeric' })}</strong><small>{inZone(item.startsAt, zone, { weekday: 'short' })}</small></span>
      <span className="seo-row-main"><strong>{item.name}</strong><small>{timeRange(item, zone)}{item.topic ? <> · {item.topic}</> : null} · {item.email}</small></span>
      <span className="lead-row-tags">{item.meetUrl && <span className="seo-kind is-post">Meet</span>}<span className={`lead-stage booking-status is-${item.status}`}>{STATUS_LABEL[item.status]}</span></span>
      <span className="seo-row-toggle"><Icon name="chevron" size={18} /></span>
    </button>
    {expanded && <div className="seo-row-body"><div className="lead-detail">
      <div className="lead-detail-main">
        <div className="lead-facts">
          <div><span>When</span><p>{inZone(item.startsAt, zone, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}<br />{timeRange(item, zone)}</p></div>
          <div><span>Their local time</span><p>{theirZone ? <>{inZone(item.startsAt, theirZone, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}<br />{theirZone.replace(/_/g, ' ')}</> : 'Same time zone as you'}</p></div>
          <div><span>Email</span><p><a href={`mailto:${item.email}`}>{item.email}</a></p></div>
          <div><span>Phone</span><p>{item.phone ? <a href={`tel:${item.phone.replace(/[^+\d]/g, '')}`}>{item.phone}</a> : 'Not given'}</p></div>
          <div><span>Topic</span><p>{item.topic || 'Not given'}</p></div>
          <div><span>Calendar</span><p>{item.calendarStatus === 'added' ? 'In your Google Calendar' : item.calendarStatus === 'failed' ? 'Could not be added to Google Calendar' : item.calendarStatus === 'removed' ? 'Removed from Google Calendar' : 'Not in Google Calendar'}</p></div>
        </div>
        {item.notes && <><p className="seo-label">Their notes</p><p className="booking-notes">{item.notes}</p></>}
        {item.status === 'cancelled' && item.cancelReason && <><p className="seo-label">Reason given</p><p className="booking-notes">{item.cancelReason}</p></>}
        <div className="lead-actions">
          {item.meetUrl && active && <a className="admin-primary" href={item.meetUrl} target="_blank" rel="noreferrer"><Icon name="video" size={16} />Join Google Meet</a>}
          <a className="admin-secondary" href={`mailto:${item.email}`}><Icon name="mail" size={16} />Email {item.name.split(' ')[0]}</a>
        </div>
        {error && <p className="admin-notice error" role="alert">{error}</p>}
      </div>
      <div className="lead-detail-side">
        <p className="seo-label">Actions</p>
        <div className="booking-actions-list">
          {item.status === 'pending' && <AdminActionButton className="admin-primary" type="button" loading={busy === 'confirmed'} loadingLabel="Confirming…" disabled={Boolean(busy)} onClick={() => setStatus('confirmed')}>Confirm this call</AdminActionButton>}
          {item.status === 'confirmed' && past && <><AdminActionButton className="admin-primary" type="button" loading={busy === 'completed'} loadingLabel="Saving…" disabled={Boolean(busy)} onClick={() => setStatus('completed')}>Mark as completed</AdminActionButton><AdminActionButton className="admin-secondary" type="button" loading={busy === 'no_show'} loadingLabel="Saving…" disabled={Boolean(busy)} onClick={() => setStatus('no_show')}>They didn’t show up</AdminActionButton></>}
          {active && !past && !cancelling && <button type="button" className="admin-quiet danger" disabled={Boolean(busy)} onClick={() => setCancelling(true)}>Cancel this call</button>}
          {active && !past && cancelling && <div className="booking-cancel"><label className="admin-field"><span>Reason <em>optional, sent to {item.name.split(' ')[0]}</em></span><textarea rows={2} value={reason} onChange={(event) => setReason(event.target.value)} maxLength={400} placeholder="e.g. Something urgent came up. Could we find another time?" /></label><div className="booking-cancel-actions"><button type="button" className="admin-secondary" onClick={() => { setCancelling(false); setReason(''); }} disabled={Boolean(busy)}>Keep the call</button><AdminActionButton className="admin-primary is-danger" type="button" loading={busy === 'cancelled'} loadingLabel="Cancelling…" onClick={() => setStatus('cancelled', { reason })}>Cancel and email them</AdminActionButton></div></div>}
          {item.status === 'cancelled' && !past && <AdminActionButton className="admin-secondary" type="button" loading={busy === 'confirmed'} loadingLabel="Restoring…" disabled={Boolean(busy)} onClick={() => setStatus('confirmed')}>Restore this call</AdminActionButton>}
          {(!active || past) && <AdminActionButton className="admin-quiet danger" type="button" loading={busy === 'delete'} loadingLabel="Deleting…" disabled={Boolean(busy)} onClick={remove}>Delete record</AdminActionButton>}
        </div>
        <p className="seo-muted booking-meta">Booked {prettyDate(item.createdAt, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}.{item.status === 'pending' ? ' The time is held until you confirm or cancel.' : ''}</p>
      </div>
    </div></div>}
  </article>;
}

function GoogleCard({ google, csrfToken, reload, notice }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  async function connect() {
    setBusy('connect'); setError('');
    try { const result = await adminRequest('/bookings/google/connect', { method: 'POST', body: {}, csrfToken }); window.location.assign(result.url); }
    catch (reason) { setError(reason.message); setBusy(''); }
  }
  async function disconnect() {
    if (!window.confirm('Disconnect Google Calendar? Existing events stay in your calendar, but new bookings will no longer be added or get a Meet link.')) return;
    setBusy('disconnect'); setError('');
    try { await adminRequest('/bookings/google/disconnect', { method: 'POST', body: {}, csrfToken }); await reload(); }
    catch (reason) { setError(reason.message); }
    finally { setBusy(''); }
  }
  async function copy() { try { await navigator.clipboard.writeText(google.redirectUri); setCopied(true); window.setTimeout(() => setCopied(false), 1600); } catch { /* The address is visible to copy by hand. */ } }
  return <section className="sec-card">
    <div className="seo-card-head has-action"><div><h3>Google Calendar and Google Meet</h3><p>When connected, every confirmed booking is added to your Google Calendar with a Meet link, the visitor gets Google’s invitation and reminders, and times you are already busy are hidden from the booking form.</p></div><span className={`lab-mode${google.connected ? ' is-ai' : ''}`}><i />{google.connected ? 'Connected' : 'Not connected'}</span></div>
    {notice && <p className={`seo-callout ${notice[0] === 'ok' ? 'is-good' : 'is-warn'}`}><Icon name={notice[0] === 'ok' ? 'check' : 'alert'} />{notice[1]}</p>}
    {google.lastError && !google.connected && <p className="seo-callout is-warn"><Icon name="alert" />{google.lastError}</p>}
    {error && <p className="admin-notice error" role="alert">{error}</p>}
    {google.connected ? <div className="booking-google-row"><p>Connected as <strong>{google.account || 'your Google account'}</strong>{google.connectedAt ? <> since {prettyDate(google.connectedAt, { year: 'numeric', month: 'short', day: 'numeric' })}</> : null}.</p><AdminActionButton className="admin-secondary" type="button" loading={busy === 'disconnect'} loadingLabel="Disconnecting…" onClick={disconnect}>Disconnect</AdminActionButton></div>
      : google.configured ? <div className="booking-google-row"><p>Your Google details are in place. Sign in with the Google account whose calendar should receive bookings.</p><AdminActionButton className="admin-primary" type="button" loading={busy === 'connect'} loadingLabel="Opening Google…" onClick={connect}><Icon name="link" size={16} />Connect Google Calendar</AdminActionButton></div>
      : <div className="booking-google-setup">
        <p><strong>One-time setup.</strong> Google requires each site to register itself before it can use a calendar. It takes about ten minutes:</p>
        <ol>
          <li>Open <a href="https://console.cloud.google.com/" target="_blank" rel="noreferrer">console.cloud.google.com</a>, create a project, and enable the <strong>Google Calendar API</strong>.</li>
          <li>Under <strong>OAuth consent screen</strong>, choose “External”, add your own Google address as a test user, and save.</li>
          <li>Under <strong>Credentials</strong>, create an <strong>OAuth client ID</strong> of type “Web application” and add this as an authorised redirect URI:<span className="booking-uri"><code>{google.redirectUri}</code><button type="button" className="admin-quiet" onClick={copy}><Icon name="copy" size={14} />{copied ? 'Copied' : 'Copy'}</button></span></li>
          <li>Put the client ID and client secret in the site’s <code>.env</code> file as <code>GOOGLE_CLIENT_ID</code> and <code>GOOGLE_CLIENT_SECRET</code>, restart the site, then come back here and press Connect.</li>
        </ol>
        <p className="seo-muted">Bookings work without this. They are saved here and both of you are emailed, just without a calendar event or a Meet link.</p>
      </div>}
  </section>;
}

function SettingsTab({ data, csrfToken, reload, googleNotice }) {
  const [form, setForm] = useState(() => ({ ...data.settings, topicsText: data.settings.topics.join('\n') }));
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<[string, string] | null>(null);
  const zones = useMemo(() => { try { return (Intl as any).supportedValuesOf('timeZone') as string[]; } catch { return [data.settings.timezone, 'UTC']; } }, [data.settings.timezone]);
  const set = (key: string, value: unknown) => { setForm((current) => ({ ...current, [key]: value })); setNotice(null); };
  const setDay = (day: string, range: string[] | null) => setForm((current) => ({ ...current, hours: { ...current.hours, [day]: range ? [range] : [] } }));
  async function save(event) {
    event.preventDefault(); setBusy(true); setNotice(null);
    try {
      const { topicsText, ...rest } = form;
      const saved = await adminRequest('/bookings/settings', { method: 'PUT', body: { ...rest, topics: topicsText.split('\n').map((item) => item.trim()).filter(Boolean) }, csrfToken });
      setForm({ ...saved, topicsText: saved.topics.join('\n') }); await reload(); setNotice(['ok', 'Booking settings saved.']);
    } catch (reason) { setNotice(['error', reason.message]); }
    finally { setBusy(false); }
  }
  return <div className="seo-stack">
    <GoogleCard google={data.google} csrfToken={csrfToken} reload={reload} notice={googleNotice} />
    <form className="seo-stack" onSubmit={save}>
      <section className="sec-card">
        <div className="seo-card-head"><h3>The call</h3><p>What visitors see when they press “Schedule a call” on your site.</p></div>
        <div className="note-toggles booking-toggles">
          <label className="note-toggle"><span><strong>Accept bookings</strong><small>Shows the “Schedule a call” button on your site. Switch off while you are away.</small></span><span className={`sec-switch${form.enabled ? ' is-on' : ''}`}><input type="checkbox" role="switch" checked={form.enabled} onChange={(event) => set('enabled', event.target.checked)} aria-label="Accept bookings" /><span aria-hidden="true" /></span></label>
          <label className="note-toggle"><span><strong>Confirm automatically</strong><small>On: a booking is confirmed at once. Off: each one waits for you to approve it.</small></span><span className={`sec-switch${form.autoConfirm ? ' is-on' : ''}`}><input type="checkbox" role="switch" checked={form.autoConfirm} onChange={(event) => set('autoConfirm', event.target.checked)} aria-label="Confirm bookings automatically" /><span aria-hidden="true" /></span></label>
        </div>
        <div className="booking-settings-grid">
          <label className="admin-field"><span>Name of the call</span><input value={form.title} onChange={(event) => set('title', event.target.value)} maxLength={80} required /></label>
          <label className="admin-field"><span>Length</span><select value={form.duration} onChange={(event) => set('duration', Number(event.target.value))}>{[15, 20, 30, 45, 60, 90, 120].map((value) => <option key={value} value={value}>{value} minutes</option>)}</select></label>
          <label className="admin-field is-wide"><span>Short description</span><textarea rows={2} value={form.intro} onChange={(event) => set('intro', event.target.value)} maxLength={400} /></label>
          <label className="admin-field is-wide"><span>Topics visitors can choose <em>one per line</em></span><textarea rows={4} value={form.topicsText} onChange={(event) => set('topicsText', event.target.value)} /></label>
        </div>
      </section>
      <section className="sec-card">
        <div className="seo-card-head"><h3>When you can be booked</h3><p>Visitors see these hours converted to their own time zone.</p></div>
        <div className="booking-settings-grid">
          <label className="admin-field"><span>Your time zone</span><select value={form.timezone} onChange={(event) => set('timezone', event.target.value)}>{zones.map((zone) => <option key={zone} value={zone}>{zone.replace(/_/g, ' ')}</option>)}</select></label>
          <label className="admin-field"><span>Gap between calls</span><select value={form.buffer} onChange={(event) => set('buffer', Number(event.target.value))}>{[0, 5, 10, 15, 30, 45, 60].map((value) => <option key={value} value={value}>{value ? `${value} minutes` : 'No gap'}</option>)}</select></label>
          <label className="admin-field"><span>Earliest someone can book</span><select value={form.minNoticeHours} onChange={(event) => set('minNoticeHours', Number(event.target.value))}>{[[0, 'Right away'], [2, '2 hours ahead'], [4, '4 hours ahead'], [12, '12 hours ahead'], [24, '1 day ahead'], [48, '2 days ahead'], [72, '3 days ahead']].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <label className="admin-field"><span>How far ahead</span><select value={form.maxDaysAhead} onChange={(event) => set('maxDaysAhead', Number(event.target.value))}>{[7, 14, 21, 30, 45, 60, 90].map((value) => <option key={value} value={value}>Up to {value} days</option>)}</select></label>
        </div>
        <div className="booking-hours">{DAY_ORDER.map((day) => { const range = form.hours[day]?.[0]; return <div className={`booking-hours-row${range ? '' : ' is-off'}`} key={day}>
          <label className="booking-hours-day"><span className={`sec-switch${range ? ' is-on' : ''}`}><input type="checkbox" role="switch" checked={Boolean(range)} onChange={(event) => setDay(day, event.target.checked ? ['09:00', '17:00'] : null)} aria-label={`Available on ${data.days[day]}`} /><span aria-hidden="true" /></span><strong>{data.days[day]}</strong></label>
          {range ? <div className="booking-hours-times"><input type="time" value={range[0]} onChange={(event) => setDay(day, [event.target.value, range[1]])} aria-label={`${data.days[day]} start`} required /><span>to</span><input type="time" value={range[1]} onChange={(event) => setDay(day, [range[0], event.target.value])} aria-label={`${data.days[day]} end`} required /></div> : <span className="seo-muted">Not available</span>}
        </div>; })}</div>
      </section>
      <div className="seo-save"><AdminActionButton className="admin-primary" type="submit" loading={busy} loadingLabel="Saving…">Save booking settings</AdminActionButton>{notice && <p className={`admin-notice${notice[0] === 'error' ? ' error' : ''}`} role="status">{notice[1]}</p>}</div>
    </form>
  </div>;
}

export function BookingsCenter({ csrfToken }: { csrfToken: string }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState('');
  // Coming back from Google lands here with the outcome in the address.
  const [googleNotice] = useState<[string, string] | null>(() => {
    const result = new URLSearchParams(window.location.search).get('google');
    if (!result) return null;
    window.history.replaceState(null, '', window.location.pathname);
    return (GOOGLE_RESULT[result] as [string, string]) || null;
  });
  const [tab, setTab] = useState(googleNotice ? 'settings' : 'upcoming');
  const reload = useCallback(async () => {
    try { setData(await adminRequest('/bookings')); setError(''); }
    catch (reason) { setError(reason.message); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void reload(); }, [reload]);

  const groups = useMemo(() => {
    const now = Date.now();
    const items = data?.items || [];
    const active = (item) => ['pending', 'confirmed'].includes(item.status);
    return {
      upcoming: items.filter((item) => active(item) && new Date(item.endsAt).getTime() >= now).sort((a, b) => (a.startsAt < b.startsAt ? -1 : 1)),
      past: items.filter((item) => item.status !== 'cancelled' && (!active(item) || new Date(item.endsAt).getTime() < now)),
      cancelled: items.filter((item) => item.status === 'cancelled'),
    };
  }, [data]);
  const zone = data?.settings.timezone || 'UTC';
  const tabs: [string, string, number | null][] = [['upcoming', 'Upcoming', groups.upcoming.length], ['past', 'Past', groups.past.length], ['cancelled', 'Cancelled', groups.cancelled.length], ['settings', 'Settings', null]];
  const rows = tab === 'settings' ? [] : groups[tab];
  const needsAction = groups.past.filter((item) => item.status === 'confirmed').length;

  return <section className="admin-section seo-section leads-section bookings-section">
    <div className="admin-section-heading"><div><p className="admin-kicker">SCHEDULED CALLS</p><h1>Bookings</h1><p>Calls people have scheduled from your site, and the hours they can book.</p></div><AdminActionButton className="admin-secondary" type="button" onClick={() => { setLoading(true); void reload(); }} loading={loading && Boolean(data)} loadingLabel="Refreshing…">Refresh</AdminActionButton></div>
    {error && <p className="admin-notice error" role="alert">{error}</p>}
    {!data ? <div className="sec-card"><AdminLoadingState label="Loading bookings" variant="rows" count={4} /></div> : <div className="seo-stack">
      {!data.settings.enabled && <p className="seo-callout is-warn"><Icon name="alert" />Bookings are switched off, so the “Schedule a call” button is hidden on your site. Turn them on under Settings.</p>}
      <div className="seo-tiles leads-tiles bookings-tiles">
        <button type="button" className="seo-tile" onClick={() => setTab('upcoming')}><strong>{data.summary.upcoming}</strong><span>Upcoming calls</span></button>
        <div className="seo-tile is-good"><strong>{data.summary.thisWeek}</strong><span>In the next 7 days</span></div>
        <button type="button" className={`seo-tile${data.summary.pending ? ' is-warning' : ''}`} onClick={() => setTab('upcoming')}><strong>{data.summary.pending}</strong><span>Need confirming</span></button>
        <button type="button" className="seo-tile" onClick={() => setTab('past')}><strong>{data.summary.completed}</strong><span>Completed</span></button>
      </div>
      {data.summary.next && tab !== 'settings' && <div className="sec-card booking-next"><span className="booking-next-icon" aria-hidden="true"><Icon name="calendar" size={22} /></span><div><p className="seo-label">Next call</p><strong>{data.summary.next.name}</strong><span>{inZone(data.summary.next.startsAt, zone, { weekday: 'long', day: 'numeric', month: 'long' })}, {timeRange(data.summary.next, zone)}{data.summary.next.topic ? ` · ${data.summary.next.topic}` : ''}</span></div>{data.summary.next.meetUrl && <a className="admin-primary" href={data.summary.next.meetUrl} target="_blank" rel="noreferrer"><Icon name="video" size={16} />Join Google Meet</a>}</div>}
      <div className="sec-tabs seo-tabs" role="tablist" aria-label="Bookings">{tabs.map(([key, label, count]) => <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}>{label}{count ? <em>{count}</em> : null}</button>)}</div>
      {tab === 'settings' ? <SettingsTab data={data} csrfToken={csrfToken} reload={reload} googleNotice={googleNotice} /> : <>
        {tab === 'past' && needsAction > 0 && <p className="seo-callout"><Icon name="alert" />{needsAction} past call{needsAction === 1 ? '' : 's'} still marked as confirmed. Open {needsAction === 1 ? 'it' : 'each'} to record whether it happened.</p>}
        <div className="seo-rows">{rows.length ? rows.map((item) => <BookingRow key={item.id} item={item} zone={zone} expanded={open === item.id} onToggle={() => setOpen(open === item.id ? '' : item.id)} csrfToken={csrfToken} reload={reload} />)
          : <p className="seo-empty sec-card"><Icon name="calendar" />{tab === 'upcoming' ? 'No upcoming calls. New bookings appear here the moment someone schedules one.' : tab === 'past' ? 'No past calls yet.' : 'No cancelled calls.'}</p>}</div>
        {rows.length > 0 && <p className="seo-muted">Times are shown in your time zone, {zone.replace(/_/g, ' ')}.</p>}
      </>}
    </div>}
  </section>;
}
