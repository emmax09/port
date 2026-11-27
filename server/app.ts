import express from 'express';
import type { Request } from 'express';
import helmet from 'helmet';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApiRouter, getUploadDirectory } from './api.ts';
import { all } from './db.ts';
import { getPublicPost, getPublicProject, getSetting } from './content.ts';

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
  app.get('/robots.txt', (req, res) => {
    const baseUrl = getSiteBaseUrl(req);
    res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/admin\nSitemap: ${baseUrl}/sitemap.xml\n`);
  });
  app.get('/sitemap.xml', (req, res) => {
    const baseUrl = getSiteBaseUrl(req);
    const settings = getSetting('features', {});
    const urls = [
      '/', '/projects', '/services', '/about', '/blog', '/contact', '/privacy',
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
}

function getPageMetadata(req: Request): PageMetadata {
  const path = req.path;
  const profile = getSetting('profile', {});
  const homepage = getSetting('homepage', {});
  const seo = getSetting('seo', {});
  const privacy = getSetting('privacy', {});
  const features = getSetting('features', {});
  const brand = profile.brandName || 'codecSTUDIO';
  const baseUrl = getSiteBaseUrl(req);
  let page: PageMetadata = { title: 'Page not found', description: 'This page is unavailable.', status: 404, noindex: true };

  if (path === '/') page = { title: seo.title || `${brand} — Web Design, Development & WordPress`, description: seo.description || homepage.description || '', image: seo.socialImage, canonicalUrl: seo.canonicalUrl || baseUrl };
  else if (path === '/projects') page = { title: 'Projects', description: 'Published website design and development case studies.' };
  else if (path === '/services') page = { title: 'Services', description: 'Web design, frontend engineering, WordPress development, and custom web development.' };
  else if (path === '/about') page = { title: 'About', description: profile.bio || homepage.aboutBody || `About ${brand}.` };
  else if (path === '/blog') page = { title: 'Notes', description: 'Articles and notes about web design, frontend engineering, and WordPress.' };
  else if (path === '/contact') page = { title: 'Contact', description: 'Send a project enquiry.' };
  else if (path === '/privacy') page = { title: privacy.title || 'Privacy notice', description: 'How project enquiries and assistant questions are handled.' };
  else if (path === '/terms' && features.termsEnabled && features.termsBody) page = { title: features.termsTitle || 'Terms', description: 'Terms for this site.' };
  else if (path.startsWith('/admin')) page = { title: 'Admin', description: '', noindex: true };
  else {
    let decodedPath = path;
    try { decodedPath = decodeURIComponent(path); } catch { /* Keep the unmatched path as-is. */ }
    const projectMatch = decodedPath.match(/^\/projects\/([^/]+)$/);
    const postMatch = decodedPath.match(/^\/blog\/([^/]+)$/);
    if (projectMatch) {
      const project = getPublicProject(projectMatch[1]);
      if (project) page = { title: project.seoTitle || project.title, description: project.seoDescription || project.summary, image: project.socialImage || project.coverImage, canonicalUrl: project.canonicalUrl || '' };
    } else if (postMatch) {
      const post = getPublicPost(postMatch[1]);
      if (post) page = { title: post.seoTitle || post.title, description: post.seoDescription || post.excerpt, image: post.socialImage || post.coverImage, canonicalUrl: post.canonicalUrl || '', type: 'article' };
    }
  }

  if (page.status === 404 || page.noindex) return { ...page, brand, canonicalUrl: `${baseUrl}${path}` };
  return {
    ...page,
    brand,
    canonicalUrl: page.canonicalUrl || `${baseUrl}${path}`,
    imageUrl: safeImageUrl(page.image, baseUrl),
  };
}

function safeImageUrl(image, baseUrl) {
  if (!image) return '';
  try {
    const url = new URL(image, `${baseUrl}/`);
    return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
  } catch { return ''; }
}

function renderPageHead(template, page) {
  const escapeHtml = (value) => String(value || '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
  const title = page.title === page.brand || page.title.toLowerCase().includes(page.brand.toLowerCase()) ? page.title : `${page.title} — ${page.brand}`;
  let html = template.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(title)}</title>`);
  const setTag = (pattern, tag) => {
    html = pattern.test(html) ? html.replace(pattern, tag) : html.replace(/<\/head>/i, `${tag}\n</head>`);
  };
  setTag(/<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i, `<meta name="description" content="${escapeHtml(page.description)}" />`);
  setTag(/<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i, `<meta property="og:title" content="${escapeHtml(title)}" />`);
  setTag(/<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i, `<meta property="og:description" content="${escapeHtml(page.description)}" />`);
  setTag(/<meta\s+property="og:type"\s+content="[^"]*"\s*\/?>/i, `<meta property="og:type" content="${escapeHtml(page.type || 'website')}" />`);
  setTag(/<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i, `<meta property="og:url" content="${escapeHtml(page.canonicalUrl)}" />`);
  if (page.imageUrl) setTag(/<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/i, `<meta property="og:image" content="${escapeHtml(page.imageUrl)}" />`);
  setTag(/<meta\s+name="twitter:card"\s+content="[^"]*"\s*\/?>/i, `<meta name="twitter:card" content="${page.imageUrl ? 'summary_large_image' : 'summary'}" />`);
  setTag(/<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i, `<link rel="canonical" href="${escapeHtml(page.canonicalUrl)}" />`);
  if (page.noindex) setTag(/<meta\s+name="robots"\s+content="[^"]*"\s*\/?>/i, '<meta name="robots" content="noindex, nofollow" />');
  return html;
}
