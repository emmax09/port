import { useEffect, useRef, useState } from 'react';

const contactEmail = 'hello@codecstudio.dev';

const services = [
  {
    number: '01',
    title: 'Web design',
    summary: 'Clear, distinctive digital experiences shaped around your brand and the people you want to reach.',
    details: ['Visual direction', 'UX & page structure', 'Responsive design'],
    type: 'design',
  },
  {
    number: '02',
    title: 'Frontend engineering',
    summary: 'Fast, accessible interfaces built with care, from a polished marketing site to a custom web experience.',
    details: ['React & modern CSS', 'Responsive development', 'Performance & accessibility'],
    type: 'code',
  },
  {
    number: '03',
    title: 'WordPress',
    summary: 'Flexible WordPress sites that are simple to manage and made to grow with your business.',
    details: ['Custom themes', 'Block-based editing', 'Care & improvements'],
    type: 'wordpress',
  },
];

const approach = [
  { number: '01', title: 'Get clear', copy: 'We align on your audience, goals, content, and what a successful launch needs to do.' },
  { number: '02', title: 'Shape the experience', copy: 'We turn the brief into a clear structure and a visual direction that feels like your brand.' },
  { number: '03', title: 'Build and refine', copy: 'We bring the design to life, test the details, and help you get ready to launch.' },
];

function Brand({ footer = false }) {
  return (
    <a className={`brand${footer ? ' brand-footer' : ''}`} href="#top" aria-label="codecSTUDIO home">
      <span className="brand-symbol" aria-hidden="true"><span className="code-mark">&lt;/&gt;</span></span>
      <span className="brand-name"><strong>codec</strong><span>STUDIO</span></span>
    </a>
  );
}

