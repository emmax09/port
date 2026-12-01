import { adjustImage } from './ImageAdjust.tsx';
import { useEffect, useMemo, useState } from 'react';
import { adminRequest, prettyDate } from './api.ts';
import { AdminActionButton, AdminLoadingState, AdminSpinner } from './AdminUI.tsx';

/* ------------------------------------------------------------------ helpers */

export function AdminAvatar({ user, className = '' }) {
  const [broken, setBroken] = useState(false);
  const letter = (user?.displayName || user?.email || 'A').trim().slice(0, 1).toUpperCase();
  useEffect(() => setBroken(false), [user?.avatarUrl]);
  return <span className={`admin-avatar${user?.avatarUrl && !broken ? ' has-image' : ''}${className ? ` ${className}` : ''}`}>
    {user?.avatarUrl && !broken ? <img src={user.avatarUrl} alt="" onError={() => setBroken(true)} /> : letter}
  </span>;
}

export function deviceLabel(userAgent = '') {
  const ua = String(userAgent);
  if (!ua) return 'Unknown device';
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox'
    : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : /curl|node|axios|python|Go-http/i.test(ua) ? 'Script' : 'Browser';
  const os = /iPhone|iPad|iPod/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac OS X|Macintosh/.test(ua) ? 'macOS'
    : /Windows/.test(ua) ? 'Windows' : /CrOS/.test(ua) ? 'ChromeOS' : /Linux/.test(ua) ? 'Linux' : '';
  return os ? `${browser} on ${os}` : browser;
}

function deviceKind(userAgent = '') {
  return /iPhone|Android.+Mobile|iPod/.test(userAgent) ? 'phone' : /iPad|Android/.test(userAgent) ? 'tablet' : 'desktop';
}

function ipLabel(ip = '') {
  if (!ip) return 'Unknown network';
  if (ip === '::1' || ip === '127.0.0.1' || ip === 'localhost') return 'This computer (local)';
  return ip;
}

export function timeAgo(value) {
  const time = Date.parse(value || '');
  if (!time) return '';
  const seconds = Math.round((Date.now() - time) / 1000);
  if (seconds < 45) return 'Just now';
  if (seconds < 3600) { const n = Math.round(seconds / 60); return `${n} minute${n === 1 ? '' : 's'} ago`; }
  if (seconds < 86400) { const n = Math.round(seconds / 3600); return `${n} hour${n === 1 ? '' : 's'} ago`; }
  if (seconds < 604800) { const n = Math.round(seconds / 86400); return `${n} day${n === 1 ? '' : 's'} ago`; }
  return prettyDate(value, { month: 'short', day: 'numeric', year: 'numeric' });
}

const fullTime = (value) => value ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : '';

const outcomes = {
  success: ['Signed in', 'ok'],
  success_authenticator: ['Signed in with authenticator', 'ok'],
  success_recovery: ['Signed in with recovery code', 'warn'],
  wrong_password: ['Wrong password', 'bad'],
  unknown_email: ['Unknown email', 'bad'],
  wrong_2fa_code: ['Wrong authenticator code', 'bad'],
  wrong_recovery_code: ['Wrong recovery code', 'bad'],
};

function SecIcon({ name }) {
  const paths = {
    shield: <><path d="M12 3 4.5 6v5.5c0 4.5 3.2 8.4 7.5 9.5 4.3-1.1 7.5-5 7.5-9.5V6L12 3Z" /><path d="m9 12 2 2 4-4" /></>,
    phone: <><rect x="7" y="2.5" width="10" height="19" rx="2.5" /><path d="M11 18.5h2" /></>,
    tablet: <><rect x="4.5" y="3" width="15" height="18" rx="2.5" /><path d="M11 18h2" /></>,
    desktop: <><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" /></>,
    key: <><circle cx="8" cy="15" r="4" /><path d="m11 12 8.5-8.5M16 7l2.5 2.5M14 9l2 2" /></>,
    list: <><path d="M9 6h11M9 12h11M9 18h11" /><circle cx="4.5" cy="6" r="1" /><circle cx="4.5" cy="12" r="1" /><circle cx="4.5" cy="18" r="1" /></>,
    login: <><path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4" /><path d="M10 16l4-4-4-4M14 12H4" /></>,
    pulse: <><path d="M3 12h4l2.2-6 4.2 12 2.2-6H21" /></>,
    lock: <><rect x="4.5" y="10.5" width="15" height="10" rx="2.2" /><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" /></>,
    alert: <><path d="M12 3.5 2.8 19.5h18.4L12 3.5Z" /><path d="M12 10v4M12 17h.01" /></>,
    copy: <><rect x="8.5" y="8.5" width="11" height="11" rx="2" /><path d="M15.5 8.5V6.5a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2" /></>,
    download: <><path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14" /></>,
    camera: <><path d="M4 8.5A2 2 0 0 1 6 6.5h2l1.5-2h5l1.5 2h2a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z" /><circle cx="12" cy="13" r="3.5" /></>,
  };
  return <svg className="admin-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{paths[name] || paths.shield}</svg>;
}

function CopyButton({ text, label = 'Copy' }) {
  const [copied, setCopied] = useState(false);
  return <button type="button" className="admin-quiet sec-copy" onClick={async () => {
    try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* Clipboard blocked; the text is still visible to copy by hand. */ }
  }}><SecIcon name="copy" />{copied ? 'Copied' : label}</button>;
}

/* ------------------------------------------------------------------ account */

