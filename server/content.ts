import { marked } from 'marked';
import sanitizeHtml from 'sanitize-html';
import { all, one } from './db.ts';

const parseJson = (value, fallback) => {
  try { return value ? JSON.parse(value) : fallback; } catch { return fallback; }
};

export function getSetting(key, fallback = {}) {
  const row = one('SELECT value_json FROM site_settings WHERE key = ?', [key]);
  return row ? parseJson(row.value_json, fallback) : fallback;
}

const PRIVATE_SETTINGS = new Set(['booking_google', 'autoblog_token']);

export function getAllSettings() {
  // Stored credentials (a Google sign-in, the auto-blog access key) never leave the server.
  return Object.fromEntries(all('SELECT key, value_json FROM site_settings').filter(({ key }) => !PRIVATE_SETTINGS.has(key)).map(({ key, value_json }) => [key, parseJson(value_json, {})]));
}

export function mapService(row) {
  return {
    id: row.id, title: row.title, slug: row.slug, summary: row.summary, description: row.description,
    details: parseJson(row.details_json, []), ctaText: row.cta_text, available: Boolean(row.available),
    visible: Boolean(row.visible), sortOrder: row.sort_order,
  };
}

export function mapProject(row) {
  return {
    id: row.id, title: row.title, slug: row.slug, summary: row.summary,
    clientLabel: row.client_approved ? row.client_label : '', clientApproved: Boolean(row.client_approved),
    coverImage: row.cover_image, coverAlt: row.cover_alt, gallery: parseJson(row.gallery_json, []), videoUrl: row.video_url,
    projectType: row.project_type, services: parseJson(row.services_json, []), technologies: parseJson(row.technologies_json, []),
    featured: Boolean(row.featured), problem: row.problem, approach: row.approach, decisions: row.decisions,
    deliverables: row.deliverables, outcome: row.outcome, liveUrl: row.live_url, sourceUrl: row.source_url,
    contentBlocks: parseJson(row.content_blocks_json, []),
    seoTitle: row.seo_title, seoDescription: row.seo_description, canonicalUrl: row.canonical_url,
    socialImage: row.social_image, status: row.status, sortOrder: row.sort_order,
    createdAt: row.created_at, updatedAt: row.updated_at, publishedAt: row.published_at,
  };
}

export function mapPost(row, includeBody = false) {
  const result: Record<string, any> = {
    id: row.id, title: row.title, slug: row.slug, excerpt: row.excerpt,
    coverImage: row.cover_image, coverAlt: row.cover_alt, coverLabel: row.cover_label || '', author: row.author,
    categories: parseJson(row.categories_json, []), tags: parseJson(row.tags_json, []),
    seoTitle: row.seo_title, seoDescription: row.seo_description, canonicalUrl: row.canonical_url,
    socialImage: row.social_image, status: row.status, publishedAt: row.published_at,
    createdAt: row.created_at, updatedAt: row.updated_at,
    views: Number(row.view_count) || 0, likes: Number(row.like_count) || 0, shares: Number(row.share_count) || 0,
  };
  if (includeBody) {
    result.bodyMarkdown = row.body_markdown;
    result.contentBlocks = parseJson(row.content_blocks_json, []);
    result.bodyHtml = result.contentBlocks.length
      ? renderMarkdown(contentBlocksToMarkdown(result.contentBlocks))
      : renderMarkdown(row.body_markdown || '');
  }
  return result;
}

