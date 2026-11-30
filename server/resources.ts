import { randomUUID } from 'node:crypto';
import { all, one, run, transaction, logActivity } from './db.ts';
import { contentBlocksToMarkdown, getAllSettings, mapFaq, mapPost, mapProject, mapService, mapTestimonial } from './content.ts';

export class HttpError extends Error {
  status: number;
  constructor(status, message) { super(message); this.status = status; }
}

const now = () => new Date().toISOString();
const requiredText = (value, label, max) => {
  if (typeof value !== 'string') throw new HttpError(400, `${label} is required.`);
  const text = value.trim();
  if (!text || text.length > max) throw new HttpError(400, `${label} must be between 1 and ${max} characters.`);
  return text;
};
const optionalText = (value, label, max) => {
  if (value == null) return '';
  if (typeof value !== 'string' || value.length > max) throw new HttpError(400, `${label} is too long.`);
  return value.trim();
};
const slugValue = (value) => {
  const slug = requiredText(value, 'Slug', 90).toLowerCase();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw new HttpError(400, 'Use lowercase letters, numbers, and hyphens in the slug.');
  return slug;
};
const listValue = (value, label, maxItems = 30) => {
  if (Array.isArray(value)) {
    if (value.length > maxItems || value.some((item) => typeof item !== 'string')) throw new HttpError(400, `${label} must be a list of text values.`);
    return [...new Set(value.map((item) => item.trim()).filter(Boolean))];
  }
  if (typeof value === 'string') return [...new Set(value.split('\n').map((item) => item.trim()).filter(Boolean))].slice(0, maxItems);
  if (value == null) return [];
  throw new HttpError(400, `${label} must be a list of text values.`);
};
const boolValue = (value) => value === true || value === 1 || value === '1' || value === 'true';
const sortOrderValue = (value) => {
  const order = Number(value ?? 0);
  if (!Number.isInteger(order) || order < 0 || order > 10000) throw new HttpError(400, 'Sort order must be a positive whole number.');
  return order;
};
const statusValue = (value) => {
  const status = value || 'draft';
  if (!['draft', 'published', 'archived'].includes(status)) throw new HttpError(400, 'Choose draft, published, or archived.');
  return status;
};
const optionalUrl = (value, label) => {
  const text = optionalText(value, label, 500);
  if (!text) return '';
  let url;
  try { url = new URL(text); } catch { throw new HttpError(400, `${label} must be a valid URL.`); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new HttpError(400, `${label} must use http or https.`);
  return url.toString();
};
// A CV link: an uploaded PDF or any http(s) URL (Google Drive, Dropbox, …).
const documentValue = (value, label) => {
  const text = optionalText(value, label, 500);
  if (!text) return '';
  if (/^\/uploads\/[a-f0-9-]+\.pdf$/i.test(text)) return text;
  return optionalUrl(text, label);
};
const imageValue = (value, label) => {
  const text = optionalText(value, label, 500);
  if (!text) return '';
  if (/^\/uploads\/[a-f0-9-]+\.(?:png|jpe?g|gif|webp)$/i.test(text)) return text;
  if (/^\/assets\/[a-z0-9_-]+(?:\/[a-z0-9_-]+)*\.(?:svg|png|jpe?g|gif|webp)$/i.test(text)) return text;
  return optionalUrl(text, label);
};
const imageList = (value, label) => listValue(value, label, 30).map((item) => imageValue(item, label));
const blockText = (value, label, max) => optionalText(value, label, max);
const blockStyleValue = (value) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const style: Record<string, string | number> = {};
  for (const key of ['color', 'backgroundColor']) {
    if (value[key] == null || value[key] === '') continue;
    if (typeof value[key] !== 'string' || !/^#[0-9a-f]{6}$/i.test(value[key])) throw new HttpError(400, 'Block colors must be six-digit hex values.');
    style[key] = value[key].toLowerCase();
  }
  for (const [key, min, max] of <[string, number, number][]>[['fontSize', 10, 72], ['padding', 0, 100], ['marginTop', 0, 140], ['marginBottom', 0, 140]]) {
    if (value[key] == null || value[key] === '') continue;
    const number = Number(value[key]);
    if (!Number.isInteger(number) || number < min || number > max) throw new HttpError(400, `Block ${key} must be between ${min} and ${max}.`);
    style[key] = number;
  }
  if (value.fontWeight != null && value.fontWeight !== '') {
    if (![400, 500, 600, 700].includes(Number(value.fontWeight))) throw new HttpError(400, 'Choose a supported block font weight.');
    style.fontWeight = Number(value.fontWeight);
  }
  if (value.fontStyle != null && value.fontStyle !== '') {
    if (!['normal', 'italic'].includes(value.fontStyle)) throw new HttpError(400, 'Choose a supported block font style.');
    style.fontStyle = value.fontStyle;
  }
  if (value.textAlign != null && value.textAlign !== '') {
    if (!['left', 'center', 'right'].includes(value.textAlign)) throw new HttpError(400, 'Choose a supported text alignment.');
    style.textAlign = value.textAlign;
  }
  return style;
};
const contentBlocksValue = (value, label) => {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > 80) throw new HttpError(400, `${label} must contain no more than 80 blocks.`);
  return value.map((input, index) => {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new HttpError(400, `${label} contains an invalid block.`);
    const id = typeof input.id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(input.id) ? input.id : `block-${index + 1}`;
    const style = blockStyleValue(input.style);
    const withStyle = (block) => Object.keys(style).length ? { ...block, style } : block;
    switch (input.type) {
      case 'heading': {
        const level = Number(input.level) === 3 ? 3 : 2;
        return withStyle({ id, type: 'heading', level, text: requiredText(String(input.text || ''), 'Heading', 240) });
      }
      case 'text': return withStyle({ id, type: 'text', text: blockText(input.text, 'Text block', 20000) });
      case 'image': return withStyle({ id, type: 'image', src: imageValue(input.src, 'Block image'), alt: blockText(input.alt, 'Image alt text', 300), caption: blockText(input.caption, 'Image caption', 500) });
      case 'gallery': return withStyle({ id, type: 'gallery', images: imageList(input.images, 'Gallery images') });
      case 'quote': return withStyle({ id, type: 'quote', text: requiredText(String(input.text || ''), 'Quote', 3000), attribution: blockText(input.attribution, 'Quote attribution', 180) });
      case 'list': return withStyle({ id, type: 'list', ordered: boolValue(input.ordered), items: listValue(input.items, 'List items', 40) });
      case 'callout': return withStyle({ id, type: 'callout', title: blockText(input.title, 'Callout title', 180), text: blockText(input.text, 'Callout text', 4000) });
      case 'video': return withStyle({ id, type: 'video', url: optionalUrl(input.url, 'Video URL'), caption: blockText(input.caption, 'Video caption', 500) });
      case 'button': {
        const align = input.align || 'left';
        const variant = input.variant || 'primary';
        if (!['left', 'center', 'right'].includes(align) || !['primary', 'outline'].includes(variant)) throw new HttpError(400, 'Choose a supported button style and alignment.');
        return withStyle({ id, type: 'button', label: requiredText(String(input.label || ''), 'Button label', 120), url: optionalUrl(input.url, 'Button URL'), align, variant });
      }
      case 'cta': return withStyle({ id, type: 'cta', title: blockText(input.title, 'Call to action heading', 180), text: blockText(input.text, 'Call to action text', 2000), label: blockText(input.label, 'Call to action button label', 120), url: optionalUrl(input.url, 'Call to action URL') });
      case 'divider': return withStyle({ id, type: 'divider' });
      case 'spacer': {
        const height = Number(input.height ?? 48);
        if (!Number.isInteger(height) || height < 0 || height > 360) throw new HttpError(400, 'Spacer height must be between 0 and 360 pixels.');
        return withStyle({ id, type: 'spacer', height });
      }
      default: throw new HttpError(400, `${label} contains an unsupported block type.`);
    }
  });
};