export function AccountPanel({ user, csrfToken, onUserChange }) {
  const [displayName, setDisplayName] = useState(user.displayName || '');
  const [avatarUrl, setAvatarUrl] = useState(user.avatarUrl || '');
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<[string, string] | null>(null);
  const [over, setOver] = useState(false);
  const dirty = displayName !== (user.displayName || '') || avatarUrl !== (user.avatarUrl || '');

  async function save(next = { displayName, avatarUrl }, message = 'Profile saved.') {
    setBusy(true); setNotice(null);
    try {
      const result = await adminRequest('/account', { method: 'PUT', body: next, csrfToken });
      onUserChange(result);
      setDisplayName(result.displayName); setAvatarUrl(result.avatarUrl);
      setNotice(['ok', message]);
    } catch (error) { setNotice(['error', error.message]); }
    finally { setBusy(false); }
  }

  async function upload(picked) {
    if (!picked) return;
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(picked.type)) { setNotice(['error', 'Choose a PNG, JPG, WebP or GIF image.']); return; }
    // A square crop, shown as the circle it will appear in. Animated GIFs are uploaded as they are.
    const file = await adjustImage(picked, { aspect: 1, round: true, purpose: 'profile photo' });
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { setNotice(['error', 'That image is larger than 5 MB. Choose a smaller one.']); return; }
    setUploading(true); setNotice(null);
    try {
      const data = new FormData(); data.set('image', file);
      const result = await adminRequest('/uploads', { method: 'POST', body: data, csrfToken });
      setAvatarUrl(result.url);
      await save({ displayName, avatarUrl: result.url }, 'Avatar updated.');
    } catch (error) { setNotice(['error', error.message]); }
    finally { setUploading(false); }
  }

  const preview = { ...user, displayName, avatarUrl };
  return <div className="sec-stack">
    <div className="admin-card sec-card">
      <div className="sec-card-head"><div><h2>Your admin profile</h2><p>Your avatar and name appear in the admin header and sidebar. They are never shown on the public site.</p></div></div>
      <div className="account-avatar-row">
        <label className={`account-avatar-drop${over ? ' is-over' : ''}${uploading ? ' is-busy' : ''}`}
          onDragOver={(event) => { event.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
          onDrop={(event) => { event.preventDefault(); setOver(false); void upload(event.dataTransfer.files?.[0]); }}>
          <AdminAvatar user={preview} className="account-avatar-preview" />
          <span className="account-avatar-badge">{uploading ? <AdminSpinner label="Uploading avatar" /> : <SecIcon name="camera" />}</span>
          <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" disabled={uploading} aria-label="Upload avatar" onChange={(event) => { void upload(event.target.files?.[0]); event.target.value = ''; }} />
        </label>
        <div className="account-avatar-copy">
          <strong>{uploading ? 'Uploading…' : avatarUrl ? 'Avatar uploaded' : 'Upload an avatar'}</strong>
          <small>PNG, JPG, WebP or GIF, up to 5 MB. A square image works best; it is shown as a circle. Click the picture or drop an image on it.</small>
          <span className="account-avatar-actions">
            <label className="admin-secondary upload-replace">{avatarUrl ? 'Replace image' : 'Choose image'}<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" disabled={uploading} onChange={(event) => { void upload(event.target.files?.[0]); event.target.value = ''; }} /></label>
            {avatarUrl && <button type="button" className="admin-quiet danger" disabled={busy || uploading} onClick={() => { setAvatarUrl(''); void save({ displayName, avatarUrl: '' }, 'Avatar removed. Your initial is shown instead.'); }}>Remove</button>}
          </span>
        </div>
      </div>
      <form className="settings-grid account-form" onSubmit={(event) => { event.preventDefault(); void save(); }}>
        <label className="admin-field"><span>Display name <em>optional</em></span><input value={displayName} maxLength={80} onChange={(event) => setDisplayName(event.target.value)} placeholder="e.g. Emmanuel" /></label>
        <label className="admin-field"><span>Sign-in email</span><input value={user.email} readOnly disabled /><small>Your sign-in email can only be changed from the server.</small></label>
        <div className="account-form-actions"><AdminActionButton className="admin-primary" type="submit" loading={busy && !uploading} loadingLabel="Saving…" disabled={!dirty}>Save profile</AdminActionButton>{notice && <p className={`admin-notice${notice[0] === 'error' ? ' error' : ''}`} role="status">{notice[1]}</p>}</div>
      </form>
    </div>
  </div>;
}

/* ------------------------------------------------------------------ security */

const securityTabs = [
  ['twofactor', 'Two-factor', 'shield'],
  ['logins', 'Login activity', 'login'],
  ['sessions', 'Active sessions', 'desktop'],
  ['activity', 'Activity', 'pulse'],
  ['password', 'Password', 'lock'],
];

export function SecurityPanel({ user, csrfToken, onUserChange }) {
  const [tab, setTabState] = useState(() => {
    try { const saved = window.localStorage.getItem('codec-admin-security-tab'); return securityTabs.some(([key]) => key === saved) ? saved : 'twofactor'; } catch { return 'twofactor'; }
  });
  const [overview, setOverview] = useState(null);
  const [error, setError] = useState('');
  const setTab = (key) => { setTabState(key); try { window.localStorage.setItem('codec-admin-security-tab', key); } catch { /* not remembered */ } };
  const refresh = () => adminRequest('/security/overview').then(setOverview).catch((reason) => setError(reason.message));
  useEffect(() => { void refresh(); }, []);

  const stats = overview ? [
    ['shield', 'Two-factor', overview.twoFactorEnabled ? 'On' : 'Off', overview.twoFactorEnabled ? `Since ${prettyDate(overview.twoFactorEnabledAt, { month: 'short', day: 'numeric', year: 'numeric' })}` : 'Recommended', overview.twoFactorEnabled ? 'ok' : 'warn', 'twofactor'],
    ['desktop', 'Active sessions', String(overview.activeSessions), overview.activeSessions === 1 ? 'Only this device' : 'Signed-in devices', 'neutral', 'sessions'],
    ['alert', 'Failed sign-ins', String(overview.failedAttempts24h), 'In the last 24 hours', overview.failedAttempts24h ? 'bad' : 'ok', 'logins'],
    ['login', 'Last sign-in', overview.lastLoginAt ? timeAgo(overview.lastLoginAt) : 'Never', overview.lastLoginAt ? fullTime(overview.lastLoginAt) : '', 'neutral', 'logins'],
  ] : [];

  return <div className="sec-stack">
    {error && <p className="admin-notice error">{error}</p>}
    <div className="sec-stats">{overview ? stats.map(([icon, label, value, meta, tone, target]) => <button type="button" key={label} className={`sec-stat is-${tone}`} onClick={() => setTab(target)}><span className="sec-stat-icon"><SecIcon name={icon} /></span><span className="sec-stat-copy"><small>{label}</small><strong>{value}</strong><em>{meta}</em></span></button>) : <AdminLoadingState label="Loading security summary" variant="rows" count={1} />}</div>
    <div className="sec-tabs" role="tablist" aria-label="Security sections">{securityTabs.map(([key, label, icon]) => <button key={key} type="button" role="tab" id={`sec-tab-${key}`} aria-selected={tab === key} aria-controls={`sec-panel-${key}`} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}><SecIcon name={icon} /><span>{label}</span></button>)}</div>
    <div className="sec-panel" role="tabpanel" id={`sec-panel-${tab}`} aria-labelledby={`sec-tab-${tab}`}>
      {tab === 'twofactor' && <TwoFactorPanel user={user} overview={overview} csrfToken={csrfToken} onChanged={(enabled) => { onUserChange({ ...user, twoFactorEnabled: enabled }); void refresh(); }} />}
      {tab === 'logins' && <LoginActivity />}
      {tab === 'sessions' && <SessionsPanel csrfToken={csrfToken} onChanged={refresh} />}
      {tab === 'activity' && <ActivityTab />}
      {tab === 'password' && <PasswordPanel csrfToken={csrfToken} onChanged={refresh} />}
    </div>
  </div>;
}

