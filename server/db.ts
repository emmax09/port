import 'dotenv/config';
import initSqlJs from 'sql.js';
import { randomUUID } from 'node:crypto';
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const databasePath = resolve(process.env.DATABASE_PATH || 'data/codecstudio.sqlite');
let database;
let transactionDepth = 0;
let SQL;
let diskSignature = '';

// The database lives in memory and is written to disk after each change. Another
// process (an admin script, a second server) may also write the file, so before
// each operation we reload it when the file on disk is newer than our copy.
// Writes use an atomic rename, so every save gives the file a new inode.
function readDiskSignature() {
  try {
    const stats = statSync(databasePath);
    return `${stats.ino}:${stats.mtimeMs}:${stats.size}`;
  } catch {
    return '';
  }
}

function openDatabase(bytes) {
  database = bytes ? new SQL.Database(bytes) : new SQL.Database();
  database.run('PRAGMA foreign_keys = ON');
  database.run('PRAGMA journal_mode = MEMORY');
}

function syncFromDisk() {
  if (!database || transactionDepth || !SQL) return;
  const signature = readDiskSignature();
  if (!signature || signature === diskSignature) return;
  const previous = database;
  openDatabase(readFileSync(databasePath));
  previous.close();
  diskSignature = signature;
}

const now = () => new Date().toISOString();

const starterFaqs: Array<[string, string]> = [
  ["What website design and development do you offer?", "I provide end-to-end website design and development services for businesses, startups, entrepreneurs, and individuals looking to build or improve their online presence.\n\nMy services include custom website design, frontend development, WordPress development, e-commerce websites, landing pages, business websites, portfolio websites, website redesigns, responsive web pages, technical SEO improvements, performance optimization, and website maintenance.\n\nWhether you need a complete website built from scratch, a specific page developed, or improvements to an existing project, I focus on delivering solutions that combine attractive design, smooth functionality, and long-term usability."],
  ["Do you build custom frontend experiences?", "Yes. I build custom frontend interfaces that turn designs and ideas into responsive, interactive, and functional digital experiences.\n\nMy frontend development services include converting UI/UX designs into working websites, building reusable components, creating interactive page elements, integrating APIs, implementing responsive layouts, and improving existing frontend codebases.\n\nI prioritize clean, maintainable code, accessibility, performance, and consistency across devices. Whether you need a complete frontend application, a custom website interface, or help implementing a specific feature, I can work within your project's requirements and existing technology stack."],
  ["Can you build WordPress websites?", "Absolutely. I build WordPress websites that balance professional design, reliable functionality, and straightforward content management.\n\nMy WordPress services include custom website development, theme customization, page builder implementation, plugin integration, content management setup, website redesign, performance improvements, and troubleshooting.\n\nI also focus on making websites practical for their owners. That means structuring pages and editing tools so you can update text, replace images, publish content, and manage everyday changes without relying on a developer for every small adjustment.\n\nWhether you're launching a new WordPress website or improving an existing one, my goal is to deliver a flexible, scalable solution that supports your business."],
  ["Can you build an online store?", "Yes. I design and develop e-commerce websites that make it easier for businesses to showcase products, manage their stores, and give customers a smooth shopping experience.\n\nMy e-commerce services include WooCommerce store development, product page design, shopping cart and checkout configuration, payment gateway integration, shipping settings, product categories, and mobile-friendly storefronts.\n\nI pay particular attention to product presentation, clear navigation, checkout usability, website performance, and responsive design.\n\nWhether you're starting a new online store or improving an existing one, I can help create a shopping experience designed to build customer confidence and support sales."],
  ["Do you build landing pages and business websites?", "Yes. Not every project requires a large website. Sometimes, a well-designed single page is exactly what a business needs to communicate its offer and encourage visitors to take action.\n\nI design and develop landing pages, promotional pages, service pages, product pages, portfolio pages, personal websites, and multi-page business websites.\n\nEach page is built with a clear purpose, thoughtful content hierarchy, responsive design, and strategically placed calls to action.\n\nWhether your goal is to generate leads, promote a service, introduce a product, collect inquiries, or establish a professional online presence, I create pages that help visitors understand your value and take the next step."],
  ["Will my website be fast and work well on mobile?", "Yes. Responsive design and performance are fundamental parts of my development approach, not optional extras.\n\nI build websites that adapt to different screen sizes, including smartphones, tablets, laptops, and desktop computers. I also pay attention to page loading speed, image optimization, efficient code, layout stability, and smooth navigation.\n\nWhere applicable, I evaluate performance using tools such as Google PageSpeed Insights and Lighthouse to identify areas for improvement.\n\nMy goal is to create websites that feel fast, accessible, and easy to use. Actual performance scores may vary depending on hosting, third-party integrations, content, and other technical factors."],
  ["Do you provide SEO services?", "Yes. I implement foundational and technical SEO best practices to help search engines understand your website and make your content easier for potential customers to discover.\n\nMy SEO-related services include optimizing page titles and meta descriptions, improving heading structures, implementing semantic HTML, creating search-friendly URLs, adding image alt text, improving mobile usability, and addressing technical performance issues.\n\nFor WordPress websites, I can also configure SEO plugins, XML sitemaps, and relevant indexing settings.\n\nWhile SEO involves ongoing content development, competition analysis, and search strategy beyond website development, I make sure the technical foundation supports long-term search visibility. SEO improvements help create better conditions for search performance, but no developer can guarantee specific Google rankings."],
  ["Can you improve my existing website?", "Definitely. You don't always need to start over to get better results from your website.\n\nI work on existing websites that need a visual refresh, improved responsiveness, cleaner layouts, better navigation, additional functionality, faster loading times, or technical fixes.\n\nMy website improvement services can include redesigning outdated pages, resolving layout issues, fixing frontend bugs, improving WordPress functionality, updating content sections, optimizing performance, and implementing new features.\n\nBefore making changes, I assess the existing website to understand what's working, what needs improvement, and whether a focused update or a more comprehensive redesign is the better solution. The priority is to preserve what already works while making meaningful improvements to the overall experience."],
  ["What is your process and timeline?", "My process is structured to keep projects clear, collaborative, and aligned with your goals from beginning to end.\n\nI typically begin by understanding your business, target audience, project requirements, and the problem your website needs to solve. From there, the project moves through planning, design or design review, development, responsive testing, revisions, and launch preparation.\n\nTimelines depend on the scope and complexity of the work. A single landing page may require considerably less time than a custom multi-page website, WordPress platform, or e-commerce store with advanced functionality.\n\nBefore development begins, we'll discuss the deliverables, estimated timeline, project milestones, and any materials needed from you. I prioritize realistic expectations, clear communication, and quality rather than rushing a project at the expense of usability or reliability."],
  ["What does a website cost? Is support available?", "Project pricing depends on several factors, including the number of pages, design complexity, required features, integrations, platform, and level of customization. A simple landing page will generally have different requirements from a fully customized business website or an e-commerce store.\n\nI provide project-based estimates after reviewing your requirements so you understand what is included before work begins. Any additional costs, such as hosting, domain registration, premium plugins, or third-party subscriptions, can also be identified during planning.\n\nBeyond development, I can assist with website updates, content changes, bug fixes, performance improvements, WordPress maintenance, and additional features through separately agreed support arrangements.\n\nMy goal is not simply to deliver a website and disappear. It's to build a reliable digital foundation that can continue supporting your business as your needs evolve."],
];