export function contentBlocksToMarkdown(blocks) {
  if (!Array.isArray(blocks)) return '';
  return blocks.map((block) => {
    const text = String(block?.text || '').trim();
    switch (block?.type) {
      case 'heading': return `${Number(block.level) === 3 ? '###' : '##'} ${text}`;
      case 'text': return String(block.text || '').trim();
      case 'image': return block.src ? `![${String(block.alt || '').replace(/[\]\\]/g, '\\$&')}](${block.src})${block.caption ? `\n\n*${String(block.caption).trim()}*` : ''}` : '';
      case 'gallery': return (Array.isArray(block.images) ? block.images : []).filter(Boolean).map((src, index) => `![Gallery image ${index + 1}](${src})`).join('\n\n');
      case 'quote': return text ? `> ${text.replace(/\n/g, '\n> ')}${block.attribution ? `\n>\n> — ${String(block.attribution).trim()}` : ''}` : '';
      case 'list': return (Array.isArray(block.items) ? block.items : []).filter(Boolean).map((item, index) => `${block.ordered ? `${index + 1}.` : '-'} ${item}`).join('\n');
      case 'callout': return [block.title ? `**${String(block.title).trim()}**` : '', String(block.text || '').trim()].filter(Boolean).join('\n\n');
      case 'video': return block.url ? `[Watch video${block.caption ? `: ${String(block.caption).trim()}` : ''}](${block.url})` : '';
      case 'button': return block.url ? `[${String(block.label || 'Learn more').trim()}](${block.url})` : '';
      case 'cta': return [block.title ? `## ${String(block.title).trim()}` : '', String(block.text || '').trim(), block.url ? `[${String(block.label || 'Learn more').trim()}](${block.url})` : ''].filter(Boolean).join('\n\n');
      case 'divider': return '---';
      case 'spacer': return '';
      default: return '';
    }
  }).filter(Boolean).join('\n\n');
}

export function renderMarkdown(markdown) {
  return sanitizeHtml(marked.parse(markdown || '', { async: false }), {
    allowedTags: [...sanitizeHtml.defaults.allowedTags, 'h1', 'img'],
    allowedAttributes: { a: ['href', 'name', 'rel'], img: ['src', 'alt', 'title', 'width', 'height'], '*': ['class'] },
    allowedSchemes: ['http', 'https', 'mailto'],
    allowProtocolRelative: false,
  });
}

export function mapTestimonial(row) {
  return {
    id: row.id, quote: row.quote, author: row.author, role: row.role,
    organization: row.organization, approved: Boolean(row.approved), visible: Boolean(row.visible),
    sortOrder: row.sort_order,
  };
}

export function mapFaq(row) {
  return { id: row.id, question: row.question, answer: row.answer, published: Boolean(row.published), sortOrder: row.sort_order };
}

export function getPublicContent() {
  const settings = getAllSettings();
  const services = all('SELECT * FROM services WHERE visible = 1 ORDER BY sort_order, title').map(mapService);
  const projects = all("SELECT * FROM projects WHERE status = 'published' ORDER BY featured DESC, sort_order, published_at DESC").map(mapProject);
  const testimonials = all('SELECT * FROM testimonials WHERE approved = 1 AND visible = 1 ORDER BY sort_order, created_at DESC').map(mapTestimonial);
  const posts = all("SELECT * FROM blog_posts WHERE status = 'published' AND (published_at IS NULL OR julianday(published_at) <= julianday('now')) ORDER BY published_at DESC LIMIT 3").map((post) => mapPost(post));
  const features = settings.features || {};
  const chatbot = {
    enabled: Boolean(features.chatbotEnabled),
    aiPowered: Boolean(process.env.OPENAI_API_KEY?.trim()),
    welcome: features.chatbotWelcome || 'Hi. I can answer questions about the services and published work on this site.',
    faqs: features.chatbotEnabled ? all('SELECT * FROM chatbot_faqs WHERE published = 1 ORDER BY sort_order, question').map(mapFaq) : [],
  };
  return {
    profile: settings.profile || {},
    homepage: settings.homepage || {},
    seo: { ...(settings.seo || {}), pages: settings.seo_tools?.pages || {} },
    features: { termsEnabled: Boolean(features.termsEnabled), paymentsEnabled: false },
    services, projects, featuredProjects: projects.filter((project) => project.featured).slice(0, 6),
    testimonials, recentPosts: posts, chatbot,
  };
}

export function getPublicProject(slug) {
  const row = one("SELECT * FROM projects WHERE slug = ? AND status = 'published'", [slug]);
  return row ? mapProject(row) : null;
}

export function getPublicPost(slug) {
  const row = one("SELECT * FROM blog_posts WHERE slug = ? AND status = 'published' AND (published_at IS NULL OR julianday(published_at) <= julianday('now'))", [slug]);
  return row ? mapPost(row, true) : null;
}

export { parseJson };