function RecoveryCodes({ codes, onDone, doneLabel = "I've saved these codes" }) {
  const text = `Admin recovery codes\nEach code can be used once if you lose access to your authenticator app.\n\n${codes.join('\n')}\n`;
  const download = () => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    link.download = 'admin-recovery-codes.txt';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
  return <div className="sec-recovery">
    <div className="sec-recovery-head"><SecIcon name="key" /><div><strong>Save your recovery codes</strong><p>If you lose your phone, each code lets you sign in once. They are shown only now, so keep them somewhere safe, like a password manager.</p></div></div>
    <ol className="sec-recovery-codes">{codes.map((code) => <li key={code}><code>{code}</code></li>)}</ol>
    <div className="sec-row-actions"><CopyButton text={codes.join('\n')} label="Copy codes" /><button type="button" className="admin-quiet sec-copy" onClick={download}><SecIcon name="download" />Download .txt</button>{onDone && <button type="button" className="admin-primary" onClick={onDone}>{doneLabel}</button>}</div>
  </div>;
}

function TwoFactorPanel({ user, overview, csrfToken, onChanged }) {
  const enabled = overview ? overview.twoFactorEnabled : user.twoFactorEnabled;
  const [setup, setSetup] = useState(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<[string, string] | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [confirm, setConfirm] = useState<'' | 'disable' | 'codes'>('');
  const [password, setPassword] = useState('');

  async function start() {
    setBusy(true); setNotice(null);
    try { setSetup(await adminRequest('/security/2fa/setup', { method: 'POST', body: {}, csrfToken })); setCode(''); }
    catch (error) { setNotice(['error', error.message]); }
    finally { setBusy(false); }
  }
  async function enable(event) {
    event.preventDefault(); setBusy(true); setNotice(null);
    try {
      const result = await adminRequest('/security/2fa/enable', { method: 'POST', body: { code }, csrfToken });
      setCodes(result.recoveryCodes); setSetup(null); onChanged(true);
    } catch (error) { setNotice(['error', error.message]); }
    finally { setBusy(false); }
  }
  async function confirmWithPassword(event) {
    event.preventDefault(); setBusy(true); setNotice(null);
    try {
      if (confirm === 'disable') {
        await adminRequest('/security/2fa/disable', { method: 'POST', body: { password }, csrfToken });
        setNotice(['ok', 'Two-factor authentication is off. You will sign in with your password only.']); onChanged(false);
      } else {
        const result = await adminRequest('/security/2fa/recovery-codes', { method: 'POST', body: { password }, csrfToken });
        setCodes(result.recoveryCodes); onChanged(true);
      }
      setConfirm(''); setPassword('');
    } catch (error) { setNotice(['error', error.message]); }
    finally { setBusy(false); }
  }

  if (codes) return <div className="admin-card sec-card"><RecoveryCodes codes={codes} onDone={() => { setCodes(null); setNotice(['ok', 'Two-factor authentication is on. You will be asked for a code each time you sign in.']); }} /></div>;

  return <div className="admin-card sec-card">
    <div className="sec-card-head">
      <div><h2>Two-factor authentication</h2><p>Protect the admin area with a 6-digit code from an authenticator app (Google Authenticator, Microsoft Authenticator, Authy or 1Password) as well as your password. It is optional, and you can turn it off at any time.</p></div>
      <label className={`sec-switch${enabled ? ' is-on' : ''}`}>
        <input type="checkbox" role="switch" checked={Boolean(enabled) || Boolean(setup)} disabled={busy || !overview} aria-label="Require an authenticator code when signing in"
          onChange={(event) => { if (event.target.checked) { if (!enabled) void start(); } else if (setup) { setSetup(null); } else { setConfirm('disable'); setPassword(''); } }} />
        <span aria-hidden="true" /><b>{enabled ? 'On' : setup ? 'Setting up' : 'Off'}</b>
      </label>
    </div>

    {!enabled && !setup && <div className="sec-callout is-warn"><SecIcon name="alert" /><div><strong>Two-factor authentication is off</strong><p>Anyone with your password could sign in. Turn it on for stronger protection.</p></div><AdminActionButton className="admin-primary" type="button" loading={busy} loadingLabel="Preparing…" onClick={start}>Set up authenticator</AdminActionButton></div>}

    {setup && <form className="sec-setup" onSubmit={enable}>
      <ol className="sec-steps">
        <li><span>1</span><div><strong>Scan this QR code</strong><p>Open your authenticator app, tap <em>Add</em> or <em>+</em>, then scan the code.</p></div></li>
        <li><span>2</span><div><strong>Or enter the key by hand</strong><p>Choose <em>Enter a setup key</em>, use the key below, and pick <em>Time based</em>.</p><div className="sec-secret"><code>{setup.secret.replace(/(.{4})/g, '$1 ').trim()}</code><CopyButton text={setup.secret} /></div><small>Account: {setup.issuer} ({setup.account})</small></div></li>
        <li><span>3</span><div><strong>Enter the 6-digit code</strong><p>Type the code your app shows to finish turning it on.</p>
          <div className="sec-code-row"><input className="sec-code-input" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} placeholder="123 456" value={code} onChange={(event) => setCode(event.target.value.replace(/[^\d ]/g, ''))} aria-label="6-digit code" required autoFocus />
            <AdminActionButton className="admin-primary" type="submit" loading={busy} loadingLabel="Checking…" disabled={code.replace(/\D/g, '').length !== 6}>Verify & turn on</AdminActionButton></div></div></li>
      </ol>
      <div className="sec-qr"><img src={setup.qr} alt="QR code for your authenticator app" width="220" height="220" /><button type="button" className="admin-quiet" onClick={() => setSetup(null)}>Cancel setup</button></div>
    </form>}

    {enabled && !confirm && <div className="sec-callout is-ok"><SecIcon name="shield" /><div><strong>Your admin area is protected</strong><p>You'll be asked for a code from your authenticator app each time you sign in. {overview ? `${overview.recoveryCodesRemaining} of 8 recovery codes left.` : ''}</p></div><button type="button" className="admin-secondary" onClick={() => { setConfirm('codes'); setPassword(''); }}>New recovery codes</button></div>}
    {enabled && overview && overview.recoveryCodesRemaining <= 2 && !confirm && <p className="admin-notice error">You're running low on recovery codes. Create new ones so you can't get locked out.</p>}

    {confirm && <form className="sec-confirm" onSubmit={confirmWithPassword}>
      <strong>{confirm === 'disable' ? 'Turn off two-factor authentication?' : 'Create new recovery codes?'}</strong>
      <p>{confirm === 'disable' ? 'Enter your password to confirm. Your authenticator app will no longer be needed to sign in.' : 'Enter your password to confirm. Your old recovery codes will stop working.'}</p>
      <div className="sec-code-row"><input type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Your password" aria-label="Your password" required autoFocus />
        <AdminActionButton className={confirm === 'disable' ? 'admin-danger' : 'admin-primary'} type="submit" loading={busy} loadingLabel="Confirming…">{confirm === 'disable' ? 'Turn off' : 'Create codes'}</AdminActionButton>
        <button type="button" className="admin-quiet" onClick={() => { setConfirm(''); setNotice(null); }}>Cancel</button></div>
    </form>}
    {notice && <p className={`admin-notice${notice[0] === 'error' ? ' error' : ''}`} role="status">{notice[1]}</p>}
  </div>;
}

function LoginActivity() {
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all');
  const load = () => adminRequest('/security/logins?limit=150').then(setItems).catch((reason) => setError(reason.message));
  useEffect(() => { void load(); }, []);
  const shown = useMemo(() => (items || []).filter((item) => filter === 'all' || (filter === 'ok' ? item.outcome.startsWith('success') : !item.outcome.startsWith('success'))), [items, filter]);
  const failed = (items || []).filter((item) => !item.outcome.startsWith('success')).length;
  return <div className="admin-card sec-card">
    <div className="sec-card-head"><div><h2>Login activity</h2><p>Every sign-in attempt to the admin area, kept for 90 days. If you see sign-ins you don't recognise, change your password and sign out other sessions.</p></div>
      <div className="sec-filter" role="group" aria-label="Filter login activity">{[['all', 'All'], ['ok', 'Successful'], ['bad', `Failed${failed ? ` · ${failed}` : ''}`]].map(([key, label]) => <button key={key} type="button" className={filter === key ? 'active' : ''} aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}</button>)}</div></div>
    {error ? <p className="admin-notice error">{error}</p> : !items ? <AdminLoadingState label="Loading login activity" variant="rows" count={5} /> : shown.length ? <ul className="sec-list">{shown.map((item) => {
      const [label, tone] = outcomes[item.outcome] || [item.outcome.replace(/_/g, ' '), 'bad'];
      return <li key={item.id} className="sec-list-row">
        <span className={`sec-dot is-${tone}`}><SecIcon name={deviceKind(item.userAgent)} /></span>
        <span className="sec-list-main"><strong>{label}</strong><small>{deviceLabel(item.userAgent)} · {ipLabel(item.ip)}{item.outcome === 'unknown_email' && item.email ? ` · tried ${item.email}` : ''}</small></span>
        <time dateTime={item.createdAt} title={fullTime(item.createdAt)}>{timeAgo(item.createdAt)}</time>
      </li>; })}</ul> : <p className="admin-muted sec-empty">{filter === 'bad' ? 'No failed sign-in attempts. 👍' : 'No sign-ins recorded yet.'}</p>}
  </div>;
}