const resourceTables = {
  projects: { table: 'projects', mapper: mapProject, order: 'sort_order, updated_at DESC' },
  services: { table: 'services', mapper: mapService, order: 'sort_order, title' },
  posts: { table: 'blog_posts', mapper: (row) => mapPost(row, true), order: 'updated_at DESC' },
  testimonials: { table: 'testimonials', mapper: mapTestimonial, order: 'sort_order, updated_at DESC' },
  faqs: { table: 'chatbot_faqs', mapper: mapFaq, order: 'sort_order, question' },
};

export function listAdminResource(resource) {
  if (resource === 'settings') return getAllSettings();
  if (resource === 'inquiries') return all('SELECT * FROM inquiries ORDER BY created_at DESC').map((row) => ({
    id: row.id, name: row.name, email: row.email, projectType: row.project_type, budgetRange: row.budget_range,
    timeline: row.timeline, message: row.message, status: row.status, adminNotes: row.admin_notes,
    createdAt: row.created_at, updatedAt: row.updated_at,
    statusHistory: all('SELECT status, actor_id AS actorId, created_at AS createdAt FROM inquiry_status_history WHERE inquiry_id = ? ORDER BY created_at DESC', [row.id]),
  }));
  if (resource === 'payments') return all('SELECT id, provider, provider_transaction_id AS providerTransactionId, amount_minor AS amountMinor, currency, status, offer_label AS offerLabel, created_at AS createdAt, updated_at AS updatedAt FROM payment_records ORDER BY created_at DESC');
  if (resource === 'activity') return all('SELECT id, actor_id AS actorId, action, entity_type AS entityType, entity_id AS entityId, summary, created_at AS createdAt FROM activity_log ORDER BY created_at DESC LIMIT 100');
  const definition = resourceTables[resource];
  if (!definition) throw new HttpError(404, 'That admin section does not exist.');
  return all(`SELECT * FROM ${definition.table} ORDER BY ${definition.order}`).map(definition.mapper);
}

