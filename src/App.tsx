import { Fragment, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useScrollProgress, useScrollReveal } from './scrollReveal.ts';
import { useSiteInteractions } from './interactions.ts';
import { HomePreloader, coverClick } from './Preloader.tsx';
import { LikeButton, PostStats, readerId, useArticleEngagement } from './Engagement.tsx';
import { hasNavigated, installNavigation, locationVersion, navigate, pageData, rememberPageData, subscribeToLocation } from './navigation.ts';
import { checkEmail, checkName, ProcessOverlay, useProcess } from './ProcessOverlay.tsx';
import { ChatRichText } from './ChatRichText.tsx';
import { BookingButton, BookingCallout, BookingPage, useBookingInfo } from './Booking.tsx';
import { cleanAmount, currencyOptions, currencySymbol, defaultCurrency, formatAmount } from './currency.ts';
const siteTone = () => (typeof document !== 'undefined' && document.querySelector('.portfolio-app')?.getAttribute('data-theme') === 'light' ? 'light' : 'dark');
import { apiRequest, prettyDate } from './api.ts';
import SharedActionButton from './SharedActionButton.tsx';
import { InlineRichText } from './RichText.tsx';
import { buildPageSchema, pageTitle as formatPageTitle, plainSummary, staticPageMeta } from './seo.ts';

const BrandContext = createContext<{ name: string; socialImage: string; baseUrl: string; content: Record<string, any> }>({ name: 'codecSTUDIO', socialImage: '', baseUrl: '', content: {} });

function usePageMeta(title, description, canonicalUrl = '', image = '', type = 'website', noindex = false) {
  const brand = useContext(BrandContext);
  const brandName = brand.name;
  const pageImage = image || brand.socialImage;
  useEffect(() => {
    const pageTitle = formatPageTitle(title || '', brandName);
    document.title = pageTitle;
    if (description) {
      let meta = document.querySelector<HTMLMetaElement>('meta[name="description"]');
      if (!meta) { meta = document.createElement('meta'); meta.name = 'description'; document.head.append(meta); }
      meta.content = description;
    }
    let canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonical) { canonical = document.createElement('link'); canonical.rel = 'canonical'; document.head.append(canonical); }
    canonical.href = canonicalUrl || `${brand.baseUrl || window.location.origin}${window.location.pathname === '/' ? '/' : window.location.pathname.replace(/\/+$/, '')}`;
    const meta = (selector: string, attrs: Record<string, string>, value: string) => {
      let element = document.querySelector<HTMLMetaElement>(selector);
      if (!element) { element = document.createElement('meta'); Object.entries(attrs).forEach(([key, item]) => element.setAttribute(key, item)); document.head.append(element); }
      element.content = value || '';
    };
    meta('meta[property="og:title"]', { property: 'og:title' }, pageTitle);
    meta('meta[property="og:description"]', { property: 'og:description' }, description);
    meta('meta[property="og:url"]', { property: 'og:url' }, canonical.href);
    meta('meta[property="og:type"]', { property: 'og:type' }, type);
    if (pageImage) {
      try { meta('meta[property="og:image"]', { property: 'og:image' }, new URL(pageImage, window.location.href).href); }
      catch { document.querySelector('meta[property="og:image"]')?.remove(); }
    } else document.querySelector('meta[property="og:image"]')?.remove();
    meta('meta[name="twitter:card"]', { name: 'twitter:card' }, pageImage ? 'summary_large_image' : 'summary');
    meta('meta[name="twitter:title"]', { name: 'twitter:title' }, pageTitle);
    meta('meta[name="twitter:description"]', { name: 'twitter:description' }, description);
    let robots = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    if (!robots) { robots = document.createElement('meta'); robots.name = 'robots'; document.head.append(robots); }
    robots.content = noindex ? 'noindex, nofollow' : 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1';
  }, [title, description, canonicalUrl, pageImage, type, brandName, brand.baseUrl, noindex]);
}

function siteOrigin(configured) {
  try { return configured ? new URL(configured).origin : ''; }
  catch { return ''; }
}

// Title and description for one of the fixed pages, from the shared definitions.
function useStaticPageMeta(path: string) {
  const { content } = useContext(BrandContext);
  const meta = staticPageMeta(path, content);
  usePageMeta(meta?.title || '', meta?.description || '');
}

// Content a page starts with: what the server sent inside the page, plus anything fetched ahead of a
// move to another page (see navigation.ts). With it a page is complete the moment it is shown.
const initialData = pageData;

function useLivePublicData(path: string, unavailableState: 'missing' | 'error' = 'missing') {
  const [data, setData] = useState(() => initialData(path));
  const [state, setState] = useState(() => (initialData(path) ? 'ready' : 'loading'));

  useEffect(() => {
    let active = true;
    let requestInFlight = false;
    const sent = initialData(path);
    setData(sent);
    setState(sent ? 'ready' : 'loading');

    const refresh = async (initial = false) => {
      if (requestInFlight || document.visibilityState === 'hidden') return;
      requestInFlight = true;
      try {
        const next = await apiRequest(path, { cache: 'no-store' });
        rememberPageData(path, next);
        if (active) {
          setData((current) => JSON.stringify(current) === JSON.stringify(next) ? current : next);
          setState('ready');
        }
      } catch {
        if (active && initial) setState(unavailableState);
      } finally {
        requestInFlight = false;
      }
    };

    void refresh(true);
    const interval = window.setInterval(() => { void refresh(); }, 3000);
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    document.addEventListener('visibilitychange', refreshWhenVisible);

    return () => {
      active = false;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, [path, unavailableState]);

  return { data, state };
}

// Structured data for the current page. The server sends the same graph in the
// first response; once the app renders its own copy, the server's is removed so
// a page never carries two.
function PageSchema({ project = null, post = null }: { project?: Record<string, any> | null; post?: Record<string, any> | null }) {
  const brand = useContext(BrandContext);
  const content = brand.content;
  const path = window.location.pathname === '/' ? '/' : window.location.pathname.replace(/\/+$/, '');
  const data = buildPageSchema({ path, baseUrl: brand.baseUrl || window.location.origin, content, project, post });
  useEffect(() => { document.getElementById('page-schema')?.remove(); }, []);
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, '\\u003c') }} />;
}

function absoluteUrl(path) {
  try { return path ? new URL(path, window.location.href).href : ''; }
  catch { return ''; }
}

function Brand({ name = 'codecSTUDIO', footer = false, chat = false }) {
  const brandName = name || 'codecSTUDIO';
  const initial = brandName.slice(0, 1).toUpperCase();
  const remainder = brandName.slice(1);
  // Two-tone wordmark: the part from the first capital on ("STUDIO") is the accent.
  // A three-word name (e.g. CodeByName) accents only the middle word.
  const studioIndex = remainder.search(/[A-Z]/);
  const first = studioIndex > 0 ? remainder.slice(0, studioIndex) : remainder;
  const suffix = studioIndex > 0 ? remainder.slice(studioIndex) : '';
  const middle = suffix.match(/^[A-Z][a-z]+(?=[A-Z][a-z])/)?.[0] || '';
  const accent = middle || suffix;
  const tail = middle ? suffix.slice(middle.length) : '';
  const markGradientId = `brand-mark-gradient-${footer ? 'footer' : chat ? 'chat' : 'header'}`;
  return (
    <a className={`brand${footer ? ' brand-footer' : ''}${chat ? ' brand-chat' : ''}`} href="/" aria-label={`${brandName}, home`}>
      <span className="brand-name">
        {initial === 'C' ? (
          <svg className="brand-initial" viewBox="0 0 40 42" aria-hidden="true" focusable="false">
            <defs>
              <linearGradient id={markGradientId} x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#d6423b" />
                <stop offset="1" stopColor="#e0524e" />
              </linearGradient>
            </defs>
            <path d="M32 7C21 1 11 4 6 13 1 22 4 34 13 38c7 4 14 1 19-3" fill="none" stroke={`url(#${markGradientId})`} strokeWidth="6" strokeLinecap="round" />
            <path d="m21 16-6 5 6 5m4 1 4-12" fill="none" stroke="#f3f4f6" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        ) : (
          <span className="brand-initial-letter" aria-hidden="true">{initial}</span>
        )}
        <span className="brand-word"><strong>{first}</strong>{accent && <span>{accent}</span>}{tail && <strong className="brand-word-tail">{tail}</strong>}</span>
      </span>
    </a>
  );
}

