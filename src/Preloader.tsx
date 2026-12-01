// Loading moments on the public site:
//  - HomePreloader: the opening screen of the homepage (brand mark, thin progress line).
//  - coverAndGo:    a curtain that closes over the page before moving to another page.
//  - ArrivalReveal: the same curtain opening again on the page that was moved to.
import { useEffect, useRef, useState } from 'react';
import { navigate } from './navigation.ts';

const COLUMNS = [0, 1, 2, 3, 4];
const SEEN_KEY = 'codec:preloader-seen';
const ARRIVE_KEY = 'codec:arrive';
const reducedMotion = () => { try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };
const remember = (key: string, value: string) => { try { window.sessionStorage.setItem(key, value); } catch { /* private window: carry on without it */ } };
const recall = (key: string, clear = false) => { try { const value = window.sessionStorage.getItem(key) || ''; if (clear) window.sessionStorage.removeItem(key); return value; } catch { return ''; } };

/** The homepage opening screen. `ready` turns true once the page behind it has its content. */
export function HomePreloader({ ready, theme = 'dark' }: { ready: boolean; theme?: string }) {
  const [count, setCount] = useState(0);
  const [phase, setPhase] = useState<'in' | 'out' | 'gone'>('in');
  const readyRef = useRef(ready);
  readyRef.current = ready;

  useEffect(() => {
    // The full sequence plays once per visit; coming back to the homepage gets a short one.
    const length = reducedMotion() ? 350 : recall(SEEN_KEY) ? 700 : 1700;
    remember(SEEN_KEY, '1');
    const started = performance.now();
    let frame = 0; let timers: number[] = [];
    document.documentElement.classList.add('is-preloading');
    const leave = () => {
      setCount(100);
      timers.push(window.setTimeout(() => { setPhase('out'); document.documentElement.classList.remove('is-preloading'); }, 280));
      timers.push(window.setTimeout(() => setPhase('gone'), 280 + 750));
    };
    const tick = (now: number) => {
      const elapsed = now - started;
      const part = Math.min(1, elapsed / length);
      const eased = 1 - Math.pow(1 - part, 3);
      // Hold just short of the end until the page is really there (or give up waiting after 9 seconds).
      if (part >= 1 && (readyRef.current || elapsed > 9000)) { leave(); return; }
      setCount(Math.min(readyRef.current ? 99 : 94, Math.round(eased * 100)));
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => { window.cancelAnimationFrame(frame); timers.forEach((timer) => window.clearTimeout(timer)); timers = []; document.documentElement.classList.remove('is-preloading'); };
  }, []);

  if (phase === 'gone') return null;
  const arc = 'M32 7C21 1 11 4 6 13 1 22 4 34 13 38c7 4 14 1 19-3';
  return <div className={`site-preloader${phase === 'out' ? ' is-leaving' : ''}`} data-theme={theme} role="status" aria-live="polite" aria-label="Loading the site">
    <div className="pl-box" aria-hidden="true">
      <svg className="pl-mark" viewBox="0 0 40 42" focusable="false">
        <path className="pl-mark-track" d={arc} pathLength={100} />
        <path className="pl-mark-arc" d={arc} pathLength={100} style={{ strokeDashoffset: 100 - count }} />
        <path className="pl-mark-code" d="m21 16-6 5 6 5m4 1 4-12" />
      </svg>
      <p className="pl-brand">codec<b>STUDIO</b></p>
      <div className="pl-bar"><i style={{ transform: `scaleX(${count / 100})` }} /></div>
      <p className="pl-count">{count}%</p>
    </div>
  </div>;
}

/* ------------------------------------------------------------------ moving between pages */

let leaving = false;
// Coming back with the browser's Back button can restore the page exactly as it was left: clear the curtain.
if (typeof window !== 'undefined') window.addEventListener('pageshow', () => { leaving = false; document.querySelectorAll('.site-cover.is-closing').forEach((node) => node.remove()); document.documentElement.classList.remove('is-preloading'); });

const coverMarkup = (label: string) => `<div class="pl-cols" aria-hidden="true">${COLUMNS.map((index) => `<i style="transition-delay:${index * 55}ms;animation-delay:${index * 55}ms"></i>`).join('')}</div><p class="cover-label"><span class="cover-ring" aria-hidden="true"></span><span class="cover-text"></span></p>`;

/** Close a curtain over the page, then go to `href`. The next page opens it again with <ArrivalReveal>. */
export function coverAndGo(href: string, label = 'Loading') {
  if (leaving) return;
  leaving = true;
  const theme = document.querySelector<HTMLElement>('.portfolio-app')?.dataset.theme || 'dark';
  const cover = document.createElement('div');
  cover.className = 'site-cover is-closing';
  cover.dataset.theme = theme;
  cover.setAttribute('role', 'status');
  cover.innerHTML = coverMarkup(label);
  cover.querySelector('.cover-text')!.textContent = label;
  document.body.appendChild(cover);
  window.setTimeout(async () => {
    // The page behind the curtain is swapped in place, then the curtain opens again. Nothing reloads.
    let moved = false;
    try { moved = await navigate(href); } catch { moved = false; }
    if (!moved) { remember(ARRIVE_KEY, label); window.location.assign(href); return; }
    window.setTimeout(() => {
      cover.classList.remove('is-closing'); cover.classList.add('is-covered', 'is-leaving');
      window.setTimeout(() => { cover.remove(); leaving = false; }, 950);
    }, 260);
  }, reducedMotion() ? 200 : 780);
}

/** For links: plain clicks get the curtain, new-tab clicks are left alone. */
export const coverClick = (href: string, label?: string) => (event: React.MouseEvent) => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  coverAndGo(href, label);
};

/** Opens the curtain on the page that coverAndGo moved to. Renders nothing on a normal visit. */
export function ArrivalReveal({ ready, theme = 'dark' }: { ready: boolean; theme?: string }) {
  const [label] = useState(() => recall(ARRIVE_KEY, true));
  const [phase, setPhase] = useState<'covered' | 'out' | 'gone'>(label ? 'covered' : 'gone');
  const mounted = useRef(performance.now());
  useEffect(() => {
    if (phase !== 'covered') return undefined;
    // Open when the page is ready, but never sooner than a beat and never later than six seconds.
    const delay = ready ? Math.max(0, 420 - (performance.now() - mounted.current)) : 6000;
    const timer = window.setTimeout(() => setPhase('out'), delay);
    return () => window.clearTimeout(timer);
  }, [ready, phase]);
  useEffect(() => {
    if (phase !== 'out') return undefined;
    const timer = window.setTimeout(() => setPhase('gone'), 1000);
    return () => window.clearTimeout(timer);
  }, [phase]);
  if (phase === 'gone') return null;
  return <div className={`site-cover is-covered${phase === 'out' ? ' is-leaving' : ''}`} data-theme={theme} role="status">
    <div className="pl-cols" aria-hidden="true">{COLUMNS.map((index) => <i key={index} style={{ transitionDelay: `${index * 55}ms` }} />)}</div>
    <p className="cover-label"><span className="cover-ring" aria-hidden="true" /><span className="cover-text">{label}</span></p>
  </div>;
}
