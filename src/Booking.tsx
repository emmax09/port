// "Schedule a call" on the public site: links that lead to the booking page (/book),
// and the page itself. Step 1 picks a day and a time (shown in the visitor's own
// time zone), step 2 takes their details, step 3 confirms the call.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiRequest } from './api.ts';
import { ProcessOverlay, checkEmail, checkName, useProcess } from './ProcessOverlay.tsx';
import { ArrivalReveal, coverClick } from './Preloader.tsx';

const OPENING = 'Opening the calendar';
const pause = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

type BookingInfo = { enabled: boolean; title: string; intro: string; duration: number; timezone: string; topics: string[]; maxDaysAhead: number; meet: boolean };
export const BOOKING_PATH = '/book';

// The booking details are fetched once and shared by every link on the page.
let infoRequest: Promise<BookingInfo | null> | null = null;
const loadInfo = () => (infoRequest ||= apiRequest('/public/booking').then((value) => value as BookingInfo).catch(() => null));

/** undefined while loading, null when it could not be loaded. */
export function useBookingInfo() {
  const [info, setInfo] = useState<BookingInfo | null | undefined>(undefined);
  useEffect(() => { let active = true; void loadInfo().then((value) => { if (active) setInfo(value); }); return () => { active = false; }; }, []);
  return info;
}

