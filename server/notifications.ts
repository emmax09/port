// Admin notifications: every important event is stored for the admin's Notifications
// screen and, when email is set up, sent instantly to the chosen admin email address(es)
// through any SMTP relay (SMTP2GO, Brevo, Mailgun, Amazon SES, Gmail, cPanel mail…).
import { readFileSync } from 'node:fs';
import { getAdminPath } from './adminPath.ts';
import nodemailer from 'nodemailer';
import { randomUUID } from 'node:crypto';
import { all, one, run } from './db.ts';

export const NOTIFICATION_TYPES = {
  inquiry: { label: 'New enquiries', hint: 'Contact and pricing form submissions', email: true, section: 'inquiries' },
  chat_started: { label: 'New chats', hint: 'A visitor starts a conversation with the assistant', email: true, section: 'chat' },
  chat_handoff: { label: 'Requests to talk to you', hint: 'A visitor asks for you to join the chat', email: true, section: 'chat' },
  chat_message: { label: 'Messages in live chats', hint: 'A visitor writes while waiting for you or talking to you', email: true, section: 'chat' },
  booking: { label: 'Bookings', hint: 'A visitor books a call, or a call is cancelled', email: true, section: 'bookings' },
  comment: { label: 'New blog comments', hint: 'A comment is waiting for your review', email: true, section: 'comments' },
  security: { label: 'Security alerts', hint: 'Failed sign-in attempts, password and two-factor changes', email: true, section: 'settings' },
  signin: { label: 'Admin sign-ins', hint: 'Every successful sign-in to the admin', email: false, section: 'settings' },
} as const;
export type NotificationType = keyof typeof NOTIFICATION_TYPES;

/** A small text file sent with an email, such as a calendar invitation. */
export type MailFile = { filename: string; content: string; contentType: string };
const SETTINGS_KEY = 'notifications';
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function getNotificationSettings() {
  const row = one('SELECT value_json FROM site_settings WHERE key = ?', [SETTINGS_KEY]);
  let saved: any = {};
  try { saved = row ? JSON.parse(row.value_json) : {}; } catch { saved = {}; }
  const fallback = String(process.env.INQUIRY_NOTIFY_EMAIL || '').split(',').map((item) => item.trim()).filter((item) => emailPattern.test(item));
  const recipients = Array.isArray(saved.recipients) ? saved.recipients.filter((item) => emailPattern.test(item)) : fallback;
  const email = {};
  for (const [type, config] of Object.entries(NOTIFICATION_TYPES)) email[type] = typeof saved.email?.[type] === 'boolean' ? saved.email[type] : config.email;
  // Visitors who send an enquiry get a confirmation email unless this is switched off.
  const autoReply = typeof saved.autoReply === 'boolean' ? saved.autoReply : true;
  return { recipients, email, autoReply };
}

export function saveNotificationSettings(input) {
  const current = getNotificationSettings();
  const recipients = Array.isArray(input?.recipients) ? input.recipients : current.recipients;
  const cleaned: string[] = [...new Set<string>(recipients.map((item) => String(item || "").trim().toLowerCase()).filter(Boolean))];
  const invalid = cleaned.find((item) => !emailPattern.test(item) || item.length > 254);
  if (invalid) throw Object.assign(new Error(`“${invalid}” isn’t a valid email address.`), { status: 400 });
  if (cleaned.length > 5) throw Object.assign(new Error('Add up to 5 email addresses.'), { status: 400 });
  const email = { ...current.email };
  for (const type of Object.keys(NOTIFICATION_TYPES)) if (typeof input?.email?.[type] === 'boolean') email[type] = input.email[type];
  const autoReply = typeof input?.autoReply === 'boolean' ? input.autoReply : current.autoReply;
  const value = JSON.stringify({ recipients: cleaned, email, autoReply });
  run(`INSERT INTO site_settings (key, value_json, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`, [SETTINGS_KEY, value, new Date().toISOString()]);
  return getNotificationSettings();
}

/* ------------------------------------------------------------------ email */

// Resend (HTTP API) is used when RESEND_API_KEY is set; otherwise any SMTP relay.
export function mailStatus() {
  const { SMTP_HOST, SMTP_FROM, SMTP_USER, RESEND_API_KEY, RESEND_FROM } = process.env;
  if (RESEND_API_KEY?.trim()) {
    const from = (RESEND_FROM || SMTP_FROM || '').trim();
    return { provider: 'resend', configured: Boolean(from), host: 'Resend', port: 443, from, authenticated: true, missing: from ? '' : 'RESEND_FROM' };
  }
  return { provider: SMTP_HOST ? 'smtp' : '', configured: Boolean(SMTP_HOST && SMTP_FROM), host: SMTP_HOST || '', port: Number(process.env.SMTP_PORT || 587), from: SMTP_FROM || '', authenticated: Boolean(SMTP_USER), missing: !SMTP_HOST ? 'RESEND_API_KEY' : !SMTP_FROM ? 'SMTP_FROM' : '' };
}