function ThemeToggle({ theme, onToggle, className = '' }) {
  const nextTheme = theme === 'dark' ? 'light' : 'dark';
  return (
    <button className={`theme-toggle ${className}`} type="button" onClick={onToggle} aria-label={`Switch to ${nextTheme} mode`} title={`Switch to ${nextTheme} mode`} aria-pressed={theme === 'light'}>
      {theme === 'dark' ? <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></svg> : <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.2 15.6A8.5 8.5 0 0 1 8.4 3.8 8.5 8.5 0 1 0 20.2 15.6Z"/></svg>}
    </button>
  );
}

function Header({ content, pathname, theme, onToggleTheme }) {
  const [isOpen, setIsOpen] = useState(false);
  const [isStuck, setIsStuck] = useState(false);
  const menuButton = useRef(null);
  const navPanel = useRef(null);
  const closeMenuButton = useRef(null);
  const home = pathname === '/';
  const booking = useBookingInfo();
  const brandName = content?.profile?.brandName || 'codecSTUDIO';
  const workActive = pathname === '/projects' || pathname.startsWith('/projects/');
  const journalActive = pathname === '/blog' || pathname.startsWith('/blog/');
  const resumeHref = home ? '#resume' : '/#resume';

  useEffect(() => {
    if (!isOpen) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focusFrame = window.requestAnimationFrame(() => closeMenuButton.current?.focus({ preventScroll: true }));
    function closeOnEscape(event) {
      if (event.key === 'Escape') {
        setIsOpen(false);
        menuButton.current?.focus({ preventScroll: true });
        return;
      }
      if (event.key === 'Tab' && navPanel.current) {
        const focusable = [...navPanel.current.querySelectorAll('a[href], button:not([disabled])')]
          .filter((element) => element.getClientRects().length > 0);
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    }
    function closeOnDesktop(event) { if (event.matches) setIsOpen(false); }
    const desktopQuery = window.matchMedia('(min-width: 1041px)');
    desktopQuery.addEventListener('change', closeOnDesktop);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      document.body.style.overflow = previousOverflow;
      desktopQuery.removeEventListener('change', closeOnDesktop);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [isOpen]);

  useEffect(() => {
    function updateStickyState() { setIsStuck(window.scrollY > 30); }
    updateStickyState();
    window.addEventListener('scroll', updateStickyState, { passive: true });
    return () => window.removeEventListener('scroll', updateStickyState);
  }, []);

  function closeMenu() { setIsOpen(false); }
  function dismissMenu() { setIsOpen(false); menuButton.current?.focus({ preventScroll: true }); }

  return (
    <header className={`site-header${isStuck ? ' is-stuck' : ''}`}>
      <div className="nav-shell">
        <Brand name={brandName} />
        <button ref={menuButton} className="menu-toggle" type="button" aria-label={isOpen ? 'Close navigation' : 'Open navigation'} aria-expanded={isOpen} aria-controls="site-nav" onClick={() => setIsOpen((open) => !open)}>
          <span>{isOpen ? 'Close' : 'Menu'}</span><i /><i /><i />
        </button>
        <ThemeToggle theme={theme} onToggle={onToggleTheme} className="theme-toggle-mobile" />
        <button className={`site-nav-backdrop${isOpen ? ' is-open' : ''}`} type="button" tabIndex={-1} aria-label="Close navigation menu" aria-hidden={!isOpen} onClick={dismissMenu} />
        <nav ref={navPanel} className={`site-nav${isOpen ? ' is-open' : ''}`} id="site-nav" aria-label="Main navigation">
          <div className="mobile-nav-heading">
            <div><span>codecSTUDIO</span><strong>Explore</strong></div>
            <button ref={closeMenuButton} className="mobile-nav-close" type="button" aria-label="Close navigation menu" onClick={dismissMenu}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg></button>
          </div>
          <a href={home ? '#services' : '/#services'} onClick={closeMenu}>Services</a>
          <a href={home && content?.featuredProjects?.length ? '#portfolio' : '/projects'} aria-current={workActive ? 'page' : undefined} onClick={closeMenu}>Portfolio</a>
          <a href={resumeHref} onClick={closeMenu}>Resume</a>
          <a href={home && content?.services?.length ? '#pricing' : '/#pricing'} onClick={closeMenu}>Pricing</a>
          <a href="/blog" aria-current={journalActive ? 'page' : undefined} onClick={closeMenu}>Blog</a>
          {booking?.enabled && <a href="/book" aria-current={pathname === '/book' ? 'page' : undefined} onClick={(event) => { closeMenu(); if (pathname !== '/book') coverClick('/book', 'Opening the calendar')(event); }}>Schedule</a>}
          <div className="nav-actions">
            <SharedActionButton variant="header" href="/contact" onClick={closeMenu} label="Let’s Talk" icon={<svg viewBox="0 0 20 20"><path d="M3.5 3h13a1 1 0 0 1 1 1v9.5a1 1 0 0 1-1 1H9l-5.5 3V4a1 1 0 0 1 0-1Z" /></svg>} />
            <ThemeToggle theme={theme} onToggle={onToggleTheme} className="theme-toggle-desktop" />
          </div>
        </nav>
      </div>
    </header>
  );
}

function HeroGraphic({ profile = {} }: { profile?: Record<string, any> }) {
  const ownerName = profile.ownerName || '';
  const portraitUrl = profile.photoUrl || '/assets/portfolio-owner-cutout.png';
  return (
    <div className="hero-visual">
      <img className="hero-portrait" src={portraitUrl} alt={ownerName ? `${ownerName} portrait` : 'Portfolio owner portrait'} fetchPriority="high" />
      <img className="hero-shape-back" src="/assets/antux/shape-1-centered.svg?v=5" alt="" aria-hidden="true" />
    </div>
  );
}

function Hero({ content }) {
  const home = content.homepage || {};
  const profile = content.profile || {};
  const ownerName = profile.ownerName || 'Emmanuel';
  const heroDescription = home.description || 'I help businesses, startups, and ambitious brands turn their ideas into powerful digital experiences. From custom WordPress websites and e-commerce stores to responsive, high-performing web interfaces, I combine thoughtful design with clean development to create websites that **stand out, build trust, and turn visitors into customers.**';
  const heroDescriptionParts = heroDescription.split(/\*\*(.*?)\*\*/g);
  const roleList = (profile.role || home.eyebrow || 'Web Developer').split(/[|,;·\n]+/).map((role) => role.trim()).filter(Boolean);
  const roleKey = roleList.join('|');
  const heroSocials = ['LinkedIn', 'GitHub', 'Upwork'].map((label) => ({
    label,
    url: profile.socials?.find((social) => social.label?.toLowerCase().includes(label.toLowerCase()))?.url || '',
  }));
  // The roles type themselves out like a terminal line: type, pause, delete, next.
  const [typedRole, setTypedRole] = useState(roleList[0] || 'Web Developer');
  useEffect(() => {
    const roles = roleKey.split('|').filter(Boolean);
    if (!roles.length) return undefined;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setTypedRole(roles[0]); return undefined; }
    let index = 0; let length = 0; let deleting = false; let timer = 0;
    const tick = () => {
      const role = roles[index];
      if (!deleting) {
        length += 1;
        setTypedRole(role.slice(0, length));
        if (length >= role.length) {
          if (roles.length < 2) return;
          deleting = true; timer = window.setTimeout(tick, 1900); return;
        }
        timer = window.setTimeout(tick, 55 + Math.random() * 55);
      } else {
        length -= 1;
        setTypedRole(role.slice(0, length));
        if (length <= 0) { deleting = false; index = (index + 1) % roles.length; timer = window.setTimeout(tick, 320); return; }
        timer = window.setTimeout(tick, 28);
      }
    };
    setTypedRole('');
    timer = window.setTimeout(tick, 700);
    return () => window.clearTimeout(timer);
  }, [roleKey]);

  return (
    <section className="hero" id="top" aria-labelledby="hero-title">
      <div className="hero-inner section-wrap">
        <div className="hero-copy">
          <h1 id="hero-title"><span className="hero-hello">Hey,</span> <span className="hero-name">I'm {ownerName}</span></h1>
          <h2 className="hero-role hero-role-typed" aria-label={roleList.join(', ')}><span className="hero-role-prompt" aria-hidden="true">&gt;</span><span className="hero-role-text" aria-hidden="true">{typedRole}</span><span className="hero-role-caret" aria-hidden="true" /></h2>
          <p className="hero-summary">{heroDescriptionParts.map((part, index) => index % 2 === 1 ? <strong key={`hero-copy-${index}`}>{part}</strong> : part)}</p>
          <div className="hero-cta-row">
            <SharedActionButton variant="hero" href="/contact" label={home.primaryAction || 'Start a Project'} icon={<svg viewBox="0 0 24 24"><path d="M12 19V5m0 0 6 6m-6-6-6 6" /></svg>} />
            <a className="hero-cta hero-cta-secondary" href="#portfolio">{home.secondaryAction || 'View My Work'} <span aria-hidden="true"><ArrowGlyph /></span></a>
            {profile.resumeUrl && <a className="hero-cta hero-cta-secondary hero-cta-cv" href={profile.resumeUrl} target="_blank" rel="noreferrer" download={profile.resumeUrl.startsWith('/uploads/') ? `${(ownerName || 'cv').replace(/\s+/g, '-')}-CV.pdf` : undefined}>Download CV <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 19.5h14" /></svg></a>}
          </div>
          <nav className="hero-socials hero-socials-sample" aria-label="Social profiles">
            {heroSocials.map(({ label, url }) => url
              ? <a href={url} key={label} target="_blank" rel="noreferrer" aria-label={label} title={label}><SocialMark label={label} /></a>
              : <span key={label} role="img" aria-label={`${label} profile link`} title={`${label} profile URL not set`}><SocialMark label={label} /></span>)}
          </nav>
        </div>
        <HeroGraphic profile={profile} />
      </div>
    </section>
  );
}

function SocialMark({ label }) {
  const key = label.toLowerCase();
  if (key.includes('linkedin')) return <svg className="social-logo social-logo-linkedin" viewBox="0 0 24 24" aria-hidden="true"><path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z" /></svg>;
  if (key.includes('dribbble')) return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" /><path d="M7.5 5.7c4.1 3.1 6.8 7.7 8.7 13M4 10.3c4.7.1 9.3-1.5 13.2-4.4M6 17.9c2.6-3.1 6.6-4.7 12-4.3" /></svg>;
  if (key.includes('upwork')) return <svg className="social-logo social-logo-upwork" viewBox="0 0 24 24" aria-hidden="true"><path d="M18.561 13.158c-1.102 0-2.135-.467-3.074-1.227l.228-1.076.008-.042c.207-1.143.849-3.06 2.839-3.06 1.492 0 2.703 1.212 2.703 2.703-.001 1.489-1.212 2.702-2.704 2.702zm0-8.14c-2.539 0-4.51 1.649-5.31 4.366-1.22-1.834-2.148-4.036-2.687-5.892H7.828v7.112c-.002 1.406-1.141 2.546-2.547 2.548-1.405-.002-2.543-1.143-2.545-2.548V3.492H0v7.112c0 2.914 2.37 5.303 5.281 5.303 2.913 0 5.283-2.389 5.283-5.303v-1.19c.529 1.107 1.182 2.229 1.974 3.221l-1.673 7.873h2.797l1.213-5.71c1.063.679 2.285 1.109 3.686 1.109 3 0 5.439-2.452 5.439-5.45 0-3-2.439-5.439-5.439-5.439z" /></svg>;
  if (key.includes('instagram')) return <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4.5" y="4.5" width="15" height="15" rx="4" /><circle cx="12" cy="12" r="3.5" /><circle className="social-dot" cx="17" cy="7.5" r=".8" /></svg>;
  if (key.includes('github')) return <svg className="social-logo social-logo-github" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.235 1.91 1.235 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" /></svg>;
  if (key.includes('twitter') || key === 'x') return <span className="social-letter social-x" aria-hidden="true">𝕏</span>;
  return <span className="social-letter social-generic" aria-hidden="true">{label.slice(0, 2).toUpperCase()}</span>;
}

function ArticleShareIcon({ kind }) {
  if (kind === 'linkedin') return <svg className="article-share-icon article-share-icon--linkedin" viewBox="0 0 24 24" aria-hidden="true"><path d="M5.1 8.7H2.2V21h2.9V8.7ZM3.65 7.15a1.7 1.7 0 1 0 0-3.4 1.7 1.7 0 0 0 0 3.4ZM21.8 13.95c0-3.7-1.97-5.42-4.6-5.42a4 4 0 0 0-3.6 1.98V8.7h-2.9V21h2.9v-6.1c0-1.6.3-3.14 2.3-3.14s2.1 1.82 2.1 3.24V21h2.9l.9-7.05Z" /></svg>;
  if (kind === 'facebook') return <svg className="article-share-icon article-share-icon--facebook" viewBox="0 0 24 24" aria-hidden="true"><path d="M13.5 21v-8.2h2.8l.42-3.2H13.5V7.56c0-.93.26-1.56 1.6-1.56h1.72V3.14A22.5 22.5 0 0 0 14.3 3c-2.5 0-4.2 1.52-4.2 4.3v2.3H7.3v3.2h2.8V21h3.4Z" /></svg>;
  if (kind === 'x') return <svg className="article-share-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 3h4.7l11.4 18h-4.7L4 3Zm.8 18L10 14.4m4-4.8L19.2 3" /></svg>;
  if (kind === 'whatsapp') return <svg className="article-share-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20.2 11.8a8.1 8.1 0 0 1-11.9 7.1L4 20l1.1-4.1a8.1 8.1 0 1 1 15.1-4.1Z" /><path d="M9 8.4c.2-.5.5-.5.8-.5h.5c.2 0 .4.1.5.4l.7 1.7c.1.2 0 .4-.1.6l-.5.6c-.2.2-.2.4 0 .6.5.8 1.2 1.5 2 1.9.2.1.4.1.5-.1l.7-.8c.2-.2.4-.2.6-.1l1.6.8c.2.1.3.3.3.5 0 .6-.3 1.2-.7 1.5-.5.4-1.1.6-1.8.4-1.2-.3-2.5-1-3.7-2.1-1.2-1.2-2-2.5-2.2-3.6-.1-.7.1-1.3.5-1.8.2-.2.5-.4.8-.5Z" /></svg>;
  if (kind === 'email') return <svg className="article-share-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m4 7 8 6 8-6" /></svg>;
  if (kind === 'copy') return <svg className="article-share-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="13" rx="2" /><path d="M16 8V5a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h2" /></svg>;
  return <svg className="article-share-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V4m0 0L7 9m5-5 5 5" /><path d="M5 14v5h14v-5" /></svg>;
}

function ArticleComments({ slug }) {
  const { process: commentProcess, run: runComment } = useProcess();
  const [comments, setComments] = useState([]);
  const [loadState, setLoadState] = useState('loading');
  const [form, setForm] = useState({ name: '', email: '', comment: '', website: '' });
  const [notice, setNotice] = useState({ type: '', text: '' });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    setLoadState('loading');
    apiRequest(`/public/posts/${encodeURIComponent(slug)}/comments`)
      .then((items) => { if (active) { setComments(items); setLoadState('ready'); } })
      .catch(() => { if (active) setLoadState('error'); });
    return () => { active = false; };
  }, [slug]);

  function change(key, value) {
    setForm((current) => ({ ...current, [key]: value }));
    setNotice({ type: '', text: '' });
  }

  async function submit(event) {
    event.preventDefault();
    if (commentProcess.open) return;
    const problem = checkName(form.name) || checkEmail(form.email).error || (String(form.comment || '').trim().length < 2 ? 'Write a comment before posting.' : '');
    if (problem) { setNotice({ type: 'error', text: problem }); return; }
    setBusy(true);
    setNotice({ type: '', text: '' });
    try {
      await runComment({ title: 'Posting your comment', steps: ['Checking your comment', 'Sending it for review'], successTitle: 'Comment received', task: () => apiRequest(`/public/posts/${encodeURIComponent(slug)}/comments`, { method: 'POST', body: form }) });
      setForm((current) => ({ ...current, comment: '', website: '' }));
      setNotice({ type: 'success', text: 'Thanks for sharing your thoughts. Your comment will appear after review.' });
    } catch (error) {
      setNotice({ type: 'error', text: error.message || 'Your comment could not be sent. Please try again.' });
    } finally { setBusy(false); }
  }

  return <section className="article-comments" aria-labelledby="article-comments-title">
    <header className="article-comments-heading"><div><p className="eyebrow">Join the conversation</p><h2 id="article-comments-title">Comments<span>.</span></h2><p>Share a question or a thought about this article.</p></div><span className="article-comment-count">{loadState === 'ready' ? `${String(comments.length).padStart(2, '0')} ${comments.length === 1 ? 'comment' : 'comments'}` : loadState === 'error' ? 'Comments unavailable' : 'Loading comments'}</span></header>
    <div className="article-comments-layout">
      <div className="article-comment-list" aria-live="polite">
        {loadState === 'loading' && <p className="article-comments-empty">Loading comments…</p>}
        {loadState === 'error' && <p className="article-comments-empty">Comments could not load right now. You can still leave one below.</p>}
        {loadState === 'ready' && comments.length === 0 && <p className="article-comments-empty">No comments yet. Be the first to share a thought.</p>}
        {comments.map((item) => <article className="article-comment" key={item.id}><div className="article-comment-meta"><span className="article-comment-avatar" aria-hidden="true">{item.name.slice(0, 1).toUpperCase()}</span><strong>{item.name}</strong><time dateTime={item.createdAt}>{prettyDate(item.createdAt, { month: 'short', day: 'numeric', year: 'numeric' })}</time></div><p>{item.body}</p></article>)}
      </div>
      <form className="article-comment-form" onSubmit={submit} noValidate>
        <ProcessOverlay process={commentProcess} tone={siteTone()} />
        <div className="article-comment-fields">
          <label><span>Name</span><input type="text" name="name" autoComplete="name" minLength={2} maxLength={80} required value={form.name} onChange={(event) => change('name', event.target.value)} /></label>
          <label><span>Email</span><input type="email" name="email" autoComplete="email" maxLength={254} required value={form.email} onChange={(event) => change('email', event.target.value)} /></label>
          <label className="article-comment-honeypot" aria-hidden="true"><span>Website</span><input type="text" name="website" tabIndex={-1} autoComplete="off" value={form.website} onChange={(event) => change('website', event.target.value)} /></label>
          <label className="article-comment-message"><span>Your comment</span><textarea name="comment" rows={5} minLength={10} maxLength={3000} required value={form.comment} onChange={(event) => change('comment', event.target.value)} /></label>
        </div>
        <p className="article-comment-privacy">Your name, email, and comment are stored for review. Your email is never shown publicly.</p>
        <div className="article-comment-submit"><SharedActionButton type="submit" disabled={busy} label={busy ? 'Sending…' : 'Post comment'} iconClassName="project-button-arrow-send" icon={<svg viewBox="0 0 24 24"><path d="M4 12h15m-6-6 6 6-6 6" /></svg>} />{notice.text && <p className={`article-comment-notice ${notice.type}`} role="status">{notice.text}</p>}</div>
      </form>
    </div>
  </section>;
}

function ServiceIcon({ type }) {
  if (type === 'mobile') return <span className="service-mark service-mark-mobile" aria-hidden="true">
    <img src="/assets/services/apple.svg" alt="" />
    <img src="/assets/services/android.svg" alt="" />
  </span>;
  const logos = {
    figma: '/assets/services/figma.svg',
    react: '/assets/services/react.svg',
    wordpress: '/assets/services/wordpress.svg',
    woocommerce: '/assets/services/woocommerce.svg',
    html5: '/assets/services/html5.svg',
  };
  return <span className={`service-mark service-mark-${type}`} aria-hidden="true"><img src={logos[type] || logos.html5} alt="" /></span>;
}

function ServicesSection({ services, heading = 'Your website should do more than exist online.', id = 'services', compact = false }) {
  const serviceTrackRef = useRef<HTMLDivElement>(null);
  const [canScrollBack, setCanScrollBack] = useState(false);
  const [canScrollForward, setCanScrollForward] = useState(true);
  const [scrollProgress, setScrollProgress] = useState(0);
  const syncCarousel = () => {
    const track = serviceTrackRef.current;
    if (!track) return;
    const maxScroll = track.scrollWidth - track.clientWidth;
    setCanScrollBack(track.scrollLeft > 2);
    setCanScrollForward(track.scrollLeft < maxScroll - 2);
    setScrollProgress(track.scrollWidth > 0 ? Math.min(1, (track.scrollLeft + track.clientWidth) / track.scrollWidth) : 1);
  };
  useEffect(() => {
    const track = serviceTrackRef.current;
    if (!track) return undefined;
    syncCarousel();
    window.addEventListener('resize', syncCarousel);
    return () => window.removeEventListener('resize', syncCarousel);
  }, [services?.length]);
  const moveCarousel = (direction: number) => {
    const track = serviceTrackRef.current;
    if (track) track.scrollBy({ left: track.clientWidth * direction, behavior: 'smooth' });
  };
  if (!services?.length) return null;
  return (
    <section className={`services-section section-wrap${compact ? ' page-section' : ''}`} id={id} aria-labelledby={`${id}-title`}>
      <div className="section-heading section-heading-centered">
        <div><p className="eyebrow">What I do</p><h2 id={`${id}-title`}>{heading}</h2></div>
        {!compact && <p className="section-intro">I design and build fast, intuitive websites that help businesses stand out, earn trust, and grow.</p>}
      </div>
      <div className="service-carousel" role="region" aria-label="Services carousel" aria-roledescription="carousel">
      <div className="service-grid" ref={serviceTrackRef} onScroll={syncCarousel} tabIndex={0} role="list" aria-label="Available services">
        {services.map((service, index) => {
          const iconType = service.slug?.includes('wordpress') ? 'wordpress' : service.slug?.includes('ecommerce') ? 'woocommerce' : service.slug?.includes('app') ? 'mobile' : service.slug?.includes('frontend') ? 'react' : service.slug?.includes('website-design') ? 'figma' : 'html5';
          return <article className="service-card" id={service.slug} key={service.id || service.slug} role="listitem" aria-roledescription="slide" aria-label={`${service.title}, ${index + 1} of ${services.length}`}>
            <div className="service-card-heading"><span>{String(index + 1).padStart(2, '0')}</span><ServiceIcon type={iconType} /></div>
            <div className="service-card-content">
              <h3>{service.title}</h3><p>{service.summary}</p>
              {service.details?.length > 0 && <ul>{service.details.map((detail) => <li key={detail}>{detail}</li>)}</ul>}
              <div className="service-card-bottom">{service.available === false ? <span className="service-unavailable">Currently unavailable</span> : <a className="service-card-link" href="/contact">{service.ctaText || 'Discuss this service'} <span aria-hidden="true"><ArrowGlyph /></span></a>}</div>
            </div>
          </article>;
        })}
      </div>
      <div className="service-carousel-controls">
        <p className="service-carousel-hint">Explore all services</p>
        <div className="service-carousel-progress" aria-hidden="true"><span style={{ transform: `scaleX(${scrollProgress})` }} /></div>
        <div className="service-carousel-buttons">
          <button type="button" onClick={() => moveCarousel(-1)} disabled={!canScrollBack} aria-label="Previous services"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14.5 5-7 7 7 7" /></svg></button>
          <button type="button" onClick={() => moveCarousel(1)} disabled={!canScrollForward} aria-label="Next services"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9.5 5 7 7-7 7" /></svg></button>
        </div>
      </div>
      </div>
    </section>
  );
}

function ProjectCard({ project }) {
  const projectUrl = `/projects/${encodeURIComponent(project.slug)}`;
  const tags = (project.services || []).slice(0, 2);
  return (
    <article className="project-card">
      <a className="project-cover" href={projectUrl} aria-label={`Read the ${project.title} case study`}>
        {project.coverImage ? <img src={project.coverImage} alt={project.coverAlt || ''} loading="lazy" /> : <div className="project-placeholder"><span>CODECSTUDIO / CASE STUDY</span><strong>{project.title}</strong><i>{project.projectType || 'Website project'}</i></div>}
      </a>
      <div className="project-info">
        <div className="project-meta-row"><div className="project-tags">{(tags.length ? tags : [project.projectType || 'Selected work']).map((tag) => <span key={tag}>{tag}</span>)}</div><a className="project-cover-arrow" href={projectUrl} aria-label={`Open ${project.title} case study`}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17 17 7M8 7h9v9" /></svg></a></div>
        {(project.clientLabel || project.projectType) && <p className="project-type">{project.clientLabel || project.projectType}</p>}
        <h3><a href={projectUrl}>{project.title}</a></h3><p>{project.summary}</p>
      </div>
    </article>
  );
}

const projectDate = (project) => Date.parse(project.publishedAt || project.createdAt || '') || 0;
const newestProjectsFirst = (projects = []) => [...projects].sort((a, b) => projectDate(b) - projectDate(a));

function ProjectsSection({ projects, all = false, className = '', total = null, footer = null }) {
  if (!projects?.length && !all) return null;
  return (
    <section className={`work-section section-wrap${all ? ' projects-work-section' : ''}${className ? ` ${className}` : ''}`} id="portfolio" aria-labelledby="work-title">
      <div className={`section-heading${all ? ' projects-page-heading' : ' section-heading-centered'}`}>
        <div><p className="eyebrow">{all ? 'PORTFOLIO / SELECTED WORK' : 'SELECTED WORK'}</p><h2 id="work-title">Selected work<span className="heading-period">.</span></h2></div>
        <div className="projects-heading-aside"><p className="section-intro">{all ? 'A closer look at the websites, builds, and ideas behind the work.' : 'A few thoughtful projects, with the thinking and craft behind each one.'}</p>{all && <span className="projects-count"><b>{String(total ?? projects?.length ?? 0).padStart(2, '0')}</b> PROJECTS</span>}</div>
      </div>
      {projects?.length ? <div className="project-grid">{projects.map((project) => <ProjectCard key={project.id} project={project} />)}</div> : <div className="work-empty-card"><span className="empty-code-mark" aria-hidden="true">&lt;/&gt;</span><div className="work-empty-copy"><p className="eyebrow">CASE STUDIES</p><h3>New case studies are on the way.</h3><p>I’m preparing a selection of recent website and development work. Have a project in mind? Let’s talk it through.</p><SharedActionButton href="/contact" className="work-empty-action" label="Discuss a project" /></div></div>}
      {footer}
      {!all && projects.length > 0 && <div className="all-work-cta"><SharedActionButton href="/projects" className="all-work-button" label="View all projects" /></div>}
    </section>
  );
}

function MetricCounter({ value }) {
  const match = String(value).match(/^(\d+)(.*)$/);
  const isNumeric = Boolean(match);
  const target = Number(match?.[1] || 0);
  const suffix = match?.[2] || '';
  const digits = match?.[1]?.length || 1;
  const preserveLeadingZero = Boolean(match?.[1]?.length > 1 && match[1].startsWith('0'));
  const startValue = `${preserveLeadingZero ? '0'.padStart(digits, '0') : '0'}${suffix}`;
  const [display, setDisplay] = useState(() => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches ? String(value) : startValue);
  const counterRef = useRef(null);

  useEffect(() => {
    if (!isNumeric || target <= 0 || window.matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window)) {
      setDisplay(value);
      return undefined;
    }

    let frame = 0;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      let startTime = 0;
      const animate = (time) => {
        if (!startTime) startTime = time;
        const progress = Math.min((time - startTime) / 1200, 1);
        const eased = 1 - Math.pow(1 - progress, 3);
        const current = Math.round(target * eased);
        setDisplay(`${preserveLeadingZero ? String(current).padStart(digits, '0') : current}${suffix}`);
        if (progress < 1) frame = window.requestAnimationFrame(animate);
      };
      frame = window.requestAnimationFrame(animate);
    }, { threshold: 0.45 });

    if (counterRef.current) observer.observe(counterRef.current);
    return () => {
      observer.disconnect();
      window.cancelAnimationFrame(frame);
    };
  }, [value, isNumeric, target, digits, suffix, preserveLeadingZero]);

  return <strong ref={counterRef} aria-label={String(value)}>{display}</strong>;
}

