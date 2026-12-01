// Search metadata shared by the browser app and the server, so the title,
// description and structured data a crawler receives in the first HTML response
// are the same ones the app sets after it loads.

export const DEFAULT_HOME_TITLE = 'Web Designer & WordPress Developer';
export const DEFAULT_HOME_DESCRIPTION = 'Web design, WordPress development and frontend engineering for businesses, startups and brands. Fast, responsive websites built to earn trust and enquiries.';

/** Markdown and whitespace removed, cut at a word boundary near `max` characters. */
export function plainSummary(value: unknown, max = 158): string {
  const text = String(value || '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_`#>]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length <= max) return text;
  const firstSentence = text.match(/^.{60,}?[.!?](?=\s)/)?.[0];
  if (firstSentence && firstSentence.length <= max) return firstSentence;
  const cut = text.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), 60)).replace(/[\s,;:—–-]+$/, '')}…`;
}

export function pageTitle(title: string, brand: string): string {
  if (!title) return brand;
  return title.toLowerCase().includes(brand.toLowerCase()) ? title : `${title} — ${brand}`;
}

interface StaticMeta { title: string; description: string }

/** Titles and descriptions for the fixed pages. Returns null for any other path. */
export function staticPageMeta(path: string, content: Record<string, any> = {}): StaticMeta | null {
  const base = defaultStaticMeta(path, content);
  if (!base) return null;
  // Titles and descriptions set in the admin's SEO section win over the built-in ones.
  const custom = content.seo?.pages?.[path] || {};
  return { title: String(custom.title || '').trim() || base.title, description: String(custom.description || '').trim() ? plainSummary(custom.description, 320) : base.description };
}

function defaultStaticMeta(path: string, content: Record<string, any> = {}): StaticMeta | null {
  const profile = content.profile || {};
  const homepage = content.homepage || {};
  const seo = content.seo || {};
  const brand = profile.brandName || 'codecSTUDIO';
  const owner = profile.ownerName || '';
  switch (path) {
    case '/': return {
      title: seo.title || DEFAULT_HOME_TITLE,
      description: plainSummary(seo.description || homepage.description || DEFAULT_HOME_DESCRIPTION),
    };
    case '/projects': return {
      title: 'Web Design & Development Projects',
      description: 'Website design, e-commerce and frontend development projects, with the thinking and decisions behind each build.',
    };
    case '/about': return {
      title: owner ? `About ${owner} — Web Developer & Designer` : 'About — Web Developer & Designer',
      description: plainSummary(profile.bio || homepage.aboutBody || `About ${brand}.`),
    };
    case '/blog': return {
      title: 'Web Design & WordPress Blog',
      description: 'Practical articles on web design, frontend engineering and WordPress, with ideas for building a stronger website.',
    };
    case '/contact': return {
      title: 'Contact — Start a Website Project',
      description: 'Tell me about the website you need. Send a short enquiry about web design, WordPress or frontend development and get a practical next step.',
    };
    case '/book': return {
      title: 'Book a Free Discovery Call',
      description: 'Pick a time for a free video call about your website project. Choose a day, add your details and get a calendar invitation straight away.',
    };
    default: return null;
  }
}

const BREADCRUMB_LABELS: Record<string, string> = { projects: 'Projects', services: 'Services', about: 'About', blog: 'Blog', contact: 'Contact', book: 'Book a call' };

function breadcrumb(baseUrl: string, path: string, leafName = '') {
  const parts = path.split('/').filter(Boolean);
  if (!parts.length || !BREADCRUMB_LABELS[parts[0]]) return null;
  const items = [{ name: 'Home', url: `${baseUrl}/` }, { name: BREADCRUMB_LABELS[parts[0]], url: `${baseUrl}/${parts[0]}` }];
  if (parts.length > 1 && leafName) items.push({ name: leafName, url: `${baseUrl}${path}` });
  return {
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({ '@type': 'ListItem', position: index + 1, name: item.name, item: item.url })),
  };
}

const absolute = (value: string, baseUrl: string) => {
  if (!value) return '';
  try { const url = new URL(value, `${baseUrl}/`); return ['http:', 'https:'].includes(url.protocol) ? url.href : ''; }
  catch { return ''; }
};

interface SchemaInput {
  path: string;
  baseUrl: string;
  content?: Record<string, any>;
  project?: Record<string, any> | null;
  post?: Record<string, any> | null;
}

/**
 * One schema.org graph per page. Only facts already published on the site are
 * used: nothing here invents an address, rating, price or client.
 */
export function buildPageSchema({ path, baseUrl, content = {}, project = null, post = null }: SchemaInput) {
  const profile = content.profile || {};
  const brand = profile.brandName || 'codecSTUDIO';
  const owner = profile.ownerName || '';
  const home = staticPageMeta('/', content);
  const siteId = `${baseUrl}/#website`;
  const ownerId = `${baseUrl}/#owner`;
  const sameAs = (profile.socials || []).map((item) => item?.url).filter(Boolean);
  const services = (content.services || []).filter((service) => service?.title);

  const brandId = `${baseUrl}/#brand`;
  const logoUrl = `${baseUrl}/logo-512.png`;
  const portrait = absolute(profile.photoUrl || '', baseUrl);
  const website = { '@type': 'WebSite', '@id': siteId, url: `${baseUrl}/`, name: brand, alternateName: brand.replace(/([a-z])([A-Z])/g, '$1 $2'), description: home.description, inLanguage: 'en', publisher: { '@id': owner ? brandId : ownerId } };
  // The brand as an organisation with its logo. Search engines use this, together with
  // the site icon, when they show a logo beside the site.
  const brandNode = {
    '@type': 'Organization', '@id': brandId, name: brand, url: `${baseUrl}/`,
    logo: { '@type': 'ImageObject', '@id': `${baseUrl}/#logo`, url: logoUrl, contentUrl: logoUrl, width: 512, height: 512, caption: brand },
    image: { '@id': `${baseUrl}/#logo` },
    ...(profile.email ? { email: profile.email } : {}),
    ...(sameAs.length ? { sameAs } : {}),
    ...(owner ? { founder: { '@id': ownerId } } : {}),
  };
  const ownerNode = {
    '@type': owner ? 'Person' : 'Organization',
    '@id': ownerId,
    name: owner || brand,
    url: `${baseUrl}/`,
    ...(owner && profile.role ? { jobTitle: String(profile.role).split(/\s*[·|,]\s*/).filter(Boolean) } : {}),
    ...(owner ? { worksFor: { '@id': brandId } } : { logo: { '@type': 'ImageObject', url: logoUrl, width: 512, height: 512 } }),
    ...(owner && portrait ? { image: portrait } : {}),
    ...(profile.location ? { address: { '@type': 'PostalAddress', addressLocality: profile.location } } : {}),
    ...(profile.email ? { email: profile.email } : {}),
    ...(sameAs.length ? { sameAs } : {}),
    ...(services.length ? { knowsAbout: services.map((service) => service.title) } : {}),
  };
  const graph: Record<string, any>[] = owner ? [website, brandNode, ownerNode] : [website, ownerNode];
  const pageUrl = `${baseUrl}${path === '/' ? '/' : path}`;
  const serviceNodes = () => services.map((service) => ({
    '@type': 'Service',
    name: service.title,
    ...(service.summary || service.description ? { description: plainSummary(service.summary || service.description, 300) } : {}),
    serviceType: service.title,
    provider: { '@id': ownerId },
    url: `${baseUrl}/#services`,
  }));

  if (path === '/') {
    const faqs = content.chatbot?.enabled ? (content.chatbot.faqs || []).filter((faq) => faq?.question && faq?.answer) : [];
    graph.push({ '@type': 'WebPage', '@id': `${pageUrl}#webpage`, url: pageUrl, name: pageTitle(home.title, brand), description: home.description, isPartOf: { '@id': siteId }, about: { '@id': ownerId } });
    if (faqs.length) graph.push({
      '@type': 'FAQPage',
      '@id': `${pageUrl}#faq`,
      mainEntity: faqs.map((faq) => ({ '@type': 'Question', name: faq.question, acceptedAnswer: { '@type': 'Answer', text: plainSummary(faq.answer, 1200) } })),
    });
  } else if (project) {
    const image = absolute(project.coverImage, baseUrl);
    graph.push({
      '@type': 'CreativeWork',
      '@id': `${pageUrl}#project`,
      name: project.title,
      description: plainSummary(project.summary, 300),
      url: pageUrl,
      creator: { '@id': ownerId },
      isPartOf: { '@id': siteId },
      ...(image ? { image } : {}),
      ...(project.projectType ? { genre: project.projectType } : {}),
      ...(project.publishedAt ? { datePublished: project.publishedAt } : {}),
      ...(project.updatedAt ? { dateModified: project.updatedAt } : {}),
      ...([...(project.services || []), ...(project.technologies || [])].length ? { keywords: [...(project.services || []), ...(project.technologies || [])].join(', ') } : {}),
    });
  } else if (post) {
    const image = absolute(post.coverImage, baseUrl);
    graph.push({
      '@type': 'BlogPosting',
      '@id': `${pageUrl}#article`,
      headline: String(post.title || '').slice(0, 110),
      description: plainSummary(post.excerpt, 300),
      url: pageUrl,
      mainEntityOfPage: pageUrl,
      author: post.author && post.author !== owner ? { '@type': 'Person', name: post.author } : { '@id': ownerId },
      publisher: { '@id': ownerId },
      isPartOf: { '@id': siteId },
      inLanguage: 'en',
      ...(image ? { image } : {}),
      ...(post.publishedAt ? { datePublished: post.publishedAt } : {}),
      ...(post.updatedAt || post.publishedAt ? { dateModified: post.updatedAt || post.publishedAt } : {}),
      ...(post.categories?.length ? { articleSection: post.categories[0] } : {}),
      ...(post.tags?.length ? { keywords: post.tags.join(', ') } : {}),
    });
  } else {
    const meta = staticPageMeta(path, content);
    if (meta) {
      const type = path === '/about' ? 'AboutPage' : path === '/contact' ? 'ContactPage' : path === '/projects' || path === '/blog' ? 'CollectionPage' : 'WebPage';
      graph.push({ '@type': type, '@id': `${pageUrl}#webpage`, url: pageUrl, name: pageTitle(meta.title, brand), description: meta.description, isPartOf: { '@id': siteId }, about: { '@id': ownerId } });
    }
    // Service structured data now lives on the homepage, where the services are listed.
    if (path === '/') graph.push(...serviceNodes());
  }

  const crumbs = breadcrumb(baseUrl, path, project?.title || post?.title || '');
  if (crumbs) graph.push(crumbs);
  return { '@context': 'https://schema.org', '@graph': graph };
}
