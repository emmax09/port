// Bookings: visitors schedule a call from the public site.
//   - the owner sets working hours, call length and notice in the admin
//   - open times are worked out from those hours, existing bookings and, when
//     connected, the owner's Google Calendar
//   - each booking can create a Google Calendar event with a Google Meet link
//   - the visitor and the owner both get an email, with a calendar file attached
import { randomBytes, randomUUID } from 'node:crypto';
import { all, one, run, transaction } from './db.ts';
import { getSetting } from './content.ts';
import { getAdminPath } from './adminPath.ts';

const SETTINGS_KEY = 'booking';
const GOOGLE_KEY = 'booking_google';
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
export const DAY_LABELS: Record<string, string> = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };
export const BOOKING_STATUSES = ['pending', 'confirmed', 'cancelled', 'completed', 'no_show'];
const fail = (message: string, status = 400) => Object.assign(new Error(message), { status });
const clean = (value: unknown, max: number) => String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max);
const oneLine = (value: unknown, max: number) => clean(value, max * 2).replace(/\s+/g, ' ').slice(0, max);
const saveSetting = (key: string, value: unknown) => run(`INSERT INTO site_settings (key, value_json, updated_at) VALUES (?, ?, ?)
  ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`, [key, JSON.stringify(value), new Date().toISOString()]);

/* ------------------------------------------------------------------ time zones */

export function validTimeZone(value: unknown, fallback = 'UTC') {
  try { const zone = String(value || ''); new Intl.DateTimeFormat('en-US', { timeZone: zone }); return zone || fallback; } catch { return fallback; }
}
function zoneParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short' }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value || '';
  return { year: Number(get('year')), month: Number(get('month')), day: Number(get('day')), hour: Number(get('hour')), minute: Number(get('minute')), second: Number(get('second')), weekday: get('weekday').toLowerCase().slice(0, 3) };
}
/** The moment in time when a clock in `timeZone` shows this date and time. */
export function zonedTime(year: number, month: number, day: number, hour: number, minute: number, timeZone: string) {
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  const offsetAt = (instant: number) => { const p = zoneParts(new Date(instant), timeZone); return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - instant; };
  let instant = wall - offsetAt(wall);
  instant = wall - offsetAt(instant); // settle around daylight-saving changes
  return new Date(instant);
}
export function formatWhen(iso: string, timeZone: string) {
  const zone = validTimeZone(timeZone);
  const date = new Date(iso);
  return {
    date: new Intl.DateTimeFormat('en-GB', { timeZone: zone, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(date),
    time: new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: 'numeric', minute: '2-digit', hour12: true }).format(date).replace(/\s?(am|pm)/i, (m) => ` ${m.trim().toUpperCase()}`),
    zone: new Intl.DateTimeFormat('en-GB', { timeZone: zone, timeZoneName: 'short' }).formatToParts(date).find((part) => part.type === 'timeZoneName')?.value || zone,
    zoneName: zone.replace(/_/g, ' '),
  };
}

/* ------------------------------------------------------------------ settings */

const defaultHours = () => ({ mon: [['09:00', '17:00']], tue: [['09:00', '17:00']], wed: [['09:00', '17:00']], thu: [['09:00', '17:00']], fri: [['09:00', '17:00']], sat: [], sun: [] });
const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
const minutesOf = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));

