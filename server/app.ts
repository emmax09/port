import { getAdminPath, isAdminPath } from './adminPath.ts';
import express from 'express';
import type { Request } from 'express';
import helmet from 'helmet';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApiRouter, getUploadDirectory } from './api.ts';
import { all } from './db.ts';
import { getPublicContent, getPublicPost, getPublicProject, getSetting, mapPost } from './content.ts';
import { buildPageSchema, pageTitle, plainSummary, staticPageMeta } from '../src/seo.ts';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));

export function createApp({ production = process.env.NODE_ENV === 'production', staticDirectory = resolve(root, 'dist') } = {}) {
  const app = express();
  app.disable('x-powered-by');
  if (process.env.TRUST_PROXY === 'true') app.set('trust proxy', 1);
  app.use(helmet({
    contentSecurityPolicy: { directives: {
      defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'], imgSrc: ["'self'", 'data:', 'https:'], connectSrc: ["'self'"],
      frameSrc: ["'self'", 'https://www.youtube-nocookie.com', 'https://player.vimeo.com'],
      objectSrc: ["'none'"], baseUri: ["'self'"], formAction: ["'self'"], frameAncestors: ["'none'"],
    } },
    crossOriginEmbedderPolicy: false,
  }));
  app.use(express.json({ limit: '120kb', strict: true }));
  app.use('/api', createApiRouter());
  // The standalone services page was retired; old links go to the homepage section.
  app.get(['/services', '/services/'], (_req, res) => res.redirect(301, '/#services'));
  app.get('/robots.txt', (req, res) => {
    const baseUrl = getSiteBaseUrl(req);
    // A custom admin address is never listed here: robots.txt is public and would give it away.
    const adminRule = getAdminPath() === 'admin' ? 'Disallow: /admin\n' : '';
    res.type('text/plain').send(`User-agent: *\nAllow: /\n${adminRule}Disallow: /api/\nSitemap: ${baseUrl}/sitemap.xml\n`);
  });
  app.get('/sitemap.xml', (req, res) => {
    const baseUrl = getSiteBaseUrl(req);
    const settings = getSetting('features', {});
    const urls = [
      '/', '/projects', '/about', '/blog', '/contact', '/privacy',
      ...(settings.termsEnabled && settings.termsBody ? ['/terms'] : []),
      ...all("SELECT slug, updated_at FROM projects WHERE status = 'published' ORDER BY published_at DESC")
        .map((row) => [`/projects/${row.slug}`, row.updated_at]),
      ...all("SELECT slug, updated_at FROM blog_posts WHERE status = 'published' AND (published_at IS NULL OR julianday(published_at) <= julianday('now')) ORDER BY published_at DESC")
        .map((row) => [`/blog/${row.slug}`, row.updated_at]),
    ];
    const escapeXml = (value) => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;');
    const entries = urls.map((entry) => {
      const [path, updatedAt] = Array.isArray(entry) ? entry : [entry, ''];
      const lastmod = updatedAt && !Number.isNaN(Date.parse(updatedAt)) ? `<lastmod>${new Date(updatedAt).toISOString()}</lastmod>` : '';
      return `<url><loc>${escapeXml(`${baseUrl}${path}`)}</loc>${lastmod}</url>`;
    }).join('');
    res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${entries}</urlset>`);
  });
  app.use('/uploads', express.static(getUploadDirectory(), {
    dotfiles: 'deny', index: false, maxAge: production ? '7d' : 0, immutable: production,
    setHeaders(res) { res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Content-Disposition', 'inline'); },
  }));

  if (production && existsSync(staticDirectory)) {
    const htmlTemplate = readFileSync(resolve(staticDirectory, 'index.html'), 'utf8');
    app.use(express.static(staticDirectory, { index: false, maxAge: '1h' }));
    // One URL per page: "/about/" permanently redirects to "/about".
    app.get(/^\/(?!api\/|uploads\/).+\/$/, (req, res) => {
      const query = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
      res.redirect(301, `${req.path.replace(/\/+$/, '').replace(/^\/{2,}/, '/') || '/'}${query}`);
    });
    app.get(/^(?!\/api(?:\/|$)|\/uploads(?:\/|$)).*/, (req, res) => {
      const page = getPageMetadata(req);
      return res.status(page.status || 200).type('html').send(renderPageHead(htmlTemplate, page));
    });
  } else {
    app.get('/', (_req, res) => res.status(503).json({ error: 'Use the Vite development server for the public site.' }));
  }

  app.use((error, _req, res, _next) => {
    const status = Number.isInteger(error.status) && error.status < 500 ? error.status : 500;
    if (status >= 500) console.error('Server request failed:', error.name || 'Error');
    res.status(status).json({ error: status === 413 ? 'Request is too large.' : status < 500 ? 'Request could not be parsed.' : 'Server error.' });
  });
  return app;
}

function getSiteBaseUrl(req) {
  const configured = getSetting('seo', {}).canonicalUrl || process.env.APP_ORIGIN;
  try { return new URL(configured || `${req.protocol}://${req.get('host')}`).origin; }
  catch { return `${req.protocol}://${req.get('host')}`; }
}

interface PageMetadata {
  title: string;
  description: string;
  status?: number;
  noindex?: boolean;
  image?: string;
  canonicalUrl?: string;
  type?: string;
  brand?: string;
  imageUrl?: string;
  schema?: Record<string, unknown>;
  snapshot?: string;
}

const escapeHtml = (value) => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');

function getPageMetadata(req: Request): PageMetadata {
  const path = req.path;
  const content = getPublicContent();
  const { profile, seo } = content;
  const privacy = getSetting('privacy', {});
  const features = getSetting('features', {});
  const brand = profile.brandName || 'codecSTUDIO';
  const baseUrl = getSiteBaseUrl(req);
  let page: PageMetadata = { title: 'Page not found', description: 'This page is unavailable.', status: 404, noindex: true };
  let project = null;
  let post = null;

  const fixed = staticPageMeta(path, content);
  if (fixed) page = { ...fixed, image: seo.socialImage, ...(path === '/' ? { canonicalUrl: `${baseUrl}/` } : {}) };
  else if (path === '/privacy') page = { title: privacy.title || 'Privacy notice', description: 'How project enquiries and assistant questions are handled.' };
  else if (path === '/terms' && features.termsEnabled && features.termsBody) page = { title: features.termsTitle || 'Terms', description: 'Terms for this site.' };
  else if (isAdminPath(path)) page = { title: 'Admin', description: '', noindex: true };
  else {
    let decodedPath = path;
    try { decodedPath = decodeURIComponent(path); } catch { /* Keep the unmatched path as-is. */ }
    const projectMatch = decodedPath.match(/^\/projects\/([^/]+)$/);
    const postMatch = decodedPath.match(/^\/blog\/([^/]+)$/);
    if (projectMatch) {
      project = getPublicProject(projectMatch[1]);
      if (project) page = { title: project.seoTitle || project.title, description: plainSummary(project.seoDescription || project.summary), image: project.socialImage || project.coverImage || seo.socialImage, canonicalUrl: project.canonicalUrl || '' };
    } else if (postMatch) {
      post = getPublicPost(postMatch[1]);
      if (post) page = { title: post.seoTitle || post.title, description: plainSummary(post.seoDescription || post.excerpt), image: post.socialImage || post.coverImage || seo.socialImage, canonicalUrl: post.canonicalUrl || '', type: 'article' };
    }
  }

  if (page.status === 404 || page.noindex) return { ...page, brand, canonicalUrl: `${baseUrl}${path}` };
  return {
    ...page,
    brand,
    canonicalUrl: page.canonicalUrl || `${baseUrl}${path}`,
    imageUrl: safeImageUrl(page.image, baseUrl),
    schema: buildPageSchema({ path, baseUrl, content, project, post }),
    snapshot: renderSnapshot({ path, content, project, post, page }),
  };
}

/**
 * Plain HTML copy of the page's published content, served inside <noscript>.
 * The app itself renders in the browser, so this is what a crawler or reader
 * without JavaScript receives instead of an empty page. It only repeats content
 * the app shows.
 */
function renderSnapshot({ path, content, project, post, page }) {
  const { profile, homepage } = content;
  const brand = profile.brandName || 'codecSTUDIO';
  const e = escapeHtml;
  const paragraphs = (value) => String(value || '').split(/\n\n+/).map((item) => plainSummary(item, 4000)).filter(Boolean).map((item) => `<p>${e(item)}</p>`).join('');
  const linkList = (items) => items.length ? `<ul>${items.map(([href, label, note]) => `<li><a href="${e(href)}">${e(label)}</a>${note ? ` — ${e(plainSummary(note, 300))}` : ''}</li>`).join('')}</ul>` : '';
  const servicesList = () => content.services.length ? `<ul>${content.services.map((service) => `<li><strong>${e(service.title)}</strong>${service.summary ? ` — ${e(plainSummary(service.summary, 300))}` : ''}</li>`).join('')}</ul>` : '';
  const projectLinks = (projects) => linkList(projects.map((item) => [`/projects/${item.slug}`, item.title, item.summary]));
  const postLinks = (posts) => linkList(posts.map((item) => [`/blog/${item.slug}`, item.title, item.excerpt]));
  const section = (heading, body) => body ? `<section><h2>${e(heading)}</h2>${body}</section>` : '';
  let main = '';

  if (path === '/') {
    const role = String(profile.role || '').trim();
    const faqs = content.chatbot.enabled ? content.chatbot.faqs : [];
    main = `<h1>${e(profile.ownerName ? `${profile.ownerName}${role ? ` — ${role}` : ''}` : brand)}</h1>${paragraphs(homepage.description)}`
      + section([homepage.aboutHeading, homepage.aboutAccent].filter(Boolean).join(' ') || 'About', paragraphs(homepage.aboutBody))
      + section('Services', servicesList())
      + section('Selected work', projectLinks(content.featuredProjects))
      + section('How I work', (homepage.processSteps || []).length ? `<ol>${homepage.processSteps.map((step) => `<li><strong>${e(step.title)}</strong> — ${e(step.copy)}</li>`).join('')}</ol>` : '')
      + section('Frequently asked questions', faqs.map((faq) => `<h3>${e(faq.question)}</h3>${paragraphs(faq.answer)}`).join(''))
      + section('Writing', postLinks(content.recentPosts));
  } else if (path === '/projects') {
    main = `<h1>${e(page.title)}</h1><p>${e(page.description)}</p>${projectLinks(content.projects)}`;
  } else if (path === '/blog') {
    const posts = all("SELECT * FROM blog_posts WHERE status = 'published' AND (published_at IS NULL OR julianday(published_at) <= julianday('now')) ORDER BY published_at DESC").map((row) => mapPost(row));
    main = `<h1>${e(page.title)}</h1><p>${e(page.description)}</p>${postLinks(posts)}`;
  } else if (path === '/about') {
    main = `<h1>${e(page.title)}</h1>${paragraphs(profile.bio || homepage.aboutBody)}${profile.role ? `<p>${e(profile.role)}</p>` : ''}`;
  } else if (path === '/contact') {
    main = `<h1>${e(page.title)}</h1><p>${e(page.description)}</p>${profile.email ? `<p><a href="mailto:${e(profile.email)}">${e(profile.email)}</a></p>` : ''}`;
  } else if (project) {
    main = `<h1>${e(project.title)}</h1>${project.projectType ? `<p>${e(project.projectType)}</p>` : ''}${paragraphs(project.summary)}`
      + section('The challenge', paragraphs(project.problem))
      + section('Approach', paragraphs(project.approach))
      + section('Design decisions', paragraphs(project.decisions))
      + section('Deliverables', paragraphs(project.deliverables))
      + section('Outcome', paragraphs(project.outcome));
  } else if (post) {
    const published = post.publishedAt && !Number.isNaN(Date.parse(post.publishedAt)) ? `<p><time datetime="${e(new Date(post.publishedAt).toISOString())}">${e(new Date(post.publishedAt).toISOString().slice(0, 10))}</time>${post.author ? ` · ${e(post.author)}` : ''}</p>` : '';
    // bodyHtml is produced by the same sanitising renderer the article page uses.
    main = `<article><h1>${e(post.title)}</h1>${published}${paragraphs(post.excerpt)}${post.bodyHtml || ''}</article>`;
  } else return '';

  const nav = [['/', 'Home'], ['/#services', 'Services'], ['/projects', 'Projects'], ['/about', 'About'], ['/blog', 'Blog'], ['/contact', 'Contact']]
    .map(([href, label]) => `<a href="${href}">${label}</a>`).join(' ');
  return `<noscript><div class="static-page"><header><a href="/"><strong>${e(brand)}</strong></a> <nav aria-label="Primary">${nav}</nav></header><main>${main}</main></div></noscript>`;
}

function safeImageUrl(image, baseUrl) {
  if (!image) return '';
  try {
    const url = new URL(image, `${baseUrl}/`);
    // Social networks do not show SVG previews, so an SVG is never offered as one.
    return ['http:', 'https:'].includes(url.protocol) && !/\.svg$/i.test(url.pathname) ? url.href : '';
  } catch { return ''; }
}

function renderPageHead(template, page) {
  const title = pageTitle(page.title, page.brand);
  let html = template.replace(/<title>[\s\S]*?<\/title>/i, () => `<title>${escapeHtml(title)}</title>`);
  // Replacement callbacks keep "$" in site content from being read as a pattern.
  const setTag = (pattern, tag) => {
    html = pattern.test(html) ? html.replace(pattern, () => tag) : html.replace(/<\/head>/i, () => `${tag}\n</head>`);
  };
  const metaName = (name, content) => setTag(new RegExp(`<meta\\s+name="${name}"\\s+content="[^"]*"\\s*/?>`, 'i'), `<meta name="${name}" content="${escapeHtml(content)}" />`);
  const metaProperty = (property, content) => setTag(new RegExp(`<meta\\s+property="${property}"\\s+content="[^"]*"\\s*/?>`, 'i'), `<meta property="${property}" content="${escapeHtml(content)}" />`);
  metaName('description', page.description);
  metaName('robots', page.noindex ? 'noindex, nofollow' : 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1');
  metaProperty('og:site_name', page.brand);
  metaProperty('og:locale', 'en_US');
  metaProperty('og:title', title);
  metaProperty('og:description', page.description);
  metaProperty('og:type', page.type || 'website');
  metaProperty('og:url', page.canonicalUrl);
  if (page.imageUrl) metaProperty('og:image', page.imageUrl);
  metaName('twitter:card', page.imageUrl ? 'summary_large_image' : 'summary');
  metaName('twitter:title', title);
  metaName('twitter:description', page.description);
  if (page.imageUrl) metaName('twitter:image', page.imageUrl);
  setTag(/<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i, `<link rel="canonical" href="${escapeHtml(page.canonicalUrl)}" />`);
  if (page.schema) {
    const json = JSON.stringify(page.schema).replace(/</g, '\\u003c');
    html = html.replace(/<\/head>/i, () => `<script type="application/ld+json" id="page-schema">${json}</script>\n</head>`);
  }
  if (page.snapshot) {
    html = /<div id="root"><\/div>/i.test(html)
      ? html.replace(/<div id="root"><\/div>/i, (root) => `${root}\n${page.snapshot}`)
      : html.replace(/<\/body>/i, () => `${page.snapshot}\n</body>`);
  }
  return html;
}