function SessionsPanel({ csrfToken, onChanged }) {
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const load = () => adminRequest('/security/sessions').then(setItems).catch((reason) => setError(reason.message));
  useEffect(() => { void load(); }, []);
  async function revoke(id) {
    setBusy(id); setNotice('');
    try { await adminRequest(`/security/sessions/${encodeURIComponent(id)}`, { method: 'DELETE', csrfToken }); setNotice('That session was signed out.'); await load(); onChanged(); }
    catch (reason) { setNotice(reason.message); }
    finally { setBusy(''); }
  }
  async function revokeOthers() {
    setBusy('others'); setNotice('');
    try { const result = await adminRequest('/security/sessions/revoke-others', { method: 'POST', body: {}, csrfToken }); setNotice(result.ended ? `Signed out ${result.ended} other session${result.ended === 1 ? '' : 's'}.` : 'No other sessions were signed in.'); await load(); onChanged(); }
    catch (reason) { setNotice(reason.message); }
    finally { setBusy(''); }
  }
  const others = (items || []).filter((item) => !item.current).length;
  const methodLabel = { password: 'Password', authenticator: 'Password + authenticator', recovery: 'Password + recovery code' };
  return <div className="admin-card sec-card">
    <div className="sec-card-head"><div><h2>Active sessions</h2><p>Devices currently signed in to the admin area. Sessions end automatically after 12 hours.</p></div>
      {others > 0 && <AdminActionButton className="admin-secondary" type="button" loading={busy === 'others'} loadingLabel="Signing out…" onClick={revokeOthers}>Sign out all other sessions</AdminActionButton>}</div>
    {error ? <p className="admin-notice error">{error}</p> : !items ? <AdminLoadingState label="Loading sessions" variant="rows" count={2} /> : <ul className="sec-list">{items.map((item) => <li key={item.id} className={`sec-list-row${item.current ? ' is-current' : ''}`}>
      <span className="sec-dot is-neutral"><SecIcon name={deviceKind(item.userAgent)} /></span>
      <span className="sec-list-main"><strong>{deviceLabel(item.userAgent)}{item.current && <i className="sec-badge">This device</i>}</strong><small>{ipLabel(item.ip)} · {methodLabel[item.method] || 'Password'} · signed in {timeAgo(item.createdAt).toLowerCase()}</small></span>
      <span className="sec-list-side"><time dateTime={item.lastSeenAt || item.createdAt} title={fullTime(item.lastSeenAt || item.createdAt)}>{item.current ? 'Active now' : `Active ${timeAgo(item.lastSeenAt || item.createdAt).toLowerCase()}`}</time>
        {!item.current && <AdminActionButton className="admin-quiet danger" type="button" loading={busy === item.id} loadingLabel="…" onClick={() => revoke(item.id)}>Sign out</AdminActionButton>}</span>
    </li>)}</ul>}
    {notice && <p className="admin-notice" role="status">{notice}</p>}
  </div>;
}

