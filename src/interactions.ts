// Pointer-driven polish for the public site (mouse devices only):
//   1. a custom cursor: a dot that grows into a ring over interactive things, with labels
//   2. motion blur while scrolling fast
//   3. cards and the hero portrait tilt toward the cursor
//   4. primary buttons pull gently toward the cursor ("magnetic")
// Everything is skipped on touch devices and when the visitor prefers reduced motion.
import { useEffect } from 'react';

const INTERACTIVE = 'a, button, [role="button"], summary, label, select, .budget-option, .chat-launcher';
const TEXT_FIELDS = 'input:not([type="checkbox"]):not([type="radio"]):not([type="range"]), textarea, [contenteditable="true"]';
const LABELS: [string, string][] = [
  ['.project-card', 'View project'],
  ['.cs-cover, .cs-shot', 'Zoom'],
  ['.post-card, .journal-post-card', 'Read'],
  ['.cs-viewer img', ''],
];
const TILT = '.project-card, .pricing-card, .post-card, .journal-post-card, .hero-visual';
const MAGNETIC = '.shared-action-button, .hero-cta, .chat-launcher';

export function useSiteInteractions(key: unknown) {
  useEffect(() => {
    const root = document.querySelector<HTMLElement>('.portfolio-app');
    if (!root) return undefined;
    const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (!finePointer.matches || reduced.matches) return undefined;

    /* ---------------- 1. cursor ---------------- */
    const cursor = document.createElement('div');
    cursor.className = 'site-cursor';
    cursor.setAttribute('aria-hidden', 'true');
    cursor.innerHTML = '<span class="site-cursor-ring"></span><span class="site-cursor-dot"></span><span class="site-cursor-label"></span>';
    root.appendChild(cursor);
    const ring = cursor.querySelector<HTMLElement>('.site-cursor-ring');
    const dot = cursor.querySelector<HTMLElement>('.site-cursor-dot');
    const label = cursor.querySelector<HTMLElement>('.site-cursor-label');
    // The normal pointer is hidden only while the custom one is really on screen (see show/hide below),
    // so a stalled or missing custom cursor can never leave the visitor with no pointer at all.
    const html = document.documentElement;

    let mouseX = -100; let mouseY = -100; let ringX = -100; let ringY = -100;
    let visible = false; let frame = 0;
    let tiltTarget: HTMLElement | null = null;
    let magnetTarget: HTMLElement | null = null;

    const setState = (target: Element | null) => {
      const overText = Boolean(target?.closest(TEXT_FIELDS));
      const interactive = !overText && Boolean(target?.closest(INTERACTIVE));
      let text = '';
      if (target && !overText) {
        const explicit = target.closest<HTMLElement>('[data-cursor]');
        if (explicit) text = explicit.dataset.cursor || '';
        else for (const [selector, value] of LABELS) if (target.closest(selector)) { text = value; break; }
      }
      cursor.classList.toggle('is-text', overText);
      cursor.classList.toggle('is-active', interactive || Boolean(text));
      cursor.classList.toggle('has-label', Boolean(text));
      if (label && label.textContent !== text) label.textContent = text;
    };

    /* ---------------- 3. tilt ---------------- */
    const resetTilt = () => {
      if (!tiltTarget) return;
      tiltTarget.style.removeProperty('transform');
      tiltTarget.classList.remove('is-tilting');
      tiltTarget = null;
    };
    const applyTilt = (target: Element | null) => {
      const card = target?.closest<HTMLElement>(TILT) || null;
      if (card !== tiltTarget) resetTilt();
      if (!card || card.hasAttribute('data-reveal')) return;
      tiltTarget = card;
      const box = card.getBoundingClientRect();
      const px = (mouseX - box.left) / box.width - 0.5;
      const py = (mouseY - box.top) / box.height - 0.5;
      const strength = card.classList.contains('hero-visual') ? 9 : 8;
      card.classList.add('is-tilting');
      card.style.transform = `perspective(1100px) rotateX(${(-py * strength).toFixed(2)}deg) rotateY(${(px * strength).toFixed(2)}deg) translateY(-3px)`;
    };

    /* ---------------- 4. magnetic buttons ---------------- */
    const resetMagnet = () => {
      if (!magnetTarget) return;
      magnetTarget.style.removeProperty('translate');
      magnetTarget = null;
    };
    const applyMagnet = (target: Element | null) => {
      const button = target?.closest<HTMLElement>(MAGNETIC) || null;
      if (button !== magnetTarget) resetMagnet();
      if (!button || (button as HTMLButtonElement).disabled) return;
      magnetTarget = button;
      const box = button.getBoundingClientRect();
      const dx = (mouseX - (box.left + box.width / 2)) / (box.width / 2);
      const dy = (mouseY - (box.top + box.height / 2)) / (box.height / 2);
      button.style.translate = `${(dx * 6).toFixed(1)}px ${(dy * 5).toFixed(1)}px`;
    };

    const render = () => {
      frame = 0;
      ringX += (mouseX - ringX) * 0.22;
      ringY += (mouseY - ringY) * 0.22;
      if (dot) dot.style.transform = `translate3d(${mouseX}px, ${mouseY}px, 0)`;
      if (ring) ring.style.transform = `translate3d(${ringX.toFixed(1)}px, ${ringY.toFixed(1)}px, 0)`;
      if (label) label.style.transform = `translate3d(${ringX.toFixed(1)}px, ${ringY.toFixed(1)}px, 0)`;
      if (Math.abs(mouseX - ringX) > 0.2 || Math.abs(mouseY - ringY) > 0.2) frame = window.requestAnimationFrame(render);
    };
    const schedule = () => { if (!frame) frame = window.requestAnimationFrame(render); };

    const show = () => {
      // If the page was redrawn and the cursor element was dropped, put it back.
      if (!cursor.isConnected) (document.querySelector<HTMLElement>('.portfolio-app') || root).appendChild(cursor);
      visible = true; ringX = mouseX; ringY = mouseY;
      cursor.classList.add('is-visible'); html.classList.add('has-custom-cursor');
    };
    const hide = () => {
      visible = false;
      cursor.classList.remove('is-visible', 'is-pressed'); html.classList.remove('has-custom-cursor');
      // A frame requested before the tab was put to sleep may never run: forget it so drawing can restart.
      if (frame) { window.cancelAnimationFrame(frame); frame = 0; }
      resetTilt(); resetMagnet();
    };
    const onMove = (event: MouseEvent) => {
      mouseX = event.clientX; mouseY = event.clientY;
      if (!visible || !cursor.isConnected) show();
      // The dot follows the mouse directly, so it stays right even if animation frames are held back.
      if (dot) dot.style.transform = `translate3d(${mouseX}px, ${mouseY}px, 0)`;
      const target = event.target as Element | null;
      setState(target);
      applyTilt(target);
      applyMagnet(target);
      schedule();
    };
    const onLeave = (event: MouseEvent) => {
      if (event.relatedTarget) return;
      hide();
    };
    // Leaving the tab, the window or a sleeping laptop: hand the pointer back until the mouse moves again.
    const onAway = () => hide();
    const onVisibility = () => { if (document.visibilityState !== 'visible') hide(); else if (frame) { window.cancelAnimationFrame(frame); frame = 0; } };
    const onDown = () => cursor.classList.add('is-pressed');
    const onUp = () => cursor.classList.remove('is-pressed');

    /* ---------------- 2. scroll motion blur ---------------- */
    const main = () => root.querySelector<HTMLElement>('main');
    let lastY = window.scrollY; let lastTime = performance.now(); let blur = 0; let blurFrame = 0;
    const decay = () => {
      blurFrame = 0;
      blur *= 0.82;
      const element = main();
      if (!element) return;
      if (blur < 0.15) { blur = 0; element.style.removeProperty('filter'); element.classList.remove('is-scroll-blurred'); return; }
      element.style.filter = `blur(${blur.toFixed(2)}px)`;
      blurFrame = window.requestAnimationFrame(decay);
    };
    const onScroll = () => {
      const now = performance.now();
      const elapsed = Math.max(8, now - lastTime);
      const velocity = Math.abs(window.scrollY - lastY) / elapsed; // px per ms
      lastY = window.scrollY; lastTime = now;
      // Only genuinely fast scrolling blurs; a lightbox or open chat is never blurred.
      if (velocity < 1.6 || document.querySelector('.cs-viewer')) return;
      blur = Math.min(5, Math.max(blur, (velocity - 1.2) * 1.6));
      const element = main();
      if (element) { element.classList.add('is-scroll-blurred'); element.style.filter = `blur(${blur.toFixed(2)}px)`; }
      if (!blurFrame) blurFrame = window.requestAnimationFrame(decay);
      // The cursor does not move while scrolling, but what is under it changes.
      if (visible) { const under = document.elementFromPoint(mouseX, mouseY); setState(under); if (!under?.closest(TILT)) resetTilt(); if (!under?.closest(MAGNETIC)) resetMagnet(); }
    };

    document.addEventListener('mousemove', onMove, { passive: true });
    document.addEventListener('mouseout', onLeave);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('mouseup', onUp);
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('blur', onAway);
    window.addEventListener('pagehide', onAway);
    window.addEventListener('pageshow', onAway);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseout', onLeave);
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('mouseup', onUp);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('blur', onAway);
      window.removeEventListener('pagehide', onAway);
      window.removeEventListener('pageshow', onAway);
      document.removeEventListener('visibilitychange', onVisibility);
      if (frame) window.cancelAnimationFrame(frame);
      if (blurFrame) window.cancelAnimationFrame(blurFrame);
      resetTilt(); resetMagnet();
      main()?.style.removeProperty('filter');
      document.documentElement.classList.remove('has-custom-cursor');
      cursor.remove();
    };
  }, [key]);
}