function persist() {
  if (!database) return;
  mkdirSync(dirname(databasePath), { recursive: true, mode: 0o700 });
  const temporaryPath = `${databasePath}.${process.pid}.tmp`;
  const file = openSync(temporaryPath, 'w', 0o600);
  try {
    writeFileSync(file, Buffer.from(database.export()));
    fsyncSync(file);
  } finally {
    closeSync(file);
  }
  renameSync(temporaryPath, databasePath);
  diskSignature = readDiskSignature();
}

export function all(sql, params = []) {
  syncFromDisk();
  const statement = database.prepare(sql);
  const rows = [];
  try {
    if (params.length) statement.bind(params);
    while (statement.step()) rows.push(statement.getAsObject());
  } finally {
    statement.free();
  }
  return rows;
}

export function one(sql, params = []) {
  return all(sql, params)[0] ?? null;
}

export function run(sql, params = []) {
  syncFromDisk();
  database.run(sql, params);
  const result = { changes: database.getRowsModified() };
  if (!transactionDepth) persist();
  return result;
}

export function transaction(callback) {
  syncFromDisk();
  database.run('BEGIN IMMEDIATE');
  transactionDepth += 1;
  try {
    const result = callback();
    database.run('COMMIT');
    transactionDepth -= 1;
    if (!transactionDepth) persist();
    return result;
  } catch (error) {
    database.run('ROLLBACK');
    transactionDepth -= 1;
    throw error;
  }
}

export function logActivity(actorId, action, entityType, entityId = '', summary = '') {
  run(
    'INSERT INTO activity_log (id, actor_id, action, entity_type, entity_id, summary, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [randomUUID(), actorId || null, action, entityType, entityId, summary.slice(0, 220), now()],
  );
}

function saveSetting(key, value) {
  run(
    `INSERT INTO site_settings (key, value_json, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO NOTHING`,
    [key, JSON.stringify(value), now()],
  );
}