function AboutSection({ content, id = 'about', compact = false }) {
  const home = content.homepage || {};
  const profile = content.profile || {};
  const serviceCount = content.services?.length || 0;
  const overviewStats = [
    { value: '100+', label: 'Projects completed' },
    { value: '4+', label: 'Years of experience' },
    { value: '100%', label: 'Customer satisfaction' },
    { value: String(serviceCount).padStart(2, '0'), label: 'Services offered' },
  ];
  const aboutBody = (profile.bio || home.aboutBody || '').split(/\n\s*\n/).map((paragraph) => paragraph.trim()).filter(Boolean).join(' ');
  const aboutHeading = home.aboutHeading || profile.ownerName || 'A thoughtful digital partner.';
  const aboutAccent = home.aboutAccent || '';
  const headingPrefix = aboutHeading.match(/^(.*?)\s+(perform)$/i);
  const accentPrefix = aboutAccent.match(/^(flawlessly)([\s\S]*)$/i);
  const emphasizedText = 'work harder for the people and businesses behind them.';
  const emphasizedAt = aboutBody.indexOf(emphasizedText);
  if (!home.aboutBody && !profile.bio && !profile.ownerName) return null;
  return (
    <section className={`about-section${compact ? ' about-page' : ''}`} id={id} aria-labelledby={`${id}-title`}>
      <div className="section-wrap about-layout">
        <div className="about-index" role="group" aria-label="Portfolio overview">
          <p className="eyebrow">At a glance</p>
          <div className="about-stats" role="list" aria-label="Portfolio statistics">
            {overviewStats.map((stat) => <article className="about-stat" key={stat.label} role="listitem">
              <MetricCounter value={stat.value} />
              <span>{stat.label}</span>
            </article>)}
          </div>
        </div>
        <div className="about-copy">
          <p className="eyebrow">About</p>
          {profile.ownerName && <p className="about-owner">{profile.ownerName} · {profile.role}</p>}
          <h2 id={`${id}-title`}>
            {headingPrefix && accentPrefix ? <>
              {headingPrefix[1]}{' '}
              <span className="about-heading-nowrap"><span className="about-heading-plain">{headingPrefix[2]}</span>{' '}<span>{accentPrefix[1]}</span></span>
              <span>{accentPrefix[2]}</span>
            </> : <>{aboutHeading}{aboutAccent && <> <span>{aboutAccent}</span></>}</>}
          </h2>
          {aboutBody && <p>{emphasizedAt < 0 ? aboutBody : <>{aboutBody.slice(0, emphasizedAt)}<strong>{emphasizedText}</strong>{aboutBody.slice(emphasizedAt + emphasizedText.length)}</>}</p>}
          {profile.location && <p className="about-location">Based in {profile.location}</p>}
          {!compact && <SharedActionButton href="/about" className="about-cta" label="More about how I work" iconClassName="project-button-arrow-diagonal" />}
        </div>
      </div>
    </section>
  );
}

// The tools behind the services listed on the site. Edit this list to match
// your real stack.
const resumeTools = ['WordPress', 'WooCommerce', 'React', 'JavaScript', 'HTML & CSS', 'Figma'];

function ResumeSection({ content }) {
  const profile = content.profile || {};
  const services = content.services || [];
  const roles = (profile.role || '').split(/[|,;·\n]+/).map((role) => role.trim()).filter(Boolean);
  const focusAreas = roles.length ? roles : services.map((service) => service.title).slice(0, 4);
  const processSteps = content.homepage?.processSteps || [];

  function relatedService(role) {
    const normalized = role.toLowerCase();
    const match = normalized.includes('wordpress') ? 'wordpress'
      : normalized.includes('front') ? 'frontend'
        : normalized.includes('design') ? 'design'
          : normalized.includes('web') || normalized.includes('developer') ? 'custom' : '';
    return match ? services.find((service) => `${service.slug} ${service.title}`.toLowerCase().includes(match)) : null;
  }

  if (!focusAreas.length && !processSteps.length) return null;
  return (
    <section className="resume-section section-wrap" id="resume" aria-labelledby="resume-title">
      <div className="resume-heading">
        <div><p className="eyebrow">Résumé</p><h2 id="resume-title">My expertise<span className="heading-period">.</span></h2></div>
        <p>My areas of focus and the steps I take to bring each project together.</p>
        {profile.resumeUrl && <SharedActionButton href={profile.resumeUrl} className="resume-download" label="Download CV" target="_blank" rel="noreferrer" icon={<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11m-5-5 5 5 5-5M5 20h14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>} />}
      </div>
      <div className="resume-grid">
        {focusAreas.length > 0 && <div className="resume-timeline">
          <h3>Areas of focus</h3>
          <div className="resume-timeline-list">
            {focusAreas.map((role, index) => {
              const service = relatedService(role);
              return <article className="resume-entry" key={`${role}-${index}`}>
                <span className="resume-entry-number">{String(index + 1).padStart(2, '0')}</span>
                <div><h4>{role}</h4>{service && <p>{service.summary}</p>}</div>
              </article>;
            })}
          </div>
        </div>}
        {processSteps.length > 0 && <div className="resume-timeline">
          <h3>How I work</h3>
          <div className="resume-timeline-list">
            {processSteps.map((step, index) => <article className="resume-entry" key={`${step.title}-${index}`}>
              <span className="resume-entry-number">{String(index + 1).padStart(2, '0')}</span>
              <div><h4>{step.title}</h4><p>{step.copy}</p></div>
            </article>)}
          </div>
        </div>}
      </div>
      <div className="resume-tools">
        <h3>Tools I work with</h3>
        <ul>{resumeTools.map((tool) => <li key={tool}>{tool}</li>)}</ul>
      </div>
    </section>
  );
}

function TestimonialsSection({ testimonials }) {
  if (!testimonials?.length) return null;
  return <section className="testimonials-section section-wrap" aria-labelledby="testimonials-title"><div className="testimonial-heading"><p className="eyebrow">CLIENT NOTES</p><h2 id="testimonials-title">Good work is a team effort<span>.</span></h2></div><div className="testimonial-grid">{testimonials.map((item) => <figure className="testimonial-card" key={item.id}><span className="testimonial-mark" aria-hidden="true">“</span><blockquote>{item.quote}</blockquote><figcaption><span className="testimonial-avatar" aria-hidden="true">{(item.author || '?').trim().slice(0, 1).toUpperCase()}</span><span className="testimonial-person"><strong>{item.author}</strong>{(item.role || item.organization) && <span>{[item.role, item.organization].filter(Boolean).join(' · ')}</span>}</span></figcaption></figure>)}</div></section>;
}

function PricingSection({ services = [] }) {
  const serviceNames = [...new Set(services.map((service) => service.title).filter(Boolean))];
  if (!serviceNames.length) return null;
  return <section className="pricing-section section-wrap" id="pricing" aria-labelledby="pricing-title">
    <div className="section-heading section-heading-centered"><div><p className="eyebrow">Pricing</p><h2 id="pricing-title">A clear scope before we build.</h2></div><p className="section-intro">Every project is scoped around what it needs. Tell me what you have in mind and I’ll suggest a practical next step.</p></div>
    <div className="pricing-showcase">
      <article className="pricing-card">
        <div className="pricing-card-top"><span>Project pricing</span><span className="pricing-card-mark" aria-hidden="true"><ArrowGlyph /></span></div>
        <h3>Custom quote</h3>
        <p>Every project has its own goals and moving parts. I’ll learn what you need, define a clear scope, and provide a quote before work begins.</p>
        <div className="pricing-includes-label">Services I can help with</div>
        <ul>{serviceNames.map((service) => <li key={service}>{service}</li>)}</ul>
        <SharedActionButton href="/contact" label="Discuss your project" iconClassName="project-button-arrow-diagonal" />
      </article>
      <figure className="pricing-visual">
        <figcaption><span className="pricing-visual-kicker">A straightforward start</span><strong>Clear from the first conversation.</strong></figcaption>
        <ol className="pricing-quote-path" aria-label="How project pricing works">
          <li><span className="pricing-path-number">01</span><div><strong>Share the brief</strong><small>Tell me what you need and what matters most.</small></div></li>
          <li><span className="pricing-path-number">02</span><div><strong>Set the scope</strong><small>We agree on the work, priorities, and details.</small></div></li>
          <li><span className="pricing-path-number">03</span><div><strong>Get your quote</strong><small>You’ll know what’s included before we begin.</small></div></li>
        </ol>
      </figure>
    </div>
  </section>;
}

function FaqSection({ faqs = [] }) {
  if (!faqs.length) return null;
  const splitIndex = Math.ceil(faqs.length / 2);
  const faqPanels = [faqs.slice(0, splitIndex), faqs.slice(splitIndex)];
  return <section className="faq-section" id="faq" aria-labelledby="faq-title">
    <div className="section-wrap">
      <header className="faq-heading"><p className="eyebrow">Frequently Asked Questions</p><h2 id="faq-title">Everything you need to know before we build<span className="heading-period">.</span></h2><p>From the first idea to the final launch, I believe great websites start with clear communication. Here are answers to common questions about my services, development process, and how I help bring digital projects to life.</p></header>
      <div className="faq-panels">{faqPanels.map((panel, panelIndex) => <div className="faq-panel" key={`faq-panel-${panelIndex}`}>{panel.map((faq, index) => {
        const number = panelIndex * splitIndex + index + 1;
        return <details className="faq-item" key={faq.id || faq.question}><summary><span className="faq-number">{String(number).padStart(2, '0')}</span><span className="faq-question">{faq.question}</span><span className="faq-toggle" aria-hidden="true">+</span></summary><div className="faq-answer">{faq.answer.split(/\n{2,}/).map((paragraph, paragraphIndex) => <p key={`${faq.id || faq.question}-${paragraphIndex}`}>{paragraph}</p>)}</div></details>;
      })}</div>)}</div>
    </div>
    <div className="section-wrap faq-closing"><div><p className="eyebrow">STILL HAVE SOMETHING IN MIND?</p><h3>Have a project in mind? Let’s make it happen.</h3><p>Whether you’re starting from scratch, improving an existing website, or looking for a developer to bring your designs to life, I’d love to learn more about what you’re building.</p></div><SharedActionButton href="/contact" label="Let’s Discuss Your Project" iconClassName="project-button-arrow-diagonal" /></div>
  </section>;
}

function PostCard({ post }) {
  return <article className="post-card"><a className="post-cover" href={`/blog/${encodeURIComponent(post.slug)}`}>{post.coverImage ? <img src={post.coverImage} alt={post.coverAlt || ''} loading="lazy" /> : <span>CODECSTUDIO / NOTES</span>}</a><div className="post-card-meta">{prettyDate(post.publishedAt)}{post.categories?.[0] && <span>{post.categories[0]}</span>}</div><h3><a href={`/blog/${encodeURIComponent(post.slug)}`}>{post.title}</a></h3><p>{post.excerpt}</p><PostStats post={post} /></article>;
}

function JournalPostCard({ post }) {
  const category = post.categories?.[0] || 'Field notes';
  return <article className="journal-post-card">
    <a className={`journal-post-cover${post.coverImage ? '' : ' is-placeholder'}`} href={`/blog/${encodeURIComponent(post.slug)}`} aria-label={`Read ${post.title}`}>
      {post.coverImage ? <img src={post.coverImage} alt={post.coverAlt || ''} loading="lazy" /> : <span className="journal-cover-mark" aria-hidden="true">&lt;/&gt;</span>}
      <span className="journal-cover-category">{category}</span>
      {post.coverImage && post.coverLabel && <span className="cover-inscription" aria-hidden="true">{post.coverLabel}</span>}
    </a>
    <div className="journal-post-content">
      <div className="journal-post-meta"><span>{category}</span>{post.publishedAt && <time dateTime={post.publishedAt}>{prettyDate(post.publishedAt)}</time>}</div>
      <h3><a href={`/blog/${encodeURIComponent(post.slug)}`}>{post.title}</a></h3>
      <p>{post.excerpt}</p>
      <div className="journal-post-foot"><a className="journal-post-link" href={`/blog/${encodeURIComponent(post.slug)}`}>Read article <span aria-hidden="true"><ArrowGlyph /></span></a><PostStats post={post} /></div>
    </div>
  </article>;
}

function RecentWriting({ posts }) {
  if (!posts?.length) return null;
  return <section className="writing-section section-wrap" id="writing" aria-labelledby="writing-title"><div className="section-heading section-heading-centered"><div><p className="eyebrow">Writing</p><h2 id="writing-title">Ideas, notes, and useful details<span className="heading-period">.</span></h2></div><a className="text-link" href="/blog">All articles <span aria-hidden="true"><ArrowGlyph /></span></a></div><div className="post-grid">{posts.map((post) => <PostCard post={post} key={post.id} />)}</div></section>;
}

function ContactBlock({ content }) {
  const heading = content.homepage?.closingHeading || 'Tell me about the site you need.';
  return (
    <section className="contact-section" id="contact" aria-labelledby="contact-title">
      <div className="section-wrap contact-wrap">
        <div className="contact-top"><p className="eyebrow">Contact</p></div>
        <div className="contact-content">
          <div className="contact-form-area"><div className="contact-form-heading"><h2 id="contact-title">{heading}</h2><p>Tell me a little about what you’re planning. I’ll get back to you about a good next step.</p></div><BookingCallout /><InquiryForm services={content.services || []} /></div>
        </div>
      </div>
    </section>
  );
}

function Footer({ content }) {
  const email = content.profile?.email;
  const socials = content.profile?.socials || [];
  return <footer className="site-footer"><div className="section-wrap footer-inner"><div className="footer-main"><Brand name={content.profile?.brandName || 'codecSTUDIO'} footer /><p>Thoughtful design. Clear communication. Solid builds.</p></div><div className="footer-bottom"><span>© {new Date().getFullYear()} {content.profile?.brandName || 'codecSTUDIO'}</span></div><div className="footer-contact">{email && <a href={`mailto:${email}`}>{email}</a>}{socials.map((item) => <a href={item.url} key={`${item.label}-${item.url}`} target="_blank" rel="noreferrer">{item.label} <ArrowGlyph /></a>)}<BookingButton className="footer-booking">Book a call</BookingButton><a href="/privacy">Privacy</a>{content.features?.termsEnabled && <a href="/terms">Terms</a>}</div></div></footer>;
}

const INQUIRY_BUDGETS = ['Under $500', '$500 – $1,500', '$1,500 – $3,000', '$3,000 – $5,000', '$5,000 – $10,000', '$10,000+', 'Not sure yet'];
const CUSTOM_BUDGET = 'Custom amount';