async function sendWithResend({ from, to, subject, html, text, replyTo, logo = null as Buffer | null, files = [] as MailFile[] }) {
  const base = (process.env.RESEND_API_BASE || 'https://api.resend.com').replace(/\/+$/, '');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(`${base}/emails`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY.trim()}`, 'Content-Type': 'application/json', 'User-Agent': 'portfolio-admin/1.0' },
      body: JSON.stringify({ from, to, subject, html, text, ...(replyTo ? { reply_to: replyTo } : {}), ...(logo || files.length ? { attachments: [...(logo ? [{ filename: 'logo.png', content: logo.toString('base64'), content_id: LOGO_CID }] : []), ...files.map((file) => ({ filename: file.filename, content: Buffer.from(file.content, 'utf8').toString('base64'), content_type: file.contentType }))] } : {}), headers: { 'X-Auto-Response-Suppress': 'All', 'Auto-Submitted': 'auto-generated' } }),
      signal: controller.signal,
    });
    const result: any = await response.json().catch(() => ({}));
    if (!response.ok) {
      const reason = String(result?.message || result?.error || `HTTP ${response.status}`).trim().replace(/[.\s]+$/, '');
      const hint = /domain/i.test(reason) && /verif/i.test(reason) ? ' Verify your sending domain in Resend, or use onboarding@resend.dev while testing.'
        : response.status === 401 || response.status === 403 ? ' Check that RESEND_API_KEY is correct and has sending access.' : '';
      throw Object.assign(new Error(`Resend: ${reason}.${hint}`), { response: `Resend: ${reason}.${hint}` });
    }
    return { messageId: result?.id || '', accepted: to };
  } catch (error) {
    if (error?.name === 'AbortError') throw new Error('Resend didn’t respond in time. Try again in a moment.');
    throw error;
  } finally { clearTimeout(timeout); }
}

let transport = null;
let transportKey = '';
function getTransport() {
  const { SMTP_HOST, SMTP_USER, SMTP_PASS } = process.env;
  const port = Number(process.env.SMTP_PORT || 587);
  const key = `${SMTP_HOST}|${port}|${SMTP_USER}|${SMTP_PASS ? 'pw' : ''}`;
  if (transport && transportKey === key) return transport;
  transport?.close?.();
  transport = nodemailer.createTransport({
    host: SMTP_HOST, port, secure: port === 465, requireTLS: port === 587, pool: true, maxConnections: 2,
    connectionTimeout: 15000, greetingTimeout: 10000, socketTimeout: 20000,
    ...(SMTP_USER && SMTP_PASS ? { auth: { user: SMTP_USER, pass: SMTP_PASS } } : {}),
  });
  transportKey = key;
  return transport;
}

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const singleLine = (value, max = 160) => String(value ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, max);

// Links to a local address only work on the owner's own computer, and mail filters
// treat them as a warning sign, so emails never contain them.
const isLocalUrl = (value) => !value || /\/\/(localhost|127\.0\.0\.1|\[::1\])/i.test(String(value));

function adminUrl(section = '') {
  const base = (process.env.APP_ORIGIN || 'http://localhost:5100').replace(/\/+$/, '');
  return `${base}/${getAdminPath()}${section ? `#${section}` : ''}`;
}

function siteInfo() {
  const read = (key) => { try { return JSON.parse(one('SELECT value_json FROM site_settings WHERE key = ?', [key])?.value_json || '{}'); } catch { return {}; } };
  const profile = read('profile');
  const seo = read('seo');
  let siteUrl = '';
  try { siteUrl = new URL(seo.canonicalUrl || process.env.APP_ORIGIN || '').origin; } catch { siteUrl = ''; }
  return {
    brand: String(profile.brandName || 'codecSTUDIO'),
    owner: String(profile.ownerName || '').trim(),
    role: String(profile.role || '').split('·')[0].trim(),
    email: emailPattern.test(String(profile.email || '')) ? String(profile.email) : '',
    siteUrl,
  };
}

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const INK = '#17171c';
const RED = '#d6423b';
const DARK = '#120f12';

// The real site logo travels inside each email as an embedded image, so it shows
// without being hosted anywhere and without the reader clicking "load images".
// The picture carries its own dark background, so the logo stays readable even in
// mail apps that repaint the header white (some dark-mode and "simplified" views do).
const LOGO_CID = 'brand-logo';
const LOGO_BRAND = 'codecSTUDIO';
let logoFile: Buffer | null | undefined;
function brandLogo(): Buffer | null {
  if (logoFile === undefined) {
    try { logoFile = readFileSync(new URL('./assets/email-logo.png', import.meta.url)); } catch { logoFile = null; }
  }
  return logoFile;
}

// If the brand name is ever changed, or the picture is missing, the name is written
// as text instead: a red mark, then the name with its capitalised part in red.
function wordmark(brand: string) {
  if (brand === LOGO_BRAND && brandLogo()) {
    return `<img src="cid:${LOGO_CID}" width="180" height="58" alt="${escapeHtml(brand)}" style="display:block;border:0;outline:none;height:58px;width:180px;border-radius:12px;background:${DARK};font:800 19px/58px ${FONT};color:#ffffff;text-align:center">`;
  }
  const split = brand.match(/^([a-z0-9]+)([A-Z].*)$/);
  const [first, accent] = split ? [split[1], split[2]] : [brand, ''];
  return `<table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td style="width:34px;height:34px;border-radius:10px;background:${RED};color:#ffffff;font:800 15px/34px ${FONT};text-align:center;letter-spacing:-.04em">&lt;/</td>
<td style="padding-left:11px;font:800 19px/1 ${FONT};letter-spacing:-.02em;color:#ffffff">${escapeHtml(first)}<span style="color:#ff6a5c">${escapeHtml(accent)}</span></td>
</tr></table>`;
}

/**
 * The shared, branded frame for every email the site sends: dark header with the
 * wordmark, a red accent line, a white card for the content, and a footer.
 */
// Dark theme. The email is written once with light colours; each element is then
// labelled by the colour it uses, and these rules swap the colours when the reader's
// device is in dark mode (Apple Mail, iOS Mail, Outlook). The header, the red accents
// and the logo are the same in both themes.
const THEME_CLASSES: [RegExp, string][] = [
  [/background(?:-color)?:#f1efee/i, 'e-bg'],
  [/background(?:-color)?:#ffffff/i, 'e-card'],
  [/background(?:-color)?:#f8f6f5/i, 'e-panel'],
  [/background(?:-color)?:#fbeceb/i, 'e-badge'],
  [/(?:^|[;\s"])color:#17171c/i, 'e-t1'],
  [/(?:^|[;\s"])color:#(?:3d3942|33303a|55505a)/i, 'e-t2'],
  [/(?:^|[;\s"])color:#(?:6a646e|8b8588|96909a)/i, 'e-t3'],
];
const darkRules = (prefix = '') => [
  ['e-bg', 'background:#0e0c0e'], ['e-card', 'background:#1a171a'], ['e-panel', 'background:#242024'], ['e-badge', 'background:#3b2120'],
  ['e-t1', 'color:#f4f2f3'], ['e-t2', 'color:#d2cdd0'], ['e-t3', 'color:#9a949a'],
].map(([name, rule]) => `${prefix}.${name}{${rule}!important}`).join('');
const DARK_THEME_CSS = `@media (prefers-color-scheme:dark){${darkRules()}}${darkRules('[data-ogsc] ')}${darkRules('[data-ogsb] ')}`;

function themed(html: string) {
  return html.replace(/<(body|table|td|div|p|h1|span|strong|a)\b([^<>]*)>/g, (tag, name, attrs) => {
    const style = attrs.match(/\sstyle="([^"]*)"/)?.[1];
    if (!style) return tag;
    const names = THEME_CLASSES.filter(([pattern]) => pattern.test(style)).map(([, value]) => value);
    if (!names.length) return tag;
    const existing = attrs.match(/\sclass="([^"]*)"/);
    const next = existing ? attrs.replace(existing[0], ` class="${existing[1]} ${names.join(' ')}"`) : ` class="${names.join(' ')}"${attrs}`;
    return `<${name}${next}>`;
  });
}

function emailShell({ preheader = '', tag = '', content, footer }: { preheader?: string; tag?: string; content: string; footer: string }) {
  const { brand } = siteInfo();
  return themed(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>${escapeHtml(brand)}</title>
<style>:root{color-scheme:light dark}${DARK_THEME_CSS}@media only screen and (max-width:620px){.outer{padding:0!important}.card{border-radius:0!important}.px{padding-left:20px!important;padding-right:20px!important}.hd{padding-left:8px!important;padding-right:20px!important}}</style></head>
<body style="margin:0;padding:0;background:#f1efee;font-family:${FONT};color:${INK};-webkit-text-size-adjust:100%">
${preheader ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${escapeHtml(preheader)}</div>` : ''}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;background:#f1efee"><tr><td class="outer" align="center" style="padding:28px 16px">
<table class="card" role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border-radius:16px;overflow:hidden">
<tr><td class="hd" bgcolor="${DARK}" style="padding:10px 32px 10px 19px;background-color:${DARK};background-image:linear-gradient(${DARK},${DARK})"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td>${wordmark(brand)}</td>${tag ? `<td align="right" style="font:600 11px/1 ${FONT};letter-spacing:.14em;text-transform:uppercase;color:#a9a3a5;mso-line-height-rule:exactly">${escapeHtml(tag)}</td>` : ''}</tr></table></td></tr>
<tr><td bgcolor="${RED}" style="height:3px;background:${RED};font-size:0;line-height:0">&nbsp;</td></tr>
${content}
<tr><td class="px" bgcolor="#f8f6f5" style="padding:20px 32px 22px;background:#f8f6f5;font:400 12px/1.6 ${FONT};color:#8b8588">${footer}</td></tr>
</table>
</td></tr></table></body></html>`);
}

const heading = (title, intro = '') => `<tr><td class="px" style="padding:30px 32px 6px;"><h1 style="margin:0 0 10px;font:800 22px/1.3 ${FONT};letter-spacing:-.01em;color:${INK}">${escapeHtml(title)}</h1>${intro ? `<p style="margin:0;font:400 15px/1.65 ${FONT};color:#55505a">${escapeHtml(intro)}</p>` : ''}</td></tr>`;
const detailRows = (rows) => rows.length ? `<tr><td class="px" style="padding:16px 32px 4px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;background:#f8f6f5;border-radius:12px"><tr><td style="padding:6px 18px 8px">${rows.map(([label, value]) => `<div style="padding:9px 0"><div style="font:600 11px/1.4 ${FONT};letter-spacing:.08em;text-transform:uppercase;color:#96909a">${escapeHtml(label)}</div><div style="padding-top:2px;font:500 15px/1.5 ${FONT};color:${INK};word-break:break-word">${escapeHtml(value || '—')}</div></div>`).join('')}</td></tr></table></td></tr>` : '';
const actionButton = (url, label) => `<tr><td class="px" style="padding:22px 32px 30px;"><a href="${escapeHtml(url)}" style="display:inline-block;padding:13px 22px;border-radius:999px;background:${RED};color:#ffffff;font:700 14px/1 ${FONT};text-decoration:none">${escapeHtml(label)} &rarr;</a></td></tr>`;

/** An alert for the site owner (new enquiry, chat, comment, security). */
export function renderEmail({ title, intro = '', rows = [] as [string, string][], message = '', section = '', button = 'Open in your admin' }) {
  const { brand } = siteInfo();
  const url = adminUrl(section);
  const html = emailShell({
    preheader: intro || title,
    tag: 'Admin alert',
    content: heading(title, intro)
      + detailRows(rows)
      + (message ? `<tr><td class="px" style="padding:16px 32px 4px;"><div style="padding:16px 18px;border-radius:12px;background:#f8f6f5;font:400 14px/1.65 ${FONT};color:#33303a;white-space:pre-wrap">${escapeHtml(message)}</div></td></tr>` : '')
      + (isLocalUrl(url)
        ? `<tr><td class="px" style="padding:20px 32px 28px;font:400 14px/1.6 ${FONT};color:#6a646e">Open your admin to see the details.</td></tr>`
        : actionButton(url, button)),
    footer: `You’re receiving this because notifications are switched on in your ${escapeHtml(brand)} admin. Change them under Notifications &rarr; Email alerts.`,
  });
  const text = [title, intro, ...rows.map(([label, value]) => `${label}: ${value || '—'}`), message ? `\n${message}` : '', isLocalUrl(url) ? '\nOpen your admin to see the details.' : `\n${button}: ${url}`].filter(Boolean).join('\n');
  return { html, text };
}

// Details a visitor typed are only echoed back when they are plain, short and link-free,
// so the confirmation can never be used to send someone else a link or an advert.
const looksLikeLink = (value) => /https?:|www\.|[a-z0-9-]+\.(?:com|net|org|io|xyz|co|ru|cn|info|biz|link|app|dev|me|ly)\b/i.test(value);
const safeEcho = (value, max = 80) => { const clean = singleLine(value, max); return clean && !looksLikeLink(clean) && !/[<>]/.test(clean) ? clean : ''; };

/** The confirmation a visitor receives after sending a project enquiry. */
export function renderInquiryReply({ name = '', projectType = '', budgetRange = '', timeline = '' }) {
  const site = siteInfo();
  const firstName = safeEcho(String(name).trim().split(/\s+/)[0] || '', 30);
  const greeting = firstName ? `Hi ${firstName},` : 'Hello,';
  const rows = [['Project type', safeEcho(projectType)], ['Budget', safeEcho(budgetRange)], ['Timeline', safeEcho(timeline)]].filter(([, value]) => value) as [string, string][];
  const signOff = site.owner || `The ${site.brand} team`;
  const steps = [
    ['1', 'I read your message', 'Every enquiry is read personally, never by a bot.'],
    ['2', 'I reply by email', 'You’ll hear back shortly with questions or a time for a quick call.'],
    ['3', 'We agree the scope', 'Then you get a clear proposal covering pages, features, timeline and cost.'],
  ];
  const paragraph = (value) => `<p style="margin:0 0 14px;font:400 15px/1.7 ${FONT};color:#3d3942">${value}</p>`;
  const html = emailShell({
    preheader: `Thanks for getting in touch. Your enquiry has reached ${site.brand} and you’ll hear back shortly.`,
    tag: 'Enquiry received',
    content: `<tr><td class="px" style="padding:30px 32px 0"><h1 style="margin:0 0 16px;font:800 23px/1.3 ${FONT};letter-spacing:-.01em;color:${INK}">Thanks, your enquiry is in.</h1>