function seedDefaults() {
  saveSetting('profile', {
    brandName: 'codecSTUDIO',
    ownerName: 'Emmanuel',
    role: 'Frontend Engineer · Web Developer · WordPress Developer · Website Designer',
    bio: '',
    location: '',
    email: '',
    socials: [],
    resumeUrl: '',
  });
  saveSetting('homepage', {
    eyebrow: 'Web design · Frontend · WordPress',
    title: 'I design websites.',
    titleAccent: 'Then I build them.',
    description: 'I help businesses, startups, and ambitious brands turn their ideas into powerful digital experiences. From custom WordPress websites and e-commerce stores to responsive, high-performing web interfaces, I combine thoughtful design with clean development to create websites that **stand out, build trust, and turn visitors into customers.**',
    primaryAction: 'Start a Project',
    secondaryAction: 'View My Work',
    aboutHeading: 'Websites that look exceptional, perform',
    aboutAccent: 'flawlessly, and drive results.',
    aboutBody: 'I’m Emmanuel, a web developer and frontend engineer who helps businesses and brands turn their ideas into fast, modern, and conversion-focused websites.\n\nI bring together thoughtful design, clean code, and WordPress expertise to create digital experiences that go beyond aesthetics. Every website I build is designed to engage visitors, strengthen credibility, support business growth, and remain easy to manage.\n\nFrom concept to launch, I focus on delivering websites that don’t just look good but work harder for the people and businesses behind them.',
    closingHeading: 'Tell me about the site you need.',
    processSteps: [
      { title: 'Plan', copy: 'First we work out what the site needs to do, who it is for, and what content it needs.' },
      { title: 'Design', copy: 'Then we settle the page structure and visual direction before development starts.' },
      { title: 'Build', copy: 'I build the responsive frontend and WordPress setup, then check the site on real screen sizes.' },
      { title: 'Launch', copy: 'We publish the finished site, check the final details, and make sure you are ready to move forward.' },
    ],
  });
  saveSetting('seo', {
    title: 'Web Designer & WordPress Developer — codecSTUDIO',
    description: 'Web design, WordPress development and frontend engineering for businesses, startups and brands. Fast, responsive websites built to earn trust and enquiries.',
    canonicalUrl: '',
    socialImage: '',
  });
  saveSetting('features', {
    chatbotEnabled: true,
    chatbotWelcome: 'Ask about services, the process, or starting a project. Answers use information published on this site.',
    paymentsEnabled: false,
    paymentsProvider: '',
    paymentsCurrency: '',
    paymentsOffer: '',
    termsEnabled: false,
    responseTime: '',
  });
  saveSetting('privacy', {
    title: 'Privacy notice',
    body: 'This site stores contact form submissions so the owner can respond to project enquiries. Submitted details are retained in the site database until they are no longer needed and are deleted by the site owner. The optional site assistant answers from published site information and configured FAQs; saved conversation history stays in the visitor’s browser, not the site database. If OpenAI-powered replies are enabled, chat messages and recent conversation context are sent to OpenAI to generate answers; the separate name and email fields are not included. If email notifications are configured, enquiry details are also sent to the configured inbox. Update this notice to match your hosting, retention, and email practices before launch.',
  });

  if (!one('SELECT id FROM services LIMIT 1')) {
    const serviceSeeds: Array<[string, string, string, string, string, number]> = [
      ['Website design', 'website-design', 'Page layouts and visual direction shaped around your brand, content, and audience.', 'Visual direction, site structure, responsive layouts', 'Discuss website design', 0],
      ['Frontend engineering', 'frontend-engineering', 'Responsive frontend builds, with accessibility and interaction details handled throughout.', 'React development, responsive interfaces, accessibility', 'Discuss frontend engineering', 1],
      ['WordPress development', 'wordpress-development', 'Custom WordPress themes and editing tools set up around the content your team manages.', 'Custom themes, editor setup, content structure', 'Discuss WordPress', 2],
      ['Custom web development', 'custom-web-development', 'Custom features and integrations when off-the-shelf plugins do not fit the job.', 'Custom features, integrations, tailored components', 'Discuss custom development', 3],
      ['Ecommerce development', 'ecommerce-development', 'Online stores with clear product discovery, smooth checkout, and straightforward order management.', 'WooCommerce, product catalogs, checkout flows', 'Discuss ecommerce development', 4],
      ['App development', 'app-development', 'Mobile apps with clear interfaces and reliable interactions for everyday use.', 'iOS and Android, app interfaces, API integration', 'Discuss app development', 5],
    ];
    transaction(() => {
      for (const [title, slug, summary, details, ctaText, sortOrder] of serviceSeeds) {
        run(
          `INSERT INTO services (id, title, slug, summary, description, details_json, cta_text, available, visible, sort_order, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?, ?)`,
          [randomUUID(), title, slug, summary, summary, JSON.stringify(details.split(', ')), ctaText, sortOrder, now(), now()],
        );
      }
    });
  }

  if (!one('SELECT id FROM chatbot_faqs LIMIT 1')) {
    transaction(() => {
      starterFaqs.forEach(([question, answer], index) => run(
        'INSERT INTO chatbot_faqs (id, question, answer, published, sort_order, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?, ?)',
        [randomUUID(), question, answer, index, now(), now()],
      ));
    });
  }
}