function PasswordPanel({ csrfToken, onChanged }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<[string, string] | null>(null);
  const strength = next.length >= 20 ? ['Strong', 'ok', 100] : next.length >= 14 ? ['Good', 'ok', 70] : next.length ? ['Too short', 'bad', Math.max(8, next.length * 5)] : ['', '', 0];
  async function submit(event) {
    event.preventDefault(); setNotice(null);
    if (next !== again) { setNotice(['error', "The new passwords don't match."]); return; }
    setBusy(true);
    try { await adminRequest('/security/password', { method: 'POST', body: { currentPassword: current, newPassword: next }, csrfToken }); setCurrent(''); setNext(''); setAgain(''); setNotice(['ok', 'Password changed. Any other signed-in devices were signed out.']); onChanged(); }
    catch (error) { setNotice(['error', error.message]); }
    finally { setBusy(false); }
  }
  return <div className="admin-card sec-card">
    <div className="sec-card-head"><div><h2>Change password</h2><p>Use at least 14 characters. A short phrase of unrelated words is easy to remember and hard to guess. Changing it signs out every other device.</p></div></div>
    <form className="settings-grid sec-password" onSubmit={submit}>
      <label className="admin-field full-field"><span>Current password</span><input type="password" autoComplete="current-password" value={current} onChange={(event) => setCurrent(event.target.value)} required /></label>
      <label className="admin-field"><span>New password</span><input type="password" autoComplete="new-password" minLength={14} value={next} onChange={(event) => setNext(event.target.value)} required />{strength[0] && <span className={`sec-meter is-${strength[1]}`}><i style={{ width: `${strength[2]}%` }} /><small>{strength[0]}</small></span>}</label>
      <label className="admin-field"><span>Confirm new password</span><input type="password" autoComplete="new-password" minLength={14} value={again} onChange={(event) => setAgain(event.target.value)} required /></label>
      <div className="account-form-actions full-field"><AdminActionButton className="admin-primary" type="submit" loading={busy} loadingLabel="Updating…">Update password</AdminActionButton>{notice && <p className={`admin-notice${notice[0] === 'error' ? ' error' : ''}`} role="status">{notice[1]}</p>}</div>
    </form>
  </div>;
}

