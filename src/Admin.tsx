import { useEffect, useMemo, useState } from 'react';
import { adminRequest, prettyDate } from './api.ts';
import VisualContentBuilder from './VisualContentBuilder.tsx';
import { AdminActionButton, AdminLoadingState, AdminSpinner } from './AdminUI.tsx';

const sections = [
  ['overview', 'Overview'], ['projects', 'Projects'], ['posts', 'Blog'], ['comments', 'Comments'], ['services', 'Services'],
  ['testimonials', 'Testimonials'], ['inquiries', 'Inquiries'], ['chat', 'Live chat'], ['payments', 'Payments'],
  ['assistant', 'Assistant FAQs'], ['settings', 'Site settings'], ['activity', 'Activity log'],
];
const sectionGroups = [
  ['OVERVIEW', ['overview']],
  ['CONTENT', ['projects', 'posts', 'services', 'testimonials']],
  ['INBOX', ['comments', 'inquiries', 'chat']],
  ['SYSTEM', ['payments', 'assistant', 'settings', 'activity']],
];
const sectionIcons = {
  overview: <><rect x="3.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="3.5" y="13.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="13.5" width="7" height="7" rx="1.5" /></>,
  projects: <><rect x="4" y="4" width="16" height="16" rx="2" /><path d="M8 9h8M8 13h5M8 17h3" /></>,
  posts: <><path d="M7 3.5h7l4.5 4.5v12a.5.5 0 0 1-.5.5H7a2 2 0 0 1-2-2V5.5a2 2 0 0 1 2-2Z" /><path d="M14 3.5V9h5.5M8.5 13h7M8.5 16.5h7" /></>,
  comments: <><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H6l-2.5 1.5.8-4A7.5 7.5 0 1 1 20 11.5Z" /><path d="M8 11h8M8 14h5" /></>,
  services: <><path d="M4 8h16M6 4h12l2 4-2 12H6L4 8l2-4Z" /><path d="m9 13 2 2 4-4" /></>,
  testimonials: <><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H6l-2.5 1.5.8-4A7.5 7.5 0 1 1 20 11.5Z" /><path d="M8 10c.4-1.3 2.2-1.3 2.6 0M13.4 10c.4-1.3 2.2-1.3 2.6 0M9 14c1.4 1.5 4.6 1.5 6 0" /></>,
  inquiries: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m4 7 8 6 8-6" /></>,
  chat: <><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H6l-2.5 1.5.8-4A7.5 7.5 0 1 1 20 11.5Z" /><path d="M8 10h8M8 13h6" /></>,
  payments: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 10h18M7 15h4" /></>,
  assistant: <><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4" /><circle cx="12" cy="12" r="5" /><path d="M10 12h4M12 10v4" /></>,
  settings: <><path d="M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z" /><path d="m19.4 15 .1.1a1.8 1.8 0 0 1-2.5 2.5l-.1-.1a1.8 1.8 0 0 0-3 .9v.2a1.8 1.8 0 0 1-3.6 0v-.2a1.8 1.8 0 0 0-3-.9l-.1.1a1.8 1.8 0 0 1-2.5-2.5l.1-.1a1.8 1.8 0 0 0-.9-3h-.2a1.8 1.8 0 0 1 0-3.6h.2a1.8 1.8 0 0 0 .9-3l-.1-.1a1.8 1.8 0 0 1 2.5-2.5l.1.1a1.8 1.8 0 0 0 3-.9v-.2a1.8 1.8 0 0 1 3.6 0v.2a1.8 1.8 0 0 0 3 .9l.1-.1a1.8 1.8 0 0 1 2.5 2.5l-.1.1a1.8 1.8 0 0 0 .9 3h.2a1.8 1.8 0 0 1 0 3.6h-.2a1.8 1.8 0 0 0-.9 3Z" /></>,
  activity: <><path d="M3 12h4l2.2-6 4.2 12 2.2-6H21" /></>,
};

const contentFields = {
  projects: [
    ['title', 'Project title', 'text', true], ['slug', 'URL slug', 'text', true], ['summary', 'Short summary', 'textarea', true],
    ['projectType', 'Project type', 'text'], ['clientLabel', 'Client or industry label', 'text'], ['clientApproved', 'Client label approved for public display', 'toggle'],
    ['coverImage', 'Cover image URL', 'image'], ['coverAlt', 'Cover image alt text', 'text'], ['gallery', 'Gallery image URLs (one per line)', 'list'],
    ['videoUrl', 'Video URL', 'url'], ['services', 'Services (one per line)', 'list'], ['technologies', 'Technologies (one per line)', 'list'],
    ['featured', 'Feature on homepage', 'toggle'], ['problem', 'Problem', 'textarea'], ['approach', 'Approach', 'textarea'],
    ['decisions', 'Key decisions', 'textarea'], ['deliverables', 'Deliverables', 'textarea'], ['outcome', 'Outcome', 'textarea'],
    ['liveUrl', 'Live project URL', 'url'], ['sourceUrl', 'Source code URL', 'url'], ['seoTitle', 'SEO title', 'text'],
    ['seoDescription', 'SEO description', 'textarea'], ['canonicalUrl', 'Canonical URL', 'url'], ['socialImage', 'Social sharing image URL', 'image'],
    ['status', 'Publication status', 'status'], ['sortOrder', 'Order', 'number'],
  ],
  posts: [
    ['title', 'Article title', 'text', true], ['slug', 'URL slug', 'text', true], ['excerpt', 'Excerpt', 'textarea'],
    ['bodyMarkdown', 'Article (Markdown)', 'markdown'], ['coverImage', 'Cover image URL', 'image'], ['coverAlt', 'Cover image alt text', 'text'],
    ['author', 'Author', 'text'], ['categories', 'Categories (one per line)', 'list'], ['tags', 'Tags (one per line)', 'list'],
    ['seoTitle', 'SEO title', 'text'], ['seoDescription', 'SEO description', 'textarea'], ['canonicalUrl', 'Canonical URL', 'url'],
    ['socialImage', 'Social sharing image URL', 'image'], ['publishedAt', 'Publish date (optional ISO date)', 'text'], ['status', 'Publication status', 'status'],
  ],
  services: [
    ['title', 'Service title', 'text', true], ['slug', 'URL slug', 'text', true], ['summary', 'Summary', 'textarea', true],
    ['description', 'Full description', 'textarea'], ['details', 'Service details (one per line)', 'list'], ['ctaText', 'CTA text', 'text'],
    ['available', 'Currently available', 'toggle'], ['visible', 'Show on public site', 'toggle'], ['sortOrder', 'Order', 'number'],
  ],
  testimonials: [
    ['quote', 'Quote', 'textarea', true], ['author', 'Author', 'text', true], ['role', 'Role', 'text'], ['organization', 'Organization', 'text'],
    ['approved', 'Approved by the person quoted', 'toggle'], ['visible', 'Show on public site', 'toggle'], ['sortOrder', 'Order', 'number'],
  ],
  faqs: [
    ['question', 'Question', 'text', true], ['answer', 'Answer', 'textarea', true], ['published', 'Show in assistant', 'toggle'], ['sortOrder', 'Order', 'number'],
  ],
};

const blankRecords = {
  projects: { title: '', slug: '', summary: '', clientLabel: '', clientApproved: false, coverImage: '', coverAlt: '', gallery: [], videoUrl: '', projectType: '', services: [], technologies: [], contentBlocks: [], featured: false, problem: '', approach: '', decisions: '', deliverables: '', outcome: '', liveUrl: '', sourceUrl: '', seoTitle: '', seoDescription: '', canonicalUrl: '', socialImage: '', status: 'draft', sortOrder: 0 },
  posts: { title: '', slug: '', excerpt: '', bodyMarkdown: '', contentBlocks: [], coverImage: '', coverAlt: '', author: '', categories: [], tags: [], seoTitle: '', seoDescription: '', canonicalUrl: '', socialImage: '', publishedAt: '', status: 'draft' },
  services: { title: '', slug: '', summary: '', description: '', details: [], ctaText: '', available: true, visible: true, sortOrder: 0 },
  testimonials: { quote: '', author: '', role: '', organization: '', approved: false, visible: false, sortOrder: 0 },
  faqs: { question: '', answer: '', published: true, sortOrder: 0 },
};

const labels = { ...Object.fromEntries(sections), faqs: 'Assistant FAQs' };
const recordLabel = (resource, item) => resource === 'testimonials' ? item.author : resource === 'faqs' ? item.question : item.title;
const recordStatus = (resource, item) => item.status || (resource === 'faqs' ? (item.published ? 'published' : 'hidden') : resource === 'testimonials' && !item.approved ? 'approval needed' : item.visible ? 'visible' : 'hidden');
const recordDetail = (resource, item) => resource === 'testimonials'
  ? [item.role, item.organization].filter(Boolean).join(' · ') || (item.quote || 'Testimonial').slice(0, 90)
  : resource === 'faqs'
    ? (item.answer || 'Assistant answer').slice(0, 90)
    : (item.summary || item.description || item.slug || 'Service').slice(0, 90);

function AdminBrand() {
  return <a className="admin-brand" href="/" aria-label="Return to public site"><span className="admin-brand-mark" aria-hidden="true"><svg viewBox="0 0 40 42" focusable="false"><path className="admin-brand-ring" d="M32 8C22 1 10 4 5.8 14.1c-4.3 10.2.2 21.1 10.3 24.1 6 1.8 12.4-.2 16-4.5" /><path className="admin-brand-code" d="m19 16-6 5 6 5m4 1 4-12" /></svg></span><span className="admin-brand-wordmark"><span><strong>codec</strong><b>STUDIO</b></span><small>CONTENT ADMIN</small></span></a>;
}

function AdminIcon({ name, size = 17 }) {
  return <svg className="admin-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{sectionIcons[name] || sectionIcons.overview}</svg>;
}

function AdminLogin({ hasAdmin, onLogin }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event) {
    event.preventDefault(); setBusy(true); setError('');
    try { await onLogin(email, password); } catch (reason) { setError(reason.message); }
    finally { setBusy(false); }
  }
  return <main className="admin-login-wrap"><div className="admin-login-card"><AdminBrand />{hasAdmin ? <><p className="admin-kicker">PRIVATE ADMIN AREA</p><h1>Welcome back.</h1><p className="admin-subtitle">Sign in to manage your portfolio content and project enquiries.</p><form onSubmit={submit} className="admin-login-form"><label>Email address<input type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} /></label><label>Password<input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} /></label>{error && <p className="admin-error" role="alert">{error}</p>}<AdminActionButton className="button button-dark" type="submit" loading={busy} loadingLabel="Signing in…">Sign in <span aria-hidden="true">↗</span></AdminActionButton></form></> : <><p className="admin-kicker">FIRST-TIME SETUP</p><h1>Create the owner account.</h1><p className="admin-subtitle">No admin account exists yet. Create one from the project terminal. Password entry is hidden while you type.</p><pre className="setup-command">npm run admin:create</pre><p className="admin-footnote">Keep the account password private. The public site does not expose admin links.</p></>}</div></main>;
}

function Field({ field, value, onChange, csrfToken, uploadImage, uploading = false }) {
  const [key, label, type, required] = field;
  const stringValue = Array.isArray(value) ? value.join('\n') : value ?? '';
  const id = `field-${key}`;
  if (type === 'toggle') return <label className="admin-toggle" htmlFor={id}><input id={id} type="checkbox" checked={Boolean(value)} onChange={(event) => onChange(key, event.target.checked)} /><span>{label}</span></label>;
  if (type === 'status') return <label className="admin-field" htmlFor={id}><span>{label}</span><select id={id} value={value || 'draft'} onChange={(event) => onChange(key, event.target.value)}><option value="draft">Draft</option><option value="published">Published</option><option value="archived">Archived</option></select></label>;
  if (type === 'image') return <div className="admin-field"><label htmlFor={id}>{label}</label><div className="admin-image-field"><input id={id} type="text" inputMode="url" placeholder="https://… or upload an image" value={stringValue} onChange={(event) => onChange(key, event.target.value)} /><label className={`upload-button${uploading ? ' is-loading' : ''}`}>{uploading ? <><AdminSpinner label="Uploading image" /> Uploading…</> : 'Upload'}<input type="file" accept="image/png,image/jpeg,image/gif,image/webp" disabled={uploading} onChange={(event) => uploadImage(key, event.target.files?.[0])} /></label></div><small>PNG, JPEG, GIF, or WebP. Maximum 5 MB. Alt text is edited separately.</small></div>;
  if (type === 'textarea' || type === 'list' || type === 'markdown') return <label className={`admin-field${type === 'markdown' ? ' markdown-field' : ''}`} htmlFor={id}><span>{label}</span><textarea id={id} required={required} rows={type === 'markdown' ? 16 : type === 'list' ? 4 : 3} value={stringValue} onChange={(event) => onChange(key, event.target.value)} placeholder={type === 'list' ? 'One item per line' : type === 'markdown' ? 'Write with Markdown. Raw HTML is cleaned before publication.' : ''} />{type === 'markdown' && <small>Markdown supported. Script and unsafe HTML are removed from published output.</small>}</label>;
  return <label className="admin-field" htmlFor={id}><span>{label}</span><input id={id} type={type === 'number' ? 'number' : type === 'url' ? 'url' : 'text'} min={type === 'number' ? '0' : undefined} required={required} value={stringValue} onChange={(event) => onChange(key, type === 'number' ? Number(event.target.value) : event.target.value)} /></label>;
}