function seedDemoProjects() {
  if (one('SELECT id FROM projects LIMIT 1')) return;
  const demos = [
    {
      title: 'KIN — A quieter kind of commerce',
      slug: 'kin-homeware-commerce-concept',
      summary: 'An independent storefront concept for considered homeware, built around tactile product photography, calm editorial copy, and a clear path to purchase.',
      coverImage: '/assets/project-demo-kin.svg',
      coverAlt: 'Concept storefront for KIN homeware with a warm product-led layout',
      projectType: 'E-commerce concept',
      services: ['Website design', 'Ecommerce development'],
      technologies: ['Responsive design', 'Product storytelling', 'Storefront UX'],
      problem: 'This independent design concept explores how a small homeware brand can feel considered and distinctive without making the shopping experience harder to use.',
      approach: 'The page pairs a restrained editorial introduction with clear product categories, useful shopping details, and a compact featured collection.',
      decisions: 'Warm neutrals and a single terracotta accent keep the product imagery in focus. Product cards show price and availability at a glance, with generous spacing for browsing.',
      deliverables: 'A responsive storefront direction, product discovery layout, editorial campaign area, and reusable collection cards.',
      outcome: 'A portfolio concept that demonstrates an approachable, conversion-aware storefront design. This is a self-initiated concept, not commissioned client work.',
      contentBlocks: [
        { id: 'kin-story', type: 'heading', level: 2, text: 'A storefront with room to breathe' },
        { id: 'kin-copy', type: 'text', text: 'The concept gives the collection space to speak. Clear category links and product details stay close to the imagery, so the visual identity and the shopping flow work together.' },
        { id: 'kin-note', type: 'callout', title: 'Design focus', text: 'Make the products feel special while keeping discovery, pricing, and the next step clear.' },
      ],
      featured: 1,
      sortOrder: 0,
      seoTitle: 'KIN Homeware Storefront — E-commerce Concept',
      seoDescription: 'A self-initiated homeware storefront concept exploring calm product storytelling and a clear shopping experience.',
    },
    {
      title: 'Orbit — A clearer product launch',
      slug: 'orbit-product-website-concept',
      summary: 'A landing page concept for a digital product, translating a complex offer into a focused story with clear product cues and a confident next step.',
      coverImage: '/assets/project-demo-orbit.svg',
      coverAlt: 'Concept landing page for Orbit with a dark navigation bar and bright blue product preview',
      projectType: 'Product website concept',
      services: ['Website design', 'Frontend engineering'],
      technologies: ['Responsive design', 'Product messaging', 'Interface design'],
      problem: 'This independent concept looks at how a growing software product can explain its value quickly and give visitors a useful first action.',
      approach: 'The layout uses a direct headline, a concise product explanation, a simple interface preview, and a short sequence of supporting benefits.',
      decisions: 'A strong typographic hierarchy keeps the first screen focused. The product preview adds context, while repeated calls to action make the page easy to navigate.',
      deliverables: 'A responsive product landing page direction, interface preview, feature section, and reusable content rhythm.',
      outcome: 'A self-initiated portfolio concept showing a clear product story from the first headline through the supporting details. It is not commissioned client work.',
      contentBlocks: [
        { id: 'orbit-story', type: 'heading', level: 2, text: 'Explain the product in one clear view' },
        { id: 'orbit-copy', type: 'text', text: 'Orbit is a fictional product used to explore a straightforward launch page. The design starts with the main user benefit, then shows enough of the product interface to make that promise tangible.' },
        { id: 'orbit-points', type: 'list', ordered: false, items: ['Lead with the product value', 'Show the interface in context', 'Keep the primary action easy to find'] },
      ],
      featured: 1,
      sortOrder: 1,
      seoTitle: 'Orbit Product Website — Landing Page Concept',
      seoDescription: 'A self-initiated product landing page concept focused on clear messaging, useful interface previews, and a direct call to action.',
    },
  ];
  const timestamp = now();
  transaction(() => {
    for (const project of demos) {
      run(
        `INSERT INTO projects (
          id, title, slug, summary, client_label, client_approved, cover_image, cover_alt, gallery_json, video_url,
          project_type, services_json, technologies_json, featured, problem, approach, decisions, deliverables, outcome,
          live_url, source_url, seo_title, seo_description, canonical_url, social_image, status, sort_order,
          created_at, updated_at, published_at, content_blocks_json
        ) VALUES (?, ?, ?, ?, '', 0, ?, ?, '[]', '', ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '', ?, ?, '', ?, 'published', ?, ?, ?, ?, ?)` ,
        [randomUUID(), project.title, project.slug, project.summary, project.coverImage, project.coverAlt,
          project.projectType, JSON.stringify(project.services), JSON.stringify(project.technologies), project.featured,
          project.problem, project.approach, project.decisions, project.deliverables, project.outcome,
          project.seoTitle, project.seoDescription, project.coverImage, project.sortOrder, timestamp, timestamp, timestamp,
          JSON.stringify(project.contentBlocks)],
      );
    }
  });
}

function refreshStarterProfileOwner() {
  const row = one('SELECT value_json FROM site_settings WHERE key = ?', ['profile']);
  if (!row) return;
  let profile;
  try { profile = JSON.parse(row.value_json); } catch { return; }
  let changed = false;
  if (!profile.ownerName) { profile.ownerName = 'Emmanuel'; changed = true; }
  if (profile.role === 'Web developer · Frontend engineer · WordPress developer · Website designer') {
    profile.role = 'Frontend Engineer · Web Developer · WordPress Developer · Website Designer';
    changed = true;
  }
  if (changed) run('UPDATE site_settings SET value_json = ?, updated_at = ? WHERE key = ?', [JSON.stringify(profile), now(), 'profile']);
}

