// A focused "working on it" overlay: blurred backdrop, spinner, the steps being
// carried out, then a success tick or a clear error. Used for sign-in, the chat
// introduction, the contact form and other submissions.
import { createPortal } from 'react-dom';
import { useCallback, useEffect, useRef, useState } from 'react';
import '../process-overlay.css';

type Phase = 'working' | 'success' | 'error';
type ProcessState = { open: boolean; title: string; steps: string[]; active: number; phase: Phase; message: string; successTitle: string };

const closed: ProcessState = { open: false, title: '', steps: [], active: 0, phase: 'working', message: '', successTitle: '' };
const wait = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));
const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * run({ title, steps, task }) shows the overlay, walks through the steps while the task
 * runs (each step is visible for a moment so people can follow along), then shows a
 * success tick, closes, and returns the task's result. On failure it shows the error
 * briefly and re-throws so the form can show it next to the field.
 */
export function useProcess() {
  const [state, setState] = useState<ProcessState>(closed);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const set = (next: Partial<ProcessState>) => { if (alive.current) setState((current) => ({ ...current, ...next })); };

  const run = useCallback(async <T,>({ title, steps, task, successTitle = 'Done', stepMs = 520, successMs = 650, keepOpen = false }: {
    title: string; steps: string[]; task: () => Promise<T>; successTitle?: string | ((value: T) => string); stepMs?: number; successMs?: number; keepOpen?: boolean;
  }): Promise<T> => {
    const pace = reducedMotion() ? Math.min(stepMs, 220) : stepMs;
    setState({ open: true, title, steps, active: 0, phase: 'working', message: '', successTitle: typeof successTitle === 'string' ? successTitle : 'Done' });
    let finished = false;
    let failure: any = null;
    let result!: T;
    const work = task().then((value) => { result = value; }).catch((error) => { failure = error; }).finally(() => { finished = true; });
    // Walk the steps: the last step waits for the real work to finish.
    for (let index = 0; index < steps.length - 1; index += 1) {
      await wait(pace);
      if (failure) break;
      set({ active: index + 1 });
    }
    await work;
    if (!finished) await work;
    if (failure) {
      set({ phase: 'error', message: failure?.message || 'Something went wrong. Please try again.' });
      await wait(1500);
      set({ open: false });
      throw failure;
    }
    await wait(Math.min(pace, 260));
    set({ active: steps.length, phase: 'success', ...(typeof successTitle === 'function' ? { successTitle: successTitle(result) } : {}) });
    await wait(successMs);
    if (!keepOpen) set({ open: false });
    return result;
  }, []);

  const close = useCallback(() => set({ open: false }), []);
  return { process: state, run, close };
}

export function ProcessOverlay({ process, tone = 'light', contained = false }: { process: ProcessState; tone?: 'light' | 'dark'; contained?: boolean }) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (process.open) { setVisible(true); return undefined; }
    const timer = window.setTimeout(() => setVisible(false), 220);
    return () => window.clearTimeout(timer);
  }, [process.open]);
  if (!visible && !process.open) return null;
  const { phase } = process;
  const layer = <div className={`process-overlay is-${tone}${contained ? ' is-contained' : ''}${process.open ? ' is-open' : ' is-closing'}`} role="alertdialog" aria-modal="true" aria-live="assertive" aria-label={process.title}>
    <div className={`process-card is-${phase}`}>
      <div className="process-mark" aria-hidden="true">
        {phase === 'working' && <span className="process-ring" />}
        {phase === 'success' && <svg viewBox="0 0 52 52"><circle cx="26" cy="26" r="24" /><path d="m15 27 7 7 15-16" /></svg>}
        {phase === 'error' && <svg viewBox="0 0 52 52"><circle cx="26" cy="26" r="24" /><path d="M26 15v14M26 36v1" /></svg>}
      </div>
      <strong className="process-title">{phase === 'success' ? process.successTitle : phase === 'error' ? 'That didn’t work' : process.title}</strong>
      {phase === 'error' ? <p className="process-message">{process.message}</p>
        : <ol className="process-steps">{process.steps.map((step, index) => {
          const state = index < process.active || phase === 'success' ? 'done' : index === process.active ? 'active' : 'pending';
          return <li key={step} className={`is-${state}`}><span className="process-step-dot">{state === 'done' ? <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3.5 8.5 3 3 6-7" /></svg> : null}</span>{step}</li>;
        })}</ol>}
    </div>
  </div>;
  // A full-screen overlay is drawn on the page itself, so a transformed or animated parent cannot
  // pull it off-centre. A contained one stays inside the box it covers.
  return contained || typeof document === 'undefined' ? layer : createPortal(layer, document.body);
}

// Friendly checks shared by forms.
const commonDomains = ['gmail.com', 'yahoo.com', 'hotmail.com', 'outlook.com', 'icloud.com', 'live.com', 'aol.com', 'proton.me', 'protonmail.com'];
function distance(a: string, b: string) {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    let previous = row[0]; row[0] = i;
    for (let j = 1; j <= b.length; j += 1) { const temp = row[j]; row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1)); previous = temp; }
  }
  return row[b.length];
}

export function checkEmail(value: string) {
  const email = String(value || '').trim().toLowerCase();
  if (!email) return { error: 'Enter your email address.' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return { error: 'That email doesn’t look complete, e.g. name@example.com.' };
  const domain = email.split('@')[1];
  const close = commonDomains.find((known) => known !== domain && distance(known, domain) <= 2 && Math.abs(known.length - domain.length) <= 2);
  if (close) return { error: `Did you mean ${email.split('@')[0]}@${close}?`, suggestion: `${email.split('@')[0]}@${close}` };
  return { error: '' };
}

export function checkName(value: string) {
  const name = String(value || '').trim();
  if (!name) return 'Enter your name.';
  if (name.length < 2 || !/\p{L}/u.test(name)) return 'Enter your name (at least 2 letters).';
  return '';
}