function InquiryForm({ services }) {
  const [form, setForm] = useState({ name: '', email: '', projectType: '', budgetRange: '', timeline: '', message: '', website: '' });
  const [status, setStatus] = useState({ phase: 'idle', message: '' });
  const [errors, setErrors] = useState({ name: '', email: '', suggestion: '', message: '', budget: '' });
  const [customBudget, setCustomBudget] = useState('');
  const [budgetCurrency, setBudgetCurrency] = useState(() => defaultCurrency());
  const currencyList = useMemo(() => currencyOptions(), []);
  const customPreview = formatAmount(customBudget, budgetCurrency);
  const customInputRef = useRef<HTMLInputElement>(null);
  const { process, run } = useProcess();
  const isCustomBudget = form.budgetRange === CUSTOM_BUDGET;
  function chooseBudget(option) {
    setForm((current) => ({ ...current, budgetRange: current.budgetRange === option ? '' : option }));
    if (errors.budget) setErrors((current) => ({ ...current, budget: '' }));
    if (option === CUSTOM_BUDGET && form.budgetRange !== CUSTOM_BUDGET) window.setTimeout(() => customInputRef.current?.focus(), 40);
  }
  function update(event) {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
    if (errors[name]) setErrors((current) => ({ ...current, [name]: '', ...(name === 'email' ? { suggestion: '' } : {}) }));
  }
  async function submit(event) {
    event.preventDefault();
    if (process.open) return;
    const emailCheck = checkEmail(form.email);
    const messageLength = form.message.trim().length;
    const next = {
      name: checkName(form.name), email: emailCheck.error, suggestion: emailCheck.suggestion || '',
      message: !messageLength ? 'Tell me a little about your project.' : messageLength < 20 ? `Add a little more detail (${20 - messageLength} more character${20 - messageLength === 1 ? '' : 's'}).` : '',
      budget: isCustomBudget && !customPreview ? 'Enter your budget amount.' : '',
    };
    setErrors(next);
    if (next.name || next.email || next.message || next.budget) {
      const formElement = event.currentTarget as HTMLFormElement;
      formElement.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
      return;
    }
    setStatus({ phase: 'sending', message: '' });
    try {
      await run({ title: 'Sending your enquiry', steps: ['Checking your details', 'Sending your enquiry', 'Letting Emmanuel know'], successTitle: 'Enquiry sent', successMs: 900,
        task: () => apiRequest('/public/inquiries', { method: 'POST', body: { ...form, name: form.name.trim(), email: form.email.trim(), budgetRange: isCustomBudget ? `${customPreview} (${budgetCurrency}, custom)` : form.budgetRange } }) });
      setStatus({ phase: 'success', message: 'Thanks for getting in touch. Your enquiry has been received, and you’ll hear back soon.' });
      setForm({ name: '', email: '', projectType: '', budgetRange: '', timeline: '', message: '', website: '' });
      setCustomBudget('');
    } catch (error) { setStatus({ phase: 'error', message: error.message }); }
  }
  const fieldError = (key, id) => errors[key] ? <span className="field-error" id={id} role="alert">{key === 'email' && errors.suggestion ? <>Did you mean <button type="button" onClick={() => { setForm((current) => ({ ...current, email: errors.suggestion })); setErrors((current) => ({ ...current, email: '', suggestion: '' })); }}>{errors.suggestion}</button>?</> : errors[key]}</span> : null;
  return (
    <form className="inquiry-form" onSubmit={submit} noValidate>
      <ProcessOverlay process={process} tone={siteTone()} />
      <div className="form-row"><label className={errors.name ? 'has-field-error' : ''}><span className="field-label">Name <span className="required-mark" aria-hidden="true">*</span></span><input name="name" autoComplete="name" required minLength={2} maxLength={120} value={form.name} onChange={update} aria-invalid={Boolean(errors.name)} aria-describedby={errors.name ? 'inquiry-name-error' : undefined} />{fieldError('name', 'inquiry-name-error')}</label><label className={errors.email ? 'has-field-error' : ''}><span className="field-label">Email <span className="required-mark" aria-hidden="true">*</span></span><input name="email" type="email" autoComplete="email" required maxLength={254} value={form.email} onChange={update} aria-invalid={Boolean(errors.email)} aria-describedby={errors.email ? 'inquiry-email-error' : undefined} />{fieldError('email', 'inquiry-email-error')}</label></div>
      <div className="form-row"><label><span className="field-label">Project type <span className="field-optional">Optional</span></span><select name="projectType" value={form.projectType} onChange={update}><option value="">Choose a service</option>{services.map((service) => <option value={service.title} key={service.id}>{service.title}</option>)}<option value="Other">Something else</option></select></label><label><span className="field-label">Timeline <span className="field-optional">Optional</span></span><select name="timeline" value={form.timeline} onChange={update}><option value="">Choose a timeline</option><option>Flexible</option><option>Within 1 month</option><option>1–3 months</option><option>3+ months</option></select></label></div>
      <fieldset className="budget-field">
        <legend className="field-label">Budget <span className="field-optional">Optional · ranges in USD, or set your own in any currency</span></legend>
        <div className="budget-options" role="radiogroup" aria-label="Project budget">
          {[...INQUIRY_BUDGETS, CUSTOM_BUDGET].map((option) => <label key={option} className={`budget-option${form.budgetRange === option ? ' is-selected' : ''}${option === CUSTOM_BUDGET ? ' is-custom' : ''}`}>
            <input type="radio" name="budgetRange" value={option} checked={form.budgetRange === option} onChange={() => {}} onClick={() => chooseBudget(option)} />
            <span>{option === CUSTOM_BUDGET ? <><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4Z" /></svg>{option}</> : option}</span>
          </label>)}
        </div>
        {isCustomBudget && <div className={`budget-custom${errors.budget ? ' has-field-error' : ''}`}>
          <div className="budget-custom-row">
            <label className="budget-currency"><span className="sr-only">Currency</span>
              <select value={budgetCurrency} onChange={(event) => setBudgetCurrency(event.target.value)} aria-label="Currency">
                <optgroup label="Popular">{currencyList.popular.map((item) => <option key={item.code} value={item.code}>{item.label}</option>)}</optgroup>
                <optgroup label="All currencies">{currencyList.rest.map((item) => <option key={item.code} value={item.code}>{item.label}</option>)}</optgroup>
              </select>
            </label>
            <label className="budget-amount"><span className="sr-only">Budget amount</span>
              <span className="budget-amount-symbol" aria-hidden="true">{currencySymbol(budgetCurrency)}</span>
              <input style={{ paddingLeft: `calc(18px + ${Math.max(1, currencySymbol(budgetCurrency).length)}ch)` }} id="inquiry-custom-budget" ref={customInputRef} type="text" inputMode="decimal" autoComplete="off" maxLength={20} value={customBudget} onChange={(event) => { setCustomBudget(cleanAmount(event.target.value)); if (errors.budget) setErrors((current) => ({ ...current, budget: '' })); }} placeholder="0" aria-invalid={Boolean(errors.budget)} aria-describedby={errors.budget ? 'inquiry-budget-error' : 'inquiry-budget-help'} />
            </label>
          </div>
          {errors.budget ? <span className="field-error" id="inquiry-budget-error" role="alert">{errors.budget}</span> : <small className="budget-hint" id="inquiry-budget-help">{customPreview ? <>Your budget: <strong>{customPreview}</strong> ({budgetCurrency})</> : 'Pick your currency and enter the amount.'}</small>}
        </div>}
        {!isCustomBudget && <small className="budget-hint">A rough range is fine. It helps suggest the right approach; you’ll still get an exact quote.</small>}
      </fieldset>
      <label className={errors.message ? 'has-field-error' : ''}><span className="field-label">Tell me about your project <span className="required-mark" aria-hidden="true">*</span><span className={`field-counter${form.message.trim().length >= 20 ? ' is-ok' : ''}`} aria-hidden="true">{form.message.trim().length < 20 ? `${form.message.trim().length}/20 min` : `${form.message.length}/4000`}</span></span><textarea name="message" required minLength={20} maxLength={4000} rows={6} value={form.message} onChange={update} aria-invalid={Boolean(errors.message)} aria-describedby={errors.message ? 'inquiry-message-error' : undefined} />{fieldError('message', 'inquiry-message-error')}</label>
      <label className="honeypot" aria-hidden="true" tabIndex={-1}>Leave this field empty<input name="website" tabIndex={-1} autoComplete="off" value={form.website} onChange={update} /></label>
      <p className="form-privacy">Your details are used to respond to this enquiry. See the <a href="/privacy">privacy notice</a>.</p>
      <div className="form-submit"><SharedActionButton type="submit" disabled={status.phase === 'sending'} label={status.phase === 'sending' ? 'Sending…' : 'Send enquiry'} iconClassName="project-button-arrow-send" icon={<svg viewBox="0 0 24 24"><path d="M4 12h15m-6-6 6 6-6 6" /></svg>} />{status.message && <p className={`form-status ${status.phase}`} role="status">{status.message}</p>}</div>
    </form>
  );
}

function BookingRoute({ theme }) {
  useStaticPageMeta('/book');
  return <><BookingPage tone={theme === 'light' ? 'light' : 'dark'} /><PageSchema /></>;
}

function ContactPage({ content }) {
  useStaticPageMeta('/contact');
  const email = content.profile?.email;
  return <main id="main" className="contact-page-main">
    <header className="section-wrap contact-page-intro">
      <div className="contact-page-intro-copy"><p className="eyebrow">Get in touch</p><h1>Let’s talk about your <span>project.</span></h1><p>Tell me what you’re building and what you need it to do. A short note is enough to get started.</p></div>
      {email && <a className="contact-page-email" href={`mailto:${email}`}><span>Email me directly</span><strong>{email}</strong><span aria-hidden="true"><ArrowGlyph /></span></a>}
    </header>
    <ContactBlock content={content} />
  <PageSchema /></main>;
}

// The diagonal arrow used on links and buttons. Drawn as an icon (not typed as a character) because
// phones replace the arrow character with a colour emoji.
function ArrowGlyph({ down = false }: { down?: boolean }) {
  return <svg className="arrow-glyph" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d={down ? 'M7 7l10 10M17 8v9H8' : 'M7 17 17 7M8 7h9v9'} /></svg>;
}

const PROJECTS_PER_PAGE = 9;
const POSTS_PER_PAGE = 12;
const pageFromUrl = () => Math.max(1, Number.parseInt(new URLSearchParams(window.location.search).get('page') || '1', 10) || 1);

function pageNumbers(current, last) {
  if (last <= 7) return Array.from({ length: last }, (_, index) => index + 1);
  const pages = new Set([1, last, current - 1, current, current + 1].filter((page) => page >= 1 && page <= last));
  const sorted = [...pages].sort((a, b) => a - b);
  return sorted.flatMap((page, index) => (index && page - sorted[index - 1] > 1 ? ['gap-' + page, page] : [page]));
}

function ProjectsPagination({ page, pageCount, onChange, label = 'Projects pages' }) {
  if (pageCount <= 1) return null;
  return (
    <nav className="projects-pagination" aria-label={label}>
      <button type="button" className="pagination-step" onClick={() => onChange(page - 1)} disabled={page <= 1} aria-label="Previous page">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg><span>Previous</span>
      </button>
      <ol>
        {pageNumbers(page, pageCount).map((item) => typeof item === 'string'
          ? <li key={item} className="pagination-gap" aria-hidden="true">…</li>
          : <li key={item}><button type="button" className={item === page ? 'is-current' : ''} aria-current={item === page ? 'page' : undefined} aria-label={`Page ${item}`} onClick={() => onChange(item)}>{item}</button></li>)}
      </ol>
      <button type="button" className="pagination-step" onClick={() => onChange(page + 1)} disabled={page >= pageCount} aria-label="Next page">
        <span>Next</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg>
      </button>
    </nav>
  );
}

function ProjectsPage({ content }) {
  useStaticPageMeta('/projects');
  const projects = useMemo(() => newestProjectsFirst(content.projects || []), [content.projects]);
  const pageCount = Math.max(1, Math.ceil(projects.length / PROJECTS_PER_PAGE));
  const [page, setPage] = useState(pageFromUrl);
  const current = Math.min(page, pageCount);

  useEffect(() => {
    const onPop = () => setPage(pageFromUrl());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const goTo = (next) => {
    const target = Math.min(Math.max(1, next), pageCount);
    if (target === current) return;
    setPage(target);
    const url = new URL(window.location.href);
    if (target === 1) url.searchParams.delete('page'); else url.searchParams.set('page', String(target));
    window.history.pushState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
    document.getElementById('portfolio')?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  };

  const visible = projects.slice((current - 1) * PROJECTS_PER_PAGE, current * PROJECTS_PER_PAGE);
  return <main id="main" className="public-page projects-page"><h1 className="sr-only">{staticPageMeta('/projects', content)?.title || 'Projects'}</h1><ProjectsSection projects={visible} total={projects.length} all footer={<ProjectsPagination page={current} pageCount={pageCount} onChange={goTo} />} /><PageSchema /></main>;
}

function projectVideoEmbed(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password) return '';
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    let videoId = '';
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
      videoId = url.searchParams.get('v') || url.pathname.match(/^\/(?:embed|shorts)\/([\w-]{6,20})/)?.[1] || '';
    } else if (host === 'youtu.be') {
      videoId = url.pathname.slice(1).match(/^[\w-]{6,20}$/)?.[0] || '';
    }
    if (videoId) return `https://www.youtube-nocookie.com/embed/${videoId}`;
    if (host === 'vimeo.com' || host === 'player.vimeo.com') {
      const vimeoId = url.pathname.match(/(?:video\/)?(\d{6,12})/)?.[1];
      if (vimeoId) return `https://player.vimeo.com/video/${vimeoId}`;
    }
  } catch { /* Unsupported URLs are rendered as plain links. */ }
  return '';
}

function publishedBlockFrameStyle(style: any = {}) {
  const color = /^#[0-9a-f]{6}$/i.test(style.backgroundColor || '') ? style.backgroundColor : undefined;
  const px = (value, max) => Number.isInteger(Number(value)) && value !== '' ? `${Math.max(0, Math.min(max, Number(value)))}px` : undefined;
  return { backgroundColor: color, padding: px(style.padding, 100), marginTop: px(style.marginTop, 140), marginBottom: px(style.marginBottom, 140) };
}

function publishedBlockTextStyle(style: any = {}) {
  return {
    color: /^#[0-9a-f]{6}$/i.test(style.color || '') ? style.color : undefined,
    fontSize: Number.isInteger(Number(style.fontSize)) && style.fontSize !== '' ? `${Math.max(10, Math.min(72, Number(style.fontSize)))}px` : undefined,
    fontWeight: [400, 500, 600, 700].includes(Number(style.fontWeight)) ? Number(style.fontWeight) : undefined,
    fontStyle: ['normal', 'italic'].includes(style.fontStyle) ? style.fontStyle : undefined,
    textAlign: ['left', 'center', 'right'].includes(style.textAlign) ? style.textAlign : undefined,
  };
}

function publishedBlockButtonStyle(style: any = {}) {
  const padding = Number.isInteger(Number(style.padding)) && style.padding !== '' ? `${Math.max(0, Math.min(100, Number(style.padding)))}px` : undefined;
  return {
    ...publishedBlockTextStyle(style),
    backgroundColor: /^#[0-9a-f]{6}$/i.test(style.backgroundColor || '') ? style.backgroundColor : undefined,
    padding,
  };
}

function publishedBlockPanelStyle(style = {}, textStyle = publishedBlockTextStyle(style), frameStyle = publishedBlockFrameStyle(style)) {
  return { ...textStyle, backgroundColor: frameStyle.backgroundColor, padding: frameStyle.padding };
}