function refreshStarterHomepageCopy() {
  const row = one('SELECT value_json FROM site_settings WHERE key = ?', ['homepage']);
  if (!row) return;
  let homepage;
  try { homepage = JSON.parse(row.value_json); } catch { return; }
  const replacements = {
    eyebrow: ['WEB DESIGN / FRONTEND / WORDPRESS', 'Web design · Frontend · WordPress'],
    title: ['Design and code.', 'I design websites.'],
    titleAccent: ['In the same hands.', 'Then I build them.'],
    description: [[
      'I design the experience, build the frontend, and shape the WordPress editing setup—so the site works for its visitors and the people maintaining it.',
      'Web design, frontend development, and WordPress, from first layout to a site your team can update.',
      'I design and build responsive websites from first sketch to launch, combining thoughtful design, polished frontend development, and flexible WordPress tools your team can easily manage.',
      'I create polished, responsive websites that reflect your brand, guide visitors to what they need, and make it easy to get in touch.',
      'I turn your ideas into polished, responsive websites that feel true to your brand. Each page is shaped around your audience, making information easy to find, the experience enjoyable to use, and the next step clear.',
      'I turn your ideas into polished, responsive websites that feel true to your brand.',
      'Hi, I’m Emmanuel. I design and build engaging websites, pairing thoughtful visuals with intuitive experiences that help businesses connect with their audience.',
      'I enjoy turning your ideas into a website that feels true to your business and is easy to use. I pay attention to the details and make it simple for visitors to find what they need.',
      'I build modern, responsive, and user-friendly digital experiences that combine clean design with seamless functionality. Passionate about turning ideas into impactful websites, I focus on creating solutions that look great, perform smoothly, and deliver real value.',
    ], 'I help businesses, startups, and ambitious brands turn their ideas into powerful digital experiences. From custom WordPress websites and e-commerce stores to responsive, high-performing web interfaces, I combine thoughtful design with clean development to create websites that **stand out, build trust, and turn visitors into customers.**'],
    primaryAction: [['Start a project', 'Hire Me Now', 'Let’s Work Together'], 'Start a Project'],
    secondaryAction: [['Explore the services', 'Explore services'], 'View My Work'],
    aboutHeading: [['Good design should', 'Design should work', 'Websites that look exceptional, perform flawlessly, and drive', 'Websites that look exceptional,'], 'Websites that look exceptional, perform'],
    aboutAccent: [['survive the build.', 'all the way through.', 'results.', 'perform flawlessly, and drive results.'], 'flawlessly, and drive results.'],
    aboutBody: [[
      'I work across web design, frontend engineering, and WordPress. Keeping those disciplines close means the visual direction carries through to the code and the content tools behind it.',
      'I work across website design, frontend development, and WordPress. That means the visuals, the build, and the editing tools are planned together.',
    ], 'I’m Emmanuel, a web developer and frontend engineer who helps businesses and brands turn their ideas into fast, modern, and conversion-focused websites.\n\nI bring together thoughtful design, clean code, and WordPress expertise to create digital experiences that go beyond aesthetics. Every website I build is designed to engage visitors, strengthen credibility, support business growth, and remain easy to manage.\n\nFrom concept to launch, I focus on delivering websites that don’t just look good but work harder for the people and businesses behind them.'],
    closingHeading: ['Have a site in mind? Let’s talk.', 'Tell me about the site you need.'],
  };
  let changed = false;
  for (const [key, [previous, updated]] of Object.entries(replacements)) {
    const previousValues = Array.isArray(previous) ? previous : [previous];
    if (previousValues.includes(homepage[key])) { homepage[key] = updated; changed = true; }
  }
  const previousSteps = [
    ['Get clear', 'Align on your audience, goals, content, and what a successful launch needs to do.'],
    ['Shape the experience', 'Turn the brief into a clear structure and a visual direction that feels like your brand.'],
    ['Build and refine', 'Bring the design to life, test the details, and get ready to launch.'],
  ];
  const refinedSteps = [
    ['Plan', 'First we work out what the site needs to do, who it is for, and what content it needs.'],
    ['Design', 'Then we settle the page structure and visual direction before development starts.'],
    ['Build', 'I build the responsive frontend and WordPress setup, then check the site on real screen sizes.'],
  ];
  const previousRefinedSteps = [
    ['Plan', 'Set the audience, scope, and content before the visuals and code are in motion.'],
    ['Design', 'Set the structure and visual direction around what visitors need to do.'],
    ['Build', 'Develop the site, check responsive details, and make content straightforward to update.'],
  ];
  const currentStarterSteps = [
    ['Start with context', 'Talk through the audience, goals, content, and constraints. First, understand what the site needs to do.'],
    ['Map the experience', 'Set the page structure and visual direction so the design and build solve the same problem.'],
    ['Build and hand off', 'Develop responsive layouts, check the details across screen sizes, and make editing straightforward.'],
  ];
  if (Array.isArray(homepage.processSteps)) {
    homepage.processSteps = homepage.processSteps.map((step, index) => {
      const [previousTitle, previousCopy] = previousSteps[index] || [];
      const [currentTitle, currentCopy] = currentStarterSteps[index] || [];
      const [refinedTitle, refinedCopy] = previousRefinedSteps[index] || [];
      if ((step.title === previousTitle && step.copy === previousCopy) || (step.title === currentTitle && step.copy === currentCopy) || (step.title === refinedTitle && step.copy === refinedCopy)) { changed = true; return { ...step, title: refinedSteps[index][0], copy: refinedSteps[index][1] }; }
      return step;
    });
    const launchCopy = 'We publish the finished site, check the final details, and make sure you are ready to move forward.';
    const knownStarterVersions = [previousSteps, refinedSteps, previousRefinedSteps, currentStarterSteps];
    const isUneditedStarterProcess = knownStarterVersions.some((steps) =>
      homepage.processSteps.length === steps.length && steps.every(([title, copy], index) =>
        homepage.processSteps[index]?.title === title && homepage.processSteps[index]?.copy === copy));
    if (isUneditedStarterProcess) {
      homepage.processSteps = [
        ...refinedSteps.map(([title, copy]) => ({ title, copy })),
        { title: 'Launch', copy: launchCopy },
      ];
      changed = true;
    }
  }
  if (changed) run('UPDATE site_settings SET value_json = ?, updated_at = ? WHERE key = ?', [JSON.stringify(homepage), now(), 'homepage']);
}