function normalizedRecord(resource, input, current) {
  const data = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  if (resource === 'services') {
    const title = requiredText(data.title, 'Title', 120);
    return {
      title, slug: slugValue(data.slug || title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')),
      summary: requiredText(data.summary ?? data.description ?? '', 'Summary', 500),
      description: optionalText(data.description ?? data.summary ?? '', 'Description', 4000),
      details_json: JSON.stringify(listValue(data.details, 'Service details', 20)),
      cta_text: optionalText(data.ctaText, 'CTA text', 100), available: boolValue(data.available) ? 1 : 0,
      visible: boolValue(data.visible) ? 1 : 0, sort_order: sortOrderValue(data.sortOrder),
    };
  }
  if (resource === 'projects') {
    const title = requiredText(data.title, 'Title', 160);
    const projectStatus = statusValue(data.status);
    return {
      title, slug: slugValue(data.slug || title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')),
      summary: requiredText(data.summary, 'Summary', 500),
      client_label: optionalText(data.clientLabel, 'Client label', 160), client_approved: boolValue(data.clientApproved) ? 1 : 0,
      cover_image: imageValue(data.coverImage, 'Cover image'), cover_alt: optionalText(data.coverAlt, 'Cover alt text', 300),
      gallery_json: JSON.stringify(imageList(data.gallery, 'Gallery')), video_url: optionalUrl(data.videoUrl, 'Video URL'),
      project_type: optionalText(data.projectType, 'Project type', 100),
      services_json: JSON.stringify(listValue(data.services, 'Services')), technologies_json: JSON.stringify(listValue(data.technologies, 'Technologies')),
      featured: boolValue(data.featured) ? 1 : 0, problem: optionalText(data.problem, 'Problem', 6000),
      approach: optionalText(data.approach, 'Approach', 6000), decisions: optionalText(data.decisions, 'Key decisions', 6000),
      deliverables: optionalText(data.deliverables, 'Deliverables', 6000), outcome: optionalText(data.outcome, 'Outcome', 6000),
      content_blocks_json: JSON.stringify(contentBlocksValue(data.contentBlocks, 'Project content')),
      live_url: optionalUrl(data.liveUrl, 'Live URL'), source_url: optionalUrl(data.sourceUrl, 'Source URL'),
      seo_title: optionalText(data.seoTitle, 'SEO title', 180), seo_description: optionalText(data.seoDescription, 'SEO description', 400),
      canonical_url: optionalUrl(data.canonicalUrl, 'Canonical URL'), social_image: imageValue(data.socialImage, 'Social image'),
      status: projectStatus, sort_order: sortOrderValue(data.sortOrder),
      published_at: projectStatus === 'published' ? (current?.published_at || now()) : current?.published_at || null,
    };
  }
  if (resource === 'posts') {
    const title = requiredText(data.title, 'Title', 180);
    const postStatus = statusValue(data.status);
    const publishedAt = optionalText(data.publishedAt, 'Publication date', 40);
    const date = publishedAt ? new Date(publishedAt) : null;
    if (date && Number.isNaN(date.getTime())) throw new HttpError(400, 'Publication date is invalid.');
    const contentBlocks = contentBlocksValue(data.contentBlocks, 'Article content');
    return {
      title, slug: slugValue(data.slug || title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')),
      excerpt: optionalText(data.excerpt, 'Excerpt', 600), body_markdown: optionalText(data.bodyMarkdown || contentBlocksToMarkdown(contentBlocks), 'Article', 100000),
      content_blocks_json: JSON.stringify(contentBlocks),
      cover_image: imageValue(data.coverImage, 'Cover image'), cover_alt: optionalText(data.coverAlt, 'Cover alt text', 300),
      author: optionalText(data.author || getAllSettings().profile?.ownerName, 'Author', 160),
      categories_json: JSON.stringify(listValue(data.categories, 'Categories')), tags_json: JSON.stringify(listValue(data.tags, 'Tags')),
      seo_title: optionalText(data.seoTitle, 'SEO title', 180), seo_description: optionalText(data.seoDescription, 'SEO description', 400),
      canonical_url: optionalUrl(data.canonicalUrl, 'Canonical URL'), social_image: imageValue(data.socialImage, 'Social image'),
      status: postStatus,
      published_at: postStatus === 'published' ? (publishedAt ? date.toISOString() : current?.published_at || now()) : current?.published_at || null,
    };
  }
  if (resource === 'testimonials') {
    return {
      quote: requiredText(data.quote, 'Quote', 2000), author: requiredText(data.author, 'Author', 160),
      role: optionalText(data.role, 'Role', 160), organization: optionalText(data.organization, 'Organization', 160),
      approved: boolValue(data.approved) ? 1 : 0, visible: boolValue(data.visible) && boolValue(data.approved) ? 1 : 0,
      sort_order: sortOrderValue(data.sortOrder),
    };
  }
  if (resource === 'faqs') {
    return {
      question: requiredText(data.question, 'Question', 300), answer: requiredText(data.answer, 'Answer', 3000),
      published: boolValue(data.published) ? 1 : 0, sort_order: sortOrderValue(data.sortOrder),
    };
  }
  throw new HttpError(404, 'That content type cannot be edited here.');
}

function makeUpsertSql(table, id, fields, createdAt, updatedAt) {
  const columns = ['id', ...Object.keys(fields), 'created_at', 'updated_at'];
  const values = [id, ...Object.values(fields), createdAt, updatedAt];
  const updates = [...Object.keys(fields), 'updated_at'].map((column) => `${column} = excluded.${column}`).join(', ');
  return { sql: `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')}) ON CONFLICT(id) DO UPDATE SET ${updates}`, values };
}

function saveRevision(resource, current) {
  if (!current || !['projects', 'posts', 'services', 'testimonials'].includes(resource)) return;
  run('INSERT INTO content_revisions (id, entity_type, entity_id, snapshot_json, created_at) VALUES (?, ?, ?, ?, ?)',
    [randomUUID(), resource, current.id, JSON.stringify(current), now()]);
}

export function saveResource(resource, id, input, actorId) {
  const definition = resourceTables[resource];
  if (!definition) throw new HttpError(404, 'That content type cannot be edited here.');
  const current = id ? one(`SELECT * FROM ${definition.table} WHERE id = ?`, [id]) : null;
  if (id && !current) throw new HttpError(404, 'This item no longer exists.');
  const recordId = current?.id || randomUUID();
  const createdAt = current?.created_at || now();
  const fields = normalizedRecord(resource, input, current);
  const timestamp = now();
  const columns = Object.keys(fields);
  if (current && ['projects', 'posts'].includes(resource) && fields.status === 'published' && current.status !== 'published') {
    fields.published_at = fields.published_at || timestamp;
  }
  const result = makeUpsertSql(definition.table, recordId, fields, createdAt, timestamp);
  transaction(() => {
    saveRevision(resource, current);
    run(result.sql, result.values);
    logActivity(actorId, current ? 'updated' : 'created', resource, recordId, `${resource} content ${current ? 'updated' : 'created'}`);
  });
  return definition.mapper(one(`SELECT * FROM ${definition.table} WHERE id = ?`, [recordId]));
}

export function updateInquiry(id, input, actorId) {
  const current = one('SELECT * FROM inquiries WHERE id = ?', [id]);
  if (!current) throw new HttpError(404, 'This inquiry no longer exists.');
  const status = input.status ?? current.status;
  if (!['new', 'in_progress', 'closed'].includes(status)) throw new HttpError(400, 'Choose new, in progress, or closed.');
  const notes = input.adminNotes == null ? current.admin_notes : optionalText(input.adminNotes, 'Admin notes', 5000);
  transaction(() => {
    run('UPDATE inquiries SET status = ?, admin_notes = ?, updated_at = ? WHERE id = ?', [status, notes, now(), id]);
    if (status !== current.status) run(
      'INSERT INTO inquiry_status_history (id, inquiry_id, status, actor_id, created_at) VALUES (?, ?, ?, ?, ?)',
      [randomUUID(), id, status, actorId || null, now()],
    );
    logActivity(actorId, 'updated', 'inquiries', id, 'Inquiry status or notes updated');
  });
  return listAdminResource('inquiries').find((item) => item.id === id);
}

export function deleteInquiry(id, actorId) {
  const current = one('SELECT id FROM inquiries WHERE id = ?', [id]);
  if (!current) throw new HttpError(404, 'This inquiry no longer exists.');
  transaction(() => {
    run('DELETE FROM inquiries WHERE id = ?', [id]);
    logActivity(actorId, 'deleted', 'inquiries', id, 'Inquiry deleted by admin');
  });
  return { ok: true };
}

export function archiveResource(resource, id, actorId) {
  const definition = resourceTables[resource];
  if (!definition) throw new HttpError(404, 'That item cannot be archived.');
  const current = one(`SELECT * FROM ${definition.table} WHERE id = ?`, [id]);
  if (!current) throw new HttpError(404, 'This item no longer exists.');
  const timestamp = now();
  const archiveSql = {
    projects: 'UPDATE projects SET status = \'archived\', updated_at = ? WHERE id = ?',
    posts: 'UPDATE blog_posts SET status = \'archived\', updated_at = ? WHERE id = ?',
    services: 'UPDATE services SET visible = 0, updated_at = ? WHERE id = ?',
    testimonials: 'UPDATE testimonials SET visible = 0, updated_at = ? WHERE id = ?',
    faqs: 'UPDATE chatbot_faqs SET published = 0, updated_at = ? WHERE id = ?',
  }[resource];
  transaction(() => {
    saveRevision(resource, current);
    run(archiveSql, [timestamp, id]);
    logActivity(actorId, 'archived', resource, id, `${resource} content archived`);
  });
  return definition.mapper(one(`SELECT * FROM ${definition.table} WHERE id = ?`, [id]));
}

const recordName = (resource, row) => String(row?.title || row?.question || row?.author || 'item').slice(0, 120);

// Permanent removal. A snapshot is kept in content_revisions so an accidental delete can still be recovered by hand.
export function deleteResource(resource, id, actorId) {
  const definition = resourceTables[resource];
  if (!definition) throw new HttpError(404, 'That item cannot be deleted.');
  const current = one(`SELECT * FROM ${definition.table} WHERE id = ?`, [id]);
  if (!current) throw new HttpError(404, 'This item no longer exists.');
  transaction(() => {
    saveRevision(resource, current);
    if (resource === 'posts') run('DELETE FROM blog_comments WHERE post_id = ?', [id]);
    run(`DELETE FROM ${definition.table} WHERE id = ?`, [id]);
    logActivity(actorId, 'deleted', resource, id, `Deleted ${resource === 'projects' ? 'project' : resource} “${recordName(resource, current)}”`);
  });
  return { ok: true, id };
}

export function duplicateProject(id, actorId) {
  const source = one('SELECT * FROM projects WHERE id = ?', [id]);
  if (!source) throw new HttpError(404, 'This project no longer exists.');
  const item = mapProject(source);
  let slug = `${source.slug}-copy`;
  for (let n = 2; one('SELECT id FROM projects WHERE slug = ?', [slug]); n += 1) slug = `${source.slug}-copy-${n}`;
  return saveResource('projects', null, { ...item, id: undefined, title: `${item.title} (copy)`.slice(0, 180), slug, status: 'draft', featured: false }, actorId);
}

export function updateSettings(input, actorId) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new HttpError(400, 'Settings must be an object.');
  const existing = getAllSettings();
  const next = { ...existing };
  const group = (key) => {
    const value = input[key] ?? existing[key];
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new HttpError(400, `${key} settings must be an object.`);
    return value;
  };
  const profile = group('profile');
  const homepage = group('homepage');
  const seo = group('seo');
  const features = group('features');
  const privacy = group('privacy');
  const email = optionalText(profile.email, 'Contact email', 254).toLowerCase();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Contact email must be a valid email address.');
  if (profile.socials != null && !Array.isArray(profile.socials)) throw new HttpError(400, 'Social links must be a list.');
  const socials = (profile.socials || []).map((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new HttpError(400, 'Each social link must have a label and URL.');
    return { label: requiredText(item.label, 'Social link label', 40), url: optionalUrl(item.url, 'Social link URL') };
  });
  if (socials.length > 8) throw new HttpError(400, 'You can add up to 8 social links.');
  next.profile = {
    brandName: requiredText(profile.brandName || 'codecSTUDIO', 'Brand name', 100),
    ownerName: optionalText(profile.ownerName, 'Owner name', 160), role: optionalText(profile.role, 'Professional role', 240),
    bio: optionalText(profile.bio, 'Bio', 4000), location: optionalText(profile.location, 'Location', 160), email,
    socials, resumeUrl: documentValue(profile.resumeUrl, 'Résumé URL'), photoUrl: imageValue(profile.photoUrl, 'Portrait image'),
  };
  const processSteps = Array.isArray(homepage.processSteps) ? homepage.processSteps.slice(0, 4).map((step) => ({
    title: requiredText(step?.title, 'Approach step title', 120),
    copy: requiredText(step?.copy, 'Approach step copy', 500),
  })) : [];
  next.homepage = {
    eyebrow: optionalText(homepage.eyebrow, 'Hero eyebrow', 100), title: requiredText(homepage.title, 'Hero title', 180),
    titleAccent: optionalText(homepage.titleAccent, 'Hero accent', 180), description: requiredText(homepage.description, 'Hero description', 600),
    primaryAction: optionalText(homepage.primaryAction, 'Primary action', 80), secondaryAction: optionalText(homepage.secondaryAction, 'Secondary action', 80),
    aboutHeading: optionalText(homepage.aboutHeading, 'About heading', 240), aboutAccent: optionalText(homepage.aboutAccent, 'About accent', 240),
    aboutBody: optionalText(homepage.aboutBody, 'About copy', 2000), closingHeading: optionalText(homepage.closingHeading, 'Closing heading', 200),
    processSteps,
  };
  next.seo = {
    title: requiredText(seo.title, 'Site title', 180), description: optionalText(seo.description, 'Site description', 400),
    canonicalUrl: optionalUrl(seo.canonicalUrl, 'Canonical URL'), socialImage: imageValue(seo.socialImage, 'Social image'),
  };
  next.features = {
    chatbotEnabled: boolValue(features.chatbotEnabled), chatbotWelcome: optionalText(features.chatbotWelcome, 'Assistant welcome', 300),
    paymentsEnabled: false, paymentsProvider: '', paymentsCurrency: '', paymentsOffer: '', termsEnabled: false,
    responseTime: optionalText(features.responseTime, 'Response time', 160),
  };
  next.privacy = { title: requiredText(privacy.title, 'Privacy notice title', 160), body: requiredText(privacy.body, 'Privacy notice', 8000) };
  transaction(() => {
    for (const key of ['profile', 'homepage', 'seo', 'features', 'privacy']) {
      run('INSERT INTO site_settings (key, value_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at',
        [key, JSON.stringify(next[key]), now()]);
    }
    logActivity(actorId, 'updated', 'settings', 'site', 'Site settings updated');
  });
  return next;
}