/* ------------------------------------------------------------------ activity log page */

const entityNouns = {
  projects: 'project', posts: 'article', services: 'service', testimonials: 'testimonial', faqs: 'FAQ',
  inquiries: 'inquiry', blog_comment: 'comment', chat: 'live chat', media: 'image', settings: 'site settings', account: 'admin profile',
};
const categoryOf = (item) => ['projects', 'posts', 'services', 'testimonials', 'faqs'].includes(item.entityType) ? 'content'
  : ['settings', 'account'].includes(item.entityType) ? 'settings'
    : ['admin', 'security', 'session'].includes(item.entityType) ? 'security'
      : ['inquiries', 'blog_comment', 'chat'].includes(item.entityType) ? 'inbox'
        : item.entityType === 'media' ? 'media' : 'other';
const categoryLabels = { content: 'Content', settings: 'Settings', security: 'Security', inbox: 'Inbox', media: 'Media', other: 'Other' };

export function describeActivity(item) {
  const noun = entityNouns[item.entityType];
  const verbs = { created: 'Created', updated: 'Updated', archived: 'Archived', deleted: 'Deleted', uploaded: 'Uploaded' };
  let headline = item.summary || item.action.replace(/_/g, ' ');
  let icon = 'pulse';
  let tone = 'neutral';
  if (item.action === 'signed_in') { headline = /authenticator/.test(item.summary) ? 'Signed in with authenticator' : /recovery/.test(item.summary) ? 'Signed in with a recovery code' : 'Signed in'; icon = 'login'; tone = 'blue'; }
  else if (item.action === 'signed_out') { headline = 'Signed out'; icon = 'logout'; tone = 'neutral'; }
  else if (item.entityType === 'security') { icon = 'shield'; tone = item.action === 'disabled' ? 'bad' : 'ok'; }
  else if (item.entityType === 'session') { icon = 'desktop'; tone = 'warn'; }
  else if (item.entityType === 'settings') { headline = 'Updated site settings'; icon = 'settings'; tone = 'blue'; }
  else if (item.entityType === 'account') { headline = 'Updated admin profile'; icon = 'user'; tone = 'blue'; }
  else if (item.entityType === 'media') { headline = 'Uploaded an image'; icon = 'image'; tone = 'warn'; }
  else if (item.entityType === 'chat') { icon = 'chat'; tone = 'blue'; }
  else if (item.entityType === 'blog_comment') { icon = 'chat'; tone = item.action === 'comment_deleted' ? 'bad' : 'ok'; }
  else if (noun && verbs[item.action]) {
    headline = `${verbs[item.action]} ${item.entityType === 'inquiries' ? 'an inquiry' : `a ${noun}`}`.replace(/^(\w+) a (article)/, '$1 an $2');
    icon = item.action === 'created' ? 'plus' : item.action === 'updated' ? 'edit' : 'trash';
    tone = item.action === 'created' ? 'ok' : item.action === 'updated' ? 'blue' : 'bad';
  }
  return { headline, icon, tone, category: categoryOf(item) };
}

function ActIcon({ name }) {
  const extra = {
    logout: <><path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4" /><path d="M14 16l4-4-4-4M18 12H8" /></>,
    settings: <><circle cx="12" cy="12" r="3.2" /><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7" /></>,
    user: <><circle cx="12" cy="8.5" r="3.8" /><path d="M4.8 20c.9-3.6 3.7-5.8 7.2-5.8s6.3 2.2 7.2 5.8" /></>,
    image: <><rect x="3.5" y="4.5" width="17" height="15" rx="2.5" /><circle cx="9" cy="10" r="1.8" /><path d="m20.5 16-5-5-9 8.5" /></>,
    chat: <><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H6l-2.5 1.5.8-4A7.5 7.5 0 1 1 20 11.5Z" /></>,
    plus: <><path d="M12 5v14M5 12h14" /></>,
    edit: <><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4Z" /><path d="m13.5 6.5 4 4" /></>,
    trash: <><path d="M4.5 7h15M10 11v6M14 11v6M6 7l1 12.5a1.5 1.5 0 0 0 1.5 1.5h7a1.5 1.5 0 0 0 1.5-1.5L18 7M9 7V4.5h6V7" /></>,
  };
  if (!extra[name]) return <SecIcon name={name} />;
  return <svg className="admin-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{extra[name]}</svg>;
}

function dayLabel(value) {
  const date = new Date(value);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const day = new Date(date); day.setHours(0, 0, 0, 0);
  const diff = Math.round((today.getTime() - day.getTime()) / 86400000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  return new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric', ...(date.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}) }).format(date);
}
const clock = (value) => new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(value));

function useActivity() {
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const load = () => { setError(''); return adminRequest('/activity?limit=500').then(setItems).catch((reason) => setError(reason.message)); };
  useEffect(() => { void load(); }, []);
  return { items, error, reload: load };
}