function ContentBlockList({ blocks = [], className = 'case-body case-block-content' }) {
  let sectionHeadingIndex = 0;
  return <div className={className}>{blocks.map((block, index) => {
    const key = block.id || `${block.type}-${index}`;
    const frameStyle = publishedBlockFrameStyle(block.style);
    const textStyle = publishedBlockTextStyle(block.style);
    const wrapperStyle = block.type === 'button'
      ? { marginTop: frameStyle.marginTop, marginBottom: frameStyle.marginBottom }
      : block.type === 'quote' || block.type === 'callout' ? { ...frameStyle, padding: undefined, backgroundColor: undefined } : frameStyle;
    let content = null;
    if (block.type === 'heading') {
      if (Number(block.level) === 3) content = <h3 style={textStyle}>{block.text}</h3>;
      else {
        sectionHeadingIndex += 1;
        const headingSlug = String(block.text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
        content = <h2 id={`article-section-${sectionHeadingIndex}-${headingSlug || 'section'}`} style={textStyle}>{block.text}</h2>;
      }
    }
    else if (block.type === 'text') content = <div className="case-block-paragraphs">{String(block.text || '').split(/\n\s*\n/).filter(Boolean).map((paragraph, paragraphIndex) => <p style={textStyle} key={`${key}-${paragraphIndex}`}><InlineRichText>{paragraph}</InlineRichText></p>)}</div>;
    else if (block.type === 'image') content = block.src ? <figure className="case-block-image"><img src={block.src} alt={block.alt || ''} loading="lazy" />{block.caption && <figcaption>{block.caption}</figcaption>}</figure> : null;
    else if (block.type === 'gallery') content = (block.images || []).length ? <div className="case-gallery">{block.images.map((src, imageIndex) => <img src={src} alt={`Project image ${imageIndex + 1}`} key={`${src}-${imageIndex}`} loading="lazy" />)}</div> : null;
    else if (block.type === 'quote') content = <blockquote className="case-block-quote" style={publishedBlockPanelStyle(block.style, textStyle, frameStyle)}><p style={textStyle}>{block.text}</p>{block.attribution && <cite>{block.attribution}</cite>}</blockquote>;
    if (block.type === 'list') {
      const List = block.ordered ? 'ol' : 'ul';
      content = <List className="case-block-list" style={textStyle}>{(block.items || []).map((item, itemIndex) => <li style={textStyle} key={`${key}-${itemIndex}`}>{item}</li>)}</List>;
    }
    else if (block.type === 'callout') content = <aside className="case-block-callout" style={publishedBlockPanelStyle(block.style, textStyle, frameStyle)}>{block.title && <h3 style={textStyle}>{block.title}</h3>}{block.text && <p style={textStyle}>{block.text}</p>}</aside>;
    else if (block.type === 'button') content = block.url ? <div className={`case-block-button-wrap is-${block.align || 'left'}`}><a className={`case-block-button is-${block.variant || 'primary'}`} style={publishedBlockButtonStyle(block.style)} href={block.url} target="_blank" rel="noreferrer"><span>{block.label || 'Learn more'}</span><b aria-hidden="true"><ArrowGlyph /></b></a></div> : null;
    else if (block.type === 'cta') content = <aside className="case-block-cta" style={publishedBlockPanelStyle(block.style, textStyle, frameStyle)}>{block.title && <h3 style={textStyle}>{block.title}</h3>}{block.text && <p style={textStyle}>{block.text}</p>}{block.url && <a className="case-block-button is-primary" href={block.url} target="_blank" rel="noreferrer"><span>{block.label || 'Learn more'}</span><b aria-hidden="true"><ArrowGlyph /></b></a>}</aside>;
    else if (block.type === 'divider') content = <hr className="case-block-divider" />;
    else if (block.type === 'spacer') content = <div className="case-block-spacer" style={{ height: `${Math.max(0, Math.min(360, Number(block.height) || 48))}px` }} aria-hidden="true" />;
    else if (block.type === 'video') {
      const embedUrl = projectVideoEmbed(block.url);
      if (embedUrl) content = <figure className="case-block-video"><div><iframe src={embedUrl} title={block.caption || 'Project video'} loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" /></div>{block.caption && <figcaption>{block.caption}</figcaption>}</figure>;
      else content = block.url ? <p className="case-block-video-link" style={textStyle}><a href={block.url} target="_blank" rel="noreferrer">{block.caption || 'Watch project video'} <ArrowGlyph /></a></p> : null;
    }
    return content ? <div className="case-content-block" style={wrapperStyle} key={key}>{content}</div> : null;
  })}</div>;
}

function ProjectContentBlocks({ blocks = [] }) {
  return <ContentBlockList blocks={blocks} />;
}

function ProjectDetailPage({ slug }) {
  const { data: project, state } = useLivePublicData(`/public/projects/${encodeURIComponent(slug)}`);
  usePageMeta(state === 'missing' ? 'Page not found' : project?.seoTitle || project?.title || 'Project', state === 'missing' ? 'This project is unavailable.' : plainSummary(project?.seoDescription || project?.summary), project?.canonicalUrl, project?.socialImage || project?.coverImage);
  const [viewer, setViewer] = useState(-1);
  // A wide "board" (several screens composed on a branded backdrop) leads the page when the project has one.
  const boardImage = project?.socialImage && project.socialImage !== project.coverImage ? project.socialImage : '';
  const heroImage = boardImage || project?.coverImage || '';
  const images = project ? [heroImage, ...(project.gallery || [])].filter(Boolean) : [];
  useEffect(() => {
    if (viewer < 0) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') setViewer(-1);
      if (event.key === 'ArrowRight') setViewer((index) => (index + 1) % images.length);
      if (event.key === 'ArrowLeft') setViewer((index) => (index - 1 + images.length) % images.length);
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = previousOverflow; };
  }, [viewer, images.length]);
  if (state === 'loading') return <main id="main" className="public-page section-wrap"><p className="loading-line">Loading project…</p></main>;
  if (state === 'missing') return <NotFound />;
  const host = (() => { try { return new URL(project.liveUrl).hostname.replace(/^www\./, ''); } catch { return ''; } })();
  const deliverables = String(project.deliverables || '').split(/;\s*|\n+/).map((item) => item.trim().replace(/\.$/, '')).filter(Boolean);
  const sections = [
    ['The brief', project.problem],
    ['Design approach', project.approach],
    ['How it was built', project.decisions],
  ].filter(([, text]) => text);
  const paragraphs = (text) => String(text).split(/\n{2,}/).map((part) => part.trim()).filter(Boolean);
  const galleryOffset = heroImage ? 1 : 0;
  const arrow = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17 17 7M8 7h9v9" /></svg>;
  return <main id="main" className="case-study cs-page section-wrap">
    <header className="cs-hero">
      <a className="back-link" href="/projects"><span aria-hidden="true">←</span> All projects</a>
      <div className="cs-hero-grid">
        <div className="cs-hero-copy">
          {project.projectType && <p className="cs-kicker">{project.projectType}</p>}
          <h1>{project.title}</h1>
          <p className="cs-summary">{project.summary}</p>
          <div className="cs-actions">
            {project.liveUrl && <a className="cs-btn cs-btn-primary" href={project.liveUrl} target="_blank" rel="noreferrer">Visit live site {arrow}</a>}
            <a className="cs-btn cs-btn-ghost" href="/contact">Start a similar project</a>
          </div>
        </div>
        <dl className="cs-facts">
          {project.clientLabel && <div><dt>Client</dt><dd>{project.clientLabel}</dd></div>}
          {project.projectType && <div><dt>Type</dt><dd>{project.projectType}</dd></div>}
          {project.services?.length > 0 && <div><dt>Services</dt><dd>{project.services.join(', ')}</dd></div>}
          {project.technologies?.length > 0 && <div><dt>Built with</dt><dd className="cs-chips">{project.technologies.map((item) => <span key={item}>{item}</span>)}</dd></div>}
        </dl>
      </div>
    </header>

    {heroImage && <button type="button" className={`cs-cover${boardImage ? ' is-board' : ''}`} onClick={() => setViewer(0)} aria-label="View the project screens larger">
      {!boardImage && <span className="cs-browser-bar" aria-hidden="true"><i /><i /><i /><span>{host || project.title}</span></span>}
      <img src={heroImage} alt={project.coverAlt || ''} />
      <span className="cs-zoom-hint" aria-hidden="true">Click to enlarge</span>
    </button>}

    {project.contentBlocks?.length ? <ProjectContentBlocks blocks={project.contentBlocks} /> : <div className="cs-body">
      {sections.map(([title, text], index) => <section className="cs-section" key={title}><span className="cs-num">{String(index + 1).padStart(2, '0')}</span><div><h2>{title}</h2>{paragraphs(text).map((part, partIndex) => <p key={partIndex}>{part}</p>)}</div></section>)}
      {deliverables.length > 0 && <section className="cs-section"><span className="cs-num">{String(sections.length + 1).padStart(2, '0')}</span><div><h2>Key features</h2><ul className="cs-checklist">{deliverables.map((item) => <li key={item}>{item}</li>)}</ul></div></section>}
      {project.outcome && <section className="cs-section cs-outcome"><span className="cs-num">✦</span><div><h2>Outcome</h2>{paragraphs(project.outcome).map((part, partIndex) => <p key={partIndex}>{part}</p>)}</div></section>}
    </div>}

    {project.gallery?.length > 0 && <section className="cs-gallery-wrap" aria-labelledby="cs-gallery-title">
      <div className="cs-gallery-head"><h2 id="cs-gallery-title">{boardImage ? 'Screen by screen' : 'More screens'}</h2><p>Click any screen to view it full size.</p></div>
      <div className="cs-gallery">{project.gallery.map((src, index) => <button type="button" className="cs-shot" key={src} onClick={() => setViewer(index + galleryOffset)} aria-label={`View screen ${index + 1} full size`}>
        <img src={src} alt={`${project.title} screen ${index + 1}`} loading="lazy" onLoad={(event) => { const image = event.currentTarget; image.parentElement?.classList.toggle('is-portrait', image.naturalHeight > image.naturalWidth); }} />
      </button>)}</div>
    </section>}

    <section className="cs-cta">
      <div><h2>Have a project like this in mind?</h2><p>Tell me about your business and goals, and I’ll suggest the right next step.</p></div>
      <div className="cs-actions">
        <a className="cs-btn cs-btn-primary" href="/contact">Let’s talk {arrow}</a>
        {project.liveUrl && <a className="cs-btn cs-btn-ghost" href={project.liveUrl} target="_blank" rel="noreferrer">Visit {host || 'live site'}</a>}
        {project.sourceUrl && <a className="cs-btn cs-btn-ghost" href={project.sourceUrl} target="_blank" rel="noreferrer">Source code</a>}
        {project.videoUrl && <a className="cs-btn cs-btn-ghost" href={project.videoUrl} target="_blank" rel="noreferrer">Watch video</a>}
      </div>
    </section>

    {viewer >= 0 && images[viewer] && <div className="cs-viewer" role="dialog" aria-modal="true" aria-label="Image viewer" onClick={() => setViewer(-1)}>
      <button type="button" className="cs-viewer-close" aria-label="Close image viewer" onClick={() => setViewer(-1)}>×</button>
      {images.length > 1 && <button type="button" className="cs-viewer-nav is-prev" aria-label="Previous image" onClick={(event) => { event.stopPropagation(); setViewer((viewer - 1 + images.length) % images.length); }}>‹</button>}
      <img src={images[viewer]} alt={viewer === 0 && project.coverImage ? project.coverAlt || '' : `${project.title} screen ${viewer}`} onClick={(event) => event.stopPropagation()} />
      {images.length > 1 && <button type="button" className="cs-viewer-nav is-next" aria-label="Next image" onClick={(event) => { event.stopPropagation(); setViewer((viewer + 1) % images.length); }}>›</button>}
      {images.length > 1 && <span className="cs-viewer-count">{viewer + 1} / {images.length}</span>}
    </div>}
    <PageSchema project={project} />
  </main>;
}

function BlogIndexPage() {
  const brand = useContext(BrandContext);
  const { data: loadedPosts, state } = useLivePublicData('/public/posts', 'error');
  const libraryRef = useRef<HTMLElement>(null);
  const posts = Array.isArray(loadedPosts) ? loadedPosts : [];
  const [activeCategory, setActiveCategory] = useState('All');
  const [search, setSearch] = useState('');
  const categories = useMemo(() => ['All', ...new Set<string>(posts.flatMap((post) => Array.isArray(post.categories) ? post.categories : []))], [posts]);
  const filteredPosts = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return posts.filter((post) => {
      const postCategories = Array.isArray(post.categories) ? post.categories : [];
      const matchesCategory = activeCategory === 'All' || postCategories.includes(activeCategory);
      const searchableText = [post.title, post.excerpt, ...postCategories, ...(post.tags || [])].filter(Boolean).join(' ').toLocaleLowerCase();
      return matchesCategory && (!query || searchableText.includes(query));
    });
  }, [posts, activeCategory, search]);
  const showFeatured = activeCategory === 'All' && !search.trim() && posts.length > 0;
  const visiblePosts = showFeatured ? filteredPosts.slice(1) : filteredPosts;
  // Twelve articles to a page, three to a row. The page number lives in the address (?page=2) so it can be shared.
  const pageCount = Math.max(1, Math.ceil(visiblePosts.length / POSTS_PER_PAGE));
  const [page, setPage] = useState(pageFromUrl);
  const current = Math.min(page, pageCount);
  const pagePosts = visiblePosts.slice((current - 1) * POSTS_PER_PAGE, current * POSTS_PER_PAGE);
  const writePage = (target: number, push = true) => {
    const url = new URL(window.location.href);
    if (target === 1) url.searchParams.delete('page'); else url.searchParams.set('page', String(target));
    const next = `${url.pathname}${url.search}${url.hash}`;
    if (next === `${window.location.pathname}${window.location.search}${window.location.hash}`) return;
    if (push) window.history.pushState(window.history.state, '', next); else window.history.replaceState(window.history.state, '', next);
  };
  const goToPage = (next: number) => {
    const target = Math.min(Math.max(1, next), pageCount);
    if (target === current) return;
    setPage(target); writePage(target);
    libraryRef.current?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  };
  // Changing the topic or the search starts again from the first page.
  const pickCategory = (category: string) => { setActiveCategory(category); setPage(1); writePage(1, false); };
  const typeSearch = (value: string) => { setSearch(value); setPage(1); writePage(1, false); };
  useEffect(() => {
    const onPop = () => setPage(pageFromUrl());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  useStaticPageMeta('/blog');
  return <main id="main" className="public-page writing-page blog-index-page">
    <header className="blog-journal-intro section-wrap">
      <div><p className="eyebrow">Read our blog</p><h1>Browse our <span>resources.</span></h1><p>Practical ideas on thoughtful design, dependable development, and building a stronger presence on the web.</p></div>
    </header>
    {state === 'loading' ? <div className="section-wrap"><p className="loading-line">Loading articles…</p></div> : state === 'error' ? <div className="section-wrap"><div className="blog-empty"><span className="empty-code-mark" aria-hidden="true">&lt;/&gt;</span><div><h2>Articles couldn’t load.</h2><p>Please try again in a moment.</p></div></div></div> : posts.length ? <>
      {showFeatured && <section className="section-wrap blog-featured-section" aria-labelledby="blog-featured-title">
        <a className={`blog-featured-card${posts[0].coverImage ? '' : ' is-placeholder'}`} href={`/blog/${encodeURIComponent(posts[0].slug)}`}>
          {posts[0].coverImage && <img src={posts[0].coverImage} alt={posts[0].coverAlt || ''} fetchPriority="high" />}
          {posts[0].coverImage && posts[0].coverLabel && <span className="cover-inscription is-large" aria-hidden="true">{posts[0].coverLabel}</span>}
          <div className="blog-featured-content"><span className="blog-featured-category">{posts[0].categories?.[0] || 'Field notes'}</span><h2 id="blog-featured-title">{posts[0].title}</h2><p>{posts[0].excerpt}</p><div className="blog-featured-byline"><span className="blog-author-mark">{(posts[0].author || brand.name).slice(0, 1).toUpperCase()}</span><span>{posts[0].author || brand.name}{posts[0].publishedAt && <> <i aria-hidden="true">·</i> {prettyDate(posts[0].publishedAt)}</>}</span><PostStats post={posts[0]} interactive={false} className="is-on-cover" /><b aria-hidden="true"><ArrowGlyph /></b></div></div>
        </a>
      </section>}
      <section className="section-wrap blog-library" aria-labelledby="blog-library-title" ref={libraryRef}>
        <div className="blog-library-heading"><div><p className="eyebrow">The journal</p><h2 id="blog-library-title">Browse all notes<span>.</span></h2></div><span className="blog-result-count">{filteredPosts.length} {filteredPosts.length === 1 ? 'article' : 'articles'}</span></div>
        <div className="blog-library-tools"><div className="blog-category-list" role="group" aria-label="Filter articles by category">{categories.map((category) => <button type="button" className={activeCategory === category ? 'is-active' : ''} aria-pressed={activeCategory === category} onClick={() => pickCategory(category)} key={category}>{category}</button>)}</div><label className="blog-search"><span className="sr-only">Search articles</span><input type="search" value={search} onChange={(event) => typeSearch(event.target.value)} placeholder="Search the journal" /><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4.2 4.2"/></svg></label></div>
        {visiblePosts.length ? <div className="journal-paged">
          <div className="journal-paged-grid" role="list" aria-label="Articles">
            {pagePosts.map((post) => <div className="journal-paged-item" role="listitem" key={post.id}><JournalPostCard post={post} /></div>)}
          </div>
          {pageCount > 1 && <p className="journal-paged-note" aria-live="polite">Page {current} of {pageCount}</p>}
          <ProjectsPagination page={current} pageCount={pageCount} onChange={goToPage} label="Blog pages" />
        </div> : showFeatured ? <p className="blog-featured-only">That’s the latest for now. New notes are on the way.</p> : <div className="blog-no-results"><span aria-hidden="true">/</span><h3>No matching articles</h3><p>Try another search or choose a different topic.</p><button type="button" onClick={() => { pickCategory('All'); setSearch(''); }}>Clear filters</button></div>}
      </section>
    </> : <div className="section-wrap"><div className="blog-empty"><span className="empty-code-mark" aria-hidden="true">&lt;/&gt;</span><div><p className="eyebrow">Writing</p><h2>No articles yet.</h2><p>There are no published articles to read yet.</p><a className="text-link" href="/contact">Contact me <span aria-hidden="true"><ArrowGlyph /></span></a></div></div></div>}
  <PageSchema /></main>;
}

function BlogArticlePage({ slug, recentPosts = [] }) {
  const { data: post, state } = useLivePublicData(`/public/posts/${encodeURIComponent(slug)}`);
  const brand = useContext(BrandContext);
  const [shareStatus, setShareStatus] = useState('');
  const { trackShare } = useArticleEngagement(state === 'ready' || post ? post : null);
  usePageMeta(state === 'missing' ? 'Page not found' : post?.seoTitle || post?.title || 'Article', state === 'missing' ? 'This article is unavailable.' : plainSummary(post?.seoDescription || post?.excerpt), post?.canonicalUrl, post?.socialImage || post?.coverImage, 'article');
  if (state === 'loading') return <main id="main" className="public-page section-wrap"><p className="loading-line">Loading article…</p></main>;
  if (state === 'missing') return <NotFound />;
  const readingMinutes = Math.max(1, Math.ceil((post.bodyMarkdown || '').trim().split(/\s+/).filter(Boolean).length / 220));
  const shareUrl = absoluteUrl(post.canonicalUrl || `${window.location.pathname}${window.location.search}`) || window.location.href;
  const encodedShareUrl = encodeURIComponent(shareUrl);
  const encodedShareTitle = encodeURIComponent(post.title);
  const encodedShareText = encodeURIComponent(`${post.title} ${shareUrl}`);
  function showShareStatus(message) {
    setShareStatus(message);
    window.setTimeout(() => setShareStatus(''), 2400);
  }
  async function copyArticleLink() {
    try {
      try {
        if (!navigator.clipboard?.writeText) throw new Error('Clipboard API unavailable');
        await navigator.clipboard.writeText(shareUrl);
      } catch {
        const field = document.createElement('textarea');
        field.value = shareUrl;
        field.setAttribute('readonly', '');
        field.style.position = 'fixed';
        field.style.opacity = '0';
        document.body.appendChild(field);
        field.select();
        let copied = false;
        try { copied = document.execCommand('copy'); }
        finally { field.remove(); }
        if (!copied) throw new Error('Clipboard copy failed');
      }
      showShareStatus('Link copied');
      trackShare('copy');
    } catch {
      showShareStatus('Could not copy the link');
    }
  }
  async function shareArticle() {
    if (typeof navigator.share !== 'function') {
      await copyArticleLink();
      return;
    }
    try {
      await navigator.share({ title: post.title, text: post.excerpt, url: shareUrl });
      showShareStatus('Shared');
      trackShare('native');
    } catch (error) {
      if (error?.name !== 'AbortError') showShareStatus('Sharing unavailable');
    }
  }
  const relatedPosts = recentPosts.filter((item) => item.id !== post.id).slice(0, 3);
  const articleSections = (post.bodyMarkdown || '').split(/\r?\n/).filter((line) => /^##\s+/.test(line)).map((line, index) => {
    const title = line.replace(/^##\s+/, '').trim();
    const slug = title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    return { id: `article-section-${index + 1}-${slug || 'section'}`, title };
  });
  let articleHeadingIndex = 0;
  const articleHtml = (post.bodyHtml || '').replace(/<h2(?:\s[^>]*)?>([\s\S]*?)<\/h2>/gi, (heading, contents) => {
    const section = articleSections[articleHeadingIndex++];
    return section ? `<h2 id="${section.id}">${contents}</h2>` : heading;
  });
  return <main id="main" className="article-page section-wrap">
    <a className="article-back-link" href="/blog"><span aria-hidden="true">←</span> Back to journal</a>
    <header className="article-header"><p className="eyebrow">{post.categories?.join(' · ') || 'FIELD NOTES'}</p><h1>{post.title}</h1><p className="article-excerpt">{post.excerpt}</p><div className="article-byline"><span className="article-author-mark">{(post.author || brand.name || 'C').slice(0, 1).toUpperCase()}</span><span className="article-author-detail"><strong>{post.author || brand.name}</strong><small>{post.publishedAt && <><time dateTime={post.publishedAt}>{prettyDate(post.publishedAt)}</time><i aria-hidden="true">·</i></>}{readingMinutes} min read</small></span><PostStats post={post} interactive={false} className="is-header" /></div></header>
    {post.coverImage && <figure className="article-cover-wrap"><img className="article-cover" src={post.coverImage} alt={post.coverAlt || ''} /> </figure>}
    {(post.contentBlocks?.length || post.bodyHtml) && <section className="article-reading-layout" aria-label="Article content">
      <aside className="article-outline">
        <div className="article-outline-heading"><p>In this article</p><span>{String(articleSections.length).padStart(2, '0')} sections</span></div>
        {articleSections.length > 0 ? <nav aria-label="Article sections">{articleSections.map((section, index) => <a href={`#${section.id}`} key={section.id}><span>{String(index + 1).padStart(2, '0')}</span><strong>{section.title}</strong><i aria-hidden="true"><ArrowGlyph down /></i></a>)}</nav> : <p className="article-outline-empty">A short read from the codecSTUDIO journal.</p>}
        <div className="article-outline-footer"><span>Reading time</span><strong>{readingMinutes} min</strong></div>
        <div className="article-like"><LikeButton post={post} variant="large" /></div>
        <div className="article-share"><p>Share this article</p><div className="article-share-actions">
          <button type="button" onClick={shareArticle} aria-label="Share article" title="Share article"><ArticleShareIcon kind="share" /></button>
          <a href={`https://www.linkedin.com/sharing/share-offsite/?url=${encodedShareUrl}`} target="_blank" rel="noopener noreferrer" onClick={() => trackShare('linkedin')} aria-label="Share on LinkedIn" title="Share on LinkedIn"><ArticleShareIcon kind="linkedin" /></a>
          <a href={`https://www.facebook.com/sharer/sharer.php?u=${encodedShareUrl}`} target="_blank" rel="noopener noreferrer" onClick={() => trackShare('facebook')} aria-label="Share on Facebook" title="Share on Facebook"><ArticleShareIcon kind="facebook" /></a>
          <a href={`https://twitter.com/intent/tweet?url=${encodedShareUrl}&text=${encodedShareTitle}`} target="_blank" rel="noopener noreferrer" onClick={() => trackShare('x')} aria-label="Share on X" title="Share on X"><ArticleShareIcon kind="x" /></a>
          <a href={`https://wa.me/?text=${encodedShareText}`} target="_blank" rel="noopener noreferrer" onClick={() => trackShare('whatsapp')} aria-label="Share on WhatsApp" title="Share on WhatsApp"><ArticleShareIcon kind="whatsapp" /></a>
          <a href={`mailto:?subject=${encodedShareTitle}&body=${encodedShareText}`} onClick={() => trackShare('email')} aria-label="Share by email" title="Share by email"><ArticleShareIcon kind="email" /></a>
          <button type="button" onClick={copyArticleLink} aria-label="Copy article link" title="Copy article link"><ArticleShareIcon kind="copy" /></button>
        </div>{shareStatus && <span className="article-share-status" role="status" aria-live="polite">{shareStatus}</span>}</div>
      </aside>
      {post.contentBlocks?.length ? <ContentBlockList blocks={post.contentBlocks} className="article-body article-block-content" /> : <article className="article-body" dangerouslySetInnerHTML={{ __html: articleHtml }} />}
    </section>}
    <section className="article-engage" aria-label="Was this useful?"><div><strong>Found this useful?</strong><span>A like tells me what to write more of.</span></div><LikeButton post={post} variant="large" /><PostStats post={post} interactive={false} /></section>
    <ArticleComments slug={slug} />
    {post.tags?.length > 0 && <div className="article-tags"><span>Filed under</span>{post.tags.map((tag) => <span className="article-tag" key={tag}>{tag}</span>)}</div>}
    {relatedPosts.length > 0 && <aside className="related-articles"><div className="related-articles-heading"><p className="eyebrow">Keep reading</p><h2>More notes<span>.</span></h2></div>{relatedPosts.map((item) => <a href={`/blog/${encodeURIComponent(item.slug)}`} key={item.id}><span>{item.categories?.[0] || 'FIELD NOTES'}</span><strong>{item.title}</strong><i aria-hidden="true"><ArrowGlyph /></i></a>)}</aside>}
    <PageSchema post={post} />
  </main>;
}

function AboutPage({ content }) {
  useStaticPageMeta('/about');
  const profile = content.profile || {};
  return <main id="main" className="public-page"><h1 className="sr-only">{staticPageMeta('/about', content)?.title || 'About'}</h1><AboutSection content={content} compact /><PageSchema /><div className="about-details section-wrap">{profile.role && <div><span>FOCUS</span><p>{profile.role}</p></div>}{profile.location && <div><span>LOCATION</span><p>{profile.location}</p></div>}{profile.resumeUrl && <div><span>RÉSUMÉ</span><p><a href={profile.resumeUrl} target="_blank" rel="noreferrer">View résumé <ArrowGlyph /></a></p></div>}{profile.email && <div><span>CONTACT</span><p><a href={`mailto:${profile.email}`}>{profile.email} <ArrowGlyph /></a></p></div>}</div><ServicesSection services={content.services} compact /></main>;
}

function PrivacyPage() {
  const { data: notice, state } = useLivePublicData('/public/privacy');
  usePageMeta(notice?.title || 'Privacy notice', 'How this site collects, uses and stores the details you send through project enquiries and the site assistant.');
  const body = notice?.body || (state === 'loading' ? 'Loading…' : 'Privacy details are not currently available.');
  return <main id="main" className="public-page section-wrap policy-page"><p className="eyebrow">SITE INFORMATION</p><h1>{notice?.title || 'Privacy notice'}</h1>{body.split(/\n\n+/).map((paragraph, index) => <p key={index}>{paragraph}</p>)}</main>;
}

function TermsPage() {
  const { data: terms, state } = useLivePublicData('/public/terms');
  usePageMeta(state === 'missing' ? 'Page not found' : terms?.title || 'Terms', 'Terms for codecSTUDIO.');
  if (state === 'missing') return <NotFound />;
  return <main id="main" className="public-page section-wrap policy-page"><p className="eyebrow">SITE INFORMATION</p><h1>{terms?.title || 'Loading…'}</h1>{terms?.body?.split(/\n\n+/).map((paragraph, index) => <p key={index}>{paragraph}</p>)}</main>;
}

function NotFound() {
  usePageMeta('Page not found', 'This page is unavailable.', '', '', 'website', true);
  return <main id="main" className="public-page section-wrap not-found"><p className="eyebrow">404 / PAGE NOT FOUND</p><h1>This page<br />isn’t here<span>.</span></h1><SharedActionButton href="/" label="Return home" icon={<svg viewBox="0 0 24 24"><path d="m3 10 9-7 9 7v10H3V10Z" /><path d="M9 20v-6h6v6" /></svg>} /></main>;
}

function ChatGlyph({ close = false }) {
  return close
    ? <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 7 10 10M17 7 7 17" /></svg>
    : <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H7l-3 2v-9.5a7.5 7.5 0 0 1 7.5-7.5h1A7.5 7.5 0 0 1 20 11.5Z" /><path d="M8.5 10.5h7m-7 3h5" /></svg>;
}

type ChatMessage = { role: 'visitor' | 'assistant' | 'system'; text: string; sender?: 'bot' | 'operator' | 'system'; sequence?: number; streaming?: boolean; suggestions?: string[]; link?: string; linkLabel?: string };
type ChatConversation = { id: string; title: string; createdAt: number; updatedAt: number; endedAt?: number; mode?: 'bot' | 'waiting' | 'human'; messages: ChatMessage[] };
type ChatContact = { name: string; email: string };
const chatHistoryKey = 'codecstudio-chat-history-v1';
const chatContactKey = 'codecstudio-chat-contact-v1';
const chatTokensKey = 'codecstudio-chat-session-tokens-v1';

function loadChatTokens(): Record<string, string> {
  try {
    const saved = JSON.parse(window.localStorage.getItem(chatTokensKey) || window.sessionStorage.getItem(chatTokensKey) || '{}');
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return {};
    const valid = Object.fromEntries(Object.entries(saved).filter(([id, token]) => /^[0-9a-f-]{36}$/i.test(id) && typeof token === 'string' && token.length >= 40)) as Record<string, string>;
    if (Object.keys(valid).length) window.localStorage.setItem(chatTokensKey, JSON.stringify(valid));
    return valid;
  } catch { return {}; }
}

function loadChatContact(): ChatContact | null {
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(chatContactKey) || 'null');
    if (typeof saved?.name === 'string' && typeof saved?.email === 'string' && saved.name.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(saved.email)) {
      return { name: saved.name.trim().slice(0, 120), email: saved.email.trim().slice(0, 254) };
    }
  } catch { /* Start with the contact form when session storage is unavailable. */ }
  return null;
}