function refreshStarterServiceCopy() {
  const updates = {
    'website-design': {
      old: 'A clear visual direction and page structure, shaped around the people your website needs to reach.',
      summary: 'Page layouts and visual direction shaped around your brand, content, and audience.',
      oldDetails: ['Visual direction', 'page structure', 'responsive design'],
      details: ['Visual direction', 'site structure', 'responsive layouts'],
      oldCta: 'Discuss a website', cta: 'Discuss website design',
    },
    'frontend-engineering': {
      summary: 'Responsive frontend builds, with accessibility and interaction details handled throughout.',
      oldDetails: ['React development', 'responsive interfaces', 'accessibility'],
      details: ['React development', 'responsive interfaces', 'accessibility'],
      oldCta: 'Discuss a frontend build', cta: 'Discuss frontend engineering',
    },
    'wordpress-development': {
      old: 'A custom WordPress build with an editing experience that makes sense for the people using it.',
      summary: 'Custom WordPress themes and editing tools set up around the content your team manages.',
      oldDetails: ['Custom themes', 'block editing', 'content setup'],
      details: ['Custom themes', 'editor setup', 'content structure'],
      oldCta: 'Discuss WordPress', cta: 'Discuss WordPress',
    },
    'custom-web-development': {
      old: 'Purpose-built features and integrations for the parts of your site that need their own solution.',
      summary: 'Custom features and integrations when off-the-shelf plugins do not fit the job.',
      oldDetails: ['Custom features', 'integrations', 'ongoing improvements'],
      details: ['Custom features', 'integrations', 'tailored components'],
      oldCta: 'Discuss custom development', cta: 'Discuss custom development',
    },
  };
  transaction(() => {
    for (const service of all('SELECT * FROM services')) {
      const update = updates[service.slug];
      if (!update) continue;
      let summary = service.summary;
      let description = service.description;
      let details = [];
      let cta = service.cta_text;
      try { details = JSON.parse(service.details_json || '[]'); } catch { details = []; }
      let changed = false;
      if (summary === update.old) { summary = update.summary; changed = true; }
      if (description === update.old) { description = update.summary; changed = true; }
      if (JSON.stringify(details) === JSON.stringify(update.oldDetails)) { details = update.details; changed = true; }
      if (cta === update.oldCta && update.cta !== update.oldCta) { cta = update.cta; changed = true; }
      if (changed) run('UPDATE services SET summary = ?, description = ?, details_json = ?, cta_text = ?, updated_at = ? WHERE id = ?', [summary, description, JSON.stringify(details), cta, now(), service.id]);
    }
    const additionalServices: Array<[string, string, string, string, string, number]> = [
      ['Ecommerce development', 'ecommerce-development', 'Online stores with clear product discovery, smooth checkout, and straightforward order management.', 'WooCommerce, product catalogs, checkout flows', 'Discuss ecommerce development', 4],
      ['App development', 'app-development', 'Mobile apps with clear interfaces and reliable interactions for everyday use.', 'iOS and Android, app interfaces, API integration', 'Discuss app development', 5],
    ];
    for (const [title, slug, summary, details, ctaText, sortOrder] of additionalServices) {
      if (one('SELECT id FROM services WHERE slug = ?', [slug])) continue;
      run(
        `INSERT INTO services (id, title, slug, summary, description, details_json, cta_text, available, visible, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?, ?)`,
        [randomUUID(), title, slug, summary, summary, JSON.stringify(details.split(', ')), ctaText, sortOrder, now(), now()],
      );
    }
    const faq = one('SELECT id, answer FROM chatbot_faqs WHERE question = ?', ['What services do you offer?']);
    const previousFaqAnswer = 'Website design, frontend engineering, WordPress development, and custom web development. Tell us what you need and we can discuss a suitable next step.';
    if (faq?.answer === previousFaqAnswer) {
      run('UPDATE chatbot_faqs SET answer = ?, updated_at = ? WHERE id = ?', ['Website design, frontend engineering, WordPress development, ecommerce development, app development, and custom web development. Tell us what you need and we can discuss a suitable next step.', now(), faq.id]);
    }
  });
}