export function ActivityFeed({ items, filter = 'all', query = '', compact = false }) {
  const [visible, setVisible] = useState(40);
  useEffect(() => setVisible(40), [filter, query]);
  const enriched = useMemo(() => (items || []).map((item) => ({ ...item, ...describeActivity(item) })), [items]);
  const needle = query.trim().toLowerCase();
  const shown = enriched.filter((item) => (filter === 'all' || item.category === filter)
    && (!needle || `${item.headline} ${item.title} ${item.actor?.displayName || ''} ${item.actor?.email || ''} ${categoryLabels[item.category]}`.toLowerCase().includes(needle)));
  // Merge repeats of the same action on the same item within 15 minutes ("Updated site settings ×3").
  const merged = [];
  for (const item of shown) {
    const last = merged[merged.length - 1];
    if (last && last.headline === item.headline && last.title === item.title && last.actor?.email === item.actor?.email
      && dayLabel(last.createdAt) === dayLabel(item.createdAt) && Date.parse(last.oldestAt) - Date.parse(item.createdAt) < 15 * 60000) {
      last.repeat += 1; last.oldestAt = item.createdAt;
    } else merged.push({ ...item, repeat: 1, oldestAt: item.createdAt });
  }
  const groups = [];
  for (const item of merged.slice(0, visible)) {
    const label = dayLabel(item.createdAt);
    if (groups[groups.length - 1]?.[0] !== label) groups.push([label, []]);
    groups[groups.length - 1][1].push(item);
  }
  if (!shown.length) return <div className="act-empty"><span><ActIcon name="pulse" /></span><strong>{needle || filter !== 'all' ? 'No matching activity' : 'No activity yet'}</strong><small>{needle || filter !== 'all' ? 'Try another filter or search term.' : 'Changes you make in the admin will appear here.'}</small></div>;
  return <div className={`act-feed${compact ? ' is-compact' : ''}`}>
    {groups.map(([label, entries]) => <section className="act-day" key={label}>
      <h3 className="act-day-label"><span>{label}</span><small>{(() => { const total = entries.reduce((sum, entry) => sum + entry.repeat, 0); return `${total} ${total === 1 ? 'event' : 'events'}`; })()}</small></h3>
      <ol className="act-list">{entries.map((item) => <li className="act-row" key={item.id}>
        <span className={`act-icon is-${item.tone}`}><ActIcon name={item.icon} /></span>
        <span className="act-main">
          <strong>{item.headline}{item.title && <em>{item.title}</em>}{item.repeat > 1 && <span className="act-repeat" title={`${item.repeat} times between ${clock(item.oldestAt)} and ${clock(item.createdAt)}`}>×{item.repeat}</span>}</strong>
          <small>{item.actor ? <><AdminAvatar user={item.actor} className="act-actor" /><span>{item.actor.displayName || item.actor.email}</span></> : <span>System</span>}<i aria-hidden="true">·</i><span className={`act-tag is-${item.category}`}>{categoryLabels[item.category]}</span></small>
        </span>
        <time dateTime={item.createdAt} title={fullTime(item.createdAt)}><b>{clock(item.createdAt)}</b><small>{timeAgo(item.createdAt)}</small></time>
      </li>)}</ol>
    </section>)}
    {merged.length > visible && <button type="button" className="admin-secondary act-more" onClick={() => setVisible((count) => count + 40)}>Show more ({merged.length - visible} older)</button>}
  </div>;
}

export function ActivityLogPage({ onOpenSecurity }) {
  const { items, error, reload } = useActivity();
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const counts = useMemo(() => {
    const result = { all: 0, content: 0, settings: 0, security: 0, inbox: 0, media: 0, other: 0 };
    for (const item of items || []) { result.all += 1; result[categoryOf(item)] += 1; }
    return result;
  }, [items]);
  const stats = useMemo(() => {
    const now = Date.now();
    const startOfToday = new Date(); startOfToday.setHours(0, 0, 0, 0);
    const week = (items || []).filter((item) => now - Date.parse(item.createdAt) < 7 * 86400000);
    return [
      ['pulse', 'Today', (items || []).filter((item) => Date.parse(item.createdAt) >= startOfToday.getTime()).length, 'Actions so far', 'blue'],
      ['list', 'Last 7 days', week.length, 'All admin actions', 'neutral'],
      ['edit', 'Content changes', week.filter((item) => categoryOf(item) === 'content').length, 'Projects, articles, services', 'ok'],
      ['login', 'Sign-ins', week.filter((item) => item.action === 'signed_in').length, 'In the last 7 days', 'warn'],
    ];
  }, [items]);
  const filters = [['all', 'All'], ['content', 'Content'], ['settings', 'Settings'], ['security', 'Security'], ['inbox', 'Inbox'], ['media', 'Media']].filter(([key]) => key === 'all' || counts[key]);
  return <section className="admin-section act-page">
    <div className="admin-section-heading"><div><p className="admin-kicker">ADMIN ACTIONS</p><h1>Activity log</h1><p>Every change made in the admin, newest first. Passwords, messages and inquiry details are never recorded here.</p></div>
      <div className="act-heading-actions"><AdminActionButton className="admin-secondary" type="button" loading={refreshing} loadingLabel="Refreshing…" onClick={async () => { setRefreshing(true); await reload(); setRefreshing(false); }}>Refresh</AdminActionButton><button type="button" className="admin-primary" onClick={onOpenSecurity}><SecIcon name="shield" />Sign-ins & security</button></div></div>
    <div className="sec-stats act-stats">{items ? stats.map(([icon, label, value, meta, tone]) => <div key={label} className={`sec-stat act-stat is-${tone}`}><span className="sec-stat-icon"><ActIcon name={icon} /></span><span className="sec-stat-copy"><small>{label}</small><strong>{value}</strong><em>{meta}</em></span></div>) : <AdminLoadingState label="Loading activity summary" variant="rows" count={1} />}</div>
    <div className="admin-card sec-card act-card">
      <div className="act-toolbar">
        <label className="act-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.5" /><path d="m16 16 4 4" /></svg><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search activity, e.g. a project name" aria-label="Search activity" /></label>
        <div className="sec-filter act-filter" role="group" aria-label="Filter activity">{filters.map(([key, label]) => <button key={key} type="button" className={filter === key ? 'active' : ''} aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}<span>{counts[key]}</span></button>)}</div>
      </div>
      {error ? <p className="admin-notice error">{error}</p> : !items ? <AdminLoadingState label="Loading activity" variant="rows" count={6} /> : <ActivityFeed items={items} filter={filter} query={query} />}
    </div>
  </section>;
}

