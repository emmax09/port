// The admin sign-in screen: password, then (when switched on) a two-step code or a recovery code.
// A brand panel sits beside the form on wide screens and folds away on small ones.
import { useEffect, useRef, useState } from 'react';
import { AdminActionButton } from './AdminUI.tsx';
import { ProcessOverlay, useProcess } from './ProcessOverlay.tsx';
import '../admin-login.css';

const savedTheme = () => {
  try { const saved = window.localStorage.getItem('codec-admin-theme'); if (saved === 'dark' || saved === 'light') return saved; } catch { /* Storage can be unavailable. */ }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
};

const ICONS = {
  mail: <><rect x="3" y="5" width="18" height="14" rx="2.5" /><path d="m4 7.500 8 6 8-6" /></>,
  lock: <><rect x="4.500" y="10.500" width="15" height="10" rx="2.500" /><path d="M8 10.500V8a4 4 0 0 1 8 0v2.500" /></>,
  eye: <><path d="M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12Z" /><circle cx="12" cy="12" r="2.800" /></>,
  eyeOff: <><path d="M4 4l16 16M9.900 5.800A9 9 0 0 1 12 5.500c6 0 9.500 6.500 9.500 6.500a17 17 0 0 1-3 3.700M6.300 7.700A17 17 0 0 0 2.500 12S6 18.500 12 18.500c1.300 0 2.500-.300 3.600-.800M9.900 9.900a2.800 2.800 0 0 0 4 4" /></>,
  arrow: <path d="M5 12h14M13 6l6 6-6 6" />,
  back: <path d="M19 12H5M11 6l-6 6 6 6" />,
  shield: <><path d="M12 3.500 5 6v5.500c0 4.300 2.900 7.700 7 9 4.100-1.300 7-4.700 7-9V6l-7-2.500Z" /><path d="m9 12 2.200 2.200L15.200 10" /></>,
  key: <><circle cx="8" cy="15" r="4" /><path d="m11 12 8.500-8.500M16 7l2.500 2.500M13.500 9.500 15 11" /></>,
  phone: <><rect x="7" y="3" width="10" height="18" rx="2.500" /><path d="M11 17.500h2" /></>,
  alert: <><path d="M12 4 2.800 19.500h18.400L12 4Z" /><path d="M12 10v4.500M12 17.200v.300" /></>,
  pen: <path d="M4 20h4L19 9l-4-4L4 16v4ZM13.500 6.500l4 4" />,
  users: <><circle cx="9" cy="8.500" r="3.200" /><path d="M3 19.500c.600-3.200 3-5 6-5s5.400 1.800 6 5M16 5.700a3.200 3.200 0 0 1 0 5.600M17.500 14.800c1.900.600 3.100 2.200 3.500 4.700" /></>,
  chart: <><path d="M4 19.500h16" /><path d="M7 16v-4M12 16V7.500M17 16v-6.500" /></>,
};
function Icon({ name, size = 18 }: { name: keyof typeof ICONS; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{ICONS[name]}</svg>;
}
const Mark = ({ size = 40 }) => <svg className="al-mark" width={size} height={size * 1.05} viewBox="0 0 40 42" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path className="al-mark-ring" d="M32 8C22 1 10 4 5.800 14.100c-4.300 10.200.200 21.100 10.300 24.100 6 1.800 12.400-.200 16-4.500" /><path className="al-mark-code" d="m19 16-6 5 6 5m4 1 4-12" /></svg>;

/** The wide-screen brand panel. Decorative: everything a person needs is in the form beside it. */
function BrandPanel() {
  return <aside className="al-brand" aria-hidden="true">
    <div className="al-brand-grid" /><div className="al-brand-glow" />
    <div className="al-brand-top"><Mark size={34} /><span className="al-wordmark">codec<b>STUDIO</b></span></div>
    <div className="al-brand-body">
      <p className="al-brand-kicker">Content studio</p>
      <h2>Everything your site runs on, <span>in one place.</span></h2>
      <ul className="al-points">
        <li><span><Icon name="pen" size={17} /></span><div><strong>Publish</strong><small>Projects, articles and pages, with search settings built in.</small></div></li>
        <li><span><Icon name="users" size={17} /></span><div><strong>Respond</strong><small>Enquiries, bookings and live chat as they come in.</small></div></li>
        <li><span><Icon name="chart" size={17} /></span><div><strong>Grow</strong><small>Leads, search health and the auto-blog at a glance.</small></div></li>
      </ul>
    </div>
    <p className="al-brand-foot">Private workspace</p>
  </aside>;
}

export function AdminLogin({ hasAdmin, onLogin, onVerify, onAuthenticated }: { hasAdmin: boolean; onLogin: (email: string, password: string) => Promise<any>; onVerify: (challenge: string, code: string, recovery: boolean) => Promise<any>; onAuthenticated: (result: any) => void }) {
  const [theme] = useState(savedTheme);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [challenge, setChallenge] = useState('');
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({ email: '', password: '', code: '' });
  const { process, run } = useProcess();
  const emailRef = useRef<HTMLInputElement | null>(null);
  const passwordRef = useRef<HTMLInputElement | null>(null);
  const errorRef = useRef<HTMLParagraphElement | null>(null);
  useEffect(() => { if (error) errorRef.current?.focus(); }, [error]);

  async function submit(event: React.FormEvent) {
    event.preventDefault(); setError('');
    const emailError = !email.trim() ? 'Enter your email address.' : !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim()) ? 'That email doesn’t look complete.' : '';
    const passwordError = password ? '' : 'Enter your password.';
    setFieldErrors({ email: emailError, password: passwordError, code: '' });
    if (emailError) { emailRef.current?.focus(); return; }
    if (passwordError) { passwordRef.current?.focus(); return; }
    setBusy(true);
    try {
      const result = await run({
        title: 'Signing you in', steps: ['Checking your details', 'Verifying your password', 'Securing your session'],
        successTitle: (value: any) => value?.challenge ? 'Password verified' : 'Welcome back',
        task: () => onLogin(email.trim(), password),
      });
      if (result?.challenge) { setChallenge(result.challenge); setCode(''); setRecovery(false); setPassword(''); setShowPassword(false); }
      else onAuthenticated(result);
    } catch (reason: any) { setError(reason.message); }
    finally { setBusy(false); }
  }
  async function verify(event: React.FormEvent) {
    event.preventDefault(); setError('');
    const digits = code.replace(/\s/g, '');
    const codeError = recovery ? (digits.length < 8 ? 'Enter the full recovery code, e.g. abcde-fghij.' : '') : (/^\d{6}$/.test(digits) ? '' : 'Enter the 6-digit code from your app.');
    setFieldErrors((current) => ({ ...current, code: codeError }));
    if (codeError) return;
    setBusy(true);
    try {
      const result = await run({ title: 'Checking your code', steps: ['Checking your code', 'Securing your session', 'Opening your workspace'], successTitle: 'Welcome back', task: () => onVerify(challenge, code, recovery) });
      onAuthenticated(result);
    } catch (reason: any) {
      setError(reason.message);
      if (/again/i.test(reason.message) && /email and password/i.test(reason.message)) { setChallenge(''); setCode(''); }
    } finally { setBusy(false); }
  }
  const watchCaps = (event: React.KeyboardEvent) => setCapsLock(Boolean(event.getModifierState?.('CapsLock')));
  const clearField = (key: 'email' | 'password' | 'code') => { if (fieldErrors[key]) setFieldErrors((current) => ({ ...current, [key]: '' })); if (error) setError(''); };
  const alert = error && <p className="al-alert" role="alert" tabIndex={-1} ref={errorRef}><Icon name="alert" size={17} /><span>{error}</span></p>;

  let panel: React.ReactNode;
  if (!hasAdmin) {
    panel = <>
      <p className="al-kicker">First-time setup</p>
      <h1>Create the owner account.</h1>
      <p className="al-lead">No admin account exists yet. Create one from the project terminal; the password is hidden while you type.</p>
      <pre className="al-command">npm run admin:create</pre>
      <p className="al-note"><Icon name="shield" size={16} /><span>Keep the password private. The public site never links to this page.</span></p>
    </>;
  } else if (challenge) {
    panel = <>
      <span className="al-step-icon"><Icon name={recovery ? 'key' : 'phone'} size={22} /></span>
      <p className="al-kicker">Step 2 of 2</p>
      <h1>{recovery ? 'Use a recovery code.' : 'Enter your code.'}</h1>
      <p className="al-lead">{recovery ? 'Enter one of the recovery codes you saved when you turned on two-step sign-in. Each code works once.' : 'Open your authenticator app and enter the 6-digit code for this account.'}</p>
      <form onSubmit={verify} className="al-form" noValidate>
        <div className={`al-field${fieldErrors.code ? ' has-error' : ''}`}>
          <label htmlFor="al-code">{recovery ? 'Recovery code' : '6-digit code'}</label>
          {recovery
            ? <div className="al-input"><Icon name="key" /><input id="al-code" key="recovery" autoComplete="off" autoCapitalize="none" spellCheck={false} value={code} onChange={(event) => { setCode(event.target.value); clearField('code'); }} placeholder="xxxxx-xxxxx" aria-invalid={Boolean(fieldErrors.code)} aria-describedby={fieldErrors.code ? 'al-code-error' : undefined} autoFocus /></div>
            : <input id="al-code" key="totp" className="al-code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} value={code} onChange={(event) => { setCode(event.target.value.replace(/[^\d ]/g, '')); clearField('code'); }} placeholder="000 000" aria-invalid={Boolean(fieldErrors.code)} aria-describedby={fieldErrors.code ? 'al-code-error' : undefined} autoFocus />}
          {fieldErrors.code && <p className="al-field-error" id="al-code-error" role="alert">{fieldErrors.code}</p>}
        </div>
        {alert}
        <AdminActionButton className="al-submit" type="submit" loading={busy} loadingLabel="Verifying…">Verify and sign in<Icon name="arrow" /></AdminActionButton>
        <div className="al-links">
          <button type="button" className="al-link" onClick={() => { setRecovery(!recovery); setCode(''); setError(''); setFieldErrors((current) => ({ ...current, code: '' })); }}>{recovery ? 'Use the authenticator code instead' : 'Lost your phone? Use a recovery code'}</button>
          <button type="button" className="al-link is-quiet" onClick={() => { setChallenge(''); setCode(''); setError(''); }}><Icon name="back" size={15} />Back</button>
        </div>
      </form>
    </>;
  } else {
    panel = <>
      <p className="al-kicker">Private admin area</p>
      <h1>Welcome back.</h1>
      <p className="al-lead">Sign in to manage your content, enquiries and bookings.</p>
      <form onSubmit={submit} className="al-form" noValidate>
        <div className={`al-field${fieldErrors.email ? ' has-error' : ''}`}>
          <label htmlFor="al-email">Email address</label>
          <div className="al-input"><Icon name="mail" /><input id="al-email" ref={emailRef} type="email" inputMode="email" autoComplete="username" autoCapitalize="none" spellCheck={false} value={email} onChange={(event) => { setEmail(event.target.value); clearField('email'); }} placeholder="you@example.com" aria-invalid={Boolean(fieldErrors.email)} aria-describedby={fieldErrors.email ? 'al-email-error' : undefined} autoFocus /></div>
          {fieldErrors.email && <p className="al-field-error" id="al-email-error" role="alert">{fieldErrors.email}</p>}
        </div>
        <div className={`al-field${fieldErrors.password ? ' has-error' : ''}`}>
          <label htmlFor="al-password">Password</label>
          <div className="al-input"><Icon name="lock" /><input id="al-password" ref={passwordRef} type={showPassword ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={(event) => { setPassword(event.target.value); clearField('password'); }} onKeyUp={watchCaps} onKeyDown={watchCaps} onBlur={() => setCapsLock(false)} placeholder="Your password" aria-invalid={Boolean(fieldErrors.password)} aria-describedby={[fieldErrors.password ? 'al-password-error' : '', capsLock ? 'al-caps' : ''].filter(Boolean).join(' ') || undefined} />
            <button type="button" className="al-reveal" onClick={() => { setShowPassword(!showPassword); passwordRef.current?.focus(); }} aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword}><Icon name={showPassword ? 'eyeOff' : 'eye'} /></button></div>
          {fieldErrors.password && <p className="al-field-error" id="al-password-error" role="alert">{fieldErrors.password}</p>}
          {capsLock && !fieldErrors.password && <p className="al-hint" id="al-caps"><Icon name="alert" size={14} />Caps Lock is on.</p>}
        </div>
        {alert}
        <AdminActionButton className="al-submit" type="submit" loading={busy} loadingLabel="Signing in…">Sign in<Icon name="arrow" /></AdminActionButton>
      </form>
      <p className="al-note"><Icon name="shield" size={16} /><span>Protected by sign-in limits and optional two-step verification.</span></p>
    </>;
  }

  return <main className="al-screen" data-theme={theme}>
    <BrandPanel />
    <section className="al-side" aria-label="Sign in">
      <header className="al-top"><span className="al-top-brand"><Mark size={28} /><span className="al-wordmark">codec<b>STUDIO</b></span></span><a className="al-back" href="/"><Icon name="back" size={15} />Back to site</a></header>
      <div className="al-panel" key={challenge ? (recovery ? 'recovery' : 'code') : 'password'}>{panel}</div>
      <footer className="al-foot">© {new Date().getFullYear()} codecSTUDIO</footer>
    </section>
    <ProcessOverlay process={process} tone={theme === 'dark' ? 'dark' : 'light'} />
  </main>;
}