function refreshStarterFaqs() {
  const previousDefaultFaqs: Array<[string, string]> = [
    ['What services do you offer?', 'Website design, frontend engineering, WordPress development, ecommerce development, app development, and custom web development. Tell us what you need and we can discuss a suitable next step.'],
    ['How do I start a project?', 'Send an enquiry with a short description of your goals, what you already have, and what you would like help with.'],
    ['Can you share your rates or timeline?', 'Rates and timelines are not published on this site. Share a project outline through the enquiry form to discuss scope.'],
  ];
  const previousExpandedStarterFaqs: Array<[string, string]> = [
    ['What kind of websites do you build?', 'I design and develop modern, responsive websites for businesses, startups, brands, and individuals. Whether you need a landing page, business website, portfolio, or custom WordPress solution, I focus on creating something that looks great, works smoothly, and supports your goals.'],
    ['Can you handle both the design and development?', 'Absolutely. I work across website design, frontend development, and WordPress, so I can take your project from the initial concept to a fully functional website. This keeps the design and development aligned from start to finish.'],
    ['Will my website work well on mobile devices?', 'Yes. Every website I build is designed to adapt seamlessly across desktops, tablets, and smartphones. I prioritize responsive layouts, intuitive navigation, and consistent usability across screen sizes.'],
    ['Can I update my website myself after launch?', 'Definitely. If your website is built with WordPress, I can make it easy for you to update content, images, and pages without touching code. The goal is to give you a website you can confidently manage.'],
    ['Can you redesign or improve my existing website?', 'Yes. If your current website feels outdated, loads slowly, or is not delivering the experience you want, I can help improve its design, functionality, responsiveness, and overall usability.'],
    ['How long does it take to build a website?', 'It depends on the project’s size, complexity, and requirements. A simple landing page typically takes less time than a multi-page website or custom development project. I’ll provide a realistic timeline once we discuss your needs.'],
    ['Do you build websites with SEO in mind?', 'Yes. I follow foundational technical SEO practices, including semantic HTML, responsive design, clear page structures, and performance optimization. These help make your website more accessible to both visitors and search engines.'],
    ['How much does a website cost?', 'Pricing depends on the scope, features, and complexity of your project. Rather than offering a one-size-fits-all solution, I provide a quote based on what you actually need.'],
    ['What do you need from me to get started?', 'A clear idea of your business, goals, target audience, and the features you need is a great starting point. If you already have branding, content, or design references, those are helpful too. If not, we can work through the details together.'],
    ['How do we start working together?', 'Simply reach out with a brief description of your project. We’ll discuss your goals, requirements, and expectations, then determine the best approach to bring your idea to life.'],
  ];
  const previousShortStarterFaqs: Array<[string, string]> = [
    ['What kind of websites do you build?', 'I design and develop responsive websites for businesses, startups, brands, and individuals—from landing pages and portfolios to business websites and custom WordPress projects.'],
    ['Can I update my website myself after launch?', 'Yes. For WordPress sites, I set up the editing experience so you can update pages, text, and images without touching code.'],
    ['Can you improve or redesign my existing website?', 'Yes. I can refresh the design, improve usability and responsiveness, and address slow or difficult parts of your current site.'],
    ['How long does a website take to build?', 'It depends on the project’s scope and complexity. Once we discuss what you need, I’ll share a realistic timeline before work begins.'],
    ['Do you build websites with SEO in mind?', 'Yes. I use semantic HTML, clear page structures, responsive layouts, and performance best practices as a foundation for SEO.'],
    ['How much does a website cost?', 'Every project is different. I’ll provide a quote based on the scope, features, and complexity, so you know what’s included before we begin.'],
    ['How do we get started?', 'Send me a short note about your goals, audience, and what you need. Branding, content, and references are helpful, but we can work through the details together if you’re still figuring them out.'],
  ];
  const previousCurrentStarterFaqs: Array<[string, string]> = [
    ['What kind of websites do you build?', 'I build responsive websites for businesses, startups, brands, and individuals, including landing pages, portfolios, business sites, and custom WordPress projects.'],
    ['Can you handle both the design and development?', 'Yes. I can take a project from its first design ideas through frontend development and a finished, working website.'],
    ['Will my website work well on mobile devices?', 'Yes. I design and check each site for clear navigation and a smooth experience on phones, tablets, and desktop screens.'],
    ['Can I update my website myself after launch?', 'For WordPress sites, I can set up an editor that lets you update pages, text, and images without writing code.'],
    ['Can you improve or redesign my existing website?', 'Yes. I can refresh the design, improve usability and mobile layouts, and address performance or feature issues.'],
    ['How long does it take to build a website?', 'Timing depends on the scope and features. After we discuss your needs, I’ll give you a realistic schedule before work begins.'],
    ['Do you build websites with SEO in mind?', 'Yes. I use semantic markup, clear page structure, responsive layouts, and performance best practices as a strong SEO foundation.'],
    ['How much does a website cost?', 'I’ll prepare a quote based on your project’s scope, features, and complexity, with the work clearly outlined before we begin.'],
    ['What do you need from me to get started?', 'A few details about your goals, audience, and required features are enough to start. Branding, content, and examples are helpful if you have them.'],
    ['How do we start working together?', 'Send me a short note about your project. We’ll talk through your goals and agree on a practical next step.'],
  ];
  const currentFaqs = all('SELECT question, answer FROM chatbot_faqs ORDER BY sort_order, question');
  const knownStarterVersions = [previousDefaultFaqs, previousExpandedStarterFaqs, previousShortStarterFaqs, previousCurrentStarterFaqs];
  const isUneditedStarterFaqs = knownStarterVersions.some((version) =>
    currentFaqs.length === version.length && version.every(([question, answer], index) =>
      currentFaqs[index]?.question === question && currentFaqs[index]?.answer === answer));
  if (!isUneditedStarterFaqs) return;

  transaction(() => {
    run('DELETE FROM chatbot_faqs');
    starterFaqs.forEach(([question, answer], index) => run(
      'INSERT INTO chatbot_faqs (id, question, answer, published, sort_order, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?, ?)',
      [randomUUID(), question, answer, index, now(), now()],
    ));
  });
}