function ContentManager({ resource, csrfToken }) {
  const [items, setItems] = useState([]);
  const [selected, setSelected] = useState(null);
  const [form, setForm] = useState(blankRecords[resource]);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [busyAction, setBusyAction] = useState('');
  const [loading, setLoading] = useState(true);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [notice, setNotice] = useState({ type: '', text: '' });
  const [projectEditorOpen, setProjectEditorOpen] = useState(false);
  const [projectDirty, setProjectDirty] = useState(false);
  const [projectConfirmation, setProjectConfirmation] = useState(null);
  const [openingItemId, setOpeningItemId] = useState('');
  const [bulkSelectedIds, setBulkSelectedIds] = useState([]);
  const [managerSelectedIds, setManagerSelectedIds] = useState([]);

  const [refresh, setRefresh] = useState(0);
  const [previewVisible, setPreviewVisible] = useState(false);
  const [previewHtml, setPreviewHtml] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    adminRequest(`/resources/${resource}`).then((data) => { if (active) setItems(data); }).catch((error) => { if (active) setNotice({ type: 'error', text: error.message }); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [resource, refresh]);

  useEffect(() => {
    setManagerSelectedIds([]);
    setSearch('');
    setSelected(null);
    setForm({ ...blankRecords[resource] });
    setPreviewVisible(false);
    setPreviewHtml('');
    setNotice({ type: '', text: '' });
    setProjectEditorOpen(false);
    setProjectDirty(false);
    setOpeningItemId('');
  }, [resource]);

  useEffect(() => {
    if (resource !== 'projects' || !projectEditorOpen || !projectDirty) return undefined;
    const protectUnsavedDraft = (event) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', protectUnsavedDraft);
    return () => window.removeEventListener('beforeunload', protectUnsavedDraft);
  }, [resource, projectEditorOpen, projectDirty]);

  const filtered = useMemo(() => items.filter((item) => `${recordLabel(resource, item) || ''} ${recordDetail(resource, item)} ${item.slug || ''} ${recordStatus(resource, item)}`.toLowerCase().includes(search.trim().toLowerCase())), [items, search, resource]);
  async function startNew() {
    if (resource === 'projects' && openingItemId) return;
    const transitionToProjectEditor = resource === 'projects' && !projectEditorOpen;
    setSelected(null); setForm({ ...blankRecords[resource] }); setPreviewVisible(false); setPreviewHtml(''); setNotice({ type: '', text: '' }); setProjectDirty(false);
    if (transitionToProjectEditor) {
      setOpeningItemId('new');
      await new Promise((resolve) => window.setTimeout(resolve, 180));
      setProjectEditorOpen(true);
      window.setTimeout(() => setOpeningItemId((current) => current === 'new' ? '' : current), 320);
    }
  }
  async function edit(item) {
    if (openingItemId) return;
    if (item?.id) {
      setOpeningItemId(item.id);
      await new Promise((resolve) => window.setTimeout(resolve, 220));
    }
    setSelected(item); setForm({ ...blankRecords[resource], ...item }); setPreviewVisible(false); setPreviewHtml(''); setNotice({ type: '', text: '' }); setProjectDirty(false);
    if (resource === 'projects') { setProjectEditorOpen(true); setOpeningItemId(''); }
    else setOpeningItemId('');
  }
  function change(key, value) { setPreviewVisible(false); setPreviewHtml(''); if (resource === 'projects') setProjectDirty(true); setForm((current) => ({ ...current, [key]: value })); }

  async function togglePreview() {
    if (previewVisible) return setPreviewVisible(false);
    setPreviewVisible(true);
    if (resource !== 'posts') return;
    setPreviewLoading(true);
    try {
      const result = await adminRequest('/preview/markdown', { method: 'POST', body: { markdown: form.bodyMarkdown || '' }, csrfToken });
      setPreviewHtml(result.html);
    } catch (error) { setNotice({ type: 'error', text: error.message }); }
    finally { setPreviewLoading(false); }
  }

  async function uploadImage(key, file) {
    if (!file) return;
    setUploadingImage(true);
    setNotice({ type: '', text: '' });
    const data = new FormData(); data.set('image', file);
    try {
      const result = await adminRequest('/uploads', { method: 'POST', body: data, csrfToken });
      change(key, result.url); setNotice({ type: 'success', text: 'Image uploaded. Save this content to keep the URL.' });
    } catch (error) { setNotice({ type: 'error', text: error.message }); }
    finally { setUploadingImage(false); }
  }

  async function save(event, overrides = {}) {
    event?.preventDefault?.(); setBusy(true); setBusyAction(overrides.status === 'published' ? 'publish' : 'save'); setNotice({ type: '', text: '' });
    try {
      const route = `/resources/${resource}${selected?.id ? `/${encodeURIComponent(selected.id)}` : ''}`;
      const result = await adminRequest(route, { method: selected?.id ? 'PUT' : 'POST', body: { ...form, ...overrides }, csrfToken });
      setNotice({ type: 'success', text: overrides.status === 'published' ? 'Published on the public site.' : 'Changes saved.' });
      setRefresh((value) => value + 1); setSelected(result); setForm({ ...blankRecords[resource], ...result }); setProjectDirty(false);
    } catch (error) { setNotice({ type: 'error', text: error.message }); }
    finally { setBusy(false); setBusyAction(''); }
  }

  async function performArchive() {
    if (!selected?.id) return;
    setBusy(true); setBusyAction('archive');
    try {
      const result = await adminRequest(`/resources/${resource}/${encodeURIComponent(selected.id)}`, { method: 'DELETE', csrfToken });
      setNotice({ type: 'success', text: 'Item archived or hidden.' }); setRefresh((value) => value + 1); setSelected(result); setForm({ ...blankRecords[resource], ...result }); setProjectDirty(false);
    } catch (error) { setNotice({ type: 'error', text: error.message }); }
    finally { setBusy(false); setBusyAction(''); }
  }
  async function runGenericBulkVisibility(visible) {
    const targets = items.filter((item) => managerSelectedIds.includes(item.id));
    if (!targets.length) return;
    setBusy(true); setBusyAction(visible ? 'bulk-show' : 'bulk-hide'); setNotice({ type: '', text: '' });
    const updates = [];
    let failed = 0;
    try {
      for (const item of targets) {
        try {
          const body = resource === 'faqs' ? { ...item, published: visible } : { ...item, visible };
          updates.push(await adminRequest(`/resources/${resource}/${encodeURIComponent(item.id)}`, { method: 'PUT', body, csrfToken }));
        } catch { failed += 1; }
      }
      if (updates.length) setItems((current) => current.map((item) => updates.find((updated) => updated.id === item.id) || item));
      setManagerSelectedIds([]);
      setNotice({ type: failed ? 'error' : 'success', text: failed ? `${updates.length} item${updates.length === 1 ? '' : 's'} updated; ${failed} failed. Retry the remaining items.` : `${updates.length} item${updates.length === 1 ? '' : 's'} ${visible ? resource === 'faqs' ? 'added to the assistant' : 'shown on the site' : resource === 'faqs' ? 'removed from the assistant' : 'hidden from the site'}.` });
    } finally { setBusy(false); setBusyAction(''); }
  }
  function archive() {
    if (!selected?.id) return;
    if (resource === 'projects') {
      setProjectConfirmation({ title: projectDirty ? 'Discard changes and archive this project?' : 'Archive this project?', message: projectDirty ? 'The saved project will be archived and the unsaved edits in this editor will be discarded.' : 'This project will stop appearing publicly and remain recoverable in the project list.', confirmLabel: 'Archive project', danger: true, onConfirm: performArchive });
      return;
    }
    if (window.confirm(`Archive “${recordLabel(resource, selected)}”? It will stop appearing publicly and remain recoverable in the admin list.`)) void performArchive();
  }

  async function runProjectBulk(status) {
    const targets = items.filter((item) => bulkSelectedIds.includes(item.id));
    if (!targets.length) return;
    setBusy(true); setBusyAction(`bulk-${status}`);
    setNotice({ type: '', text: '' });
    const updates = [];
    let failed = 0;
    try {
      for (const item of targets) {
        try {
          const result = status === 'archived'
            ? await adminRequest(`/resources/projects/${encodeURIComponent(item.id)}`, { method: 'DELETE', csrfToken })
            : await adminRequest(`/resources/projects/${encodeURIComponent(item.id)}`, { method: 'PUT', body: { ...item, status }, csrfToken });
          updates.push(result);
        } catch { failed += 1; }
      }
      if (updates.length) setItems((current) => current.map((item) => updates.find((updated) => updated.id === item.id) || item));
      setBulkSelectedIds([]);
      setNotice({ type: failed ? 'error' : 'success', text: failed ? `${updates.length} project${updates.length === 1 ? '' : 's'} updated; ${failed} failed. Please retry the remaining items.` : `${updates.length} project${updates.length === 1 ? '' : 's'} ${status === 'archived' ? 'archived' : status === 'published' ? 'published' : 'moved to drafts'}.` });
    } finally { setBusy(false); setBusyAction(''); }
  }

  if (resource === 'projects') {
    function requestProjectEdit(item) {
      if (projectDirty) setProjectConfirmation({ title: 'Discard unsaved project changes?', message: 'Your edits will be lost if you switch to another project now.', confirmLabel: 'Discard and switch', onConfirm: () => edit(item) });
      else edit(item);
    }
    function requestProjectNew() {
      if (projectDirty) setProjectConfirmation({ title: 'Discard unsaved project changes?', message: 'Your edits will be lost if you start a new project now.', confirmLabel: 'Discard and continue', onConfirm: startNew });
      else startNew();
    }
    function requestProjectExit() {
      const leave = () => { setProjectEditorOpen(false); setProjectDirty(false); };
      if (projectDirty) setProjectConfirmation({ title: 'Leave without saving?', message: 'This project has unsaved changes. Leave the editor and discard them?', confirmLabel: 'Discard changes', onConfirm: leave });
      else leave();
    }
    const visibleProjectIds = filtered.map((item) => item.id).filter(Boolean);
    const allProjectsSelected = visibleProjectIds.length > 0 && visibleProjectIds.every((id) => bulkSelectedIds.includes(id));
    function toggleProject(id, checked) { setBulkSelectedIds((current) => checked ? [...new Set([...current, id])] : current.filter((itemId) => itemId !== id)); }
    function requestBulkProjectArchive() {
      setProjectConfirmation({ title: `Archive ${bulkSelectedIds.length} selected project${bulkSelectedIds.length === 1 ? '' : 's'}?`, message: 'The selected projects will be removed from the public portfolio. You can restore them later from this list.', confirmLabel: 'Archive selected', danger: true, onConfirm: () => runProjectBulk('archived') });
    }
    if (projectEditorOpen) return <><VisualContentBuilder resource={resource} items={items} loading={loading} opening={Boolean(openingItemId)} openingLabel={openingItemId === 'new' ? 'Preparing a new project…' : undefined} selected={selected} form={form} onEdit={requestProjectEdit} onNew={requestProjectNew} onExit={requestProjectExit} onChange={change} onDirty={() => setProjectDirty(true)} onSave={save} onPublish={() => save(undefined, { status: 'published' })} onArchive={archive} busy={busy} busyAction={busyAction} notice={notice} csrfToken={csrfToken} />{projectConfirmation && <AdminConfirmDialog confirmation={projectConfirmation} onCancel={() => setProjectConfirmation(null)} onConfirm={() => { const action = projectConfirmation.onConfirm; setProjectConfirmation(null); action?.(); }} />}</>;
    return <section className="admin-section project-workspace">
      <div className="admin-section-heading"><div><p className="admin-kicker">PORTFOLIO WORKSPACE</p><h1>Projects</h1><p>Shape each case study with images, video, and a clear story.</p></div><AdminActionButton className="admin-primary" type="button" onClick={requestProjectNew} loading={openingItemId === 'new'} loadingLabel="Preparing editor…">+ New project</AdminActionButton></div>
      <div className="project-library-toolbar">
        <label className="admin-search"><span className="sr-only">Search projects</span><input type="search" value={search} onChange={(event) => { setSearch(event.target.value); setBulkSelectedIds([]); }} placeholder="Search projects" /></label>
        {bulkSelectedIds.length > 0 && <div className="project-bulk-actions" role="toolbar" aria-label="Bulk project actions"><span>{bulkSelectedIds.length} selected</span><AdminActionButton className="admin-quiet" type="button" onClick={() => runProjectBulk('published')} loading={busyAction === 'bulk-published'} disabled={busy && busyAction !== 'bulk-published'} loadingLabel="Publishing…">Publish</AdminActionButton><AdminActionButton className="admin-quiet" type="button" onClick={() => runProjectBulk('draft')} loading={busyAction === 'bulk-draft'} disabled={busy && busyAction !== 'bulk-draft'} loadingLabel="Updating…">Move to drafts</AdminActionButton><AdminActionButton className="admin-quiet danger" type="button" onClick={requestBulkProjectArchive} loading={busyAction === 'bulk-archived'} disabled={busy} loadingLabel="Archiving…">Archive</AdminActionButton><button className="admin-quiet" type="button" onClick={() => setBulkSelectedIds([])} disabled={busy}>Clear</button></div>}
      </div>
      {notice.text && <p className={`admin-notice ${notice.type}`} role="status">{notice.text}</p>}
      <div className="project-library">
        {loading ? <AdminLoadingState label="Loading projects" variant="rows" count={4} /> : filtered.length ? <div className="admin-table-scroll"><table className="admin-data-table project-admin-table"><thead><tr><th className="selection-column"><input type="checkbox" aria-label="Select all visible projects" checked={allProjectsSelected} disabled={busy} onChange={(event) => setBulkSelectedIds(event.target.checked ? visibleProjectIds : [])} /></th><th>Project</th><th>Type</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead><tbody>{filtered.map((item) => <tr key={item.id} className={bulkSelectedIds.includes(item.id) ? 'is-selected' : ''}><td className="selection-column"><input type="checkbox" aria-label={`Select ${item.title || 'project'}`} checked={bulkSelectedIds.includes(item.id)} disabled={busy} onChange={(event) => toggleProject(item.id, event.target.checked)} /></td><td><button className="admin-table-record project-table-record" type="button" disabled={busy} onClick={() => requestProjectEdit(item)}><span className="project-library-cover">{item.coverImage ? <img src={item.coverImage} alt="" /> : <span aria-hidden="true">↗</span>}</span><span><strong>{item.title || 'Untitled project'}</strong><small>{item.clientLabel || 'Case study'}{item.updatedAt ? ` · Updated ${prettyDate(item.updatedAt)}` : ''}</small></span></button></td><td>{item.projectType || 'Case study'}</td><td><span className={`admin-table-status is-${item.status || 'draft'}`}>{recordStatus(resource, item)}</span></td><td className="table-action-cell"><AdminActionButton className="admin-quiet project-library-open" type="button" onClick={() => requestProjectEdit(item)} loading={openingItemId === item.id} disabled={busy && openingItemId !== item.id} loadingLabel="Opening…" aria-label={`Open ${item.title || 'project'}`}>↗</AdminActionButton></td></tr>)}</tbody></table></div> : <div className="project-library-empty"><span>01</span><h2>Your case studies start here.</h2><p>Add a project, build its story visually, and preview it before publishing.</p><button className="admin-secondary" type="button" onClick={requestProjectNew}>Create your first project</button></div>}
      </div>
      {projectConfirmation && <AdminConfirmDialog confirmation={projectConfirmation} onCancel={() => setProjectConfirmation(null)} onConfirm={() => { const action = projectConfirmation.onConfirm; setProjectConfirmation(null); action?.(); }} />}
    </section>;
  }

  const title = labels[resource];
  const recordHeading = resource === 'faqs' ? 'FAQ' : title.slice(0, -1);
  const visibleManagerIds = filtered.map((item) => item.id).filter(Boolean);
  const allManagerSelected = visibleManagerIds.length > 0 && visibleManagerIds.every((id) => managerSelectedIds.includes(id));
  const selectedManagerItems = items.filter((item) => managerSelectedIds.includes(item.id));
  const canShowManagerItems = resource !== 'testimonials' || selectedManagerItems.every((item) => item.approved);
  function toggleManagerSelection(id, checked) { setManagerSelectedIds((current) => checked ? [...new Set([...current, id])] : current.filter((itemId) => itemId !== id)); }
  return <section className="admin-section"><div className="admin-section-heading"><div><p className="admin-kicker">CONTENT MANAGEMENT</p><h1>{title}</h1><p>Changes are saved to the site database. Published content appears on the public site.</p></div><button className="admin-primary" type="button" onClick={startNew}>+ New {resource === 'posts' ? 'article' : resource === 'faqs' ? 'FAQ' : resource.slice(0, -1)}</button></div>
    <div className="manager-layout"><div className="manager-list"><div className="manager-library-toolbar"><label className="admin-search"><span className="sr-only">Search {title.toLowerCase()}</span><input type="search" placeholder={`Search ${title.toLowerCase()}`} value={search} onChange={(event) => { setSearch(event.target.value); setManagerSelectedIds([]); }} /></label>{managerSelectedIds.length > 0 && <div className="manager-bulk-actions" role="toolbar" aria-label={`Bulk ${title.toLowerCase()} actions`}><span>{managerSelectedIds.length} selected</span><AdminActionButton className="admin-quiet" type="button" onClick={() => runGenericBulkVisibility(true)} loading={busyAction === 'bulk-show'} disabled={busy || !canShowManagerItems} loadingLabel="Updating…">{resource === 'faqs' ? 'Add to assistant' : 'Show on site'}</AdminActionButton><AdminActionButton className="admin-quiet" type="button" onClick={() => runGenericBulkVisibility(false)} loading={busyAction === 'bulk-hide'} disabled={busy && busyAction !== 'bulk-hide'} loadingLabel="Updating…">{resource === 'faqs' ? 'Remove from assistant' : 'Hide from site'}</AdminActionButton><button className="admin-quiet" type="button" onClick={() => setManagerSelectedIds([])} disabled={busy}>Clear</button>{resource === 'testimonials' && !canShowManagerItems && <small>Unapproved testimonials cannot be shown.</small>}</div>}</div>{loading ? <AdminLoadingState label={`Loading ${title.toLowerCase()}`} variant="rows" count={4} /> : filtered.length ? <div className="admin-table-scroll manager-table-scroll"><table className="admin-data-table manager-data-table"><thead><tr><th className="selection-column"><input type="checkbox" aria-label={`Select all visible ${title.toLowerCase()}`} checked={allManagerSelected} disabled={busy || visibleManagerIds.length === 0} onChange={(event) => setManagerSelectedIds(event.target.checked ? visibleManagerIds : [])} /></th><th>{recordHeading}</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead><tbody>{filtered.map((item) => <tr key={item.id} className={`${selected?.id === item.id ? 'is-current ' : ''}${managerSelectedIds.includes(item.id) ? 'is-selected' : ''}`}><td className="selection-column"><input type="checkbox" aria-label={`Select ${recordLabel(resource, item) || 'item'}`} checked={managerSelectedIds.includes(item.id)} disabled={busy} onChange={(event) => toggleManagerSelection(item.id, event.target.checked)} /></td><td><button className="admin-table-record manager-table-record" type="button" disabled={busy} onClick={() => edit(item)}><span className="manager-table-monogram">{(recordLabel(resource, item) || '•').slice(0, 1).toUpperCase()}</span><span><strong>{recordLabel(resource, item) || 'Untitled item'}</strong><small>{openingItemId === item.id ? 'Opening editor…' : recordDetail(resource, item)}</small></span></button></td><td><span className={`admin-table-status is-${recordStatus(resource, item).replace(/\s+/g, '-')}`}>{recordStatus(resource, item)}</span></td><td className="table-action-cell"><AdminActionButton className="admin-quiet manager-table-open" type="button" onClick={() => edit(item)} loading={openingItemId === item.id} disabled={busy && openingItemId !== item.id} loadingLabel="Opening…" aria-label={`Open ${recordLabel(resource, item) || 'item'}`}>↗</AdminActionButton></td></tr>)}</tbody></table></div> : <p className="admin-empty manager-empty">No items yet. Add the first one when you’re ready.</p>}</div>
      <form className="admin-editor" onSubmit={save}><div className="admin-editor-heading"><div><p className="admin-kicker">{selected?.id ? `EDIT ${resource.toUpperCase()}` : `NEW ${resource.toUpperCase()}`}</p><h2>{selected?.id ? recordLabel(resource, selected) : `Create ${resource === 'posts' ? 'article' : resource === 'faqs' ? 'FAQ' : resource.slice(0, -1)}`}</h2></div><div className="admin-editor-tools">{['projects', 'posts'].includes(resource) && <button className="admin-quiet" type="button" aria-expanded={previewVisible} onClick={togglePreview}>{previewVisible ? 'Hide preview' : 'Preview'}</button>}{selected?.id && <AdminActionButton className="admin-quiet danger" type="button" onClick={archive} loading={busyAction === 'archive'} disabled={busy && busyAction !== 'archive'} loadingLabel="Archiving…">Archive</AdminActionButton>}</div></div>
        {previewVisible && <section className="content-preview" aria-label="Draft preview"><p className="admin-kicker">UNSAVED PREVIEW · NOT PUBLIC</p>{form.coverImage && <img src={form.coverImage} alt={form.coverAlt || ''} />}{form.projectType && <p className="eyebrow">{form.projectType}</p>}<h2>{form.title || 'Untitled content'}</h2><p>{form.summary || form.excerpt || 'Add a short summary to preview it here.'}</p>{resource === 'projects' && <>{form.technologies?.length > 0 && <p className="preview-tags">{form.technologies.join(' · ')}</p>}{['problem', 'approach', 'decisions', 'deliverables', 'outcome'].filter((key) => form[key]).map((key) => <div className="preview-copy-block" key={key}><h3>{{ problem: 'The challenge', approach: 'Approach', decisions: 'Key decisions', deliverables: 'What was delivered', outcome: 'Outcome' }[key]}</h3><p>{form[key]}</p></div>)}</>}{resource === 'posts' && <><p className="preview-tags">{form.author || 'Author'}{form.categories?.length ? ` · ${form.categories.join(' · ')}` : ''}</p>{previewLoading ? <p className="admin-muted admin-inline-loading"><AdminSpinner label="Rendering article preview" /> Rendering preview…</p> : <article className="article-body preview-article" dangerouslySetInnerHTML={{ __html: previewHtml }} />}</>}</section>}
        <div className="admin-fields">{contentFields[resource].map((field) => <Field key={field[0]} field={field} value={form[field[0]]} onChange={change} csrfToken={csrfToken} uploadImage={uploadImage} uploading={uploadingImage} />)}</div><div className="admin-editor-actions"><AdminActionButton className="admin-primary" type="submit" loading={busyAction === 'save'} disabled={busy && busyAction !== 'save'} loadingLabel="Saving…">Save changes</AdminActionButton>{notice.text && <p className={`admin-notice ${notice.type}`} role="status">{notice.text}</p>}</div></form>
    </div>
  </section>;
}

const BLOG_VIEW_KEY = 'codec-admin-blog-view';
const blogViews = [
  ['overview', 'Overview'], ['all', 'All articles'], ['published', 'Published'], ['draft', 'Drafts'], ['archived', 'Trash'],
];
const slugFromTitle = (value) => String(value || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 160);
const articleStatus = (item) => item.status || 'draft';

function BlogWorkspace({ csrfToken }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [viewLoading, setViewLoading] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [view, setView] = useState(() => {
    try {
      const saved = window.localStorage.getItem(BLOG_VIEW_KEY);
      return blogViews.some(([key]) => key === saved) ? saved : 'overview';
    } catch { return 'overview'; }
  });
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(null);
  const [selectedArticleIds, setSelectedArticleIds] = useState([]);
  const [openingItemId, setOpeningItemId] = useState('');
  const [form, setForm] = useState({ ...blankRecords.posts });
  const [editorOpen, setEditorOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [busyAction, setBusyAction] = useState('');
  const [restoreBusyId, setRestoreBusyId] = useState('');
  const [dirty, setDirty] = useState(false);
  const [confirmation, setConfirmation] = useState(null);
  const [notice, setNotice] = useState({ type: '', text: '' });

  function changeView(nextView) {
    setView(nextView);
    setSelectedArticleIds([]);
    try { window.localStorage.setItem(BLOG_VIEW_KEY, nextView); } catch { /* Storage may be disabled. */ }
  }

  useEffect(() => {
    try { window.localStorage.setItem(BLOG_VIEW_KEY, view); } catch { /* Storage may be disabled. */ }
  }, [view]);

  useEffect(() => {
    if (editorOpen) return undefined;
    setViewLoading(true);
    const timer = window.setTimeout(() => setViewLoading(false), 180);
    return () => window.clearTimeout(timer);
  }, [view, editorOpen]);

  useEffect(() => {
    if (!editorOpen || !dirty) return undefined;
    const protectUnsavedDraft = (event) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', protectUnsavedDraft);
    return () => window.removeEventListener('beforeunload', protectUnsavedDraft);
  }, [editorOpen, dirty]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    adminRequest('/resources/posts').then((data) => { if (active) setItems(Array.isArray(data) ? data : []); })
      .catch((error) => { if (active) setNotice({ type: 'error', text: error.message }); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [refresh]);

  const counts = useMemo(() => ({
    all: items.length,
    published: items.filter((item) => articleStatus(item) === 'published').length,
    draft: items.filter((item) => articleStatus(item) === 'draft').length,
    archived: items.filter((item) => articleStatus(item) === 'archived').length,
  }), [items]);
  const visibleItems = useMemo(() => items
    .filter((item) => view === 'overview' ? articleStatus(item) !== 'archived' : view === 'all' || articleStatus(item) === view)
    .filter((item) => `${item.title || ''} ${item.slug || ''} ${(item.categories || []).join(' ')}`.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))), [items, view, search]);

  function beginCreate() {
    setNewTitle('');
    setCreateOpen(true);
    setNotice({ type: '', text: '' });
  }
  function startCreate() {
    if (editorOpen && dirty) {
      setConfirmation({ title: 'Discard unsaved changes?', message: 'Your article has edits that have not been saved. Discard them and start a new article?', confirmLabel: 'Discard and continue', onConfirm: beginCreate });
      return;
    }
    beginCreate();
  }
  async function openEditorForNew(event) {
    event.preventDefault();
    const title = newTitle.trim();
    if (!title) return;
    setBusy(true); setBusyAction('create');
    setNotice({ type: '', text: '' });
    try {
      const result = await adminRequest('/resources/posts', { method: 'POST', body: { ...blankRecords.posts, title, slug: slugFromTitle(title) }, csrfToken });
      setSelected(result);
      setForm({ ...blankRecords.posts, ...result });
      setDirty(false);
      setCreateOpen(false);
      setEditorOpen(true);
      changeView('draft');
      setRefresh((value) => value + 1);
    } catch (error) { setNotice({ type: 'error', text: error.message }); }
    finally { setBusy(false); setBusyAction(''); }
  }
  async function editArticle(item) {
    if (openingItemId) return;
    setOpeningItemId(item.id);
    await new Promise((resolve) => window.setTimeout(resolve, 220));
    setSelected(item);
    setForm({ ...blankRecords.posts, ...item });
    setDirty(false);
    setEditorOpen(true);
    setNotice({ type: '', text: '' });
    setOpeningItemId('');
  }
  function requestEditArticle(item) {
    if (editorOpen && item.id === selected?.id) return;
    if (editorOpen && dirty && item.id !== selected?.id) {
      setConfirmation({ title: 'Discard unsaved changes?', message: 'Your article has edits that have not been saved. Discard them and switch articles?', confirmLabel: 'Discard and switch', onConfirm: () => editArticle(item) });
      return;
    }
    editArticle(item);
  }
  function change(key, value) {
    setDirty(true);
    setForm((current) => ({ ...current, [key]: value }));
  }
  function exitEditor() {
    const leave = () => { setEditorOpen(false); setDirty(false); };
    if (dirty) {
      setConfirmation({ title: 'Leave without saving?', message: 'This article has unsaved changes. Leave the editor and discard them?', confirmLabel: 'Discard changes', onConfirm: leave });
      return;
    }
    leave();
  }
  async function save(event, overrides = {}) {
    event?.preventDefault?.();
    setBusy(true); setBusyAction(overrides.status === 'published' ? 'publish' : 'save');
    setNotice({ type: '', text: '' });
    try {
      const route = `/resources/posts${selected?.id ? `/${encodeURIComponent(selected.id)}` : ''}`;
      const result = await adminRequest(route, { method: selected?.id ? 'PUT' : 'POST', body: { ...form, ...overrides }, csrfToken });
      setSelected(result);
      setForm({ ...blankRecords.posts, ...result });
      setDirty(false);
      setNotice({ type: 'success', text: (overrides.status || form.status) === 'published' ? 'Article saved and published.' : 'Article saved as a draft.' });
      setRefresh((value) => value + 1);
    } catch (error) { setNotice({ type: 'error', text: error.message }); }
    finally { setBusy(false); setBusyAction(''); }
  }
  async function performMoveToTrash() {
    if (!selected?.id) return;
    setBusy(true); setBusyAction('archive');
    try {
      const result = await adminRequest(`/resources/posts/${encodeURIComponent(selected.id)}`, { method: 'DELETE', csrfToken });
      setItems((current) => current.map((item) => item.id === result.id ? result : item));
      setSelected(result);
      setForm({ ...blankRecords.posts, ...result });
      setDirty(false);
      setEditorOpen(false);
      changeView('archived');
      setNotice({ type: 'success', text: 'Article moved to the trash.' });
    } catch (error) { setNotice({ type: 'error', text: error.message }); }
    finally { setBusy(false); setBusyAction(''); }
  }
  function moveToTrash() {
    if (!selected?.id) return;
    setConfirmation({ title: 'Move article to trash?', message: dirty ? 'The article will move to trash and any unsaved edits will be discarded. You can restore the saved article later.' : 'The article will stop appearing in the journal. You can restore it from Trash later.', confirmLabel: 'Move to trash', danger: true, onConfirm: performMoveToTrash });
  }
  async function restoreArticle(item) {
    setRestoreBusyId(item.id);
    setBusy(true); setBusyAction('restore');
    setNotice({ type: '', text: '' });
    try {
      const result = await adminRequest(`/resources/posts/${encodeURIComponent(item.id)}`, { method: 'PUT', body: { ...item, status: 'draft' }, csrfToken });
      setItems((current) => current.map((entry) => entry.id === result.id ? result : entry));
      setNotice({ type: 'success', text: 'Article restored to drafts.' });
    } catch (error) { setNotice({ type: 'error', text: error.message }); }
    finally { setBusy(false); setBusyAction(''); setRestoreBusyId(''); }
  }

  async function runBulkArticleAction(action) {
    const targets = items.filter((item) => selectedArticleIds.includes(item.id));
    if (!targets.length) return;
    setBusy(true); setBusyAction(`bulk-${action}`); setNotice({ type: '', text: '' });
    const updates = [];
    let failed = 0;
    try {
      for (const item of targets) {
        try {
          const result = action === 'trash'
            ? await adminRequest(`/resources/posts/${encodeURIComponent(item.id)}`, { method: 'DELETE', csrfToken })
            : await adminRequest(`/resources/posts/${encodeURIComponent(item.id)}`, { method: 'PUT', body: { ...item, status: action === 'restore' ? 'draft' : action }, csrfToken });
          updates.push(result);
        } catch { failed += 1; }
      }
      if (updates.length) setItems((current) => current.map((item) => updates.find((updated) => updated.id === item.id) || item));
      setSelectedArticleIds([]);
      const label = action === 'trash' ? 'moved to trash' : action === 'restore' ? 'restored to drafts' : action === 'published' ? 'published' : 'moved to drafts';
      setNotice({ type: failed ? 'error' : 'success', text: failed ? `${updates.length} article${updates.length === 1 ? '' : 's'} updated; ${failed} failed. Retry the remaining items.` : `${updates.length} article${updates.length === 1 ? '' : 's'} ${label}.` });
    } finally { setBusy(false); setBusyAction(''); }
  }

  if (editorOpen) return <><VisualContentBuilder resource="posts" items={items} loading={loading} opening={Boolean(openingItemId)} selected={selected} form={form} onEdit={requestEditArticle} onNew={startCreate} onExit={exitEditor} onChange={change} onDirty={() => setDirty(true)} onSave={save} onPublish={() => save(undefined, { status: 'published' })} onArchive={moveToTrash} busy={busy} busyAction={busyAction} notice={notice} csrfToken={csrfToken} />{createOpen && <BlogCreateDialog title={newTitle} onTitleChange={setNewTitle} onClose={() => setCreateOpen(false)} onSubmit={openEditorForNew} busy={busy} />}{confirmation && <AdminConfirmDialog confirmation={confirmation} onCancel={() => setConfirmation(null)} onConfirm={() => { const action = confirmation.onConfirm; setConfirmation(null); action?.(); }} />}</>;

  const tabItems = view === 'overview' ? visibleItems.slice(0, 5) : visibleItems;
  const visibleArticleIds = visibleItems.filter((item) => view === 'archived' || articleStatus(item) !== 'archived').map((item) => item.id).filter(Boolean);
  const allArticlesSelected = visibleArticleIds.length > 0 && visibleArticleIds.every((id) => selectedArticleIds.includes(id));
  function toggleArticle(id, checked) { setSelectedArticleIds((current) => checked ? [...new Set([...current, id])] : current.filter((itemId) => itemId !== id)); }
  function requestBulkTrash() {
    setConfirmation({ title: `Move ${selectedArticleIds.length} selected article${selectedArticleIds.length === 1 ? '' : 's'} to trash?`, message: 'These articles will stop appearing in the public journal. You can restore them later from Trash.', confirmLabel: 'Move selected to trash', danger: true, onConfirm: () => runBulkArticleAction('trash') });
  }
  return <section className="admin-section blog-workspace">
    <div className="admin-section-heading blog-workspace-heading"><div><p className="admin-kicker">EDITORIAL WORKSPACE</p><h1>Blog</h1><p>Plan, write, and publish articles for the codecSTUDIO journal.</p></div><button className="admin-primary" type="button" onClick={startCreate}>+ Create article</button></div>
    <div className="blog-admin-tabs" role="tablist" aria-label="Blog sections" aria-busy={loading || viewLoading || undefined}>
      {blogViews.map(([key, label]) => <button type="button" role="tab" aria-selected={view === key} className={view === key ? 'active' : ''} key={key} onClick={() => { changeView(key); setSearch(''); setNotice({ type: '', text: '' }); }}>
        <span>{label}</span>{key !== 'overview' && <b>{key === 'all' ? counts.all : counts[key]}</b>}
      </button>)}
    </div>
    {notice.text && <p className={`admin-notice blog-admin-notice ${notice.type}`} role="status">{notice.text}</p>}
    {view === 'overview' ? <>
      {loading || viewLoading ? <AdminLoadingState label="Loading article overview" variant="dashboard" count={6} /> : <div className="blog-admin-stats" aria-label="Article overview">
        <div><span>Total articles</span><strong>{counts.all}</strong><small>Across every status</small></div>
        <div><span>Published</span><strong>{counts.published}</strong><small>Visible in the journal</small></div>
        <div><span>Drafts</span><strong>{counts.draft}</strong><small>Still being prepared</small></div>
        <div><span>In trash</span><strong>{counts.archived}</strong><small>Recoverable articles</small></div>
      </div>}
      <div className="blog-admin-overview-grid">
        <section className="admin-card blog-admin-recent"><div className="blog-admin-panel-heading"><div><p className="admin-kicker">LATEST ACTIVITY</p><h2>Recently updated</h2></div><button className="admin-quiet" type="button" onClick={() => changeView('all')}>View all articles ↗</button></div>
          {loading || viewLoading ? <AdminLoadingState label="Loading recent articles" variant="rows" count={3} /> : tabItems.length ? <div className="blog-admin-list">{tabItems.map((item) => <ArticleRow key={item.id} item={item} onEdit={editArticle} opening={openingItemId === item.id} />)}</div> : <div className="blog-admin-empty"><span>✳</span><h3>Your journal starts here.</h3><p>Create an article, add images and sections, then preview it before publishing.</p><button className="admin-secondary" type="button" onClick={startCreate}>Create your first article</button></div>}
        </section>
        <aside className="blog-admin-side-note"><p className="admin-kicker">A SIMPLE WORKFLOW</p><h2>Draft with care.<br />Publish with confidence.</h2><p>Arrange headings, rich text, images, galleries, quotes, video, buttons, and callouts in the visual editor. Preview each block before publishing.</p><div><span>01</span><strong>Write and design</strong></div><div><span>02</span><strong>Preview each block</strong></div><div><span>03</span><strong>Publish when ready</strong></div></aside>
      </div>
    </> : <section className="admin-card blog-admin-library">
      <div className="blog-admin-library-toolbar"><label className="admin-search blog-admin-search"><span className="sr-only">Search articles</span><input type="search" value={search} onChange={(event) => { setSearch(event.target.value); setSelectedArticleIds([]); }} placeholder="Search by title or topic" /></label>
        {selectedArticleIds.length > 0 && <div className="blog-bulk-actions" role="toolbar" aria-label="Bulk article actions"><span>{selectedArticleIds.length} selected</span>{view === 'archived' ? <AdminActionButton className="admin-quiet" type="button" onClick={() => runBulkArticleAction('restore')} loading={busyAction === 'bulk-restore'} disabled={busy && busyAction !== 'bulk-restore'} loadingLabel="Restoring…">Restore</AdminActionButton> : <><AdminActionButton className="admin-quiet" type="button" onClick={() => runBulkArticleAction('published')} loading={busyAction === 'bulk-published'} disabled={busy && busyAction !== 'bulk-published'} loadingLabel="Publishing…">Publish</AdminActionButton><AdminActionButton className="admin-quiet" type="button" onClick={() => runBulkArticleAction('draft')} loading={busyAction === 'bulk-draft'} disabled={busy && busyAction !== 'bulk-draft'} loadingLabel="Updating…">Move to drafts</AdminActionButton><AdminActionButton className="admin-quiet danger" type="button" onClick={requestBulkTrash} loading={busyAction === 'bulk-trash'} disabled={busy} loadingLabel="Moving…">Move to trash</AdminActionButton></>}<button className="admin-quiet" type="button" onClick={() => setSelectedArticleIds([])} disabled={busy}>Clear</button></div>}
      </div>
      {loading || viewLoading ? <AdminLoadingState label="Loading articles" variant="rows" count={5} /> : visibleItems.length ? <div className="admin-table-scroll"><table className="admin-data-table article-admin-table"><thead><tr><th className="selection-column"><input type="checkbox" aria-label="Select all visible articles" checked={allArticlesSelected} disabled={busy || visibleArticleIds.length === 0} onChange={(event) => setSelectedArticleIds(event.target.checked ? visibleArticleIds : [])} /></th><th>Article</th><th>Topic</th><th>Updated</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead><tbody>{visibleItems.map((item) => <tr key={item.id} className={selectedArticleIds.includes(item.id) ? 'is-selected' : ''}><td className="selection-column"><input type="checkbox" aria-label={`Select ${item.title || 'article'}`} checked={selectedArticleIds.includes(item.id)} disabled={busy || (view !== 'archived' && articleStatus(item) === 'archived')} onChange={(event) => toggleArticle(item.id, event.target.checked)} /></td><td><button className="admin-table-record article-table-record" type="button" onClick={() => editArticle(item)}><span className="blog-admin-row-cover">{item.coverImage ? <img src={item.coverImage} alt="" /> : <span aria-hidden="true">Aa</span>}</span><span><strong>{item.title || 'Untitled article'}</strong><small>{item.slug ? `/${item.slug}` : 'No URL slug'}</small></span></button></td><td>{item.categories?.join(' · ') || 'Uncategorized'}</td><td>{item.updatedAt ? prettyDate(item.updatedAt) : '—'}</td><td><span className={`admin-table-status is-${articleStatus(item)}`}>{articleStatus(item) === 'archived' ? 'In trash' : articleStatus(item)}</span></td><td className="table-action-cell">{articleStatus(item) === 'archived' ? <AdminActionButton className="admin-quiet" type="button" onClick={() => restoreArticle(item)} loading={restoreBusyId === item.id} loadingLabel="Restoring…">Restore</AdminActionButton> : <AdminActionButton className="admin-quiet blog-row-open" type="button" onClick={() => editArticle(item)} loading={openingItemId === item.id} loadingLabel="Opening…" aria-label={`Open ${item.title || 'article'}`}>↗</AdminActionButton>}</td></tr>)}</tbody></table></div> : <div className="blog-admin-empty"><span>✳</span><h3>{view === 'archived' ? 'Trash is empty.' : 'No articles in this view.'}</h3><p>{view === 'draft' || view === 'all' ? 'Create a new article to start building your journal.' : view === 'published' ? 'Published articles will appear here.' : 'Articles you move to trash will appear here.'}</p>{view !== 'archived' && <button className="admin-secondary" type="button" onClick={startCreate}>Create article</button>}</div>}
    </section>}
    {createOpen && <BlogCreateDialog title={newTitle} onTitleChange={setNewTitle} onClose={() => setCreateOpen(false)} onSubmit={openEditorForNew} busy={busy} />}
  </section>;
}

function AdminConfirmDialog({ confirmation, onCancel, onConfirm }) {
  useEffect(() => {
    const closeOnEscape = (event) => { if (event.key === 'Escape') onCancel(); };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [onCancel]);
  return <div className="admin-confirm-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onCancel(); }}><section className="admin-confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="admin-confirm-title" aria-describedby="admin-confirm-copy"><span className="admin-confirm-mark" aria-hidden="true">!</span><p className="admin-kicker">UNSAVED WORK</p><h2 id="admin-confirm-title">{confirmation.title}</h2><p id="admin-confirm-copy">{confirmation.message}</p><div className="admin-confirm-actions"><button type="button" className="admin-secondary" onClick={onCancel}>Keep editing</button><button type="button" className={confirmation.danger ? 'admin-primary is-danger' : 'admin-primary'} onClick={onConfirm}>{confirmation.confirmLabel || 'Continue'}</button></div></section></div>;
}

function BlogCreateDialog({ title, onTitleChange, onClose, onSubmit, busy = false }) {
  return <div className="blog-create-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><form className="blog-create-dialog" role="dialog" aria-modal="true" aria-labelledby="blog-create-title" onSubmit={onSubmit}>
    <button className="blog-create-close" type="button" aria-label="Close" onClick={onClose} disabled={busy}>×</button><p className="admin-kicker">NEW JOURNAL ENTRY</p><h2 id="blog-create-title">Start with a title.</h2><p>Give this article a working name. You can adjust it and the URL later in the editor.</p><label className="admin-field"><span>Article title</span><input autoFocus required maxLength={180} value={title} onChange={(event) => onTitleChange(event.target.value)} placeholder="e.g. Planning a better website" /></label><div className="blog-create-actions"><button className="admin-secondary" type="button" onClick={onClose} disabled={busy}>Cancel</button><AdminActionButton className="admin-primary" type="submit" loading={busy} loadingLabel="Creating draft…">Open visual editor <span aria-hidden="true">↗</span></AdminActionButton></div>
  </form></div>;
}

function ArticleRow({ item, onEdit, onRestore, busy = false, opening = false }) {
  const status = articleStatus(item);
  return <div className="blog-admin-row"><button type="button" className="blog-admin-row-main" onClick={() => onEdit(item)}><span className="blog-admin-row-cover">{item.coverImage ? <img src={item.coverImage} alt="" /> : <span aria-hidden="true">Aa</span>}</span><span className="blog-admin-row-copy"><strong>{item.title || 'Untitled article'}</strong><small>{item.categories?.join(' · ') || 'Uncategorized'}{item.updatedAt && <> <i aria-hidden="true">·</i> Updated {prettyDate(item.updatedAt)}</>}</small></span></button><span className={`blog-status-badge is-${status}`}>{status === 'archived' ? 'In trash' : status}</span>{status === 'archived' ? <AdminActionButton type="button" className="admin-quiet blog-restore-button" onClick={() => onRestore?.(item)} loading={busy} loadingLabel="Restoring…">Restore</AdminActionButton> : <AdminActionButton type="button" className="blog-row-open" aria-label={`Edit ${item.title || 'article'}`} onClick={() => onEdit(item)} loading={opening} loadingLabel="Opening…">↗</AdminActionButton>}</div>;
}

function InquiryManager({ csrfToken }) {
  const [items, setItems] = useState([]); const [selected, setSelected] = useState(null); const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true); const [notice, setNotice] = useState(''); const [status, setStatus] = useState('new'); const [notes, setNotes] = useState('');
  const [refresh, setRefresh] = useState(0); const [busy, setBusy] = useState(false); const [busyAction, setBusyAction] = useState('');
  useEffect(() => { adminRequest('/resources/inquiries').then(setItems).catch((error) => setNotice(error.message)).finally(() => setLoading(false)); }, [refresh]);
  const filtered = useMemo(() => items.filter((item) => `${item.name} ${item.email} ${item.projectType} ${item.message}`.toLowerCase().includes(search.toLowerCase())), [items, search]);
  function select(item) { setSelected(item); setStatus(item.status); setNotes(item.adminNotes || ''); }
  async function save(event) { event.preventDefault(); if (!selected) return; setBusy(true); setBusyAction('save'); setNotice(''); try { const result = await adminRequest(`/resources/inquiries/${selected.id}`, { method: 'PUT', body: { status, adminNotes: notes }, csrfToken }); setSelected(result); setRefresh((value) => value + 1); setNotice('Inquiry updated.'); } catch (error) { setNotice(error.message); } finally { setBusy(false); setBusyAction(''); } }
  async function remove() {
    if (!selected || !window.confirm(`Permanently delete the enquiry from ${selected.name}? This also deletes its status history.`)) return;
    setBusy(true); setBusyAction('delete'); setNotice('');
    try {
      await adminRequest(`/resources/inquiries/${selected.id}`, { method: 'DELETE', csrfToken });
      setItems((current) => current.filter((item) => item.id !== selected.id)); setSelected(null); setNotice('Inquiry deleted.');
    } catch (error) { setNotice(error.message); }
    finally { setBusy(false); setBusyAction(''); }
  }
  function exportCsv() {
    const quote = (value) => {
      const text = String(value ?? '');
      const safe = /^[\s\u0000-\u001f]*[=+\-@]/.test(text) ? `'${text}` : text;
      return `"${safe.replaceAll('"', '""')}"`;
    };
    const rows = [['Name', 'Email', 'Project type', 'Timeline', 'Status', 'Message', 'Created'], ...filtered.map((item) => [item.name, item.email, item.projectType, item.timeline, item.status, item.message, item.createdAt])];
    const file = new Blob([rows.map((row) => row.map(quote).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(file); const link = document.createElement('a'); link.href = url; link.download = 'codecstudio-inquiries.csv'; link.click(); URL.revokeObjectURL(url);
  }
  return <section className="admin-section"><div className="admin-section-heading"><div><p className="admin-kicker">PROJECT CONVERSATIONS</p><h1>Inquiries</h1><p>Enquiries are stored privately. Keep notes focused on the project and delete exported files when no longer needed.</p></div><button className="admin-secondary" type="button" onClick={exportCsv} disabled={!filtered.length}>Export CSV</button></div><div className="manager-layout"><div className="manager-list"><label className="admin-search"><span className="sr-only">Search inquiries</span><input type="search" placeholder="Search inquiries" value={search} onChange={(event) => setSearch(event.target.value)} /></label>{loading ? <AdminLoadingState label="Loading inquiries" variant="rows" count={4} /> : filtered.length ? filtered.map((item) => <button className={`manager-item${selected?.id === item.id ? ' selected' : ''}`} key={item.id} type="button" onClick={() => select(item)}><strong>{item.name}</strong><span>{item.status} · {prettyDate(item.createdAt, { month: 'short', day: 'numeric' })}</span></button>) : <p className="admin-empty">No project enquiries yet.</p>}</div>{selected ? <form className="admin-editor inquiry-detail" onSubmit={save}><p className="admin-kicker">ENQUIRY / {prettyDate(selected.createdAt)}</p><h2>{selected.name}</h2><p><a href={`mailto:${selected.email}`}>{selected.email}</a></p>{selected.projectType && <p><strong>Project:</strong> {selected.projectType}</p>}{selected.timeline && <p><strong>Timeline:</strong> {selected.timeline}</p>}{selected.budgetRange && <p><strong>Budget:</strong> {selected.budgetRange}</p>}<blockquote>{selected.message}</blockquote><details className="inquiry-history"><summary>Status history</summary>{(selected.statusHistory || []).map((entry) => <p key={`${entry.status}-${entry.createdAt}`}><strong>{entry.status.replace('_', ' ')}</strong><time>{prettyDate(entry.createdAt, { dateStyle: 'medium', timeStyle: 'short' })}</time></p>)}</details><label className="admin-field"><span>Status</span><select value={status} onChange={(event) => setStatus(event.target.value)}><option value="new">New</option><option value="in_progress">In progress</option><option value="closed">Closed</option></select></label><label className="admin-field"><span>Private notes</span><textarea rows={5} maxLength={5000} value={notes} onChange={(event) => setNotes(event.target.value)} /></label><div className="admin-editor-actions"><AdminActionButton className="admin-primary" type="submit" loading={busyAction === 'save'} disabled={busy && busyAction !== 'save'} loadingLabel="Saving inquiry…">Save inquiry</AdminActionButton><AdminActionButton className="admin-quiet danger" type="button" onClick={remove} loading={busyAction === 'delete'} disabled={busy && busyAction !== 'delete'} loadingLabel="Deleting…">Delete enquiry</AdminActionButton>{notice && <p className="admin-notice" role="status">{notice}</p>}</div></form> : <div className="admin-editor admin-empty-panel">{notice || 'Choose an inquiry to read it and update its status.'}</div>}</div></section>;
}

function BlogCommentsManager({ csrfToken }) {
  const [items, setItems] = useState([]);
  const [filter, setFilter] = useState('pending');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [notice, setNotice] = useState('');
  const [busyAction, setBusyAction] = useState('');
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    adminRequest('/comments')
      .then((comments) => { if (active) setItems(comments); })
      .catch((error) => { if (active) setNotice(error.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [refresh]);

  const pendingCount = items.filter((item) => item.status === 'pending').length;
  const approvedCount = items.filter((item) => item.status === 'approved').length;
  const filteredItems = filter === 'all' ? items : items.filter((item) => item.status === filter);

  async function changeStatus(item, status) {
    setBusyId(item.id);
    setBusyAction('status');
    setNotice('');
    try {
      const updated = await adminRequest(`/comments/${encodeURIComponent(item.id)}`, { method: 'PUT', body: { status }, csrfToken });
      setItems((current) => current.map((comment) => comment.id === item.id ? updated : comment));
      setNotice(status === 'approved' ? 'Comment approved and published.' : 'Comment hidden from the public article.');
    } catch (error) { setNotice(error.message); }
    finally { setBusyId(''); setBusyAction(''); }
  }

  async function remove(item) {
    if (!window.confirm(`Permanently delete the comment from ${item.name}? This cannot be undone.`)) return;
    setBusyId(item.id);
    setBusyAction('delete');
    setNotice('');
    try {
      await adminRequest(`/comments/${encodeURIComponent(item.id)}`, { method: 'DELETE', csrfToken });
      setItems((current) => current.filter((comment) => comment.id !== item.id));
      setNotice('Comment deleted.');
    } catch (error) { setNotice(error.message); }
    finally { setBusyId(''); setBusyAction(''); }
  }

  return <section className="admin-section"><div className="admin-section-heading"><div><p className="admin-kicker">BLOG MODERATION</p><h1>Comments</h1><p>Review comments before they appear on an article. Commenter email addresses are only visible here.</p></div><AdminActionButton className="admin-secondary" type="button" onClick={() => { setLoading(true); setNotice(''); setRefresh((value) => value + 1); }} loading={loading} loadingLabel="Refreshing…">Refresh comments</AdminActionButton></div>
    <div className="comment-moderation-tabs" role="group" aria-label="Filter comments">
      {[['pending', `Pending · ${pendingCount}`], ['approved', `Published · ${approvedCount}`], ['all', `All · ${items.length}`]].map(([value, label]) => <button className={filter === value ? 'active' : ''} type="button" aria-pressed={filter === value} key={value} onClick={() => setFilter(value)}>{label}</button>)}
    </div>
    {notice && <p className="admin-notice" role="status">{notice}</p>}
    {loading ? <AdminLoadingState label="Loading comments" variant="rows" count={3} /> : filteredItems.length ? <div className="admin-comment-list">{filteredItems.map((item) => <article className="admin-card admin-comment-card" key={item.id}>
      <div className="admin-comment-heading"><div><p className="admin-kicker">{item.status === 'pending' ? 'AWAITING REVIEW' : 'PUBLISHED'} · {prettyDate(item.createdAt, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })}</p><h2>{item.name}</h2><a href={`mailto:${item.email}`}>{item.email}</a></div><a href={`/blog/${encodeURIComponent(item.articleSlug)}`} target="_blank" rel="noreferrer">{item.articleTitle} ↗</a></div>
      <p className="admin-comment-body">{item.body}</p>
      <div className="admin-comment-actions">{item.status === 'pending' ? <AdminActionButton className="admin-primary" type="button" onClick={() => changeStatus(item, 'approved')} loading={busyId === item.id && busyAction === 'status'} disabled={busyId === item.id && busyAction !== 'status'} loadingLabel="Saving comment…">Approve comment</AdminActionButton> : <AdminActionButton className="admin-secondary" type="button" onClick={() => changeStatus(item, 'pending')} loading={busyId === item.id && busyAction === 'status'} disabled={busyId === item.id && busyAction !== 'status'} loadingLabel="Saving comment…">Hide comment</AdminActionButton>}<AdminActionButton className="admin-quiet danger" type="button" onClick={() => remove(item)} loading={busyId === item.id && busyAction === 'delete'} disabled={busyId === item.id && busyAction !== 'delete'} loadingLabel="Deleting…">Delete</AdminActionButton></div>
    </article>)}</div> : <div className="admin-card admin-empty-panel">{filter === 'pending' ? 'No comments are waiting for review.' : 'No comments in this view yet.'}</div>}
  </section>;
}

function LiveChatManager({ csrfToken }) {
  const [items, setItems] = useState([]);
  const [selectedId, setSelectedId] = useState('');
  const [conversation, setConversation] = useState(null);
  const [filter, setFilter] = useState('open');
  const [search, setSearch] = useState('');
  const [reply, setReply] = useState('');
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [busyAction, setBusyAction] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [aiStatus, setAiStatus] = useState({ aiPowered: false, model: '' });

  async function refreshList() {
    const result = await adminRequest('/chat/conversations');
    setItems(result.conversations || []);
    setAiStatus({ aiPowered: Boolean(result.aiPowered), model: result.model || '' });
  }
  async function refreshConversation(id, quiet = false) {
    if (!id) return;
    if (!quiet) setDetailLoading(true);
    try {
      const result = await adminRequest(`/chat/conversations/${encodeURIComponent(id)}/messages`);
      setConversation(result);
    } catch (reason) {
      if (!quiet) setError(reason.message);
    } finally { if (!quiet) setDetailLoading(false); }
  }

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const result = await adminRequest('/chat/conversations');
        if (!active) return;
        setItems(result.conversations || []);
        setAiStatus({ aiPowered: Boolean(result.aiPowered), model: result.model || '' });
        setError('');
      } catch (reason) { if (active) setError(reason.message); }
      finally { if (active) setLoading(false); }
    };
    void load();
    const timer = window.setInterval(() => { void load(); }, 4000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);

  useEffect(() => {
    if (!selectedId) { setConversation(null); return undefined; }
    let active = true;
    const load = async (quiet = false) => {
      if (!quiet) setDetailLoading(true);
      try {
        const result = await adminRequest(`/chat/conversations/${encodeURIComponent(selectedId)}/messages`);
        if (active) { setConversation(result); if (!quiet) setError(''); }
      } catch (reason) { if (active && !quiet) setError(reason.message); }
      finally { if (active && !quiet) setDetailLoading(false); }
    };
    void load();
    const timer = window.setInterval(() => { void load(true); }, 2200);
    return () => { active = false; window.clearInterval(timer); };
  }, [selectedId]);

  const counts = useMemo(() => ({
    open: items.filter((item) => item.status === 'open').length,
    waiting: items.filter((item) => item.status === 'open' && item.mode === 'waiting').length,
    resolved: items.filter((item) => item.status === 'resolved').length,
  }), [items]);
  const filtered = useMemo(() => items.filter((item) => {
    const matchesFilter = filter === 'all' || (filter === 'waiting' ? item.status === 'open' && item.mode === 'waiting' : filter === 'open' ? item.status === 'open' : item.status === 'resolved');
    const haystack = `${item.visitorName} ${item.visitorEmail} ${item.title} ${item.lastMessage}`.toLowerCase();
    return matchesFilter && haystack.includes(search.trim().toLowerCase());
  }), [items, filter, search]);

  async function action(path, body = {}, actionType = 'update') {
    if (!conversation || conversation.id !== selectedId || busy) return;
    setBusy(true); setBusyAction(actionType); setError(''); setNotice('');
    try {
      await adminRequest(path, { method: body.status ? 'PATCH' : 'POST', body, csrfToken });
      await Promise.all([refreshList(), refreshConversation(conversation.id, true)]);
      setNotice('Conversation updated.');
    } catch (reason) { setError(reason.message); }
    finally { setBusy(false); setBusyAction(''); }
  }
  async function sendReply(event) {
    event.preventDefault();
    if (!conversation || !reply.trim() || busy) return;
    setBusy(true); setBusyAction('reply'); setError(''); setNotice('');
    try {
      await adminRequest(`/chat/conversations/${encodeURIComponent(conversation.id)}/reply`, { method: 'POST', body: { message: reply.trim() }, csrfToken });
      setReply('');
      await Promise.all([refreshList(), refreshConversation(conversation.id, true)]);
      setNotice('Reply sent.');
    } catch (reason) { setError(reason.message); }
    finally { setBusy(false); setBusyAction(''); }
  }

  const selected = (conversation?.id === selectedId ? conversation : null) || items.find((item) => item.id === selectedId);
  return <section className="admin-section live-chat-section">
    <div className="admin-section-heading"><div><p className="admin-kicker">VISITOR SUPPORT</p><h1>Live chat</h1><p>Read saved conversations, take over when a visitor asks for help, and reply from here.</p></div><AdminActionButton className="admin-secondary" type="button" onClick={() => { setLoading(true); void refreshList().catch((reason) => setError(reason.message)).finally(() => setLoading(false)); }} loading={loading} loadingLabel="Refreshing…">Refresh</AdminActionButton></div>
    <div className={`chat-ai-status${aiStatus.aiPowered ? ' configured' : ''}`} role="status"><span className="chat-ai-status-dot" /><div><strong>{aiStatus.aiPowered ? `OpenAI key configured · ${aiStatus.model}` : 'AI replies are not configured'}</strong><p>{aiStatus.aiPowered ? 'The assistant attempts grounded replies from published site information; if the provider is unavailable, it uses the site information fallback.' : 'The assistant currently uses published site information and approved FAQs. Set OPENAI_API_KEY in the server environment to enable generated replies.'}</p></div></div>
    {!selectedId && error && <p className="admin-notice error" role="alert">{error}</p>}
    <div className="live-chat-layout">
      <aside className="live-chat-queue" aria-label="Conversation queue">
        <label className="admin-search"><span className="sr-only">Search conversations</span><input type="search" placeholder="Search name, email, message" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
        <div className="live-chat-filters" role="tablist" aria-label="Conversation status">
          {[['open', `Open ${counts.open}`], ['waiting', `Waiting ${counts.waiting}`], ['resolved', `Resolved ${counts.resolved}`], ['all', 'All']].map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={filter === key} className={filter === key ? 'active' : ''} onClick={() => setFilter(key)}>{label}</button>)}
        </div>
        <div className="live-chat-list">{loading ? <AdminLoadingState label="Loading conversations" variant="rows" count={4} /> : filtered.length ? filtered.map((item) => <button type="button" key={item.id} className={`live-chat-list-item${selectedId === item.id ? ' selected' : ''}`} onClick={() => { setSelectedId(item.id); setNotice(''); setError(''); }}>
          <span className="live-chat-list-top"><strong>{item.visitorName || 'Visitor'}</strong><time>{prettyDate(item.lastMessageAt || item.updatedAt, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</time></span>
          <span className="live-chat-list-email">{item.visitorEmail}</span>
          <span className="live-chat-list-preview">{item.lastMessage || item.title || 'Conversation started'}</span>
          <span className={`live-chat-badge ${item.status === 'resolved' ? 'resolved' : item.mode}`}>{item.status === 'resolved' ? 'Resolved' : item.mode === 'waiting' ? 'Needs a reply' : item.mode === 'human' ? 'Human chat' : 'Assistant'}</span>
        </button>) : <p className="admin-empty">No conversations match this view.</p>}</div>
      </aside>
      {selected ? <section className="live-chat-detail" aria-label="Selected conversation">
        <header className="live-chat-detail-header"><div><p className="admin-kicker">{selected.status === 'resolved' ? 'RESOLVED CONVERSATION' : selected.mode === 'waiting' ? 'WAITING FOR A REPLY' : selected.mode === 'human' ? 'HUMAN TAKEOVER' : 'ASSISTANT CONVERSATION'}</p><h2>{selected.visitorName || 'Visitor'}</h2><a href={`mailto:${selected.visitorEmail}`}>{selected.visitorEmail}</a></div><div className="live-chat-detail-actions">
          {selected.status === 'open' && selected.mode !== 'human' && <AdminActionButton className="admin-primary" type="button" disabled={busy && busyAction !== 'takeover' || conversation?.id !== selected.id} loading={busyAction === 'takeover'} loadingLabel="Taking over…" onClick={() => void action(`/chat/conversations/${encodeURIComponent(selected.id)}/takeover`, {}, 'takeover')}>Take over</AdminActionButton>}
          {selected.status === 'open' && selected.mode === 'human' && <AdminActionButton className="admin-secondary" type="button" disabled={busy && busyAction !== 'handback' || conversation?.id !== selected.id} loading={busyAction === 'handback'} loadingLabel="Returning…" onClick={() => void action(`/chat/conversations/${encodeURIComponent(selected.id)}/handback`, {}, 'handback')}>Return to assistant</AdminActionButton>}
          <AdminActionButton className="admin-quiet" type="button" disabled={busy && busyAction !== 'resolve' || conversation?.id !== selected.id} loading={busyAction === 'resolve'} loadingLabel={selected.status === 'resolved' ? 'Reopening…' : 'Resolving…'} onClick={() => void action(`/chat/conversations/${encodeURIComponent(selected.id)}`, { status: selected.status === 'resolved' ? 'open' : 'resolved' }, 'resolve')}>{selected.status === 'resolved' ? 'Reopen' : 'Resolve'}</AdminActionButton>
        </div></header>
        {detailLoading && conversation?.id !== selectedId ? <div className="live-chat-empty"><AdminSpinner label="Loading conversation" /> <span>Loading conversation…</span></div> : <><div className="live-chat-transcript" role="log" aria-live="polite">{conversation?.id === selectedId && conversation.messages?.length ? conversation.messages.map((message) => <article key={message.id || message.sequence} className={`live-chat-message ${message.sender}`}><span>{message.sender === 'visitor' ? selected.visitorName : message.sender === 'operator' ? 'Emmanuel' : message.sender === 'system' ? 'Update' : 'Assistant'}</span><p>{message.text}</p><time>{prettyDate(message.createdAt, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</time></article>) : <div className="live-chat-empty">No messages in this conversation yet.</div>}</div>
          {selected.status === 'open' && selected.mode === 'human' ? <form className="live-chat-reply" onSubmit={sendReply}><label className="sr-only" htmlFor="live-chat-reply">Reply to {selected.visitorName}</label><textarea id="live-chat-reply" rows={2} maxLength={2000} value={reply} onChange={(event) => setReply(event.target.value)} placeholder="Write a reply…" /><AdminActionButton className="admin-primary" type="submit" disabled={!reply.trim() || busy && busyAction !== 'reply'} loading={busyAction === 'reply'} loadingLabel="Sending…">Send reply</AdminActionButton></form> : selected.status === 'open' ? <p className="live-chat-hint">Take over this conversation to reply as Emmanuel. The visitor can keep messaging while they wait.</p> : <p className="live-chat-hint">This conversation is resolved. Reopen it to continue.</p>}
        </>}
        {(error || notice) && <p className={`admin-notice ${error ? 'error' : ''}`} role={error ? 'alert' : 'status'}>{error || notice}</p>}
      </section> : <div className="live-chat-detail live-chat-empty">Select a conversation to view its history and reply.</div>}
    </div>
  </section>;
}

function PaymentsPanel() {
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { adminRequest('/resources/payments').then(setItems).catch((reason) => setError(reason.message)); }, []);
  return <section className="admin-section"><div className="admin-section-heading"><div><p className="admin-kicker">PAYMENT ACTIVITY</p><h1>Payments</h1><p>Review recorded transactions. Checkout and live charges remain disabled until the owner completes provider setup.</p></div></div><div className="payment-disabled"><span className="payment-lock">⌑</span><div><h2>Payments are disabled</h2><p>No provider, operating country, currency, or paid offer is configured. The public site has no checkout link and this dashboard cannot activate live charges.</p><p>Before enabling payments, choose the provider and currency that match the business’s operating country and settlement needs, then provide test credentials and webhook settings.</p></div></div><div className="admin-card"><h2>Recorded transactions</h2>{error ? <p className="admin-notice error">{error}</p> : !items ? <AdminLoadingState label="Loading transaction history" variant="rows" count={3} /> : items.length ? <div className="payment-records">{items.map((item) => <div className="activity-row" key={item.id}><span>{item.status}</span><strong>{item.offerLabel || item.provider || 'Provider transaction'}</strong><span>{item.amountMinor} minor units {item.currency}</span><time>{prettyDate(item.createdAt)}</time></div>)}</div> : <p className="admin-muted">No transactions have been recorded.</p>}</div></section>;
}

function OverviewPanel({ onNavigate }) {
  const [data, setData] = useState(null); const [error, setError] = useState('');
  useEffect(() => { adminRequest('/overview').then(setData).catch((reason) => setError(reason.message)); }, []);
  if (error) return <section className="admin-section"><p className="admin-notice error">{error}</p></section>;
  if (!data) return <section className="admin-section admin-overview-page" aria-busy="true"><div className="admin-section-heading"><div><p className="admin-kicker">YOUR STUDIO AT A GLANCE</p><h1>Loading your workspace</h1><p>Gathering the latest portfolio and inbox activity.</p></div></div><AdminLoadingState label="Loading dashboard" variant="dashboard" count={7} /></section>;
  const published = data.projects.published || 0; const drafts = data.projects.draft || 0;
  return <section className="admin-section admin-overview-page"><div className="admin-section-heading"><div><p className="admin-kicker">YOUR STUDIO AT A GLANCE</p><h1>Welcome to codecSTUDIO</h1><p>Keep your portfolio, journal, and incoming conversations moving from one workspace.</p></div><a className="admin-secondary" href="/" target="_blank" rel="noreferrer">View public site <span aria-hidden="true">↗</span></a></div><div className="overview-cards"><button onClick={() => onNavigate('projects')}><span>Published projects</span><strong>{published}</strong><small>{drafts} drafts</small></button><button onClick={() => onNavigate('posts')}><span>Blog articles</span><strong>{data.posts.published || 0}</strong><small>{data.posts.draft || 0} drafts</small></button><button onClick={() => onNavigate('inquiries')}><span>New inquiries</span><strong>{data.inquiries.new}</strong><small>{data.inquiries.total} total</small></button><button onClick={() => onNavigate('chat')}><span>Active chats</span><strong>{data.chat?.open || 0}</strong><small>{data.chat?.waiting || 0} waiting for a reply</small></button></div><div className="overview-columns"><div className="admin-card"><div className="admin-card-title"><h2>Recent inquiries</h2><button className="admin-inline-link" onClick={() => onNavigate('inquiries')}>View all ↗</button></div>{data.recentInquiries.length ? data.recentInquiries.map((item) => <button className="overview-row" key={item.id} onClick={() => onNavigate('inquiries')}><strong>{item.name}</strong><span>{item.projectType || 'Project enquiry'}</span><time>{prettyDate(item.createdAt, { month: 'short', day: 'numeric' })}</time></button>) : <p className="admin-muted">No enquiries yet.</p>}</div><div className="admin-card"><div className="admin-card-title"><h2>Recent activity</h2><button className="admin-inline-link" onClick={() => onNavigate('activity')}>View log ↗</button></div>{data.recentActivity.length ? data.recentActivity.slice(0, 6).map((item) => <div className="activity-row" key={item.id}><span>{item.action.replace('_', ' ')}</span><strong>{item.summary}</strong><time>{prettyDate(item.createdAt, { month: 'short', day: 'numeric' })}</time></div>) : <p className="admin-muted">No admin actions yet.</p>}</div></div></section>;
}

function SettingsPanel({ csrfToken }) {
  const [settings, setSettings] = useState(null); const [loading, setLoading] = useState(true); const [busy, setBusy] = useState(false); const [notice, setNotice] = useState('');
  useEffect(() => { adminRequest('/settings').then(setSettings).catch((error) => setNotice(error.message)).finally(() => setLoading(false)); }, []);
  if (loading) return <section className="admin-section" aria-busy="true"><div className="admin-section-heading"><div><p className="admin-kicker">PUBLIC PROFILE & SITE COPY</p><h1>Site settings</h1><p>Loading your saved settings.</p></div></div><AdminLoadingState label="Loading site settings" variant="panel" count={7} /></section>;
  if (!settings) return <section className="admin-section"><p className="admin-notice error">{notice || 'Settings could not be loaded.'}</p></section>;
  function change(group, key, value) { setSettings((current) => ({ ...current, [group]: { ...current[group], [key]: value } })); }
  function updateSocials(value) { change('profile', 'socials', value.split('\n').filter(Boolean).map((row) => { const [label, ...url] = row.split('|'); return { label: label.trim(), url: url.join('|').trim() }; })); }
  const socialsText = (settings.profile.socials || []).map((item) => `${item.label}|${item.url}`).join('\n');
  async function save(event) { event.preventDefault(); setBusy(true); setNotice(''); try { const result = await adminRequest('/settings', { method: 'PUT', body: settings, csrfToken }); setSettings(result); setNotice('Settings saved.'); } catch (error) { setNotice(error.message); } finally { setBusy(false); } }
  return <section className="admin-section"><div className="admin-section-heading"><div><p className="admin-kicker">PUBLIC PROFILE & SITE COPY</p><h1>Site settings</h1><p>Update public details. Leave email, location, and social links empty until you have real values to publish.</p></div></div><form className="settings-form" onSubmit={save}>
    <fieldset className="settings-group"><legend>Profile</legend><div className="settings-grid"><label className="admin-field"><span>Brand name</span><input value={settings.profile.brandName || ''} onChange={(event) => change('profile','brandName',event.target.value)} required /></label><label className="admin-field"><span>Owner name (optional)</span><input value={settings.profile.ownerName || ''} onChange={(event) => change('profile','ownerName',event.target.value)} /></label><label className="admin-field"><span>Professional roles</span><input value={settings.profile.role || ''} onChange={(event) => change('profile','role',event.target.value)} /></label><label className="admin-field"><span>Contact email (optional)</span><input type="email" value={settings.profile.email || ''} onChange={(event) => change('profile','email',event.target.value)} /></label><label className="admin-field"><span>Location (optional)</span><input value={settings.profile.location || ''} onChange={(event) => change('profile','location',event.target.value)} /></label><label className="admin-field"><span>Résumé URL (optional)</span><input type="url" value={settings.profile.resumeUrl || ''} onChange={(event) => change('profile','resumeUrl',event.target.value)} /></label><label className="admin-field full-field"><span>Portrait image URL (optional)</span><input value={settings.profile.photoUrl || ''} onChange={(event) => change('profile','photoUrl',event.target.value)} placeholder="/uploads/… or https://…" /></label><label className="admin-field full-field"><span>Bio</span><textarea rows={4} value={settings.profile.bio || ''} onChange={(event) => change('profile','bio',event.target.value)} /></label><label className="admin-field full-field"><span>Social links (one per line: label|https://…)</span><textarea rows={3} value={socialsText} onChange={(event) => updateSocials(event.target.value)} placeholder={'GitHub|https://github.com/your-name\nLinkedIn|https://linkedin.com/in/your-name'} /></label></div></fieldset>
    <fieldset className="settings-group"><legend>Homepage</legend><div className="settings-grid"><label className="admin-field"><span>Eyebrow</span><input value={settings.homepage.eyebrow || ''} onChange={(event) => change('homepage','eyebrow',event.target.value)} /></label><label className="admin-field"><span>Hero heading, line 1</span><input value={settings.homepage.title || ''} onChange={(event) => change('homepage','title',event.target.value)} required /></label><label className="admin-field"><span>Hero heading, line 2</span><input value={settings.homepage.titleAccent || ''} onChange={(event) => change('homepage','titleAccent',event.target.value)} /></label><label className="admin-field full-field"><span>Hero description</span><textarea rows={3} value={settings.homepage.description || ''} onChange={(event) => change('homepage','description',event.target.value)} required /></label><label className="admin-field"><span>Primary CTA</span><input value={settings.homepage.primaryAction || ''} onChange={(event) => change('homepage','primaryAction',event.target.value)} /></label><label className="admin-field"><span>Secondary CTA</span><input value={settings.homepage.secondaryAction || ''} onChange={(event) => change('homepage','secondaryAction',event.target.value)} /></label><label className="admin-field"><span>About heading</span><input value={settings.homepage.aboutHeading || ''} onChange={(event) => change('homepage','aboutHeading',event.target.value)} /></label><label className="admin-field"><span>About accent</span><input value={settings.homepage.aboutAccent || ''} onChange={(event) => change('homepage','aboutAccent',event.target.value)} /></label><label className="admin-field full-field"><span>About description</span><textarea rows={4} value={settings.homepage.aboutBody || ''} onChange={(event) => change('homepage','aboutBody',event.target.value)} /></label><label className="admin-field"><span>Closing heading</span><input value={settings.homepage.closingHeading || ''} onChange={(event) => change('homepage','closingHeading',event.target.value)} /></label></div><div className="approach-settings"><h3>Approach steps</h3>{(settings.homepage.processSteps || []).map((step, index) => <div className="settings-grid" key={index}><label className="admin-field"><span>Step {index + 1} title</span><input value={step.title} onChange={(event) => { const processSteps = [...settings.homepage.processSteps]; processSteps[index] = { ...step, title: event.target.value }; change('homepage','processSteps',processSteps); }} /></label><label className="admin-field"><span>Step {index + 1} description</span><input value={step.copy} onChange={(event) => { const processSteps = [...settings.homepage.processSteps]; processSteps[index] = { ...step, copy: event.target.value }; change('homepage','processSteps',processSteps); }} /></label></div>)}</div></fieldset>
    <fieldset className="settings-group"><legend>Search & sharing</legend><div className="settings-grid"><label className="admin-field full-field"><span>Default page title</span><input value={settings.seo.title || ''} onChange={(event) => change('seo','title',event.target.value)} required /></label><label className="admin-field full-field"><span>Default description</span><textarea rows={3} value={settings.seo.description || ''} onChange={(event) => change('seo','description',event.target.value)} /></label><label className="admin-field"><span>Canonical site URL (optional)</span><input type="url" value={settings.seo.canonicalUrl || ''} onChange={(event) => change('seo','canonicalUrl',event.target.value)} placeholder="https://your-domain.example" /></label><label className="admin-field"><span>Social image URL (optional)</span><input value={settings.seo.socialImage || ''} onChange={(event) => change('seo','socialImage',event.target.value)} /></label></div></fieldset>
    <fieldset className="settings-group"><legend>Assistant & privacy</legend><label className="admin-toggle"><input type="checkbox" checked={Boolean(settings.features.chatbotEnabled)} onChange={(event) => change('features','chatbotEnabled',event.target.checked)} /><span>Enable the FAQ site assistant</span></label><label className="admin-field"><span>Assistant welcome</span><input value={settings.features.chatbotWelcome || ''} onChange={(event) => change('features','chatbotWelcome',event.target.value)} /></label><label className="admin-field"><span>Privacy notice title</span><input value={settings.privacy.title || ''} onChange={(event) => change('privacy','title',event.target.value)} required /></label><label className="admin-field"><span>Privacy notice content</span><textarea rows={7} value={settings.privacy.body || ''} onChange={(event) => change('privacy','body',event.target.value)} required /></label></fieldset>
    <div className="settings-submit"><AdminActionButton className="admin-primary" type="submit" loading={busy} loadingLabel="Saving settings…">Save site settings</AdminActionButton>{notice && <p className="admin-notice" role="status">{notice}</p>}</div>
  </form></section>;
}

function ActivityPanel() {
  const [items, setItems] = useState(null); const [error, setError] = useState('');
  useEffect(() => { adminRequest('/resources/activity').then(setItems).catch((reason) => setError(reason.message)); }, []);
  return <section className="admin-section"><div className="admin-section-heading"><div><p className="admin-kicker">ADMIN ACTIONS</p><h1>Activity log</h1><p>Recent content edits and sign-in activity. Passwords and inquiry content are never written here.</p></div></div>{error && <p className="admin-notice error">{error}</p>}<div className="admin-card activity-list">{error ? <p className="admin-muted">Activity could not be loaded.</p> : !items ? <AdminLoadingState label="Loading activity" variant="rows" count={5} /> : items.length ? items.map((item) => <div className="activity-row" key={item.id}><span>{item.action.replace('_',' ')}</span><strong>{item.summary}</strong><time>{prettyDate(item.createdAt)}</time></div>) : <p className="admin-muted">No admin actions yet.</p>}</div></section>;
}

const ADMIN_SECTION_KEY = 'codec-admin-active-section';

function AdminFrame({ user, csrfToken, onLogout }) {
  const [section, setSection] = useState(() => {
    try {
      const saved = window.localStorage.getItem(ADMIN_SECTION_KEY);
      return sections.some(([key]) => key === saved) ? saved : 'overview';
    } catch { return 'overview'; }
  });
  const [workspaceSearch, setWorkspaceSearch] = useState('');
  const [logoutBusy, setLogoutBusy] = useState(false);
  async function logout() {
    setLogoutBusy(true);
    try { await onLogout(); }
    finally { setLogoutBusy(false); }
  }
  useEffect(() => {
    try { window.localStorage.setItem(ADMIN_SECTION_KEY, section); } catch { /* Storage may be disabled. */ }
  }, [section]);
  function navigateSection(nextSection) {
    setSection(nextSection);
    setWorkspaceSearch('');
    try { window.localStorage.setItem(ADMIN_SECTION_KEY, nextSection); } catch { /* Storage may be disabled. */ }
  }
  const matchingSections = workspaceSearch.trim()
    ? sections.filter(([, label]) => label.toLowerCase().includes(workspaceSearch.trim().toLowerCase())).slice(0, 6)
    : [];
  const currentLabel = labels[section] || 'Overview';
  return <div className="admin-app">
    <aside className="admin-sidebar">
      <AdminBrand />
      <nav aria-label="Admin sections">{sectionGroups.map(([group, keys]) => <div className="admin-nav-group" key={group}><p className="admin-sidebar-label">{group}</p>{keys.map((key) => { const label = sections.find(([itemKey]) => itemKey === key)?.[1]; return <button className={section === key ? 'active' : ''} type="button" key={key} onClick={() => navigateSection(key)}><AdminIcon name={key} /><span>{label}</span>{key === 'payments' && <i>Off</i>}</button>; })}</div>)}<AdminActionButton className="admin-mobile-signout" type="button" onClick={logout} loading={logoutBusy} loadingLabel="Signing out…"><span aria-hidden="true">↪</span> Sign out</AdminActionButton></nav>
      <div className="admin-sidebar-bottom"><a href="/" target="_blank" rel="noreferrer"><span>View public site</span><span aria-hidden="true">↗</span></a><div className="admin-sidebar-account"><span className="admin-avatar">{(user.email || 'A').slice(0, 1).toUpperCase()}</span><span className="admin-sidebar-user"><strong>Administrator</strong><small>{user.email}</small></span><AdminActionButton type="button" onClick={logout} loading={logoutBusy} loadingLabel="Signing out…">Sign out</AdminActionButton></div></div>
    </aside>
    <div className="admin-main">
      <header className="admin-topbar">
        <div className="admin-mobile-brand"><AdminBrand /></div>
        <div className="admin-topbar-context"><span>CONTENT STUDIO</span><strong>{currentLabel}</strong></div>
        <div className="admin-global-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.5" /><path d="m16 16 4 4" /></svg><input aria-label="Search admin sections" type="search" value={workspaceSearch} onChange={(event) => setWorkspaceSearch(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && matchingSections[0]) navigateSection(matchingSections[0][0]); if (event.key === 'Escape') setWorkspaceSearch(''); }} placeholder={`Search your workspace · ${currentLabel}`} />{workspaceSearch && <div className="admin-search-results" role="listbox" aria-label="Matching admin sections">{matchingSections.length ? matchingSections.map(([key, label]) => <button role="option" aria-selected={section === key} type="button" key={key} onClick={() => navigateSection(key)}><AdminIcon name={key} /><span>{label}</span><small>Open section</small></button>) : <p>No matching sections</p>}</div>}</div>
        <div className="admin-topbar-actions"><button type="button" className="admin-top-action" aria-label="Open inquiries" title="Inquiries" onClick={() => navigateSection('inquiries')}><AdminIcon name="inquiries" /></button><button type="button" className="admin-top-action" aria-label="Open activity log" title="Activity log" onClick={() => navigateSection('activity')}><AdminIcon name="activity" /></button><span className="admin-topbar-divider" /><span className="admin-user"><span className="admin-avatar">{(user.email || 'A').slice(0, 1).toUpperCase()}</span><span>{user.email}</span></span></div>
      </header>
      <main className="admin-content">{section === 'overview' && <OverviewPanel onNavigate={navigateSection} />}{section === 'posts' && <BlogWorkspace csrfToken={csrfToken} />}{['projects','services','testimonials','faqs'].includes(section) && <ContentManager resource={section} csrfToken={csrfToken} />}{section === 'comments' && <BlogCommentsManager csrfToken={csrfToken} />}{section === 'inquiries' && <InquiryManager csrfToken={csrfToken} />}{section === 'chat' && <LiveChatManager csrfToken={csrfToken} />}{section === 'payments' && <PaymentsPanel />}{section === 'settings' && <SettingsPanel csrfToken={csrfToken} />}{section === 'activity' && <ActivityPanel />}{section === 'assistant' && <section className="admin-section"><div className="admin-section-heading"><div><p className="admin-kicker">PUBLISHED SITE INFORMATION</p><h1>Assistant FAQs</h1><p>The assistant uses published services, projects, articles, and these approved answers. Saved conversations can be reviewed in Live chat.</p></div><button className="admin-secondary" type="button" onClick={() => navigateSection('settings')}>Assistant settings</button></div><ContentManager resource="faqs" csrfToken={csrfToken} /></section>}</main>
      <footer className="admin-footer"><span><strong>codecSTUDIO</strong><small>Content Studio</small></span><span>Private workspace <i aria-hidden="true">·</i> <a href="/" target="_blank" rel="noreferrer">View public site ↗</a></span></footer>
    </div>
  </div>;
}

export default function AdminApp() {
  const [auth, setAuth] = useState({ state: 'loading', hasAdmin: false, user: null, csrfToken: '' });
  useEffect(() => {
    document.title = 'Admin · codecSTUDIO';
    let robots = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    if (!robots) { robots = document.createElement('meta'); robots.name = 'robots'; document.head.append(robots); }
    robots.content = 'noindex, nofollow';
  }, []);
  useEffect(() => {
    let active = true;
    adminRequest('/auth/status').then(async (result) => {
      if (!active) return;
      if (!result.hasAdmin) return setAuth({ state: 'login', hasAdmin: false, user: null, csrfToken: '' });
      try {
        const session = await adminRequest('/auth/session');
        if (active) setAuth({ state: 'ready', hasAdmin: true, user: session.user, csrfToken: session.csrfToken });
      } catch { if (active) setAuth({ state: 'login', hasAdmin: true, user: null, csrfToken: '' }); }
    }).catch(() => { if (active) setAuth({ state: 'error', hasAdmin: false, user: null, csrfToken: '' }); });
    return () => { active = false; };
  }, []);

  async function login(email, password) {
    const result = await adminRequest('/auth/login', { method: 'POST', body: { email, password } });
    setAuth({ state: 'ready', hasAdmin: true, user: result.user, csrfToken: result.csrfToken });
  }
  async function logout() {
    try { await adminRequest('/auth/logout', { method: 'POST', csrfToken: auth.csrfToken }); } finally { setAuth({ state: 'login', hasAdmin: true, user: null, csrfToken: '' }); }
  }

  if (auth.state === 'loading') return <main className="admin-loading admin-auth-loading"><AdminBrand /><AdminSpinner label="Opening admin area" size="large" /><span className="sr-only">Opening the admin area…</span><AdminLoadingState label="Preparing admin workspace" variant="panel" count={3} /></main>;
  if (auth.state === 'error') return <main className="admin-loading"><p>The admin service could not be reached. Start the local API and try again.</p><button type="button" className="admin-secondary" onClick={() => window.location.reload()}>Retry</button></main>;
  if (auth.state === 'login') return <AdminLogin hasAdmin={auth.hasAdmin} onLogin={login} />;
  return <AdminFrame user={auth.user} csrfToken={auth.csrfToken} onLogout={logout} />;
}