${paragraph(escapeHtml(greeting))}
${paragraph(`Thank you for getting in touch with ${escapeHtml(site.brand)}. This is a quick note to confirm that your message arrived safely and has been recorded.`)}
${paragraph('I’ll review the details and get back to you shortly.')}</td></tr>`
      + (rows.length ? `<tr><td class="px" style="padding:8px 32px 0;font:700 12px/1 ${FONT};letter-spacing:.12em;text-transform:uppercase;color:${RED}">What you sent</td></tr>${detailRows(rows)}` : '')
      + `<tr><td class="px" style="padding:22px 32px 0;font:700 12px/1 ${FONT};letter-spacing:.12em;text-transform:uppercase;color:${RED}">What happens next</td></tr>
<tr><td class="px" style="padding:12px 32px 4px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${steps.map(([number, title, copy]) => `<tr><td style="width:40px;padding:8px 0;vertical-align:top"><div style="width:28px;height:28px;border-radius:50%;background:#fbeceb;color:${RED};font:800 13px/28px ${FONT};text-align:center">${number}</div></td><td style="padding:8px 0;vertical-align:top"><div style="font:700 14px/1.4 ${FONT};color:${INK}">${escapeHtml(title)}</div><div style="font:400 13.5px/1.55 ${FONT};color:#6a646e">${escapeHtml(copy)}</div></td></tr>`).join('')}</table></td></tr>
<tr><td class="px" style="padding:18px 32px 6px;">${paragraph(`If you’d like to add anything in the meantime, just reply to this email${site.email ? ` or write to <a href="mailto:${escapeHtml(site.email)}" style="color:${RED};text-decoration:none;font-weight:600">${escapeHtml(site.email)}</a>` : ''}.`)}
<p style="margin:18px 0 0;font:400 15px/1.6 ${FONT};color:#3d3942">Best regards,<br><strong style="color:${INK}">${escapeHtml(signOff)}</strong>${site.owner ? `<br><span style="font-size:13px;color:#8b8588">${escapeHtml([site.role, site.brand].filter(Boolean).join(' · '))}</span>` : ''}</p></td></tr>`
      + (!isLocalUrl(site.siteUrl) ? actionButton(site.siteUrl, `Visit ${site.siteUrl.replace(/^https?:\/\//, '')}`) : '<tr><td style="height:26px;font-size:0;line-height:0">&nbsp;</td></tr>'),
    footer: `You’re receiving this email because an enquiry was sent from the contact form at ${escapeHtml(!isLocalUrl(site.siteUrl) ? site.siteUrl.replace(/^https?:\/\//, '') : site.brand)} using this address. If that wasn’t you, you can ignore this message and nothing further will be sent.`,
  });
  const text = [
    greeting, '',
    `Thank you for getting in touch with ${site.brand}. This is a quick note to confirm that your message arrived safely and has been recorded.`,
    'I’ll review the details and get back to you shortly.', '',
    ...(rows.length ? ['What you sent:', ...rows.map(([label, value]) => `- ${label}: ${value}`), ''] : []),
    'What happens next:', ...steps.map(([number, title, copy]) => `${number}. ${title}. ${copy}`), '',
    `If you’d like to add anything in the meantime, just reply to this email${site.email ? ` or write to ${site.email}` : ''}.`, '',
    'Best regards,', signOff,
  ].join('\n');
  return { html, text, subject: `We’ve received your enquiry | ${site.brand}`, replyTo: site.email, fromName: site.owner ? `${site.owner} at ${site.brand}` : site.brand };
}