export function getBookingSettings() {
  const saved: any = getSetting(SETTINGS_KEY, {});
  const hours: Record<string, string[][]> = defaultHours();
  if (saved.hours && typeof saved.hours === 'object') for (const day of DAYS) if (Array.isArray(saved.hours[day])) hours[day] = saved.hours[day].filter((range) => Array.isArray(range) && timePattern.test(range[0]) && timePattern.test(range[1]) && minutesOf(range[1]) > minutesOf(range[0])).slice(0, 3);
  const number = (value: unknown, fallback: number, min: number, max: number) => (Number.isFinite(Number(value)) && value !== '' && value !== null && value !== undefined ? Math.max(min, Math.min(max, Math.round(Number(value)))) : fallback);
  return {
    enabled: typeof saved.enabled === 'boolean' ? saved.enabled : true,
    title: oneLine(saved.title, 80) || 'Discovery call',
    intro: clean(saved.intro, 400) || 'A free call to talk through your project, your goals and the best next step.',
    duration: number(saved.duration, 30, 15, 120),
    buffer: number(saved.buffer, 15, 0, 120),
    minNoticeHours: number(saved.minNoticeHours, 12, 0, 168),
    maxDaysAhead: number(saved.maxDaysAhead, 30, 3, 90),
    timezone: validTimeZone(saved.timezone, 'Africa/Lagos'),
    autoConfirm: typeof saved.autoConfirm === 'boolean' ? saved.autoConfirm : true,
    topics: Array.isArray(saved.topics) && saved.topics.length ? saved.topics.map((item) => oneLine(item, 60)).filter(Boolean).slice(0, 8) : ['New website', 'Website redesign', 'WordPress or WooCommerce', 'Web application', 'Something else'],
    hours,
  };
}

export function saveBookingSettings(input: any) {
  const current = getBookingSettings();
  const next: any = { ...current };
  if (typeof input?.enabled === 'boolean') next.enabled = input.enabled;
  if (typeof input?.autoConfirm === 'boolean') next.autoConfirm = input.autoConfirm;
  if (input?.title !== undefined) { next.title = oneLine(input.title, 80); if (!next.title) throw fail('Give the call a name, for example “Discovery call”.'); }
  if (input?.intro !== undefined) next.intro = clean(input.intro, 400);
  const range = (key: string, label: string, min: number, max: number) => {
    if (input?.[key] === undefined) return;
    const value = Number(input[key]);
    if (!Number.isFinite(value) || value < min || value > max) throw fail(`${label} must be between ${min} and ${max}.`);
    next[key] = Math.round(value);
  };
  range('duration', 'Call length', 15, 120); range('buffer', 'The gap between calls', 0, 120);
  range('minNoticeHours', 'Minimum notice', 0, 168); range('maxDaysAhead', 'How far ahead people can book', 3, 90);
  if (input?.timezone !== undefined) { const zone = validTimeZone(input.timezone, ''); if (!zone) throw fail('Choose a valid time zone.'); next.timezone = zone; }
  if (input?.topics !== undefined) {
    if (!Array.isArray(input.topics)) throw fail('Topics must be a list.');
    next.topics = input.topics.map((item) => oneLine(item, 60)).filter(Boolean).slice(0, 8);
  }
  if (input?.hours !== undefined) {
    const hours: Record<string, string[][]> = {};
    for (const day of DAYS) {
      const ranges = Array.isArray(input.hours?.[day]) ? input.hours[day] : [];
      hours[day] = [];
      for (const item of ranges.slice(0, 3)) {
        const [start, end] = Array.isArray(item) ? item : [];
        if (!timePattern.test(String(start)) || !timePattern.test(String(end))) throw fail(`Enter ${DAY_LABELS[day]}’s hours as times, for example 09:00 to 17:00.`);
        if (minutesOf(end) <= minutesOf(start)) throw fail(`${DAY_LABELS[day]}: the end time must be after the start time.`);
        hours[day].push([start, end]);
      }
    }
    next.hours = hours;
  }
  saveSetting(SETTINGS_KEY, next);
  return getBookingSettings();
}

/** What the public booking form needs: no private details. */
export function publicBookingInfo() {
  const settings = getBookingSettings();
  return { enabled: settings.enabled, title: settings.title, intro: settings.intro, duration: settings.duration, timezone: settings.timezone, topics: settings.topics, maxDaysAhead: settings.maxDaysAhead, meet: googleStatus().connected };
}

/* ------------------------------------------------------------------ Google Calendar and Meet */