export function ActivityTab() {
  const { items, error } = useActivity();
  const [filter, setFilter] = useState('all');
  return <div className="admin-card sec-card">
    <div className="sec-card-head"><div><h2>Activity</h2><p>Everything done in the admin area: sign-ins, security changes and content edits. Passwords and private messages are never recorded.</p></div>
      <div className="sec-filter" role="group" aria-label="Filter activity">{[['all', 'All'], ['security', 'Security'], ['content', 'Content']].map(([key, label]) => <button key={key} type="button" className={filter === key ? 'active' : ''} aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}</button>)}</div></div>
    {error ? <p className="admin-notice error">{error}</p> : !items ? <AdminLoadingState label="Loading activity" variant="rows" count={5} /> : <ActivityFeed items={items} filter={filter} compact />}
  </div>;
}

/* ------------------------------------------------------------------ assistant lab */

const sampleQuestions = ['What services do you offer?', 'How was the AI Cartoon Web App built?', 'I need an online store for my clothing brand', 'Do you know FastAPI?', 'how mch for an ecomerce site', 'Compare the two MOOD websites'];

export function AssistantLab({ csrfToken }) {
  const [stats, setStats] = useState(null);
  const [error, setError] = useState('');
  const [question, setQuestion] = useState('');
  const [thread, setThread] = useState([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => { adminRequest('/assistant/knowledge').then(setStats).catch((reason) => setError(reason.message)); }, []);
  async function ask(text) {
    const message = String(text || question).trim();
    if (!message || busy) return;
    setBusy(true); setQuestion('');
    const history = thread.flatMap((item) => [{ role: 'visitor', text: item.question }, { role: 'assistant', text: item.answer }]).slice(-8);
    setThread((current) => [...current, { question: message, answer: '', pending: true }]);
    try {
      const result = await adminRequest('/assistant/test', { method: 'POST', body: { message, history }, csrfToken });
      setThread((current) => current.map((item, index) => index === current.length - 1 ? { question: message, answer: result.answer, link: result.link || result.contactUrl, linkLabel: result.linkLabel, source: result.source, handoff: result.handoff } : item));
    } catch (reason) {
      setThread((current) => current.map((item, index) => index === current.length - 1 ? { question: message, answer: reason.message, source: 'error' } : item));
    } finally { setBusy(false); }
  }
  const types = stats ? Object.entries(stats.byType) : [];
  return <div className="admin-card sec-card lab-card">
    <div className="sec-card-head"><div><h2>Test your assistant</h2><p>The assistant reads everything published on your site and rebuilds its knowledge automatically whenever you change content. Ask it anything a visitor might; this test chat is private and is not saved.</p></div>
      {stats && <span className={`lab-mode${stats.aiPowered ? ' is-ai' : ''}`}><i />{stats.aiPowered ? `AI mode · ${stats.model}` : 'Built-in mode'}</span>}</div>
    {error && <p className="admin-notice error">{error}</p>}
    {stats && <div className="lab-stats">
      <div><strong>{stats.documents}</strong><small>Pages & items known</small></div>
      <div><strong>{stats.passages}</strong><small>Searchable passages</small></div>
      <div><strong>{stats.technologies.length}</strong><small>Technologies recognised</small></div>
      <div className="lab-types">{types.map(([type, count]) => <span key={type}>{type} <b>{count as number}</b></span>)}</div>
    </div>}
    {stats && !stats.aiPowered && <p className="lab-tip">Built-in mode answers from your site with smart search, typo correction and recommendations. For fully conversational answers, add an <code>OPENAI_API_KEY</code> to the server’s <code>.env</code> file and restart; the assistant then uses AI grounded in this same knowledge.</p>}
    <div className="lab-thread">{thread.length ? thread.map((item, index) => <div className="lab-turn" key={index}>
      <p className="lab-q">{item.question}</p>
      <div className={`lab-a${item.source === 'error' ? ' is-error' : ''}`}>{item.pending ? <AdminSpinner label="Thinking" /> : <><p>{item.answer}</p><small>{item.source === 'ai' ? 'AI answer' : item.source === 'site' ? 'Built-in answer' : ''}{item.link ? <> · links to <a href={item.link} target="_blank" rel="noreferrer">{item.linkLabel || item.link}</a></> : ''}{item.handoff ? ' · offers contact' : ''}</small></>}</div>
    </div>) : <div className="lab-samples">{sampleQuestions.map((sample) => <button key={sample} type="button" onClick={() => ask(sample)}>{sample}</button>)}</div>}</div>
    <form className="lab-input" onSubmit={(event) => { event.preventDefault(); void ask(question); }}>
      <input value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="Ask anything a visitor might ask…" aria-label="Test question" maxLength={800} />
      <AdminActionButton className="admin-primary" type="submit" loading={busy} loadingLabel="Asking…" disabled={!question.trim()}>Ask</AdminActionButton>
      {thread.length > 0 && <button type="button" className="admin-quiet" onClick={() => setThread([])}>Clear</button>}
    </form>
  </div>;
}