// Splits a reply into small pieces and gives each one a pause, so it appears at the
// pace of someone typing: a word or two at a time, with a breath after commas, a
// longer one after sentences and new lines, and slight randomness throughout.
function paceChatReply(reply: string): { chunk: string; delay: number }[] {
  const words = reply.match(/\S+\s*/g) || [reply];
  const steps: { chunk: string; delay: number }[] = [];
  for (let index = 0; index < words.length; index += 1) {
    let chunk = words[index];
    // Short words sometimes arrive together with the next one, as they do when typed quickly.
    if (chunk.trim().length <= 3 && !/[.!?…,;:\n]/.test(chunk) && index + 1 < words.length && Math.random() < 0.55) { index += 1; chunk += words[index]; }
    const letters = chunk.trim().length;
    let delay = 46 + Math.min(letters, 14) * 5 + Math.random() * 42;
    if (/\n\s*$/.test(chunk)) delay += 300 + Math.random() * 180;
    else if (/[.!?…]["')\]]*\s*$/.test(chunk)) delay += 250 + Math.random() * 170;
    else if (/[,;:]\s*$/.test(chunk)) delay += 95 + Math.random() * 70;
    steps.push({ chunk, delay });
  }
  // Long answers speed up a little so nobody waits more than about ten seconds.
  const total = steps.reduce((sum, step) => sum + step.delay, 0);
  const scale = total > 10000 ? Math.max(0.4, 10000 / total) : 1;
  return scale === 1 ? steps : steps.map((step) => ({ ...step, delay: step.delay * scale }));
}

// How long the typing dots show before a reply starts: longer for longer answers.
function chatThinkTime(answer: string): number {
  return 850 + Math.min(1500, answer.length * 3.2) + Math.random() * 450;
}

function loadChatHistory(): ChatConversation[] {
  try {
    const saved = JSON.parse(window.localStorage.getItem(chatHistoryKey) || '[]');
    if (!Array.isArray(saved)) return [];
    return saved.filter((item) => typeof item?.id === 'string' && Array.isArray(item.messages)).slice(-20).map((item) => ({
      id: item.id,
      title: String(item.title || 'Conversation').slice(0, 80),
      createdAt: Number(item.createdAt) || Date.now(),
      updatedAt: Number(item.updatedAt) || Date.now(),
      ...(item.endedAt ? { endedAt: Number(item.endedAt) } : {}),
      ...(['bot', 'waiting', 'human'].includes(item.mode) ? { mode: item.mode } : {}),
      messages: item.messages.filter((message) => ['visitor', 'assistant', 'system'].includes(message?.role) && typeof message.text === 'string').slice(-120).map((message) => ({
        role: message.role,
        text: message.text,
        ...(typeof message.sender === 'string' ? { sender: message.sender } : {}),
        ...(Number.isInteger(message.sequence) ? { sequence: message.sequence } : {}),
        ...(typeof message.link === 'string' ? { link: message.link } : {}),
        ...(typeof message.linkLabel === 'string' ? { linkLabel: message.linkLabel } : {}),
        ...(Array.isArray(message.suggestions) ? { suggestions: message.suggestions.filter((item) => typeof item === 'string').slice(0, 3) } : {}),
      })),
    }));
  } catch { return []; }
}

function mapServerChatMessage(message): ChatMessage {
  const role = message.sender === 'visitor' ? 'visitor' : message.sender === 'system' ? 'system' : 'assistant';
  return {
    role,
    text: String(message.text || ''),
    sender: message.sender,
    sequence: Number(message.sequence) || 0,
    ...(message.link ? { link: message.link } : {}),
    ...(message.linkLabel ? { linkLabel: message.linkLabel } : {}),
    ...(Array.isArray(message.suggestions) && message.suggestions.length ? { suggestions: message.suggestions.filter((item) => typeof item === 'string').slice(0, 3) } : {}),
  };
}

function ChatWidget({ content }) {
  const { process: chatProcess, run: runChatProcess } = useProcess();
  const [contactErrors, setContactErrors] = useState({ name: '', email: '', suggestion: '' });
  const enabled = content.chatbot?.enabled;
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<'home' | 'messages' | 'help' | 'contact'>('home');
  const [question, setQuestion] = useState('');
  const [contact, setContact] = useState<ChatContact | null>(loadChatContact);
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [pendingQuestion, setPendingQuestion] = useState('');
  const [pendingHumanRequest, setPendingHumanRequest] = useState(false);
  const [conversations, setConversations] = useState<ChatConversation[]>(loadChatHistory);
  const [chatTokens, setChatTokens] = useState<Record<string, string>>(loadChatTokens);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [ending, setEnding] = useState(false);
  const [historyDeleteTarget, setHistoryDeleteTarget] = useState<string | 'all' | null>(null);
  const [historyDeleting, setHistoryDeleting] = useState(false);
  const [historyDeleteError, setHistoryDeleteError] = useState('');
  const [helpSearch, setHelpSearch] = useState('');
  const [expandedHelp, setExpandedHelp] = useState('');
  const logRef = useRef(null);
  const inputRef = useRef(null);
  const launcherRef = useRef(null);
  const endButtonRef = useRef(null);
  const cancelEndRef = useRef(null);
  const cancelHistoryDeleteRef = useRef(null);
  const endTimerRef = useRef<number | null>(null);
  const historyTimerRef = useRef<number | null>(null);
  const requestInFlightRef = useRef(false);
  const requestControllerRef = useRef<AbortController | null>(null);
  const responseGenerationRef = useRef(0);
  const chatSequenceRef = useRef<Record<string, number>>({});
  const contactRef = useRef<ChatContact | null>(contact);
  const selectedConversation = conversations.find((item) => item.id === selectedId) || null;
  const messages = selectedConversation?.messages || [];
  const quickQuestions = content.chatbot?.faqs || [];
  const filteredHelp = quickQuestions.filter((faq) => `${faq.question} ${faq.answer}`.toLowerCase().includes(helpSearch.trim().toLowerCase()));
  useEffect(() => { if (open && view === 'messages' && selectedConversation && !selectedConversation.endedAt) inputRef.current?.focus(); }, [open, view, selectedId]);
  useEffect(() => { if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight; }, [messages, busy, view]);

  // Phones: size the chat to the visible area so the keyboard never pushes it off screen,
  // and stop the page behind from scrolling while the chat is open.
  useEffect(() => {
    if (!open) return undefined;
    const root = document.documentElement;
    const small = window.matchMedia('(max-width: 640px)');
    const viewport = window.visualViewport;
    let frame = 0;
    const update = () => {
      frame = 0;
      if (!small.matches) { root.classList.remove('chat-sheet-open'); return; }
      root.classList.add('chat-sheet-open');
      root.style.setProperty('--chat-vh', `${Math.round(viewport ? viewport.height : window.innerHeight)}px`);
      root.style.setProperty('--chat-vt', `${Math.round(viewport ? viewport.offsetTop : 0)}px`);
      // The on-screen keyboard shrinks the visual viewport; give the conversation the room.
      root.classList.toggle('chat-keyboard-open', Boolean(viewport && viewport.height < window.innerHeight - 120));
      if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
    };
    const schedule = () => { if (!frame) frame = window.requestAnimationFrame(update); };
    update();
    viewport?.addEventListener('resize', schedule);
    viewport?.addEventListener('scroll', schedule);
    window.addEventListener('resize', schedule);
    small.addEventListener?.('change', schedule);
    return () => {
      viewport?.removeEventListener('resize', schedule);
      viewport?.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      small.removeEventListener?.('change', schedule);
      if (frame) window.cancelAnimationFrame(frame);
      root.classList.remove('chat-sheet-open', 'chat-keyboard-open');
      root.style.removeProperty('--chat-vh');
      root.style.removeProperty('--chat-vt');
    };
  }, [open]);
  useEffect(() => { if (confirmEnd) cancelEndRef.current?.focus(); }, [confirmEnd]);
  useEffect(() => { if (historyDeleteTarget) cancelHistoryDeleteRef.current?.focus(); }, [historyDeleteTarget]);
  useEffect(() => () => {
    if (endTimerRef.current !== null) window.clearTimeout(endTimerRef.current);
    if (historyTimerRef.current !== null) window.clearTimeout(historyTimerRef.current);
    requestControllerRef.current?.abort();
  }, []);
  useEffect(() => {
    try {
      const saved = conversations.map((item) => ({ ...item, messages: item.messages.filter((message) => !message.streaming) }));
      window.localStorage.setItem(chatHistoryKey, JSON.stringify(saved));
    } catch { /* Chat remains available when browser storage is unavailable. */ }
  }, [conversations]);
  useEffect(() => {
    try { window.localStorage.setItem(chatTokensKey, JSON.stringify(chatTokens)); }
    catch { /* The current page can still use the in-memory session token. */ }
  }, [chatTokens]);
  useEffect(() => {
    const id = selectedId;
    const token = id ? chatTokens[id] : '';
    if (!open || view !== 'messages' || !id || !token) return undefined;
    let active = true;
    let inFlight = false;
    let initialized = false;
    const refresh = async () => {
      if (!active || inFlight || requestInFlightRef.current) return;
      inFlight = true;
      try {
        const after = initialized ? chatSequenceRef.current[id] || 0 : 0;
        const result = await apiRequest(`/public/chat/sessions/${encodeURIComponent(id)}/messages?afterSequence=${after}`, {
          headers: { Authorization: `Bearer ${token}` }, cache: 'no-store',
        });
        if (!active) return;
        const received = (result.messages || []).map(mapServerChatMessage);
        if (!initialized) {
          setConversations((current) => current.map((item) => item.id === id
          ? { ...item, title: item.title === 'New conversation' ? result.title || item.title : item.title, mode: result.mode || item.mode, messages: received, updatedAt: Date.now(), ...(result.status === 'resolved' ? { endedAt: item.endedAt || Date.now() } : { endedAt: undefined }) }
            : item));
          initialized = true;
        } else if (received.length) {
          setConversations((current) => current.map((item) => {
            if (item.id !== id) return item;
            const known = new Set(item.messages.map((message) => message.sequence).filter((sequence) => Number.isInteger(sequence)));
            const added = received.filter((message) => !known.has(message.sequence));
            return { ...item, mode: result.mode || item.mode, messages: [...item.messages, ...added], ...(added.length ? { updatedAt: Date.now() } : {}), ...(result.status === 'resolved' ? { endedAt: item.endedAt || Date.now() } : { endedAt: undefined }) };
          }));
        }
        chatSequenceRef.current[id] = Number(result.lastSequence) || after;
        setConversations((current) => current.map((item) => item.id === id ? { ...item, mode: result.mode || item.mode, ...(result.status === 'resolved' ? { endedAt: item.endedAt || Date.now() } : { endedAt: undefined }) } : item));
      } catch {
        // Keep the local transcript visible while the network reconnects.
      } finally { inFlight = false; }
    };
    void refresh();
    const interval = window.setInterval(() => { void refresh(); }, 2200);
    return () => { active = false; window.clearInterval(interval); };
  }, [open, view, selectedId, chatTokens]);
  useEffect(() => {
    if (!open) return undefined;
    function close(event) {
      if (event.key === 'Escape' && confirmEnd) {
        if (!ending) { setConfirmEnd(false); endButtonRef.current?.focus(); }
      } else if (event.key === 'Escape' && historyDeleteTarget) {
        if (!historyDeleting) { setHistoryDeleteTarget(null); cancelHistoryDeleteRef.current?.focus(); }
      } else if (event.key === 'Tab' && confirmEnd) {
        const buttons = [...document.querySelectorAll<HTMLButtonElement>('.chat-confirm-actions button:not(:disabled)')];
        if (buttons.length < 2) return;
        if (event.shiftKey && document.activeElement === buttons[0]) { event.preventDefault(); buttons[buttons.length - 1].focus(); }
        else if (!event.shiftKey && document.activeElement === buttons[buttons.length - 1]) { event.preventDefault(); buttons[0].focus(); }
      } else if (event.key === 'Tab' && historyDeleteTarget) {
        const buttons = [...document.querySelectorAll<HTMLButtonElement>('.chat-history-confirm-actions button:not(:disabled)')];
        if (buttons.length < 2) return;
        if (event.shiftKey && document.activeElement === buttons[0]) { event.preventDefault(); buttons[buttons.length - 1].focus(); }
        else if (!event.shiftKey && document.activeElement === buttons[buttons.length - 1]) { event.preventDefault(); buttons[0].focus(); }
      } else if (event.key === 'Escape') {
        setOpen(false);
        launcherRef.current?.focus();
      }
    }
    document.addEventListener('keydown', close);
    return () => document.removeEventListener('keydown', close);
  }, [open, confirmEnd, ending, historyDeleteTarget, historyDeleting]);
  if (!enabled) return null;

  function startConversation() {
    if (!contactRef.current) {
      setView('contact');
      return;
    }
    const id = window.crypto.randomUUID();
    const now = Date.now();
    setConversations((current) => [...current, { id, title: 'New conversation', createdAt: now, updatedAt: now, messages: [] }].slice(-20));
    setSelectedId(id);
    chatSequenceRef.current[id] = 0;
    setQuestion('');
    setView('messages');
  }

  async function submitChatContact(event) {
    event.preventDefault();
    if (chatProcess.open) return;
    const nextContact = { name: contactName.trim().replace(/\s+/g, ' '), email: contactEmail.trim().toLowerCase() };
    const nameError = checkName(nextContact.name);
    const emailCheck = checkEmail(nextContact.email);
    setContactErrors({ name: nameError, email: emailCheck.error, suggestion: emailCheck.suggestion || '' });
    if (nameError || emailCheck.error) {
      (event.currentTarget as HTMLFormElement).classList.remove('shake'); void (event.currentTarget as HTMLFormElement).offsetWidth; (event.currentTarget as HTMLFormElement).classList.add('shake');
      return;
    }
    const firstName = nextContact.name.split(' ')[0];
    try {
      await runChatProcess({
        title: 'Starting your chat', steps: ['Checking your details', 'Securing your conversation', 'Connecting you to the assistant'],
        successTitle: `You’re all set, ${firstName}!`, stepMs: 480, successMs: 700, task: async () => true,
      });
    } catch { return; }
    contactRef.current = nextContact;
    setContact(nextContact);
    try { window.sessionStorage.setItem(chatContactKey, JSON.stringify(nextContact)); } catch { /* Keep contact in memory for this page session. */ }
    const queuedQuestion = pendingQuestion;
    const queuedHumanRequest = pendingHumanRequest;
    setPendingQuestion('');
    setPendingHumanRequest(false);
    if (queuedQuestion) {
      void send(queuedQuestion, nextContact, queuedHumanRequest);
      return;
    }
    startConversation();
  }

  async function endConversation() {
    if (!selectedConversation || selectedConversation.endedAt || endTimerRef.current !== null) return;
    const id = selectedConversation.id;
    setEnding(true);
    if (requestInFlightRef.current) {
      responseGenerationRef.current += 1;
      requestControllerRef.current?.abort();
      requestControllerRef.current = null;
      requestInFlightRef.current = false;
      setBusy(false);
      setConversations((current) => current.map((item) => item.id === id ? { ...item, messages: item.messages.filter((message) => !message.streaming) } : item));
    }
    const token = chatTokens[id];
    if (token) {
      try {
        await apiRequest(`/public/chat/sessions/${encodeURIComponent(id)}/end`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
      } catch (error) {
        setEnding(false);
        setConversations((current) => current.map((item) => item.id === id ? { ...item, messages: [...item.messages, { role: 'system', text: error.message || 'The conversation could not be ended. Please try again.' }] } : item));
        return;
      }
    }
    endTimerRef.current = window.setTimeout(() => {
      setConversations((current) => current.map((item) => item.id === id ? { ...item, endedAt: Date.now(), updatedAt: Date.now() } : item));
      setSelectedId(null);
      setQuestion('');
      setConfirmEnd(false);
      setEnding(false);
      endTimerRef.current = null;
    }, 1100);
  }

  async function confirmDeleteHistory() {
    if (!historyDeleteTarget || historyDeleting) return;
    const target = historyDeleteTarget;
    setHistoryDeleting(true);
    setHistoryDeleteError('');
    const targetIds = target === 'all' ? [...new Set([...conversations.map((item) => item.id), ...Object.keys(chatTokens)])] : [target];
    try {
      await Promise.all(targetIds.map(async (id) => {
        const token = chatTokens[id];
        if (token) await apiRequest(`/public/chat/sessions/${encodeURIComponent(id)}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
      }));
    } catch (error) {
      setHistoryDeleting(false);
      setHistoryDeleteError(error.message || 'Some conversations could not be deleted. Please try again.');
      return;
    }
    const delay = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 280;
    historyTimerRef.current = window.setTimeout(() => {
      setConversations((current) => target === 'all' ? [] : current.filter((item) => item.id !== target));
      setChatTokens((current) => {
        const next = { ...current };
        targetIds.forEach((id) => { delete next[id]; delete chatSequenceRef.current[id]; });
        return next;
      });
      if (target === 'all' || selectedId === target) {
        setSelectedId(null);
        setView('messages');
      }
      setHistoryDeleteTarget(null);
      setHistoryDeleting(false);
      historyTimerRef.current = null;
      document.querySelector<HTMLButtonElement>('.chat-history-start')?.focus();
    }, delay);
  }

  async function send(text = question, suppliedContact = contactRef.current, requestHuman = false) {
    const value = text.trim();
    if (!value || requestInFlightRef.current) return;
    const selectedToken = selectedConversation ? chatTokens[selectedConversation.id] : '';
    const canContinueSelected = selectedConversation && !selectedConversation.endedAt
      && (Boolean(selectedToken) || (!selectedConversation.messages.length && Boolean(suppliedContact)));
    if (!suppliedContact && !canContinueSelected) {
      setPendingQuestion(value);
      if (requestHuman) setPendingHumanRequest(true);
      setContactName('');
      setContactEmail('');
      setView('contact');
      return;
    }
    const id = canContinueSelected ? selectedConversation.id : window.crypto.randomUUID();
    const now = Date.now();
    const visitor: ChatMessage = { role: 'visitor', text: value };
    const recentContext = (canContinueSelected ? selectedConversation?.messages || [] : []).filter((message) => !message.streaming && message.role !== 'system').slice(-8).map((message) => ({ role: message.role, text: message.text }));
    const responseGeneration = ++responseGenerationRef.current;
    const controller = new AbortController();
    requestControllerRef.current = controller;
    setView('messages');
    setSelectedId(id);
    requestInFlightRef.current = true;
    setQuestion('');
    setConversations((current) => {
      if (!current.some((item) => item.id === id)) return [...current, { id, title: value.slice(0, 60), createdAt: now, updatedAt: now, messages: [visitor] }].slice(-20);
      return current.map((item) => item.id === id ? { ...item, title: item.messages.length ? item.title : value.slice(0, 60), updatedAt: now, messages: [...item.messages, visitor] } : item);
    });
    setBusy(true);
    try {
      const requestStarted = window.performance.now();
      const response = await apiRequest('/public/chat', {
        method: 'POST',
        body: {
          message: value, contact: suppliedContact, history: recentContext, conversationId: id,
          ...(selectedToken && canContinueSelected ? { conversationToken: selectedToken } : {}),
          ...(requestHuman ? { requestHuman: true } : {}),
        },
        ...(selectedToken && canContinueSelected ? { headers: { Authorization: `Bearer ${selectedToken}` } } : {}),
        signal: controller.signal,
      });
      if (responseGeneration !== responseGenerationRef.current) return;
      if (response.conversationToken) setChatTokens((current) => ({ ...current, [id]: response.conversationToken }));
      if (response.mode) setConversations((current) => current.map((item) => item.id === id ? { ...item, mode: response.mode } : item));
      chatSequenceRef.current[id] = Number(response.lastSequence) || 0;
      const answer = String(response.answer || 'I could not find an answer in the published site information. Please try another question or get in touch.');
      const calmMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const remainingThinkTime = Math.max(calmMotion ? 0 : 450, (calmMotion ? 650 : chatThinkTime(answer)) - (window.performance.now() - requestStarted));
      if (remainingThinkTime) await new Promise((resolve) => window.setTimeout(resolve, remainingThinkTime));
      if (responseGeneration !== responseGenerationRef.current) return;
      const replyRole = response.sender === 'system' ? 'system' : 'assistant';
      const reply: ChatMessage = {
        role: replyRole,
        sender: response.sender || 'bot',
        text: '',
        streaming: true,
        link: response.link || (response.handoff ? response.contactUrl : ''),
        linkLabel: response.linkLabel || (response.handoff ? 'Continue to contact' : 'More information'),
        suggestions: Array.isArray(response.suggestions) ? response.suggestions.filter((item) => typeof item === 'string').slice(0, 3) : [],
      };
      const steps = paceChatReply(answer);
      if (calmMotion || replyRole === 'system') {
        setConversations((current) => current.map((item) => item.id === id ? { ...item, messages: [...item.messages, { ...reply, text: answer, streaming: false }], updatedAt: Date.now() } : item));
      } else {
      setConversations((current) => current.map((item) => item.id === id ? { ...item, messages: [...item.messages, reply] } : item));
      for (let index = 0; index < steps.length; index += 1) {
        if (responseGeneration !== responseGenerationRef.current) return;
        const { chunk } = steps[index];
        // The pause belongs to the piece just shown, so the first word appears at once.
        const delay = index === 0 ? 0 : steps[index - 1].delay;
        if (delay) await new Promise((resolve) => window.setTimeout(resolve, delay));
        if (responseGeneration !== responseGenerationRef.current) return;
        setConversations((current) => current.map((item) => {
          if (item.id !== id) return item;
          const updated = [...item.messages];
          const lastIndex = updated.length - 1;
          const lastMessage = updated[lastIndex];
          if (lastMessage?.role === 'assistant' && lastMessage.streaming) updated[lastIndex] = { ...lastMessage, text: `${lastMessage.text}${chunk}` };
          return { ...item, messages: updated };
        }));
      }
      setConversations((current) => current.map((item) => {
        if (item.id !== id) return item;
        const updated = [...item.messages];
        const lastIndex = updated.length - 1;
        if (updated[lastIndex]?.role !== 'visitor') updated[lastIndex] = { ...updated[lastIndex], streaming: false };
        return { ...item, updatedAt: Date.now(), messages: updated };
      }));
      }
    } catch (error) {
      if (responseGeneration !== responseGenerationRef.current) return;
      setConversations((current) => current.map((item) => item.id === id ? { ...item, updatedAt: Date.now(), messages: [...item.messages, { role: 'assistant', text: error.message }] } : item));
    } finally {
      if (responseGeneration === responseGenerationRef.current) {
        requestInFlightRef.current = false;
        requestControllerRef.current = null;
        setBusy(false);
      }
    }
  }

  const helpSearchField = <div className="chat-help-search">
    <label className="sr-only" htmlFor="chat-help-search">Search help questions</label>
    <input id="chat-help-search" type="search" value={helpSearch} onChange={(event) => setHelpSearch(event.target.value)} placeholder="Search for help" />
    <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.3" /><path d="m15.5 15.5 4.5 4.5" /></svg>
  </div>;

  return (
    <div className="chat-widget">
      {open && <section className="chat-panel" id="site-assistant" role="dialog" aria-modal="false" aria-labelledby="chat-title">
        <ProcessOverlay process={chatProcess} tone={siteTone()} contained />
        <header className="chat-panel-header">
          <div className="chat-header-identity"><Brand name={content.profile?.brandName || 'codecSTUDIO'} chat /><span className="chat-header-status"><i aria-hidden="true" /><strong>Online</strong><b aria-hidden="true">·</b><span>{selectedConversation?.mode === 'waiting' ? 'Emmanuel will reply here' : selectedConversation?.mode === 'human' ? 'You’re chatting with Emmanuel' : 'Typically replies in seconds'}</span></span></div>
          <div className="chat-header-actions">
            {view === 'messages' && selectedConversation && <button type="button" className="chat-history-link" aria-label="Conversation history" onClick={() => setSelectedId(null)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16M4 12h16M4 19h11" /></svg></button>}
            {view === 'messages' && selectedConversation && messages.length > 0 && !selectedConversation.endedAt && <button ref={endButtonRef} type="button" className="chat-reset" onClick={() => setConfirmEnd(true)}>End chat</button>}
            <button type="button" className="chat-close" onClick={() => { setOpen(false); launcherRef.current?.focus(); }} aria-label="Close assistant"><ChatGlyph close /></button>
          </div>
        </header>
        <h2 id="chat-title" className="sr-only">codecSTUDIO site assistant</h2>

        {view === 'home' && <div className="chat-home">
          <div className="chat-home-greeting"><p>Hi{contact?.name ? `, ${contact.name.split(/\s+/)[0]}` : ' there'}</p><h3>How can I help?</h3><span>Ask about services, recent work, or starting a project.</span>{content.chatbot?.aiPowered && <small className="chat-ai-disclosure">AI replies may send your messages and recent context to OpenAI. The name and email fields are not included.</small>}</div>
          <button className="chat-home-action" type="button" onClick={() => selectedConversation && !selectedConversation.endedAt ? setView('messages') : startConversation()}><span><strong>Send a message</strong><small>Ask about a project or service</small></span><b aria-hidden="true">→</b></button>
          <button className="chat-home-info" type="button" onClick={() => setView('help')}><span className="chat-home-info-icon" aria-hidden="true">?</span><span><strong>Find an answer</strong><small>Browse common questions</small></span><b aria-hidden="true"><ArrowGlyph /></b></button>
          <button className="chat-human-request" type="button" onClick={() => { void send('I’d like to speak with Emmanuel.', contactRef.current, true); }}><span>Prefer a person?</span><strong>Talk to Emmanuel <b aria-hidden="true">→</b></strong></button>
          <div className="chat-home-help"><p className="chat-home-help-title">HELP CENTER</p>{helpSearchField}
            <div className="chat-home-help-list">{filteredHelp.slice(0, helpSearch ? 6 : 3).map((faq) => <button type="button" key={faq.id || faq.question} onClick={() => { setExpandedHelp(faq.question); setView('help'); }}><span>{faq.question}</span><b aria-hidden="true">›</b></button>)}
              {filteredHelp.length === 0 && <p className="chat-help-empty">No matching questions. You can send me a message instead.</p>}
            </div>
          </div>
        </div>}

        {view === 'messages' && !selectedConversation && <div className="chat-history"><div className="chat-history-heading"><p>MESSAGES</p><h3>Your conversations</h3><span>Pick up where you left off, or start something new.</span></div><button className="chat-history-start" type="button" onClick={startConversation}>New conversation <span aria-hidden="true">→</span></button>
          {conversations.length > 0 ? <div className="chat-history-list"><div className="chat-history-list-heading"><p>RECENT</p><button className="chat-history-delete-all" type="button" disabled={historyDeleting} onClick={() => { setHistoryDeleteError(''); setHistoryDeleteTarget('all'); }}>Delete all</button></div>{[...conversations].sort((a, b) => b.updatedAt - a.updatedAt).map((item, index) => <div className={`chat-history-row${historyDeleting && (historyDeleteTarget === 'all' || historyDeleteTarget === item.id) ? ' is-deleting' : ''}`} key={item.id} style={{ animationDelay: `${Math.min(index * 45, 360)}ms` }}>
            <button className="chat-history-open" type="button" onClick={() => { setSelectedId(item.id); setView('messages'); }}><span className="chat-history-item-icon" aria-hidden="true"><ChatGlyph /></span><span className="chat-history-item-copy"><strong>{item.title}</strong><small>{item.endedAt ? 'Ended' : 'Open'} · {new Date(item.updatedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</small></span><span className="chat-history-open-arrow" aria-hidden="true">›</span></button>
            <button className="chat-history-delete" type="button" aria-label={`Delete conversation: ${item.title}`} disabled={historyDeleting} onClick={() => { setHistoryDeleteError(''); setHistoryDeleteTarget(item.id); }}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg></button>
          </div>)}</div> : <p className="chat-history-empty">Your conversations will appear here.</p>}
        </div>}

        {view === 'messages' && selectedConversation && <><div className="chat-conversation" ref={logRef} role="log" aria-live="polite" aria-busy={busy}>
          {messages.length === 0 && <div className="chat-conversation-empty">
            <span className="chat-conversation-mark" aria-hidden="true"><ChatGlyph /><i /></span>
            <p className="chat-conversation-kicker">CODECSTUDIO ASSISTANT</p>
            <h3>What are you working on?</h3>
            <p>Choose a prompt or tell me a little about your project.</p>
            <div className="chat-starter-prompts" aria-label="Suggested questions">
              {['What services do you offer?', 'Can I see your recent work?', 'How do we get started?'].map((prompt) => <button key={prompt} type="button" onClick={() => send(prompt)}><span>{prompt}</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h13m-5-5 5 5-5 5" /></svg></button>)}
            </div>
          </div>}
          {messages.map((message, index) => <div className={`chat-message-row ${message.role}`} key={`${message.sequence || index}-${message.role}`}>
            {message.role === 'assistant' && <span className="chat-message-avatar" aria-hidden="true"><ChatGlyph /></span>}
            <div className={`chat-message ${message.role}`}>{message.sender === 'operator' && <strong className="chat-message-sender">Emmanuel</strong>}{message.role === 'assistant' ? <ChatRichText text={message.text} streaming={message.streaming} /> : <p>{message.text}{message.streaming && <span className="chat-caret" aria-hidden="true" />}</p>}{message.link && !message.streaming && <a className="chat-message-link" href={message.link}>{message.linkLabel} <span aria-hidden="true"><ArrowGlyph /></span></a>}</div>
          </div>)}
          {(() => {
            const last = messages[messages.length - 1];
            if (!last || last.role !== 'assistant' || last.streaming || busy || !last.suggestions?.length || selectedConversation?.endedAt || selectedConversation?.mode === 'waiting' || selectedConversation?.mode === 'human') return null;
            return <div className="chat-suggestions" aria-label="Suggested follow-up questions">{last.suggestions.map((item) => <button key={item} type="button" onClick={() => send(item)}>{item}</button>)}</div>;
          })()}
          {busy && !messages[messages.length - 1]?.streaming && <div className="chat-typing" role="status"><span className="chat-message-avatar" aria-hidden="true"><ChatGlyph /></span><span className="chat-typing-bubble"><i /><i /><i /><span className="sr-only">Preparing a reply</span></span></div>}
        </div>
          {selectedConversation.endedAt ? <div className="chat-ended"><span>This conversation has ended.</span><button type="button" onClick={startConversation}>Start a new chat →</button></div> : <form className="chat-form" onSubmit={(event) => { event.preventDefault(); send(); }}>
            <label className="sr-only" htmlFor="chat-question">Your question</label>
            <input id="chat-question" ref={inputRef} maxLength={800} value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="Ask me anything about the site…" autoComplete="off" enterKeyHint="send" />
            <button type="submit" disabled={busy || !question.trim()} aria-label="Send message"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h15m-6-6 6 6-6 6" /></svg></button>
          </form>}
        </>}

        {view === 'contact' && <div className="chat-contact-screen">
          <div className="chat-contact-heading"><p>BEFORE WE CHAT</p><h3>A quick introduction</h3><span>Share your name and email so I can make this conversation more personal.</span>{content.chatbot?.aiPowered && <small className="chat-ai-disclosure">AI replies may send your messages and recent context to OpenAI. The name and email fields above are not included.</small>}</div>
          <form className="chat-contact-form" onSubmit={submitChatContact} noValidate>
            <label htmlFor="chat-contact-name">Your name</label>
            <input id="chat-contact-name" className={contactErrors.name ? 'has-field-error' : ''} aria-invalid={Boolean(contactErrors.name)} aria-describedby={contactErrors.name ? 'chat-name-error' : undefined} name="name" type="text" autoComplete="name" minLength={2} maxLength={120} required autoFocus value={contactName} onChange={(event) => { setContactName(event.target.value); if (contactErrors.name) setContactErrors((current) => ({ ...current, name: '' })); }} placeholder="e.g. Jane Doe" />
            {contactErrors.name && <p className="field-error" id="chat-name-error" role="alert">{contactErrors.name}</p>}
            <label htmlFor="chat-contact-email">Email address</label>
            <input id="chat-contact-email" className={contactErrors.email ? 'has-field-error' : ''} aria-invalid={Boolean(contactErrors.email)} aria-describedby={contactErrors.email ? 'chat-email-error' : undefined} name="email" type="email" autoComplete="email" maxLength={254} required value={contactEmail} onChange={(event) => { setContactEmail(event.target.value); if (contactErrors.email) setContactErrors((current) => ({ ...current, email: '', suggestion: '' })); }} placeholder="you@example.com" />
            {contactErrors.email && <p className="field-error" id="chat-email-error" role="alert">{contactErrors.suggestion ? <>Did you mean <button type="button" onClick={() => { setContactEmail(contactErrors.suggestion); setContactErrors((current) => ({ ...current, email: '', suggestion: '' })); }}>{contactErrors.suggestion}</button>?</> : contactErrors.email}</p>}
            <p>When you send your first message, your name, email, and conversation are stored in this site’s database so Emmanuel can follow up. You can delete saved conversations from Messages.</p>
            <button type="submit">{pendingHumanRequest ? 'Request a reply' : 'Start conversation'} <span aria-hidden="true">→</span></button>
          </form>
        </div>}

        {view === 'help' && <div className="chat-help-screen"><div className="chat-help-heading"><p>HELP CENTER</p><h3>Find an answer</h3><span>Browse common questions or search for what you need.</span></div>{helpSearchField}
          <div className="chat-help-list">{filteredHelp.map((faq) => <div className="chat-help-item" key={faq.id || faq.question}><button type="button" aria-expanded={expandedHelp === faq.question} onClick={() => setExpandedHelp((current) => current === faq.question ? '' : faq.question)}><span>{faq.question}</span><b aria-hidden="true">{expandedHelp === faq.question ? '−' : '+'}</b></button>{expandedHelp === faq.question && <div className="chat-help-answer"><p>{faq.answer}</p><button type="button" onClick={() => send(faq.question)}>Ask in chat <span aria-hidden="true"><ArrowGlyph /></span></button></div>}</div>)}
            {filteredHelp.length === 0 && <p className="chat-help-empty">No matching questions. Try another search or send a message.</p>}
          </div>
          <button className="chat-help-message" type="button" onClick={() => selectedConversation && !selectedConversation.endedAt ? setView('messages') : startConversation()}>Send a message <span aria-hidden="true">→</span></button>
        </div>}

        <nav className="chat-tabs" aria-label="Assistant sections">
          <button type="button" aria-current={view === 'home' ? 'page' : undefined} onClick={() => setView('home')}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 10 9-7 9 7v10H3V10Z" /><path d="M9 20v-6h6v6" /></svg><span>Home</span></button>
          <button type="button" aria-current={view === 'messages' ? 'page' : undefined} onClick={() => setView('messages')}><ChatGlyph /><span>Messages</span></button>
          <button type="button" aria-current={view === 'help' ? 'page' : undefined} onClick={() => setView('help')}><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M9.8 9a2.5 2.5 0 0 1 4.7 1.2c0 1.6-2.5 2.1-2.5 3.6M12 17.5h.01" /></svg><span>Help</span></button>
        </nav>
        {confirmEnd && <div className="chat-confirm-backdrop"><div className="chat-confirm-card" role="alertdialog" aria-modal="true" aria-labelledby="chat-confirm-title" aria-describedby="chat-confirm-copy" aria-busy={ending}>
          <span className="chat-confirm-icon" aria-hidden="true"><ChatGlyph /></span>
          <h3 id="chat-confirm-title">End this conversation?</h3>
          <p id="chat-confirm-copy">You can still read it later in Messages.</p>
          <div className="chat-confirm-actions"><button ref={cancelEndRef} type="button" disabled={ending} onClick={() => { setConfirmEnd(false); endButtonRef.current?.focus(); }}>Keep chatting</button><button type="button" disabled={ending} onClick={endConversation}>{ending ? <><span className="chat-button-spinner" aria-hidden="true" />Ending…</> : 'End conversation'}</button></div>
        </div></div>}
        {historyDeleteTarget && <div className="chat-confirm-backdrop"><div className="chat-confirm-card" role="alertdialog" aria-modal="true" aria-labelledby="chat-history-confirm-title" aria-describedby="chat-history-confirm-copy" aria-busy={historyDeleting}>
          <span className="chat-confirm-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg></span>
          <h3 id="chat-history-confirm-title">{historyDeleteTarget === 'all' ? 'Delete all conversations?' : 'Delete this conversation?'}</h3>
          <p id="chat-history-confirm-copy">This permanently removes {historyDeleteTarget === 'all' ? 'your saved conversations' : 'this conversation'} from the site and this browser.</p>
          {historyDeleteError && <p className="chat-confirm-error" role="alert">{historyDeleteError}</p>}
          <div className="chat-confirm-actions chat-history-confirm-actions"><button ref={cancelHistoryDeleteRef} type="button" disabled={historyDeleting} onClick={() => setHistoryDeleteTarget(null)}>Keep history</button><button type="button" disabled={historyDeleting} onClick={confirmDeleteHistory}>{historyDeleting ? <><span className="chat-button-spinner" aria-hidden="true" />Deleting…</> : historyDeleteTarget === 'all' ? 'Delete all' : 'Delete conversation'}</button></div>
        </div></div>}
      </section>}
      <button ref={launcherRef} className={`chat-launcher${open ? ' is-open' : ''}`} type="button" aria-label={open ? 'Close assistant' : 'Open chat assistant'} aria-expanded={open} aria-controls={open ? 'site-assistant' : undefined} onClick={() => { if (ending) return; setConfirmEnd(false); setOpen((value) => !value); }}>
        <span className="chat-launcher-brand" aria-hidden="true">
          <svg className="chat-launcher-brand-ring" viewBox="0 0 40 42"><defs><linearGradient id="chat-launcher-gradient" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#d6423b" /><stop offset="1" stopColor="#e0524e" /></linearGradient></defs><path d="M32 7C21 1 11 4 6 13 1 22 4 34 13 38c7 4 14 1 19-3" fill="none" stroke="url(#chat-launcher-gradient)" strokeWidth="6" strokeLinecap="round" /></svg>
          <span className="chat-launcher-icon"><ChatGlyph close={open} /></span>
        </span>
        <span className="chat-launcher-label">{open ? 'Close chat' : 'Chat with me'}</span>
      </button>
    </div>
  );
}

function ScrollToTopButton() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const updateVisibility = () => setVisible(window.scrollY > 320);
    updateVisibility();
    window.addEventListener('scroll', updateVisibility, { passive: true });
    return () => window.removeEventListener('scroll', updateVisibility);
  }, []);

  if (!visible) return null;
  return <button className="scroll-top-button" type="button" aria-label="Scroll to top" onClick={() => window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5m-6 6 6-6 6 6" /></svg></button>;
}

function PublicHome({ content }) {
  const meta = staticPageMeta('/', content);
  usePageMeta(meta.title, meta.description);
  // Homepage shows the three most recently published projects, so new work appears automatically.
  // Featured projects are pinned to the homepage in their set order; newest work fills any spare places.
  const pinned = (content.projects || []).filter((project) => project.featured).sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  const homeProjects = [...pinned, ...newestProjectsFirst(content.projects).filter((project) => !project.featured)].slice(0, 3);
  return <main id="main">
    <Hero content={content} />
    <AboutSection content={content} />
    <ServicesSection services={content.services} />
    <ProjectsSection projects={homeProjects} />
    <ResumeSection content={content} />
    <TestimonialsSection testimonials={content.testimonials} />
    <PricingSection services={content.services || []} />
    <FaqSection faqs={content.chatbot?.enabled ? content.chatbot.faqs || [] : []} />
    <RecentWriting posts={content.recentPosts} />
    <PageSchema />
  </main>;
}

function LoadError({ message, retry = null }: { message: string; retry?: (() => void) | null }) {
  // While content is on its way: the brand mark with a turning arc. With a retry button it is a message instead.
  if (!retry) return <main className="page-loader" role="status" aria-live="polite"><svg className="page-loader-mark" viewBox="0 0 40 42" aria-hidden="true" focusable="false"><path className="page-loader-track" d="M32 7C21 1 11 4 6 13 1 22 4 34 13 38c7 4 14 1 19-3" pathLength={100} /><path className="page-loader-arc" d="M32 7C21 1 11 4 6 13 1 22 4 34 13 38c7 4 14 1 19-3" pathLength={100} /><path className="page-loader-code" d="m21 16-6 5 6 5m4 1 4-12" /></svg><span className="sr-only">{message}</span></main>;
  return <main className="app-loading"><div className="loading-mark"><span className="code-mark">&lt;/&gt;</span></div><p>{message}</p>{retry && <SharedActionButton type="button" onClick={retry} label="Try again" icon={<svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.34-5.66M20 4v6h-6" /></svg>} />}</main>;
}

// New key: the old one saved "light" for every past visit (it was the old
// default), so reading it would keep those visitors out of the dark default.
const themeStorageKey = 'portfolio-theme-v2';

export default function App() {
  const [content, setContent] = useState(() => initialData('/public/content'));
  const [state, setState] = useState(() => (initialData('/public/content') ? 'ready' : 'loading'));
  const [reload, setReload] = useState(0);
  const [theme, setTheme] = useState(() => {
    // Dark is the default; light only when the visitor has picked it.
    try { return window.localStorage.getItem(themeStorageKey) === 'light' ? 'light' : 'dark'; }
    catch { return 'dark'; }
  });
  // Re-read whenever the visitor moves to another page in place (see navigation.ts).
  useSyncExternalStore(subscribeToLocation, locationVersion, () => 0);
  useEffect(() => installNavigation(), []);
  const rawPathname = window.location.pathname.replace(/\/$/, '') || '/';
  // The homepage preloader plays when the homepage is what was opened, not on coming back to it from another page.
  const openedOnHome = useRef(rawPathname === '/');
  let pathname = rawPathname;
  try { pathname = decodeURIComponent(rawPathname); }
  catch { /* Keep malformed paths unmatched so they render the 404 page. */ }
  const brandContext = useMemo(() => ({
    name: content?.profile?.brandName || 'codecSTUDIO',
    socialImage: content?.seo?.socialImage || '',
    baseUrl: siteOrigin(content?.seo?.canonicalUrl),
    content: content || {},
  }), [content]);

  useEffect(() => {
    document.documentElement.style.colorScheme = theme;
    try { window.localStorage.setItem(themeStorageKey, theme); }
    catch { /* Keep the selected theme for this session if storage is unavailable. */ }
  }, [theme]);

  useEffect(() => {
    let active = true;
    let requestInFlight = false;

    const refreshContent = async (initial = false) => {
      if (requestInFlight || document.visibilityState === 'hidden') return;
      requestInFlight = true;
      try {
        const data = await apiRequest('/public/content', { cache: 'no-store' });
        rememberPageData('/public/content', data);
        if (active) {
          setContent((current) => JSON.stringify(current) === JSON.stringify(data) ? current : data);
          setState('ready');
        }
      } catch {
        if (active && initial) setState('error');
      } finally {
        requestInFlight = false;
      }
    };

    void refreshContent(true);
    const interval = window.setInterval(() => { void refreshContent(); }, 3000);
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') void refreshContent();
    };
    document.addEventListener('visibilitychange', refreshWhenVisible);

    return () => {
      active = false;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, [reload]);

  useEffect(() => {
    if (state !== 'ready' || !window.location.hash) return;
    let targetId;
    try { targetId = decodeURIComponent(window.location.hash.slice(1)); }
    catch { return; }
    const target = document.getElementById(targetId);
    if (target) window.requestAnimationFrame(() => target.scrollIntoView({ block: 'start' }));
  }, [state, pathname]);

  useScrollReveal(`${pathname}|${state}`);
  useScrollProgress();
  useSiteInteractions(`${pathname}|${state}`);
  const lastPath = useRef('');
  // One anonymous page view for the admin's Analytics screen. Skipped when the browser asks not to be tracked.
  useEffect(() => {
    const nav: any = navigator;
    if (nav.doNotTrack === '1' || nav.globalPrivacyControl === true) return undefined;
    // After the first page, the page the visitor came from is this site, not wherever they first arrived from.
    const from = lastPath.current; lastPath.current = pathname;
    const timer = window.setTimeout(() => {
      apiRequest('/public/track', { method: 'POST', keepalive: true, body: { visitor: readerId(), path: window.location.pathname, referrer: from ? `${window.location.origin}${from}` : document.referrer, width: window.innerWidth } }).catch(() => { /* Counting must never get in a visitor's way. */ });
    }, 700);
    return () => window.clearTimeout(timer);
  }, [pathname]);

  // The standalone services page was retired; send old links to the homepage section.
  useEffect(() => { if (pathname === '/services') window.location.replace('/#services'); }, [pathname]);
  // The contact form used to sit on the homepage: old links to it now lead to the contact page.
  useEffect(() => { if (pathname === '/' && window.location.hash === '#contact') window.location.replace('/contact'); }, [pathname]);
  if (pathname === '/services') return null;

  // The homepage opens behind a preloader. It sits beside the page (not inside it) so it survives the page being swapped in.
  const preloader = pathname === '/' && openedOnHome.current && !hasNavigated ? <HomePreloader key="preloader" ready={state !== 'loading'} theme={theme} /> : null;
  if (state === 'loading') return <><div className="portfolio-app" data-theme={theme}>{!preloader && <LoadError message="Loading the portfolio…" />}</div>{preloader}</>;
  if (state === 'error') return <><div className="portfolio-app" data-theme={theme}><LoadError message="The portfolio could not connect to its content service." retry={() => { setState('loading'); setReload((value) => value + 1); }} /></div>{preloader}</>;

  const projectMatch = pathname.match(/^\/projects\/([^/]+)$/);
  const articleMatch = pathname.match(/^\/blog\/([^/]+)$/);
  let page;
  if (pathname === '/') page = <PublicHome content={content} />;
  else if (pathname === '/projects') page = <ProjectsPage content={content} />;
  else if (projectMatch) page = <ProjectDetailPage slug={projectMatch[1]} />;
  else if (pathname === '/about') page = <AboutPage content={content} />;
  else if (pathname === '/blog') page = <BlogIndexPage />;
  else if (articleMatch) page = <BlogArticlePage slug={articleMatch[1]} recentPosts={content.recentPosts || []} />;
  else if (pathname === '/contact') page = <ContactPage content={content} />;
  else if (pathname === '/book') page = <BookingRoute theme={theme} />;
  else if (pathname === '/privacy') page = <PrivacyPage />;
  else if (pathname === '/terms') page = <TermsPage />;
  else page = <NotFound />;

  return <><BrandContext.Provider value={brandContext}><div className="portfolio-app" data-theme={theme}><div className="scroll-progress" aria-hidden="true" /><a className="skip-link" href="#main">Skip to content</a><Header content={content} pathname={pathname} theme={theme} onToggleTheme={() => setTheme((current) => current === 'dark' ? 'light' : 'dark')} /><Fragment key={pathname}>{page}</Fragment><Footer content={content} /><ScrollToTopButton /><ChatWidget content={content} /></div></BrandContext.Provider>{preloader}</>;
}