const GOOGLE_SCOPES = ['https://www.googleapis.com/auth/calendar.events', 'https://www.googleapis.com/auth/calendar.freebusy', 'openid', 'email'];
const googleConfig = () => ({ clientId: String(process.env.GOOGLE_CLIENT_ID || '').trim(), clientSecret: String(process.env.GOOGLE_CLIENT_SECRET || '').trim() });
const googleBase = () => ({ auth: process.env.GOOGLE_AUTH_BASE || 'https://accounts.google.com/o/oauth2/v2/auth', token: process.env.GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token', api: (process.env.GOOGLE_API_BASE || 'https://www.googleapis.com').replace(/\/+$/, '') });
const appOrigin = () => String(process.env.APP_ORIGIN || 'http://localhost:5100').replace(/\/+$/, '');
export const googleRedirectUri = () => `${appOrigin()}/api/integrations/google/callback`;
const googleSaved = (): any => getSetting(GOOGLE_KEY, {});

export function googleStatus() {
  const { clientId, clientSecret } = googleConfig();
  const saved = googleSaved();
  return { configured: Boolean(clientId && clientSecret), connected: Boolean(clientId && clientSecret && saved.refreshToken), account: String(saved.email || ''), connectedAt: String(saved.connectedAt || ''), redirectUri: googleRedirectUri(), lastError: String(saved.lastError || '') };
}

// A one-time code ties the Google sign-in back to the admin who started it.
const pendingStates = new Map<string, { adminId: string; expires: number }>();
export function googleConnectUrl(adminId: string) {
  const { clientId, clientSecret } = googleConfig();
  if (!clientId || !clientSecret) throw fail('Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to the server’s .env file first, then restart the site.');
  for (const [key, value] of pendingStates) if (value.expires < Date.now()) pendingStates.delete(key);
  const state = randomBytes(24).toString('hex');
  pendingStates.set(state, { adminId, expires: Date.now() + 10 * 60 * 1000 });
  const query = new URLSearchParams({ client_id: clientId, redirect_uri: googleRedirectUri(), response_type: 'code', scope: GOOGLE_SCOPES.join(' '), access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', state });
  return `${googleBase().auth}?${query.toString()}`;
}

async function googleJson(url: string, init: RequestInit = {}, timeoutMs = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    const body: any = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error(String(body?.error_description || body?.error?.message || body?.error || `Google answered with error ${response.status}`)), { googleStatus: response.status, googleError: String(body?.error || '') });
    return body;
  } catch (error: any) {
    if (error?.name === 'AbortError') throw new Error('Google did not answer in time.');
    throw error;
  } finally { clearTimeout(timer); }
}

/** Finishes the Google sign-in. Returns where to send the browser next. */
export async function completeGoogleConnect(query: { code?: string; state?: string; error?: string }) {
  const back = (result: string) => `/${getAdminPath()}?google=${result}#bookings`;
  const pending = pendingStates.get(String(query.state || ''));
  pendingStates.delete(String(query.state || ''));
  if (!pending || pending.expires < Date.now()) return back('expired');
  if (query.error || !query.code) return back('declined');
  try {
    const { clientId, clientSecret } = googleConfig();
    const tokens = await googleJson(googleBase().token, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ code: String(query.code), client_id: clientId, client_secret: clientSecret, redirect_uri: googleRedirectUri(), grant_type: 'authorization_code' }) });
    if (!tokens.refresh_token) return back('no-permission');
    let email = '';
    try { email = JSON.parse(Buffer.from(String(tokens.id_token || '').split('.')[1] || '', 'base64url').toString('utf8')).email || ''; } catch { email = ''; }
    saveSetting(GOOGLE_KEY, { refreshToken: tokens.refresh_token, email, connectedAt: new Date().toISOString(), lastError: '' });
    accessCache = { token: String(tokens.access_token || ''), expires: Date.now() + (Number(tokens.expires_in) || 3000) * 1000 - 60000 };
    return back('connected');
  } catch { return back('failed'); }
}