const CalendarIcon = ({ size = 18 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3.500" y="5" width="17" height="15.500" rx="2.500" /><path d="M3.500 10h17M8 3v4M16 3v4" /></svg>;
const VideoIcon = ({ size = 17 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="6.500" width="12.500" height="11" rx="2.500" /><path d="m15.500 10.500 5-3v9l-5-3" /></svg>;
const ClockIcon = ({ size = 17 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.500" /><path d="M12 7.500V12l3 2" /></svg>;
const GlobeIcon = ({ size = 17 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.500" /><path d="M3.500 12h17M12 3.500c2.500 2.600 2.500 14.400 0 17M12 3.500c-2.500 2.600-2.500 14.400 0 17" /></svg>;
const TagIcon = ({ size = 17 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12.500 4.500 4.500L19 7.500" /></svg>;
const Chevron = ({ back = false }) => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.200" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={back ? 'm14.500 6-6 6 6 6' : 'm9.500 6 6 6-6 6'} /></svg>;

/** A link to the booking page. Renders nothing while booking is switched off. */
export function BookingButton({ className = '', children = null }: { className?: string; children?: React.ReactNode }) {
  const info = useBookingInfo();
  if (!info?.enabled) return null;
  return <a className={`booking-button ${className}`.trim()} href={BOOKING_PATH} onClick={coverClick(BOOKING_PATH, OPENING)} data-cursor="Book"><CalendarIcon />{children || 'Schedule a call'}</a>;
}

/** The invitation shown beside the contact form. */
export function BookingCallout() {
  const info = useBookingInfo();
  if (!info?.enabled) return null;
  return <aside className="booking-callout" aria-label="Schedule a call">
    <span className="booking-callout-icon" aria-hidden="true"><CalendarIcon size={22} /></span>
    <div className="booking-callout-copy"><strong>Prefer to talk it through?</strong><p>Book a free {info.duration}-minute {info.title.toLowerCase()}{info.meet ? ' on Google Meet' : ''}. Pick a time that suits you.</p></div>
    <a className="booking-callout-button" href={BOOKING_PATH} onClick={coverClick(BOOKING_PATH, OPENING)} data-cursor="Book">Schedule a call<span aria-hidden="true">→</span></a>
  </aside>;
}

const zoneOf = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; } };
const dayKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const monthKey = (date: Date) => dayKey(date).slice(0, 7);
const timeLabel = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const longDate = (iso: string) => new Date(iso).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
// Monday-first weekday names in the visitor's language (1 January 2024 was a Monday).
const WEEKDAYS = Array.from({ length: 7 }, (_, index) => new Date(2024, 0, 1 + index).toLocaleDateString([], { weekday: 'short' }));

/** The booking page at /book. */
export function BookingPage({ tone = 'dark' }: { tone?: 'light' | 'dark' }) {
  const info = useBookingInfo();
  const [step, setStep] = useState<'time' | 'details' | 'done'>('time');
  const [slots, setSlots] = useState<string[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [day, setDay] = useState('');
  const [month, setMonth] = useState('');
  const [slot, setSlot] = useState('');
  const [form, setForm] = useState({ name: '', email: '', phone: '', topic: '', notes: '', website: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [result, setResult] = useState<any>(null);
  const [busy, setBusy] = useState('');
  const { process, run } = useProcess();
  const panelRef = useRef<HTMLElement | null>(null);
  const zone = useMemo(zoneOf, []);

  const loadSlots = useCallback(async () => {
    setSlots(null); setLoadError('');
    try {
      const data = await apiRequest('/public/booking/slots');
      const list: string[] = Array.isArray(data.slots) ? data.slots : [];
      setSlots(list);
      const first = list[0] ? dayKey(new Date(list[0])) : '';
      setDay((current) => (current && list.some((item) => dayKey(new Date(item)) === current) ? current : first));
      setMonth((current) => current || first.slice(0, 7));
    } catch (error: any) { setLoadError(error?.message || 'The open times could not be loaded. Please try again.'); setSlots([]); }
  }, []);
  useEffect(() => { if (info?.enabled) void loadSlots(); }, [info?.enabled, loadSlots]);

  // Open times grouped by day, in the visitor's own calendar.
  const byDay = useMemo(() => {
    const groups = new Map<string, string[]>();
    for (const item of slots || []) { const key = dayKey(new Date(item)); groups.set(key, [...(groups.get(key) || []), item]); }
    return groups;
  }, [slots]);
  const months = useMemo(() => [...new Set([...byDay.keys()].map((key) => key.slice(0, 7)))], [byDay]);
  const times = byDay.get(day) || [];
  // The month grid: blank cells first so the 1st sits under its weekday.
  const cells = useMemo(() => {
    if (!month) return [];
    const [year, index] = month.split('-').map(Number);
    const lead = (new Date(year, index - 1, 1).getDay() + 6) % 7;
    const count = new Date(year, index, 0).getDate();
    return [...Array.from({ length: lead }, () => null), ...Array.from({ length: count }, (_, at) => new Date(year, index - 1, at + 1))];
  }, [month]);
  const monthAt = months.indexOf(month);
  const today = dayKey(new Date());

  const goTo = (next: 'time' | 'details' | 'done') => {
    setStep(next);
    window.setTimeout(() => { const panel = panelRef.current; if (!panel) return; if (panel.getBoundingClientRect().top < 90) window.scrollTo({ top: window.scrollY + panel.getBoundingClientRect().top - 110, behavior: 'smooth' }); panel.focus({ preventScroll: true }); }, 0);
  };
  // Moving between steps shows a short loading state. Going forward really re-checks the chosen time.
  async function toDetails() {
    if (!slot || busy) return;
    setBusy('Checking that time is still free…'); setFormError('');
    try {
      const [data] = await Promise.all([apiRequest('/public/booking/slots'), pause(650)]);
      const list: string[] = Array.isArray(data.slots) ? data.slots : [];
      if (!list.includes(slot)) { setSlots(list); setSlot(''); setFormError('That time has just been taken. Please pick another one.'); return; }
      goTo('details');
    } catch { goTo('details'); /* The time is checked again when the booking is confirmed. */ }
    finally { setBusy(''); }
  }
  async function backToTimes() {
    if (busy) return;
    setBusy('Loading the calendar…');
    await pause(420);
    goTo('time'); setBusy('');
  }
  const change = (key: string, value: string) => { setForm((current) => ({ ...current, [key]: value })); setErrors((current) => ({ ...current, [key]: '' })); setFormError(''); };
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!info) return;
    const next: Record<string, string> = { name: checkName(form.name), email: checkEmail(form.email).error };
    if (form.phone.trim() && !/^[+()\d\s.-]{6,40}$/.test(form.phone.trim())) next.phone = 'That phone number doesn’t look right.';
    setErrors(next);
    if (Object.values(next).some(Boolean)) { panelRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(); return; }
    try {
      const saved = await run({
        title: 'Booking your call', steps: ['Checking the time is still free', info.meet ? 'Creating your Google Meet link' : 'Saving your booking', 'Sending your confirmation'], successTitle: 'Booked',
        task: () => apiRequest('/public/booking', { method: 'POST', body: { ...form, startsAt: slot, timezone: zone } }),
      });
      setResult(saved); goTo('done');
    } catch (error: any) {
      setFormError(error?.message || 'The call could not be booked. Please try again.');
      // Someone else may have taken the time: refresh what is on offer.
      if (/taken|no longer available/i.test(error?.message || '')) { setSlot(''); goTo('time'); void loadSlots(); }
    }
  }
  const bookAnother = () => { setResult(null); setSlot(''); setForm((current) => ({ ...current, notes: '', topic: '' })); goTo('time'); void loadSlots(); };

  const title = info?.title || 'Discovery call';
  const facts: [React.ReactNode, string][] = info ? [
    [<ClockIcon />, `${info.duration} minutes`],
    [<VideoIcon />, info.meet ? 'Google Meet video call' : 'Video call, link sent by email'],
    [<TagIcon />, 'Free, with no obligation'],
    [<GlobeIcon />, `Times in ${zone.replace(/_/g, ' ')}`],
  ] : [];
  const steps: [string, string][] = [['time', 'Pick a time'], ['details', 'Your details'], ['done', 'Confirmed']];

  return <main id="main" className="booking-page">
    <ArrivalReveal ready={info !== undefined && (!info?.enabled || slots !== null)} theme={tone} />
    <div className="section-wrap booking-layout">
      <header className="booking-intro">
        <p className="eyebrow">Book a call</p>
        <h1>Schedule a <span>{title.toLowerCase()}.</span></h1>
        <p className="booking-intro-copy">{info?.intro || 'A free call to talk through your project, your goals and the best next step.'}</p>
        {facts.length > 0 && <ul className="booking-facts">{facts.map(([icon, label]) => <li key={label}><span aria-hidden="true">{icon}</span>{label}</li>)}</ul>}
        <p className="booking-intro-alt">Rather write it down? <a href="/contact">Send a message instead</a></p>
      </header>

      <section className="booking-panel" aria-label="Book your call" tabIndex={-1} ref={panelRef}>
        {info === undefined ? <div className="booking-loading" role="status"><span className="booking-spinner" aria-hidden="true" />Loading the calendar…</div>
          : !info?.enabled ? <div className="booking-empty"><p>Calls can’t be booked online at the moment.</p><a className="booking-primary" href="/contact">Send a message instead</a></div>
          : <>
            <ol className="booking-steps" aria-label="Progress">{steps.map(([key, label], index) => <li key={key} className={step === key ? 'is-current' : steps.findIndex(([item]) => item === step) > index ? 'is-done' : ''} aria-current={step === key ? 'step' : undefined}><span>{index + 1}</span>{label}</li>)}</ol>

            {step === 'time' && <div className="booking-body">
              {formError && <p className="booking-error" role="alert">{formError}</p>}
              {slots === null ? <div className="booking-loading" role="status"><span className="booking-spinner" aria-hidden="true" />Finding open times…</div>
                : loadError ? <div className="booking-empty"><p>{loadError}</p><button type="button" className="booking-secondary" onClick={() => void loadSlots()}>Try again</button></div>
                : !byDay.size ? <div className="booking-empty"><p>There are no open times in the next {info.maxDaysAhead} days.</p><a className="booking-secondary" href="/contact">Send a message instead</a></div>
                : <div className="booking-picker">
                  <div className="booking-calendar">
                    <div className="booking-month">
                      <strong aria-live="polite">{cells.length ? (cells[cells.length - 1] as Date).toLocaleDateString([], { month: 'long', year: 'numeric' }) : ''}</strong>
                      <span><button type="button" onClick={() => setMonth(months[monthAt - 1])} disabled={monthAt <= 0} aria-label="Previous month"><Chevron back /></button><button type="button" onClick={() => setMonth(months[monthAt + 1])} disabled={monthAt < 0 || monthAt >= months.length - 1} aria-label="Next month"><Chevron /></button></span>
                    </div>
                    <div className="booking-weekdays" aria-hidden="true">{WEEKDAYS.map((name) => <span key={name}>{name}</span>)}</div>
                    <div className="booking-grid" role="group" aria-label="Day">{cells.map((date, index) => {
                      if (!date) return <span key={`blank-${index}`} />;
                      const key = dayKey(date); const open = byDay.has(key);
                      return <button key={key} type="button" disabled={!open} aria-pressed={day === key} aria-label={`${date.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}${open ? `, ${byDay.get(key)!.length} open times` : ', no open times'}`} className={`${day === key ? 'active' : ''}${key === today ? ' is-today' : ''}`.trim()} onClick={() => { setDay(key); setSlot(''); }}>{date.getDate()}</button>;
                    })}</div>
                    <p className="booking-legend"><i aria-hidden="true" />Days with open times</p>
                  </div>
                  <div className="booking-slots">
                    <p className="booking-label">{times[0] ? longDate(times[0]) : 'Choose a day'}<span>{times.length ? `${times.length} open` : ''}</span></p>
                    {times.length ? <div className="booking-times" role="group" aria-label="Time" key={day}>{times.map((item) => <button key={item} type="button" aria-pressed={slot === item} className={slot === item ? 'active' : ''} onClick={() => { setSlot(item); setFormError(''); }}>{timeLabel(item)}</button>)}</div>
                      : <p className="booking-slots-empty">Pick a highlighted day to see its open times.</p>}
                  </div>
                </div>}
            </div>}

            {step === 'details' && <form className="booking-body booking-form" onSubmit={submit} noValidate>
              <p className="booking-chosen"><CalendarIcon /><span><strong>{longDate(slot)}</strong> at {timeLabel(slot)} · {info.duration} minutes</span><button type="button" onClick={() => void backToTimes()}>Change</button></p>
              {formError && <p className="booking-error" role="alert">{formError}</p>}
              <div className="booking-fields">
                <label><span>Your name <i>*</i></span><input name="name" autoComplete="name" value={form.name} onChange={(event) => change('name', event.target.value)} aria-invalid={Boolean(errors.name)} maxLength={100} />{errors.name && <em role="alert">{errors.name}</em>}</label>
                <label><span>Email <i>*</i></span><input name="email" type="email" inputMode="email" autoComplete="email" value={form.email} onChange={(event) => change('email', event.target.value)} aria-invalid={Boolean(errors.email)} maxLength={254} />{errors.email && <em role="alert">{errors.email}</em>}</label>
                <label><span>Phone or WhatsApp <small>optional</small></span><input name="phone" type="tel" inputMode="tel" autoComplete="tel" value={form.phone} onChange={(event) => change('phone', event.target.value)} aria-invalid={Boolean(errors.phone)} maxLength={40} />{errors.phone && <em role="alert">{errors.phone}</em>}</label>
                <label><span>What is it about? <small>optional</small></span><select name="topic" value={form.topic} onChange={(event) => change('topic', event.target.value)}><option value="">Choose a topic</option>{info.topics.map((topic) => <option key={topic} value={topic}>{topic}</option>)}</select></label>
                <label className="is-wide"><span>Anything I should know beforehand? <small>optional</small></span><textarea name="notes" rows={4} value={form.notes} onChange={(event) => change('notes', event.target.value)} maxLength={1500} placeholder="A sentence or two about your project helps me prepare." /></label>
                <label className="booking-trap" aria-hidden="true"><span>Website</span><input name="website" tabIndex={-1} autoComplete="off" value={form.website} onChange={(event) => change('website', event.target.value)} /></label>
              </div>
              <footer className="booking-actions"><button type="button" className="booking-secondary" onClick={() => void backToTimes()}>Back</button><button type="submit" className="booking-primary">Confirm booking</button></footer>
            </form>}

            {step === 'done' && result && <div className="booking-body booking-done">
              <span className="booking-done-mark" aria-hidden="true"><svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" strokeWidth="2.400" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12.500 4.500 4.500L19 7.500" /></svg></span>
              <h2>{result.status === 'pending' ? 'Request received' : 'Your call is booked'}</h2>
              <p className="booking-done-when"><strong>{longDate(result.startsAt)}</strong><span>{timeLabel(result.startsAt)} to {timeLabel(result.endsAt)} · {zone.replace(/_/g, ' ')}</span></p>
              <p className="booking-done-copy">{result.status === 'pending' ? 'I’ll confirm this time shortly. You’ll get an email as soon as I do.' : <>A confirmation{result.meetUrl ? ' with the meeting link' : ''} and a calendar invitation are on their way to <strong>{form.email.trim()}</strong>.</>}</p>
              <div className="booking-done-actions">{result.meetUrl && <a className="booking-primary booking-meet" href={result.meetUrl} target="_blank" rel="noreferrer"><VideoIcon />Open the Google Meet link</a>}<a className="booking-secondary" href="/">Back to the site</a><button type="button" className="booking-link" onClick={bookAnother}>Book another time</button></div>
            </div>}

            {step === 'time' && byDay.size > 0 && <footer className="booking-actions is-bar"><span className="booking-pick">{slot ? <><strong>{longDate(slot)}</strong> at {timeLabel(slot)}</> : 'Pick a day and a time to continue.'}</span><button type="button" className="booking-primary" disabled={!slot || Boolean(busy)} onClick={() => void toDetails()}>{busy ? <><span className="booking-dots" aria-hidden="true"><i /><i /><i /></span>Checking</> : 'Continue'}</button></footer>}
          </>}
        {busy && <div className="booking-busy" role="status"><span className="booking-spinner" aria-hidden="true" />{busy}</div>}
        <ProcessOverlay process={process} tone={tone} contained />
      </section>
    </div>
  </main>;
}