function Header() {
  const [isOpen, setIsOpen] = useState(false);
  const menuButton = useRef(null);

  useEffect(() => {
    if (!isOpen) return undefined;
    function closeOnEscape(event) {
      if (event.key === 'Escape') {
        setIsOpen(false);
        menuButton.current?.focus();
      }
    }
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [isOpen]);

  function closeMenu() { setIsOpen(false); }

  return (
    <header className="site-header">
      <div className="nav-shell">
        <Brand />
        <button
          ref={menuButton}
          className="menu-toggle"
          type="button"
          aria-expanded={isOpen}
          aria-controls="site-nav"
          onClick={() => setIsOpen((open) => !open)}
        >
          <span className="sr-only">Toggle navigation</span><i /><i />
        </button>
        <nav className={`site-nav${isOpen ? ' is-open' : ''}`} id="site-nav" aria-label="Main navigation">
          <a href="#services" onClick={closeMenu}>Services</a>
          <a href="#approach" onClick={closeMenu}>Approach</a>
          <a href="#studio" onClick={closeMenu}>Studio</a>
          <a className="nav-cta" href="#contact" onClick={closeMenu}>Start a project <span aria-hidden="true">↗</span></a>
        </nav>
      </div>
    </header>
  );
}

function BrowserMockup() {
  return (
    <div className="hero-visual" role="img" aria-label="A website preview alongside its frontend code">
      <div className="visual-grid" />
      <div className="visual-orbit visual-orbit-a" />
      <div className="visual-orbit visual-orbit-b" />
      <div className="float-label label-design"><span>01</span> DESIGN</div>
      <div className="browser-card">
        <div className="browser-top"><span className="browser-dots"><i /><i /><i /></span><span>fieldnotes.studio</span><span className="browser-menu">•••</span></div>
        <div className="preview-site">
          <div className="preview-nav"><span>FIELDNOTES</span><span>MENU&nbsp; +</span></div>
          <div className="preview-photo"><span className="photo-sun" /><span className="photo-hill hill-back" /><span className="photo-hill hill-front" /><span className="photo-plant plant-one" /><span className="photo-plant plant-two" /></div>
          <div className="preview-copy"><span>GOOD THINGS TAKE ROOT</span><strong>Make room<br />to <em>grow.</em></strong><b>EXPLORE THE JOURNAL&nbsp; ↗</b></div>
          <div className="preview-bottom"><span>Independent by nature</span><span>EST. WITH INTENTION</span></div>
        </div>
      </div>
      <div className="float-label label-build"><span className="build-check">✓</span> BUILT TO LAST</div>
      <div className="code-chip" aria-hidden="true">
        <div className="code-chip-head"><span><i /> src / Hero.tsx</span><b>TSX</b></div>
        <div className="code-snippet">
          <p><small>01</small> <strong>export default</strong> <em>function</em> Site() {'{'}</p>
          <p><small>02</small> &nbsp;return (</p>
          <p><small>03</small> &nbsp;&nbsp;&lt;main className=<i>"studio"</i>&gt;</p>
          <p><small>04</small> &nbsp;&nbsp;&nbsp;&lt;Design /&gt;</p>
          <p><small>05</small> &nbsp;&nbsp;&nbsp;&lt;Build /&gt;</p>
          <p><small>06</small> &nbsp;&nbsp;&lt;/main&gt;</p>
          <p><small>07</small> &nbsp;);</p>
        </div>
        <div className="code-chip-status"><i /> RESPONSIVE · ACCESSIBLE · FAST</div>
      </div>
      <div className="visual-caption">FROM FIRST COMMIT<br />TO FINISHED SITE</div>
    </div>
  );
}

function Hero() {
  return (
    <section className="hero section-wrap" id="top" aria-labelledby="hero-title">
      <div className="hero-copy">
        <p className="eyebrow"><span className="eyebrow-mark" /> WEB DESIGN × DEVELOPMENT</p>
        <h1 id="hero-title">Good design.<br />Better <span className="hero-highlight">code.</span></h1>
        <p className="hero-summary">We build fast, accessible websites with thoughtful frontend engineering and flexible WordPress—designed to help your business move forward.</p>
        <div className="hero-actions">
          <a className="button button-dark" href="#services">Explore our services <span aria-hidden="true">↘</span></a>
          <a className="text-link" href="#contact">Start a project <span aria-hidden="true">↗</span></a>
        </div>
        <div className="hero-meta"><span>WEB DESIGN</span><i /><span>FRONTEND</span><i /><span>WORDPRESS</span></div>
      </div>
      <BrowserMockup />
      <a className="scroll-cue" href="#services"><span /> SCROLL TO EXPLORE</a>
    </section>
  );
}

function ServiceVisual({ type }) {
  if (type === 'design') {
    return (
      <div className="service-visual design-visual" aria-hidden="true">
        <div className="design-paper"><span className="design-kicker">A BRAND WITH ROOM TO GROW</span><strong>Make space<br />for <i>good ideas.</i></strong><div className="design-shape"><b>✳</b></div><span className="design-rule" /><span className="design-small">AN OPEN STUDIO FOR WHAT'S NEXT</span></div>
        <span className="visual-note">LAYOUT 01 / 03</span>
      </div>
    );
  }
  if (type === 'code') {
    return (
      <div className="service-visual code-visual" aria-hidden="true">
        <div className="code-card"><div className="code-card-top"><span><i /><i /><i /></span><span>experience.ts</span><span>⌘</span></div><div className="code-lines"><p><small>01</small> <b>const</b> experience <em>=</em> {'{'}</p><p><small>02</small> &nbsp;design: <i>'considered'</i>,</p><p><small>03</small> &nbsp;build: <i>'accessible'</i>,</p><p><small>04</small> &nbsp;speed: <strong>fast</strong>,</p><p><small>05</small> &nbsp;details: <strong>polished</strong></p><p><small>06</small> {'}'}</p><p className="code-output"><small>07</small> <span>Ready for the real world.</span><b>▍</b></p></div><div className="code-status"><span><i /> ALL CHECKS PASSED</span><span>UTF-8</span></div></div>
        <span className="code-orb" />
      </div>
    );
  }
  return (
    <div className="service-visual wordpress-visual" aria-hidden="true">
      <div className="wp-window"><div className="wp-sidebar"><span className="wp-logo">W</span><i>⌂</i><i>▤</i><i>▧</i><i>⚙</i></div><div className="wp-main"><div className="wp-topbar"><span>My site <b>⌄</b></span><span className="wp-avatar">C</span></div><div className="wp-heading"><span>GOOD MORNING, STUDIO</span><strong>Your site,<br /><i>your way.</i></strong><p>Everything in its right place.</p></div><div className="wp-blocks"><i /><i /><i /></div><div className="wp-button">EDIT PAGE <b>↗</b></div></div></div>
      <span className="wp-sticker">EASY TO<br />UPDATE <b>✳</b></span>
    </div>
  );
}

function Services() {
  return (
    <section className="services-section section-wrap" id="services" aria-labelledby="services-title">
      <div className="section-heading">
        <div><p className="eyebrow">01 / WHAT WE DO</p><h2 id="services-title">Thoughtful work.<br />Built for the real world<span className="heading-period">.</span></h2></div>
        <p className="section-intro">A connected approach to the parts of your website that matter most: how it looks, how it works, and how you manage it.</p>
      </div>
      <div className="service-grid">
        {services.map((service) => (
          <article className={`service-card service-${service.type}`} key={service.number}>
            <ServiceVisual type={service.type} />
            <div className="service-card-content">
              <div className="service-card-heading"><span>{service.number} / SERVICE</span><span aria-hidden="true">↗</span></div>
              <h3>{service.title}</h3>
              <p>{service.summary}</p>
              <ul>{service.details.map((detail) => <li key={detail}>{detail}</li>)}</ul>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

function Studio() {
  return (
    <section className="studio-section" id="studio" aria-labelledby="studio-title">
      <div className="section-wrap studio-layout">
        <div className="studio-side"><p className="eyebrow">02 / THE STUDIO</p><div className="studio-seal"><span>GOOD<br />ON PURPOSE</span><b>✳</b></div></div>
        <div className="studio-copy">
          <h2 id="studio-title">Good websites make things easier.<br /><span>Great ones make you feel something.</span></h2>
          <p>codecSTUDIO brings design and development into the same conversation. That means fewer handoffs, more care for the details, and a website that feels as good to use as it does to look at.</p>
          <a className="light-link" href="#approach">How we work <span aria-hidden="true">↘</span></a>
        </div>
        <div className="studio-orbit studio-orbit-one" /><div className="studio-orbit studio-orbit-two" />
      </div>
    </section>
  );
}

function Approach() {
  return (
    <section className="approach-section section-wrap" id="approach" aria-labelledby="approach-title">
      <div className="approach-heading"><p className="eyebrow">03 / HOW WE WORK</p><h2 id="approach-title">A clear path from<br />first thought to launch<span className="heading-period">.</span></h2><p>Good work comes from making the right decisions in the right order.</p></div>
      <div className="approach-list">
        {approach.map((step) => <article className="approach-step" key={step.number}><span className="step-number">{step.number}</span><div><h3>{step.title}</h3><p>{step.copy}</p></div><span className="step-arrow" aria-hidden="true">↗</span></article>)}
      </div>
    </section>
  );
}

function Contact() {
  const [copied, setCopied] = useState(false);

  async function copyEmail() {
    try {
      await navigator.clipboard.writeText(contactEmail);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      window.location.href = `mailto:${contactEmail}`;
    }
  }

  return (
    <>
      <section className="contact-section" id="contact" aria-labelledby="contact-title">
        <div className="section-wrap contact-wrap">
          <div className="contact-top"><p className="eyebrow">04 / YOUR NEXT STEP</p><span className="contact-note"><i /> AVAILABLE FOR NEW PROJECTS</span></div>
          <div className="contact-main"><div><h2 id="contact-title">Let’s make<br />your next move<span>.</span></h2><p>Have a new idea, a website that needs a rethink, or a few questions? Start the conversation.</p></div><div className="contact-actions"><a className="contact-email" href={`mailto:${contactEmail}`}>{contactEmail} <span aria-hidden="true">↗</span></a><button className="copy-email" type="button" onClick={copyEmail}>{copied ? 'COPIED' : 'COPY EMAIL'}</button></div></div>
          <div className="footer-line"><Brand footer /><span>DESIGN WITH PURPOSE · {new Date().getFullYear()}</span><div className="footer-links"><a href="#services">SERVICES</a><a href="#approach">APPROACH</a><a href="#top">BACK TO TOP ↑</a></div></div>
        </div>
      </section>
      <div className={`toast${copied ? ' show' : ''}`} role="status" aria-live="polite">Email copied to clipboard</div>
    </>
  );
}

export default function App() {
  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <Header />
      <main id="main">
        <Hero />
        <Services />
        <Studio />
        <Approach />
        <Contact />
      </main>
    </>
  );
}