export function disconnectGoogle() { saveSetting(GOOGLE_KEY, {}); accessCache = { token: '', expires: 0 }; }

let accessCache = { token: '', expires: 0 };
async function googleToken() {
  if (accessCache.token && accessCache.expires > Date.now()) return accessCache.token;
  const { clientId, clientSecret } = googleConfig();
  const saved = googleSaved();
  if (!clientId || !clientSecret || !saved.refreshToken) throw new Error('Google Calendar is not connected.');
  try {
    const tokens = await googleJson(googleBase().token, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, refresh_token: saved.refreshToken, grant_type: 'refresh_token' }) });
    accessCache = { token: String(tokens.access_token), expires: Date.now() + (Number(tokens.expires_in) || 3000) * 1000 - 60000 };
    if (saved.lastError) saveSetting(GOOGLE_KEY, { ...saved, lastError: '' });
    return accessCache.token;
  } catch (error: any) {
    // Access was withdrawn in the Google account: say so in the admin instead of failing silently.
    if (error?.googleError === 'invalid_grant') saveSetting(GOOGLE_KEY, { ...saved, refreshToken: '', lastError: 'Google access was withdrawn or expired. Connect again.' });
    throw error;
  }
}
const googleCall = async (path: string, init: RequestInit = {}) => googleJson(`${googleBase().api}${path}`, { ...init, headers: { Authorization: `Bearer ${await googleToken()}`, 'Content-Type': 'application/json', ...(init.headers || {}) } });

/** Times the owner is already busy in Google Calendar. An unreachable calendar never blocks booking. */
async function googleBusy(from: Date, to: Date): Promise<[number, number][]> {
  if (!googleStatus().connected) return [];
  try {
    const result = await googleCall('/calendar/v3/freeBusy', { method: 'POST', body: JSON.stringify({ timeMin: from.toISOString(), timeMax: to.toISOString(), items: [{ id: 'primary' }] }) });
    return (result?.calendars?.primary?.busy || []).map((item) => [Date.parse(item.start), Date.parse(item.end)] as [number, number]).filter(([start, end]) => Number.isFinite(start) && Number.isFinite(end));
  } catch { return []; }
}