/**
 * Sends the confirmation without holding up the visitor's request. It is skipped when
 * email is not set up or the owner has switched the auto-reply off.
 */
export function sendInquiryAutoReply(inquiry: { name?: string; email: string; projectType?: string; budgetRange?: string; timeline?: string; notificationId?: string }) {
  if (!getNotificationSettings().autoReply || !mailStatus().configured || !emailPattern.test(inquiry.email)) return false;
  const { html, text, subject, replyTo, fromName } = renderInquiryReply(inquiry);
  // The outcome is kept on the enquiry's notification, so it can be checked later.
  const record = (outcome: string) => {
    if (!inquiry.notificationId) return;
    try {
      const row = one('SELECT meta_json FROM notifications WHERE id = ?', [inquiry.notificationId]);
      if (!row) return;
      let meta: any = {};
      try { meta = JSON.parse(row.meta_json || '{}'); } catch { meta = {}; }
      run('UPDATE notifications SET meta_json = ? WHERE id = ?', [JSON.stringify({ ...meta, autoReply: outcome }), inquiry.notificationId]);
    } catch { /* Recording the outcome must never break anything. */ }
  };
  setImmediate(() => {
    sendEmail({ to: [inquiry.email], subject, html, text, replyTo, fromName })
      .then(() => record('sent'))
      .catch((error) => { record('failed'); console.error('Enquiry confirmation email failed:', error?.code || error?.responseCode || error?.message || 'mail error'); });
  });
  return true;
}

