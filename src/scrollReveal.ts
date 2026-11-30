// Scroll-triggered entrance animations for the public site.
// Elements are found by selector, start slightly offset and transparent, and settle
// into place when they enter the viewport. Items revealed together cascade.
// Uses data attributes (not classes) so React re-renders never undo the state.
import { useEffect } from 'react';

const GROUPS: [string, string][] = [
  // Hero: copy cascades in, portrait rises with a gentle zoom.
  ['.hero-copy > *', 'up'],
  ['.hero-visual', 'zoom'],
  // Section headings.
  ['.section-heading, .resume-heading, .faq-heading, .testimonial-heading, .partner-heading, .services-process-heading, .related-articles-heading, .services-page-intro-copy, .contact-page-intro-copy, .projects-page-heading', 'up'],
  // Cards and list items.
  ['.project-card, .service-card, .post-card, .journal-post-card, .testimonial-card, .pricing-card', 'rise'],
  ['.pricing-visual', 'right'],
  ['.faq-item, .resume-entry, .about-stat, .partner-name, .services-process-list > *, .resume-tools li', 'up'],
  ['.about-copy > *', 'up'],
  ['.faq-closing, .contact-section, .work-empty-card, .all-work-cta, .projects-pagination', 'up'],
  // Project case-study page.
  ['.cs-hero-copy > *', 'up'],
  ['.cs-facts > div', 'up'],
  ['.cs-cover', 'zoom'],
  ['.cs-section, .cs-cta', 'up'],
  ['.cs-shot', 'rise'],
];
const SELECTOR = GROUPS.map(([selector]) => selector).join(', ');
const STAGGER_MS = 90;
const MAX_STAGGER = 7;
const DURATION_MS = 1100;

export function useScrollReveal(key: unknown) {
  useEffect(() => {
    const root = document.querySelector('.portfolio-app');
    if (!root || !('IntersectionObserver' in window)) return undefined;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    document.documentElement.classList.add('motion-ready');

    const handled = new WeakSet<Element>();
    const timers = new Set<number>();

    const reveal = (element: HTMLElement, delay: number) => {
      element.style.setProperty('--reveal-delay', `${delay}ms`);
      element.setAttribute('data-revealed', '');
      // Hand the element back to its own styles (hover effects etc.) once settled.
      const timer = window.setTimeout(() => {
        element.removeAttribute('data-reveal');
        element.removeAttribute('data-revealed');
        element.style.removeProperty('--reveal-delay');
        timers.delete(timer);
      }, DURATION_MS + delay + 80);
      timers.add(timer);
    };

    const isHorizontalScroller = (element: Element | null) => {
      if (!element) return false;
      const style = getComputedStyle(element);
      return /(auto|scroll)/.test(style.overflowX) && element.scrollWidth > element.clientWidth + 4;
    };

    const revealBatch = (targets: Element[]) => {
      // Cards in a sideways-scrolling row arrive together with the first visible one.
      const expanded: Element[] = [];
      for (const target of targets) {
        if (!expanded.includes(target)) expanded.push(target);
        const parent = target.parentElement;
        if (isHorizontalScroller(parent)) {
          for (const sibling of parent.children) if (sibling.hasAttribute('data-reveal') && !sibling.hasAttribute('data-revealed') && !expanded.includes(sibling)) expanded.push(sibling);
        }
      }
      expanded.forEach((element, index) => {
        observer.unobserve(element);
        reveal(element as HTMLElement, Math.min(index, MAX_STAGGER) * STAGGER_MS);
      });
    };

    const observer = new IntersectionObserver((entries) => {
      const visible = entries.filter((entry) => entry.isIntersecting).map((entry) => entry.target)
        .sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
      if (visible.length) revealBatch(visible);
    }, { threshold: 0.08, rootMargin: '0px 0px -5% 0px' });

    // Safety net: at the very bottom of the page, or for anything already on screen
    // that the observer missed, reveal what is left so nothing can stay hidden.
    let sweepFrame = 0;
    const sweep = () => {
      sweepFrame = 0;
      const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
      const pending = [...root.querySelectorAll('[data-reveal]:not([data-revealed])')].filter((element) => {
        const box = element.getBoundingClientRect();
        return atBottom ? box.top < window.innerHeight : box.top < window.innerHeight * 0.85 && box.bottom > 0 && !isHorizontalScroller(element.parentElement);
      });
      if (pending.length) revealBatch(pending);
    };
    const onScroll = () => { if (!sweepFrame) sweepFrame = window.requestAnimationFrame(sweep); };
    window.addEventListener('scroll', onScroll, { passive: true });
    const settleTimer = window.setTimeout(sweep, 1500);

    const register = () => {
      for (const [selector, variant] of GROUPS) {
        for (const element of root.querySelectorAll(selector)) {
          if (handled.has(element)) continue;
          handled.add(element);
          // Inside a block that is already animating: move with it, not twice.
          if (element.parentElement?.closest('[data-reveal]')) continue;
          // Anything already scrolled past stays visible rather than animating out of sight.
          const box = element.getBoundingClientRect();
          if (box.bottom < 0) continue;
          element.setAttribute('data-reveal', variant);
          observer.observe(element);
        }
      }
    };

    register();
    let frame = 0;
    const mutations = new MutationObserver(() => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => { frame = 0; register(); });
    });
    mutations.observe(root, { childList: true, subtree: true });

    return () => {
      observer.disconnect();
      mutations.disconnect();
      window.removeEventListener('scroll', onScroll);
      window.clearTimeout(settleTimer);
      if (sweepFrame) window.cancelAnimationFrame(sweepFrame);
      if (frame) window.cancelAnimationFrame(frame);
      timers.forEach((timer) => window.clearTimeout(timer));
      root.querySelectorAll('[data-reveal]').forEach((element) => {
        element.removeAttribute('data-reveal');
        element.removeAttribute('data-revealed');
      });
    };
  }, [key]);
}

// Thin reading-progress bar along the top of the page.
export function useScrollProgress() {
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const progress = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
      document.documentElement.style.setProperty('--scroll-progress', String(progress));
    };
    const onScroll = () => { if (!frame) frame = window.requestAnimationFrame(update); };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);
}

export { SELECTOR as REVEAL_SELECTOR };