async function createGoogleEvent(booking: any, settings: ReturnType<typeof getBookingSettings>) {
  const brand = String((getSetting('profile', {}) as any).brandName || 'codecSTUDIO');
  const event = await googleCall('/calendar/v3/calendars/primary/events?conferenceDataVersion=1&sendUpdates=all', {
    method: 'POST',
    body: JSON.stringify({
      summary: `${settings.title}: ${booking.name}`,
      description: [`Booked through ${brand}.`, booking.topic && `Topic: ${booking.topic}`, booking.phone && `Phone: ${booking.phone}`, booking.notes && `\nNotes from ${booking.name}:\n${booking.notes}`].filter(Boolean).join('\n'),
      start: { dateTime: booking.startsAt, timeZone: settings.timezone },
      end: { dateTime: booking.endsAt, timeZone: settings.timezone },
      attendees: [{ email: booking.email, displayName: booking.name }],
      reminders: { useDefault: false, overrides: [{ method: 'email', minutes: 24 * 60 }, { method: 'popup', minutes: 15 }] },
      conferenceData: { createRequest: { requestId: booking.id, conferenceSolutionKey: { type: 'hangoutsMeet' } } },
      extendedProperties: { private: { bookingId: booking.id } },
    }),
  });
  const meet = event?.hangoutLink || (event?.conferenceData?.entryPoints || []).find((entry) => entry.entryPointType === 'video')?.uri || '';
  return { eventId: String(event?.id || ''), meetUrl: /^https:\/\/meet\.google\.com\//.test(meet) ? meet : '' };
}
async function deleteGoogleEvent(eventId: string) {
  if (!eventId || !googleStatus().connected) return;
  try { await googleCall(`/calendar/v3/calendars/primary/events/${encodeURIComponent(eventId)}?sendUpdates=all`, { method: 'DELETE' }); } catch { /* Already gone, or unreachable: the booking is still cancelled here. */ }
}

/* ------------------------------------------------------------------ open times */

const ACTIVE = "status IN ('pending', 'confirmed')";

export async function openSlots({ from = new Date(), days = 0 }: { from?: Date; days?: number } = {}) {
  const settings = getBookingSettings();
  if (!settings.enabled) return { settings, slots: [] as string[] };
  const now = Date.now();
  const earliest = Math.max(now + settings.minNoticeHours * 3600000, from.getTime());
  const horizon = now + settings.maxDaysAhead * 86400000;
  const span = days ? Math.min(horizon, from.getTime() + days * 86400000) : horizon;
  const pad = settings.buffer * 60000;
  const busy: [number, number][] = (all(`SELECT starts_at, ends_at FROM bookings WHERE ${ACTIVE} AND ends_at > ?`, [new Date(now - 86400000).toISOString()]) as any[])
    .map((row) => [Date.parse(row.starts_at) - pad, Date.parse(row.ends_at) + pad] as [number, number]);
  busy.push(...(await googleBusy(new Date(earliest - pad), new Date(span + 86400000))).map(([start, end]) => [start - pad, end + pad] as [number, number]));

  const slots: string[] = [];
  const step = settings.duration * 60000;
  const today = zoneParts(new Date(now), settings.timezone);
  for (let offset = 0; offset <= settings.maxDaysAhead + 1; offset += 1) {
    // Noon keeps the date steady while stepping through days in the owner's time zone.
    const day = zoneParts(zonedTime(today.year, today.month, today.day + offset, 12, 0, settings.timezone), settings.timezone);
    for (const [start, end] of settings.hours[day.weekday] || []) {
      const open = zonedTime(day.year, day.month, day.day, Number(start.slice(0, 2)), Number(start.slice(3, 5)), settings.timezone).getTime();
      const close = zonedTime(day.year, day.month, day.day, Number(end.slice(0, 2)), Number(end.slice(3, 5)), settings.timezone).getTime();
      for (let slot = open; slot + step <= close; slot += step) {
        if (slot < earliest || slot + step > span) continue;
        if (busy.some(([busyStart, busyEnd]) => slot < busyEnd && slot + step > busyStart)) continue;
        slots.push(new Date(slot).toISOString());
      }
    }
  }
  return { settings, slots };
}

/* ------------------------------------------------------------------ bookings */

const mapBooking = (row: any) => ({
  id: row.id, name: row.name, email: row.email, phone: row.phone, topic: row.topic, notes: row.notes,
  startsAt: row.starts_at, endsAt: row.ends_at, visitorTimezone: row.visitor_timezone, status: row.status,
  meetUrl: row.meet_url, googleEventId: row.google_event_id, calendarStatus: row.calendar_status, cancelReason: row.cancel_reason,
  createdAt: row.created_at, updatedAt: row.updated_at,
});
export const getBooking = (id: string) => { const row = one('SELECT * FROM bookings WHERE id = ?', [String(id || '')]); return row ? mapBooking(row) : null; };

export function listBookings() {
  const items = (all('SELECT * FROM bookings ORDER BY starts_at DESC LIMIT 500') as any[]).map(mapBooking);
  const now = new Date().toISOString();
  const upcoming = items.filter((item) => ['pending', 'confirmed'].includes(item.status) && item.endsAt >= now);
  return {
    items,
    summary: {
      upcoming: upcoming.length, pending: items.filter((item) => item.status === 'pending' && item.endsAt >= now).length,
      thisWeek: upcoming.filter((item) => item.startsAt <= new Date(Date.now() + 7 * 86400000).toISOString()).length,
      completed: items.filter((item) => item.status === 'completed').length, cancelled: items.filter((item) => item.status === 'cancelled').length,
      next: upcoming.sort((a, b) => (a.startsAt < b.startsAt ? -1 : 1))[0] || null,
    },
  };
}

export async function createBooking(input: any) {
  const settings = getBookingSettings();
  if (!settings.enabled) throw fail('Booking is not available at the moment. Please use the contact form instead.', 409);
  const name = oneLine(input?.name, 100); const email = oneLine(input?.email, 254).toLowerCase();
  const phone = oneLine(input?.phone, 40); const topic = oneLine(input?.topic, 80); const notes = clean(input?.notes, 1500);
  if (name.length < 2) throw fail('Please enter your name.');
  if (!emailPattern.test(email)) throw fail('Enter a valid email address.');
  if (phone && !/^[+()\d\s.-]{6,40}$/.test(phone)) throw fail('That phone number doesn’t look right.');
  const start = new Date(String(input?.startsAt || ''));
  if (Number.isNaN(start.getTime())) throw fail('Choose a time for the call.');
  const startsAt = start.toISOString();
  const endsAt = new Date(start.getTime() + settings.duration * 60000).toISOString();
  // The time must be one that is genuinely on offer right now.
  const { slots } = await openSlots();
  if (!slots.includes(startsAt)) throw fail('That time was just taken or is no longer available. Please choose another.', 409);
  if ((one(`SELECT COUNT(*) AS n FROM bookings WHERE ${ACTIVE} AND lower(email) = ? AND starts_at > ?`, [email, new Date().toISOString()]) as any).n >= 2) throw fail('You already have calls booked. Reply to your confirmation email if you need to change them.', 409);

  const booking: any = { id: randomUUID(), name, email, phone, topic, notes, startsAt, endsAt, visitorTimezone: validTimeZone(input?.timezone, settings.timezone), status: settings.autoConfirm ? 'confirmed' : 'pending', meetUrl: '', googleEventId: '', calendarStatus: '' };
  const now = new Date().toISOString();
  transaction(() => {
    // Checked again inside the write, so two people cannot take the same time.
    const pad = settings.buffer * 60000;
    const clash = one(`SELECT id FROM bookings WHERE ${ACTIVE} AND starts_at < ? AND ends_at > ?`, [new Date(Date.parse(endsAt) + pad).toISOString(), new Date(Date.parse(startsAt) - pad).toISOString()]);
    if (clash) throw fail('That time was just taken. Please choose another.', 409);
    run('INSERT INTO bookings (id, name, email, phone, topic, notes, starts_at, ends_at, visitor_timezone, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [booking.id, name, email, phone, topic, notes, startsAt, endsAt, booking.visitorTimezone, booking.status, now, now]);
  });
  if (booking.status === 'confirmed') await addToCalendar(booking, settings);
  return { booking: getBooking(booking.id)!, settings };
}

/** Puts a confirmed booking in Google Calendar with a Meet link. A failure never loses the booking. */
async function addToCalendar(booking: any, settings: ReturnType<typeof getBookingSettings>) {
  if (!googleStatus().connected) { run("UPDATE bookings SET calendar_status = 'not_connected' WHERE id = ?", [booking.id]); return; }
  try {
    const { eventId, meetUrl } = await createGoogleEvent(booking, settings);
    run("UPDATE bookings SET google_event_id = ?, meet_url = ?, calendar_status = 'added', updated_at = ? WHERE id = ?", [eventId, meetUrl, new Date().toISOString(), booking.id]);
  } catch (error: any) {
    console.error('Google Calendar event could not be created:', error?.googleStatus || error?.message || 'error');
    run("UPDATE bookings SET calendar_status = 'failed' WHERE id = ?", [booking.id]);
  }
}

export async function updateBooking(id: string, input: any) {
  const current = getBooking(id);
  if (!current) throw fail('That booking no longer exists.', 404);
  const status = String(input?.status || current.status);
  if (!BOOKING_STATUSES.includes(status)) throw fail('Choose a valid status.');
  const reason = clean(input?.reason, 400);
  const now = new Date().toISOString();
  if (status === current.status) return { booking: current, changed: '' };
  if (current.status === 'cancelled' && status !== 'cancelled') {
    // Bringing a cancelled call back is only possible while its time is still free.
    const pad = getBookingSettings().buffer * 60000;
    const clash = one(`SELECT id FROM bookings WHERE ${ACTIVE} AND id != ? AND starts_at < ? AND ends_at > ?`, [id, new Date(Date.parse(current.endsAt) + pad).toISOString(), new Date(Date.parse(current.startsAt) - pad).toISOString()]);
    if (clash) throw fail('Another call now occupies that time, so this booking can’t be restored.', 409);
  }
  run('UPDATE bookings SET status = ?, cancel_reason = ?, updated_at = ? WHERE id = ?', [status, status === 'cancelled' ? reason : '', now, id]);
  if (status === 'cancelled' && current.googleEventId) {
    await deleteGoogleEvent(current.googleEventId);
    run("UPDATE bookings SET google_event_id = '', meet_url = '', calendar_status = 'removed' WHERE id = ?", [id]);
  }
  if (status === 'confirmed' && !current.googleEventId) await addToCalendar({ ...current, id }, getBookingSettings());
  return { booking: getBooking(id)!, changed: status, previous: current.status };
}

export function deleteBooking(id: string) {
  const current = getBooking(id);
  if (!current) throw fail('That booking no longer exists.', 404);
  if (['pending', 'confirmed'].includes(current.status) && current.endsAt > new Date().toISOString()) throw fail('Cancel this call first, so the visitor is told, then delete it.');
  run('DELETE FROM bookings WHERE id = ?', [id]);
  return current;
}

/* ------------------------------------------------------------------ calendar file */

const icsText = (value: unknown) => String(value ?? '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');
const icsTime = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
/** A calendar invitation the visitor can open in any calendar app. */
export function bookingCalendarFile(booking: any, { title, organizerEmail = '', brand = '', cancelled = false }: { title: string; organizerEmail?: string; brand?: string; cancelled?: boolean }) {
  const host = (() => { try { return new URL(appOrigin()).host; } catch { return 'site'; } })();
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', `PRODID:-//${icsText(brand || 'Portfolio')}//Bookings//EN`, 'CALSCALE:GREGORIAN', `METHOD:${cancelled ? 'CANCEL' : 'PUBLISH'}`,
    'BEGIN:VEVENT', `UID:${booking.id}@${host}`, `DTSTAMP:${icsTime(new Date().toISOString())}`, `DTSTART:${icsTime(booking.startsAt)}`, `DTEND:${icsTime(booking.endsAt)}`,
    `SUMMARY:${icsText(`${title} with ${brand || 'us'}`)}`,
    `DESCRIPTION:${icsText([booking.meetUrl && `Join the call: ${booking.meetUrl}`, booking.topic && `Topic: ${booking.topic}`].filter(Boolean).join('\n'))}`,
    booking.meetUrl && `LOCATION:${icsText(booking.meetUrl)}`, booking.meetUrl && `URL:${booking.meetUrl}`,
    organizerEmail && `ORGANIZER;CN=${icsText(brand)}:mailto:${organizerEmail}`,
    `STATUS:${cancelled ? 'CANCELLED' : 'CONFIRMED'}`, `SEQUENCE:${cancelled ? 1 : 0}`,
    !cancelled && 'BEGIN:VALARM', !cancelled && 'ACTION:DISPLAY', !cancelled && 'DESCRIPTION:Call starting soon', !cancelled && 'TRIGGER:-PT15M', !cancelled && 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR',
  ].filter(Boolean).join('\r\n');
}