function refreshStarterFaqQuestions() {
  const previousQuestions = [
    'What web design and development services do you offer?',
    'Do you offer custom frontend development?',
    'Can you design and develop WordPress websites?',
    'Can you build e-commerce websites and online stores?',
    'Do you build landing pages, individual web pages, and business websites?',
    'Will my website be responsive, fast, and optimized for performance?',
    'Do you provide SEO services and search engine optimization?',
    'Can you redesign, fix, or improve an existing website?',
    'What is your development process, and how long does a project take?',
    'How much does a website cost, and do you offer support after launch?',
  ];
  const changed = previousQuestions
    .map((previousQuestion, index) => {
      const current = one('SELECT id, answer FROM chatbot_faqs WHERE question = ?', [previousQuestion]);
      if (!current || current.answer !== starterFaqs[index][1]) return null;
      return { id: current.id, question: starterFaqs[index][0] };
    })
    .filter(Boolean);
  if (!changed.length) return;

  transaction(() => {
    for (const item of changed) {
      run('UPDATE chatbot_faqs SET question = ?, updated_at = ? WHERE id = ?', [item.question, now(), item.id]);
    }
  });
}

// Moves the original starter title and description to the current defaults.
// A title or description edited in the admin is left exactly as it is.
function refreshStarterSeo() {
  const row = one('SELECT value_json FROM site_settings WHERE key = ?', ['seo']);
  if (!row) return;
  let seo;
  try { seo = JSON.parse(row.value_json); } catch { return; }
  const next = { ...seo };
  if (seo.title === 'codecSTUDIO — Web Design, Development & WordPress') next.title = 'Web Designer & WordPress Developer — codecSTUDIO';
  if (seo.description === 'Thoughtful websites designed around your brand and built for the real world.') next.description = 'Web design, WordPress development and frontend engineering for businesses, startups and brands. Fast, responsive websites built to earn trust and enquiries.';
  if (next.title === seo.title && next.description === seo.description) return;
  run('UPDATE site_settings SET value_json = ? WHERE key = ?', [JSON.stringify(next), 'seo']);
}

export async function initializeDatabase() {
  mkdirSync(dirname(databasePath), { recursive: true, mode: 0o700 });
  SQL = await initSqlJs({ locateFile: (file) => fileURLToPath(new URL(`../node_modules/sql.js/dist/${file}`, import.meta.url)) });
  const savedBytes = existsSync(databasePath) ? readFileSync(databasePath) : undefined;
  openDatabase(savedBytes);
  diskSignature = readDiskSignature();
  database.run('CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');

  const { readdirSync, readFileSync: readText } = await import('node:fs');
  const migrations = readdirSync(new URL('./migrations/', import.meta.url)).filter((name) => name.endsWith('.sql')).sort();
  for (const migration of migrations) {
    if (one('SELECT version FROM schema_migrations WHERE version = ?', [migration])) continue;
    const sql = readText(new URL(`./migrations/${migration}`, import.meta.url), 'utf8');
    transaction(() => {
      database.exec(sql);
      run('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)', [migration, now()]);
    });
  }
  seedDefaults();
  seedDemoProjects();
  refreshStarterProfileOwner();
  refreshStarterHomepageCopy();
  refreshStarterSeo();
  refreshStarterServiceCopy();
  refreshStarterFaqs();
  refreshStarterFaqQuestions();
  persist();
  return database;
}

export function closeDatabase() {
  // Every change is already saved as it happens; saving again here could
  // overwrite newer data written by another process.
  database?.close();
  database = undefined;
}

export function getDatabasePath() {
  return databasePath;
}