export async function sendEmail({ to, subject, html, text, replyTo = '', fromName = '', files = [] as MailFile[] }) {
  const status = mailStatus();
  if (!status.configured) throw new Error(status.missing === 'RESEND_FROM' ? 'Add RESEND_FROM (your sender address) to the server’s .env file.' : 'Email isn’t set up yet. Add RESEND_API_KEY and RESEND_FROM to the server’s .env file.');
  const recipients = (Array.isArray(to) ? to : [to]).filter((item) => emailPattern.test(item));
  if (!recipients.length) throw new Error('Add at least one notification email address.');
  const safeReplyTo = replyTo && emailPattern.test(replyTo) ? replyTo : '';
  const logo = String(html).includes(`cid:${LOGO_CID}`) ? brandLogo() : null;
  // A message to a visitor is sent under a personal name instead of the alerts label.
  const address = (status.from.match(/<([^>]+)>/)?.[1] || status.from).trim();
  const cleanName = singleLine(fromName, 60).replace(/[<>"\\]/g, '');
  const from = cleanName && emailPattern.test(address) ? `${cleanName} <${address}>` : status.from;
  if (status.provider === 'resend') return sendWithResend({ from, to: recipients, subject: singleLine(subject, 180), html, text, replyTo: safeReplyTo, logo, files });
  const info = await getTransport().sendMail({
    from: status.provider === 'smtp' && cleanName && emailPattern.test(address) ? from : process.env.SMTP_FROM, to: recipients.join(', '), subject: singleLine(subject, 180), html, text,
    ...(replyTo && emailPattern.test(replyTo) ? { replyTo } : {}),
    ...(logo || files.length ? { attachments: [...(logo ? [{ filename: 'logo.png', content: logo, cid: LOGO_CID }] : []), ...files.map((file) => ({ filename: file.filename, content: file.content, contentType: file.contentType }))] } : {}),
    headers: { 'X-Auto-Response-Suppress': 'All', 'Auto-Submitted': 'auto-generated' },
  });
  return { messageId: info?.messageId || '', accepted: info?.accepted || recipients };
}

/* ------------------------------------------------------------------ booking emails */

/**
 * The email a visitor gets about their call: booked, waiting for confirmation, or cancelled.
 * `when` is the time already written out in the visitor's own time zone.
 */
export function renderBookingEmail(kind: 'confirmed' | 'pending' | 'cancelled', { booking, callTitle, duration, when }: { booking: any; callTitle: string; duration: number; when: { date: string; time: string; zone: string; zoneName: string } }) {
  const site = siteInfo();
  const firstName = safeEcho(String(booking.name || '').trim().split(/\s+/)[0] || '', 30);
  const greeting = firstName ? `Hi ${firstName},` : 'Hello,';
  const signOff = site.owner || `The ${site.brand} team`;
  const paragraph = (value: string) => `<p style="margin:0 0 14px;font:400 15px/1.7 ${FONT};color:#3d3942">${value}</p>`;
  const copy = {
    confirmed: { tag: 'Call booked', title: 'Your call is booked.', lead: `Your ${escapeHtml(callTitle.toLowerCase())} with ${escapeHtml(site.owner || site.brand)} is confirmed. The details are below, and a calendar invitation is attached.`, subject: `Your call is booked | ${site.brand}` },
    pending: { tag: 'Call requested', title: 'Your request is in.', lead: `Thanks for requesting a ${escapeHtml(callTitle.toLowerCase())} with ${escapeHtml(site.owner || site.brand)}. I’ll confirm the time shortly and you’ll get another email as soon as I do.`, subject: `Call request received | ${site.brand}` },
    cancelled: { tag: 'Call cancelled', title: 'Your call has been cancelled.', lead: `Your ${escapeHtml(callTitle.toLowerCase())} with ${escapeHtml(site.owner || site.brand)} has been cancelled, and the time has been released.`, subject: `Your call was cancelled | ${site.brand}` },
  }[kind];
  const rows: [string, string][] = [['Date', when.date], ['Time', `${when.time} (${when.zone})`], ['Length', `${duration} minutes`]];
  const topic = safeEcho(booking.topic); if (topic) rows.push(['Topic', topic]);
  if (kind === 'confirmed') rows.push(['Where', booking.meetUrl ? 'Google Meet (video call)' : 'I’ll send the call link before we meet']);
  const reason = kind === 'cancelled' ? singleLine(booking.cancelReason, 300) : '';
  const html = emailShell({
    preheader: `${when.date} at ${when.time} (${when.zone}).`,
    tag: copy.tag,
    content: `<tr><td class="px" style="padding:30px 32px 0"><h1 style="margin:0 0 16px;font:800 23px/1.3 ${FONT};letter-spacing:-.01em;color:${INK}">${copy.title}</h1>${paragraph(escapeHtml(greeting))}${paragraph(copy.lead)}${reason ? paragraph(`<strong style="color:${INK}">Reason:</strong> ${escapeHtml(reason)}`) : ''}</td></tr>`
      + detailRows(rows)
      + (kind === 'confirmed' && booking.meetUrl ? actionButton(booking.meetUrl, 'Join with Google Meet') : '')
      + `<tr><td class="px" style="padding:${kind === 'confirmed' && booking.meetUrl ? '0' : '18px'} 32px 26px">${paragraph(kind === 'cancelled' ? `You’re welcome to book another time${!isLocalUrl(site.siteUrl) ? ` at <a href="${escapeHtml(site.siteUrl)}" style="color:${RED};text-decoration:none;font-weight:600">${escapeHtml(site.siteUrl.replace(/^https?:\/\//, ''))}</a>` : ''}, or reply to this email.` : 'Need to change the time or cancel? Just reply to this email and I’ll sort it out.')}<p style="margin:18px 0 0;font:400 15px/1.6 ${FONT};color:#3d3942">Best regards,<br><strong style="color:${INK}">${escapeHtml(signOff)}</strong>${site.owner ? `<br><span style="font-size:13px;color:#8b8588">${escapeHtml([site.role, site.brand].filter(Boolean).join(' · '))}</span>` : ''}</p></td></tr>`,
    footer: `You’re receiving this email because a call was booked with ${escapeHtml(site.brand)} using this address. If that wasn’t you, reply to let us know and it will be cancelled.`,
  });
  const text = [greeting, '', copy.lead.replace(/<[^>]+>/g, ''), reason && `Reason: ${reason}`, '', ...rows.map(([label, value]) => `${label}: ${value}`), kind === 'confirmed' && booking.meetUrl ? `\nJoin the call: ${booking.meetUrl}` : '', '', kind === 'cancelled' ? 'You’re welcome to book another time, or reply to this email.' : 'Need to change the time or cancel? Just reply to this email.', '', 'Best regards,', signOff].filter((line) => typeof line === 'string').join('\n');
  return { html, text, subject: copy.subject, replyTo: site.email, fromName: site.owner ? `${site.owner} at ${site.brand}` : site.brand, brand: site.brand, ownerEmail: site.email };
}

/** Sends the visitor's booking email in the background. Never holds up or fails the booking. */
export function sendBookingEmail(kind: 'confirmed' | 'pending' | 'cancelled', details: { booking: any; callTitle: string; duration: number; when: { date: string; time: string; zone: string; zoneName: string } }, calendarFile = '') {
  if (!mailStatus().configured || !emailPattern.test(details.booking.email)) return false;
  const { html, text, subject, replyTo, fromName } = renderBookingEmail(kind, details);
  setImmediate(() => {
    sendEmail({ to: [details.booking.email], subject, html, text, replyTo, fromName, files: calendarFile ? [{ filename: kind === 'cancelled' ? 'cancelled.ics' : 'call.ics', content: calendarFile, contentType: `text/calendar; charset=utf-8; method=${kind === 'cancelled' ? 'CANCEL' : 'PUBLISH'}` }] : [] })
      .catch((error) => console.error('Booking email failed:', error?.code || error?.responseCode || error?.message || 'mail error'));
  });
  return true;
}

/* ------------------------------------------------------------------ notify */

const recentEmailKeys = new Map<string, number>();
const COALESCE_MS = 10 * 60 * 1000;

/**
 * Records a notification and, if enabled, emails it straight away (without delaying
 * the visitor's request). `coalesceKey` limits repeat emails, e.g. one email per
 * live chat every 10 minutes, while every event still appears in the admin.
 */
export function notify(type: NotificationType, { title, body = '', entityId = '', meta = {}, email = null as any, coalesceKey = '' }) {
  const config = NOTIFICATION_TYPES[type];
  const settings = getNotificationSettings();
  const id = randomUUID();
  const now = Date.now();
  const wantsEmail = Boolean(email && settings.email[type] && settings.recipients.length && mailStatus().configured);
  let status = wantsEmail ? 'queued' : !settings.email[type] ? 'off' : !mailStatus().configured ? 'not_configured' : !settings.recipients.length ? 'no_recipient' : 'skipped';
  if (wantsEmail && coalesceKey && now - (recentEmailKeys.get(coalesceKey) || 0) < COALESCE_MS) status = 'grouped';
  run(`INSERT INTO notifications (id, type, title, body, section, entity_id, meta_json, email_status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, type, singleLine(title, 200), String(body || '').slice(0, 1200), config.section, String(entityId || ''), JSON.stringify(meta || {}), status, new Date(now).toISOString()]);
  // Keep the table tidy: notifications older than 180 days are removed.
  if (Math.random() < 0.02) run('DELETE FROM notifications WHERE created_at < ?', [new Date(now - 180 * 86400000).toISOString()]);
  if (status === 'queued') {
    if (coalesceKey) recentEmailKeys.set(coalesceKey, now);
    const { html, text } = renderEmail({ section: config.section, ...email });
    setImmediate(() => {
      sendEmail({ to: settings.recipients, subject: email.subject || title, html, text, replyTo: email.replyTo })
        .then(() => run("UPDATE notifications SET email_status = 'sent' WHERE id = ?", [id]))
        .catch((error) => {
          console.error(`Notification email failed (${type}):`, error?.code || error?.responseCode || error?.message || 'mail error');
          run("UPDATE notifications SET email_status = 'failed', email_error = ? WHERE id = ?", [String(error?.response || error?.message || 'Email could not be sent.').slice(0, 300), id]);
        });
    });
  }
  return { id, emailQueued: status === 'queued' };
}

/* ------------------------------------------------------------------ admin queries */

const mapNotification = (row) => ({
  id: row.id, type: row.type, title: row.title, body: row.body, section: row.section, entityId: row.entity_id,
  emailStatus: row.email_status, emailError: row.email_error, createdAt: row.created_at, readAt: row.read_at,
  meta: (() => { try { return JSON.parse(row.meta_json || '{}'); } catch { return {}; } })(),
});

export function listNotifications({ filter = 'all', limit = 200 } = {}) {
  const groups = { inquiries: ['inquiry'], chats: ['chat_started', 'chat_handoff', 'chat_message'], comments: ['comment'], security: ['security', 'signin'] };
  let where = '1 = 1'; const params = [];
  if (filter === 'unread') where = 'read_at IS NULL';
  else if (groups[filter]) { where = `type IN (${groups[filter].map(() => '?').join(',')})`; params.push(...groups[filter]); }
  const items = all(`SELECT * FROM notifications WHERE ${where} ORDER BY created_at DESC LIMIT ?`, [...params, Math.min(500, Math.max(1, Number(limit) || 200))]).map(mapNotification);
  const counts = { all: 0, unread: 0, inquiries: 0, chats: 0, comments: 0, security: 0 };
  for (const row of all('SELECT type, read_at FROM notifications')) {
    counts.all += 1; if (!row.read_at) counts.unread += 1;
    for (const [group, types] of Object.entries(groups)) if ((types as string[]).includes(row.type)) counts[group] += 1;
  }
  return { items, counts };
}

export function unreadSummary() {
  return {
    unread: one('SELECT COUNT(*) AS count FROM notifications WHERE read_at IS NULL')?.count || 0,
    latest: all('SELECT * FROM notifications ORDER BY created_at DESC LIMIT 8').map(mapNotification),
  };
}

export function markNotificationsRead({ ids = [], all: everything = false }) {
  const stamp = new Date().toISOString();
  if (everything) return run('UPDATE notifications SET read_at = ? WHERE read_at IS NULL', [stamp]).changes;
  const list = (Array.isArray(ids) ? ids : []).filter((id) => typeof id === 'string').slice(0, 500);
  if (!list.length) return 0;
  return run(`UPDATE notifications SET read_at = ? WHERE read_at IS NULL AND id IN (${list.map(() => '?').join(',')})`, [stamp, ...list]).changes;
}

export function deleteNotifications({ ids = [], read = false }) {
  if (read) return run('DELETE FROM notifications WHERE read_at IS NOT NULL').changes;
  const list = (Array.isArray(ids) ? ids : []).filter((id) => typeof id === 'string').slice(0, 500);
  if (!list.length) return 0;
  return run(`DELETE FROM notifications WHERE id IN (${list.map(() => '?').join(',')})`, list).changes;
}
