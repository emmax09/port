import { useEffect, useMemo, useState } from 'react';
import { adminRequest } from './api.ts';
import { InlineRichText, RichTextField } from './RichText.tsx';
import { AdminActionButton, AdminSpinner } from './AdminUI.tsx';
import { adjustImages } from './ImageAdjust.tsx';

const blockTypes = [
  ['heading', 'Heading', 'Aa'], ['text', 'Text', '¶'], ['image', 'Image', '▧'],
  ['gallery', 'Gallery', '▦'], ['quote', 'Quote', '“'], ['list', 'List', '☷'],
  ['callout', 'Callout', '◇'], ['video', 'Video', '▷'], ['button', 'Button', '↗︎'],
  ['cta', 'Call to action', '✳︎'], ['divider', 'Divider', '—'], ['spacer', 'Spacer', '↕︎'],
];
const blockGroups = [
  ['CONTENT', ['heading', 'text', 'image', 'gallery', 'quote', 'list', 'callout', 'video']],
  ['ACTIONS', ['button', 'cta']],
  ['LAYOUT', ['divider', 'spacer']],
] as const;

const makeId = () => `block-${Math.random().toString(36).slice(2, 10)}`;
const blockLabel = (block) => {
  if (block.type === 'heading' || block.type === 'quote') return block.text || (block.type === 'heading' ? 'Heading' : 'Quote');
  if (block.type === 'text') return (block.text || 'Paragraph').slice(0, 42);
  if (block.type === 'image') return block.caption || 'Image';
  if (block.type === 'video') return block.caption || 'Video';
  if (block.type === 'button') return block.label || 'Button';
  if (block.type === 'cta') return block.title || 'Call to action';
  if (block.type === 'spacer') return `Spacer · ${block.height || 48}px`;
  if (block.type === 'divider') return 'Divider';
  return block.type.charAt(0).toUpperCase() + block.type.slice(1);
};

function createBlock(type) {
  const id = makeId();
  if (type === 'heading') return { id, type, level: 2, text: 'A clear section heading' };
  if (type === 'text') return { id, type, text: 'Write a few sentences to explain this part of the story.' };
  if (type === 'image') return { id, type, src: '', alt: '', caption: '' };
  if (type === 'gallery') return { id, type, images: [] };
  if (type === 'quote') return { id, type, text: 'Add a concise quote that deserves extra attention.', attribution: '' };
  if (type === 'list') return { id, type, items: ['First point', 'Second point', 'Third point'], ordered: false };
  if (type === 'callout') return { id, type, title: 'A useful detail', text: 'Highlight a key takeaway or a helpful bit of context.' };
  if (type === 'button') return { id, type, label: 'Start a project', url: '', variant: 'primary', align: 'left' };
  if (type === 'cta') return { id, type, title: 'Ready to make this happen?', text: 'Tell us what you are working on.', label: 'Start a project', url: '' };
  if (type === 'divider') return { id, type };
  if (type === 'spacer') return { id, type, height: 48 };
  return { id, type: 'video', url: '', caption: '' };
}

function blocksFromMarkdown(markdown) {
  const blocks = [];
  let paragraph = [];
  let list = null;
  const flushParagraph = () => {
    if (!paragraph.length) return;
    blocks.push({ id: `legacy-${blocks.length}`, type: 'text', text: paragraph.join('\n') });
    paragraph = [];
  };
  const flushList = () => {
    if (!list) return;
    blocks.push({ id: `legacy-${blocks.length}`, type: 'list', items: list.items, ordered: list.ordered });
    list = null;
  };
  for (const line of String(markdown || '').split(/\r?\n/)) {
    const heading = line.match(/^(#{1,3})\s+(.+)$/);
    const image = line.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
    const quote = line.match(/^>\s?(.*)$/);
    const unordered = line.match(/^\s*[-*+]\s+(.+)$/);
    const ordered = line.match(/^\s*\d+[.)]\s+(.+)$/);
    if (!line.trim()) { flushParagraph(); flushList(); continue; }
    if (heading || image || quote) {
      flushParagraph(); flushList();
      if (heading) blocks.push({ id: `legacy-${blocks.length}`, type: 'heading', level: heading[1].length === 3 ? 3 : 2, text: heading[2] });
      else if (image) blocks.push({ id: `legacy-${blocks.length}`, type: 'image', alt: image[1], src: image[2], caption: '' });
      else blocks.push({ id: `legacy-${blocks.length}`, type: 'quote', text: quote[1], attribution: '' });
      continue;
    }
    if (unordered || ordered) {
      flushParagraph();
      const orderedList = Boolean(ordered);
      if (list && list.ordered !== orderedList) flushList();
      if (!list) list = { ordered: orderedList, items: [] };
      list.items.push((ordered || unordered)[1]);
      continue;
    }
    flushList();
    paragraph.push(line);
  }
  flushParagraph(); flushList();
  return blocks;
}

function videoPreviewUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password) return '';
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    let id = '';
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') id = url.searchParams.get('v') || url.pathname.match(/^\/(?:embed|shorts)\/([\w-]{6,20})/)?.[1] || '';
    if (host === 'youtu.be') id = url.pathname.slice(1).match(/^[\w-]{6,20}$/)?.[0] || '';
    if (id) return `https://www.youtube-nocookie.com/embed/${id}`;
    if (host === 'vimeo.com' || host === 'player.vimeo.com') {
      const vimeoId = url.pathname.match(/(?:video\/)?(\d{6,12})/)?.[1];
      if (vimeoId) return `https://player.vimeo.com/video/${vimeoId}`;
    }
  } catch { /* Keep unsupported video URLs as a labeled placeholder. */ }
  return '';
}

function blocksFromForm(resource, form) {
  if (Array.isArray(form.contentBlocks) && form.contentBlocks.length) return form.contentBlocks;
  if (resource === 'posts' && form.bodyMarkdown?.trim()) return blocksFromMarkdown(form.bodyMarkdown);
  if (resource === 'projects') {
    const oldSections = [
      ['problem', 'The challenge'], ['approach', 'Approach'], ['decisions', 'Key decisions'],
      ['deliverables', 'What was delivered'], ['outcome', 'Outcome'],
    ];
    return oldSections.filter(([key]) => form[key]?.trim()).flatMap(([key, title]) => [
      { id: `legacy-${key}-heading`, type: 'heading', level: 2, text: title },
      { id: `legacy-${key}-text`, type: 'text', text: form[key] },
    ]);
  }
  return [];
}

function blocksToMarkdown(blocks) {
  return blocks.map((block) => {
    const text = String(block.text || '').trim();
    if (block.type === 'heading') return `${Number(block.level) === 3 ? '###' : '##'} ${text}`;
    if (block.type === 'text') return String(block.text || '').trim();
    if (block.type === 'image') return block.src ? `![${String(block.alt || '').replace(/[\]\\]/g, '\\$&')}](${block.src})${block.caption ? `\n\n*${block.caption}*` : ''}` : '';
    if (block.type === 'gallery') return (block.images || []).map((src, index) => `![Gallery image ${index + 1}](${src})`).join('\n\n');
    if (block.type === 'quote') return text ? `> ${text.replace(/\n/g, '\n> ')}${block.attribution ? `\n>\n> — ${block.attribution}` : ''}` : '';
    if (block.type === 'list') return (block.items || []).map((item, index) => `${block.ordered ? `${index + 1}.` : '-'} ${item}`).join('\n');
    if (block.type === 'callout') return [block.title ? `**${block.title}**` : '', block.text || ''].filter(Boolean).join('\n\n');
    if (block.type === 'video') return block.url ? `[Watch video${block.caption ? `: ${block.caption}` : ''}](${block.url})` : '';
    if (block.type === 'button') return block.url ? `[${String(block.label || 'Learn more').trim()}](${block.url})` : '';
    if (block.type === 'cta') return [block.title ? `## ${String(block.title).trim()}` : '', block.text || '', block.url ? `[${String(block.label || 'Learn more').trim()}](${block.url})` : ''].filter(Boolean).join('\n\n');
    if (block.type === 'divider') return '---';
    return '';
  }).filter(Boolean).join('\n\n');
}

function UploadButton({ onUpload, multiple = false, disabled = false }) {
  return <label className={`builder-upload${disabled ? ' is-disabled' : ''}`}>
    {disabled ? <><AdminSpinner label="Uploading image" size="small" /> Uploading…</> : multiple ? 'Add images' : 'Upload image'}
    <input type="file" accept="image/png,image/jpeg,image/gif,image/webp" multiple={multiple} disabled={disabled} onChange={(event) => { onUpload(event.target.files); event.currentTarget.value = ''; }} />
  </label>;
}

function SettingsField({ label, value, onChange, multiline = false, type = 'text', placeholder = '' }) {
  return <label className="builder-field"><span>{label}</span>{multiline
    ? <textarea rows={3} value={value ?? ''} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} />
    : <input type={type} value={value ?? ''} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} />}</label>;
}

function blockFrameStyle(style: any = {}) {
  return {
    backgroundColor: /^#[0-9a-f]{6}$/i.test(style.backgroundColor || '') ? style.backgroundColor : undefined,
    padding: Number.isFinite(Number(style.padding)) && style.padding !== '' ? `${Math.max(0, Math.min(100, Number(style.padding)))}px` : undefined,
    marginTop: Number.isFinite(Number(style.marginTop)) && style.marginTop !== '' ? `${Math.max(0, Math.min(140, Number(style.marginTop)))}px` : undefined,
    marginBottom: Number.isFinite(Number(style.marginBottom)) && style.marginBottom !== '' ? `${Math.max(0, Math.min(140, Number(style.marginBottom)))}px` : undefined,
  };
}

function blockTextStyle(style: any = {}) {
  return {
    color: /^#[0-9a-f]{6}$/i.test(style.color || '') ? style.color : undefined,
    fontSize: Number.isFinite(Number(style.fontSize)) && style.fontSize !== '' ? `${Math.max(10, Math.min(72, Number(style.fontSize)))}px` : undefined,
    fontWeight: [400, 500, 600, 700].includes(Number(style.fontWeight)) ? Number(style.fontWeight) : undefined,
    fontStyle: ['normal', 'italic'].includes(style.fontStyle) ? style.fontStyle : undefined,
    textAlign: ['left', 'center', 'right'].includes(style.textAlign) ? style.textAlign : undefined,
  };
}

function blockButtonStyle(style: any = {}) {
  return {
    ...blockTextStyle(style),
    backgroundColor: /^#[0-9a-f]{6}$/i.test(style.backgroundColor || '') ? style.backgroundColor : undefined,
    padding: Number.isFinite(Number(style.padding)) && style.padding !== '' ? `${Math.max(8, Math.min(100, Number(style.padding)))}px` : undefined,
  };
}

function blockPanelStyle(style: any = {}, textStyle = blockTextStyle(style)) {
  return {
    ...textStyle,
    backgroundColor: /^#[0-9a-f]{6}$/i.test(style.backgroundColor || '') ? style.backgroundColor : undefined,
    padding: Number.isFinite(Number(style.padding)) && style.padding !== '' ? `${Math.max(0, Math.min(100, Number(style.padding)))}px` : undefined,
  };
}

function DocumentSettings({ resource, form, onChange, onUpload, busy }) {
  return <div className="builder-settings">
    <p className="builder-panel-eyebrow">DOCUMENT SETTINGS</p>
    <SettingsField label={resource === 'posts' ? 'Article title' : 'Project title'} value={form.title} onChange={(value) => onChange('title', value)} placeholder="Give this a clear title" />
    <SettingsField label="URL slug" value={form.slug} onChange={(value) => onChange('slug', value.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/--+/g, '-'))} placeholder="your-content-title" />
    <SettingsField label={resource === 'posts' ? 'Short introduction' : 'Project summary'} value={resource === 'posts' ? form.excerpt : form.summary} onChange={(value) => onChange(resource === 'posts' ? 'excerpt' : 'summary', value)} multiline />
    <div className="builder-field"><span>Cover image</span><div className="builder-cover-control">
      {form.coverImage && <img src={form.coverImage} alt="" />}
      <div><UploadButton onUpload={(files) => onUpload('coverImage', files)} disabled={busy} /><small>PNG, JPEG, GIF or WebP · up to 5 MB</small></div>
    </div></div>
    <SettingsField label="Cover image description" value={form.coverAlt} onChange={(value) => onChange('coverAlt', value)} placeholder="Describe the image" />
    {resource === 'posts' ? <>
      <SettingsField label="Author" value={form.author} onChange={(value) => onChange('author', value)} />
      <SettingsField label="Topics · one per line" value={(form.categories || []).join('\n')} onChange={(value) => onChange('categories', value.split('\n').map((item) => item.trim()).filter(Boolean))} multiline />
      <SettingsField label="Tags · one per line" value={(form.tags || []).join('\n')} onChange={(value) => onChange('tags', value.split('\n').map((item) => item.trim()).filter(Boolean))} multiline />
      <SettingsField label="Publish date · optional" type="date" value={form.publishedAt ? String(form.publishedAt).slice(0, 10) : ''} onChange={(value) => onChange('publishedAt', value)} />
    </> : <>
      <SettingsField label="Project type" value={form.projectType} onChange={(value) => onChange('projectType', value)} placeholder="Website design" />
      <SettingsField label="Services · one per line" value={(form.services || []).join('\n')} onChange={(value) => onChange('services', value.split('\n').map((item) => item.trim()).filter(Boolean))} multiline />
      <SettingsField label="Tools and technology · one per line" value={(form.technologies || []).join('\n')} onChange={(value) => onChange('technologies', value.split('\n').map((item) => item.trim()).filter(Boolean))} multiline />
      <SettingsField label="Live project URL" type="url" value={form.liveUrl} onChange={(value) => onChange('liveUrl', value)} placeholder="https://" />
      <SettingsField label="Video URL · YouTube or Vimeo" type="url" value={form.videoUrl} onChange={(value) => onChange('videoUrl', value)} placeholder="https://" />
      <SettingsField label="Additional image URLs · one per line" value={(form.gallery || []).join('\n')} onChange={(value) => onChange('gallery', value.split('\n').map((item) => item.trim()).filter(Boolean))} multiline />
      <div className="builder-field"><span>Upload gallery images</span><UploadButton onUpload={(files) => onUpload('gallery', files)} multiple disabled={busy} /></div>
      <label className="builder-check"><input type="checkbox" checked={Boolean(form.featured)} onChange={(event) => onChange('featured', event.target.checked)} /> Feature this work on the home page</label>
    </>}
    <label className="builder-field"><span>Visibility</span><select value={form.status || 'draft'} onChange={(event) => onChange('status', event.target.value)}><option value="draft">Draft · private</option><option value="published">Published · public</option><option value="archived">Archived</option></select></label>
    <details className="builder-seo"><summary>Search and sharing</summary>
      <SettingsField label="SEO title" value={form.seoTitle} onChange={(value) => onChange('seoTitle', value)} />
      <SettingsField label="SEO description" value={form.seoDescription} onChange={(value) => onChange('seoDescription', value)} multiline />
      <SettingsField label="Social image URL" value={form.socialImage} onChange={(value) => onChange('socialImage', value)} />
    </details>
  </div>;
}

function BlockSettings({ block, update, onUpload, busy }) {
  if (!block) return <p className="builder-hint">Select a block on the canvas or outline to edit its content.</p>;
  const updateStyle = (key, value) => update('style', { ...(block.style || {}), [key]: value });
  return <div className="builder-block-settings">
    <div className="builder-block-settings-heading"><p className="builder-panel-eyebrow">EDIT {block.type.toUpperCase()}</p><span>{block.type}</span></div>
    {block.type === 'heading' && <>
      <SettingsField label="Heading text" value={block.text} onChange={(value) => update('text', value)} />
      <label className="builder-field"><span>Heading level</span><select value={block.level || 2} onChange={(event) => update('level', Number(event.target.value))}><option value="2">Section heading</option><option value="3">Small heading</option></select></label>
    </>}
    {block.type === 'text' && <RichTextField label="Paragraph text" value={block.text} onChange={(value) => update('text', value)} />}
    {block.type === 'image' && <>
      <SettingsField label="Image URL" value={block.src} onChange={(value) => update('src', value)} placeholder="Upload an image or paste a URL" />
      <UploadButton onUpload={(files) => onUpload('image', files)} disabled={busy} />
      <SettingsField label="Alt text" value={block.alt} onChange={(value) => update('alt', value)} placeholder="Describe the image" />
      <SettingsField label="Caption" value={block.caption} onChange={(value) => update('caption', value)} />
    </>}
    {block.type === 'gallery' && <>
      <SettingsField label="Image URLs · one per line" value={(block.images || []).join('\n')} onChange={(value) => update('images', value.split('\n').map((item) => item.trim()).filter(Boolean))} multiline />
      <UploadButton onUpload={(files) => onUpload('gallery-block', files)} multiple disabled={busy} />
    </>}
    {block.type === 'quote' && <>
      <SettingsField label="Quote" value={block.text} onChange={(value) => update('text', value)} multiline />
      <SettingsField label="Attribution" value={block.attribution} onChange={(value) => update('attribution', value)} />
    </>}
    {block.type === 'list' && <>
      <SettingsField label="List items · one per line" value={(block.items || []).join('\n')} onChange={(value) => update('items', value.split('\n').map((item) => item.trim()).filter(Boolean))} multiline />
      <label className="builder-check"><input type="checkbox" checked={Boolean(block.ordered)} onChange={(event) => update('ordered', event.target.checked)} /> Number this list</label>
    </>}
    {block.type === 'callout' && <>
      <SettingsField label="Short title" value={block.title} onChange={(value) => update('title', value)} />
      <SettingsField label="Callout text" value={block.text} onChange={(value) => update('text', value)} multiline />
    </>}
    {block.type === 'video' && <>
      <SettingsField label="YouTube or Vimeo URL" value={block.url} onChange={(value) => update('url', value)} type="url" placeholder="https://" />
      <SettingsField label="Caption" value={block.caption} onChange={(value) => update('caption', value)} />
    </>}
    {block.type === 'button' && <>
      <SettingsField label="Button label" value={block.label} onChange={(value) => update('label', value)} />
      <SettingsField label="Link URL" value={block.url} onChange={(value) => update('url', value)} type="url" placeholder="https://" />
      <label className="builder-field"><span>Button style</span><select value={block.variant || 'primary'} onChange={(event) => update('variant', event.target.value)}><option value="primary">Brand fill</option><option value="outline">Outline</option></select></label>
      <label className="builder-field"><span>Alignment</span><select value={block.align || 'left'} onChange={(event) => update('align', event.target.value)}><option value="left">Left</option><option value="center">Center</option><option value="right">Right</option></select></label>
    </>}
    {block.type === 'cta' && <>
      <SettingsField label="Heading" value={block.title} onChange={(value) => update('title', value)} />
      <SettingsField label="Supporting text" value={block.text} onChange={(value) => update('text', value)} multiline />
      <SettingsField label="Button label" value={block.label} onChange={(value) => update('label', value)} />
      <SettingsField label="Link URL" value={block.url} onChange={(value) => update('url', value)} type="url" placeholder="https://" />
    </>}
    {block.type === 'spacer' && <SettingsField label="Space height · px" type="number" value={block.height ?? 48} onChange={(value) => update('height', Math.max(0, Math.min(360, Number(value) || 0)))} />}
    <details className="builder-style-settings" open>
      <summary>Style and spacing</summary>
      <div className="builder-style-grid">
        <label className="builder-field"><span>Text color</span><input type="color" value={block.style?.color || '#302a27'} onChange={(event) => updateStyle('color', event.target.value)} /></label>
        <label className="builder-field"><span>Background</span><input type="color" value={block.style?.backgroundColor || '#fffdfa'} onChange={(event) => updateStyle('backgroundColor', event.target.value)} /></label>
        <SettingsField label="Font size · px" type="number" value={block.style?.fontSize ?? ''} onChange={(value) => updateStyle('fontSize', value === '' ? '' : Number(value))} placeholder="Inherit" />
        <SettingsField label="Padding · px" type="number" value={block.style?.padding ?? ''} onChange={(value) => updateStyle('padding', value === '' ? '' : Number(value))} placeholder="Default" />
        <SettingsField label="Margin top · px" type="number" value={block.style?.marginTop ?? ''} onChange={(value) => updateStyle('marginTop', value === '' ? '' : Number(value))} placeholder="Default" />
        <SettingsField label="Margin bottom · px" type="number" value={block.style?.marginBottom ?? ''} onChange={(value) => updateStyle('marginBottom', value === '' ? '' : Number(value))} placeholder="Default" />
        <label className="builder-field"><span>Font weight</span><select value={block.style?.fontWeight || ''} onChange={(event) => updateStyle('fontWeight', event.target.value ? Number(event.target.value) : '')}><option value="">Inherit</option><option value="400">Regular</option><option value="500">Medium</option><option value="600">Semibold</option><option value="700">Bold</option></select></label>
        <label className="builder-field"><span>Font style</span><select value={block.style?.fontStyle || ''} onChange={(event) => updateStyle('fontStyle', event.target.value)}><option value="">Inherit</option><option value="normal">Normal</option><option value="italic">Italic</option></select></label>
        <label className="builder-field"><span>Text alignment</span><select value={block.style?.textAlign || ''} onChange={(event) => updateStyle('textAlign', event.target.value)}><option value="">Inherit</option><option value="left">Left</option><option value="center">Center</option><option value="right">Right</option></select></label>
      </div>
      <button type="button" className="builder-style-reset" onClick={() => update('style', {})}>Reset block styles</button>
    </details>
  </div>;
}

function VisualContentBuilder({ resource, items, loading, opening, openingLabel = undefined, selected, form, onEdit, onNew, onExit, onChange, onDirty, onSave, onPublish, onArchive, onDelete = undefined, busy, busyAction, notice, csrfToken }) {
  const [panel, setPanel] = useState('elements');
  const [activeBlockId, setActiveBlockId] = useState('');
  const [viewport, setViewport] = useState('desktop');
  const [uploading, setUploading] = useState(false);
  const article = resource === 'posts';
  const blocks = useMemo(() => blocksFromForm(resource, form), [resource, form]);
  const activeBlock = blocks.find((block) => block.id === activeBlockId) || null;
  const canvasWidth = viewport === 'mobile' ? 390 : viewport === 'tablet' ? 760 : 1120;

  useEffect(() => { setActiveBlockId(''); setPanel('elements'); }, [selected?.id, resource]);

  function setBlocks(next) {
    onChange('contentBlocks', next);
    onChange('bodyMarkdown', blocksToMarkdown(next));
  }
  function addBlock(type) {
    const next = [...blocks, createBlock(type)];
    setBlocks(next);
    setActiveBlockId(next.at(-1).id);
    setPanel('elements');
  }
  function updateBlock(key, value) {
    setBlocks(blocks.map((block) => block.id === activeBlockId ? { ...block, [key]: value } : block));
  }
  function updateBlockById(id, key, value) {
    setBlocks(blocks.map((block) => block.id === id ? { ...block, [key]: value } : block));
  }
  function moveBlock(index, direction) {
    const target = index + direction;
    if (target < 0 || target >= blocks.length) return;
    const next = [...blocks];
    [next[index], next[target]] = [next[target], next[index]];
    setBlocks(next);
  }
  async function uploadForBlock(fileList, target) {
    // Each picture opens in the adjust panel first (zoom, reposition, crop, rotate).
    const files = await adjustImages(Array.from(fileList || []) as File[], { purpose: target === 'coverImage' ? 'cover image' : target === 'gallery' ? 'gallery image' : 'image' });
    if (!files.length) return;
    setUploading(true);
    try {
      const urls = [];
      for (const file of Array.from(files as ArrayLike<File>)) {
        const data = new FormData(); data.set('image', file);
        const result = await adminRequest('/uploads', { method: 'POST', body: data, csrfToken });
        urls.push(result.url);
      }
      if (target === 'coverImage') onChange('coverImage', urls[0]);
      else if (target === 'gallery') onChange('gallery', [...(form.gallery || []), ...urls]);
      else if (target === 'image') updateBlock('src', urls[0]);
      else if (target === 'gallery-block') updateBlock('images', [...(activeBlock?.images || []), ...urls]);
    } catch (error) {
      window.alert(error.message || 'The image could not be uploaded.');
    } finally { setUploading(false); }
  }

  function renderPreviewBlock(block, index) {
    const select = () => { setActiveBlockId(block.id); setPanel('elements'); };
    const selectedBlock = block.id === activeBlockId;
    const inlineTextStyle = blockTextStyle(block.style);
    const frameStyle = blockFrameStyle(block.style);
    const editableProps = (label, onCommit) => ({
      contentEditable: true,
      suppressContentEditableWarning: true,
      role: 'textbox',
      'aria-label': label,
      'data-inline-edit': 'true',
      spellCheck: true,
      onClick: (event) => event.stopPropagation(),
      onInput: () => onDirty?.(),
      onFocus: select,
      onBlur: (event) => onCommit(event.currentTarget.innerText.replace(/\u00a0/g, ' ').replace(/\n+$/g, '')),
      onKeyDown: (event) => { if (event.key === 'Escape') { event.preventDefault(); event.currentTarget.blur(); } },
    });
    if (block.type === 'quote' || block.type === 'callout' || block.type === 'button') frameStyle.padding = undefined;
    if (block.type === 'button') frameStyle.backgroundColor = undefined;
    const paragraphs = (block.text || '').split(/\n\s*\n/).filter((paragraph, idx, all) => paragraph.length || all.length === 1);
    return <div className={`builder-preview-block${selectedBlock ? ' is-selected' : ''}`} style={frameStyle} role="group" tabIndex={0} aria-label={`Edit ${block.type} block. Press Enter to select.`} key={block.id || `${block.type}-${index}`} onClick={(event) => { if ((event.target as HTMLElement).closest('[data-inline-edit="true"]')) return; event.stopPropagation(); select(); }} onKeyDown={(event) => { if (event.currentTarget === event.target && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); select(); } }}>
      {block.type === 'heading' && <>{Number(block.level) === 3 ? <h3 style={inlineTextStyle} {...editableProps('Edit section heading', (value) => updateBlockById(block.id, 'text', value))} data-placeholder="Your heading">{block.text || ''}</h3> : <h2 style={inlineTextStyle} {...editableProps('Edit section heading', (value) => updateBlockById(block.id, 'text', value))} data-placeholder="Your heading">{block.text || ''}</h2>}</>}
      {block.type === 'text' && <div className="builder-preview-copy" style={inlineTextStyle}>{paragraphs.map((paragraph, idx) => <p key={idx} style={inlineTextStyle} {...editableProps(`Edit paragraph ${idx + 1}`, (value) => updateBlockById(block.id, 'text', paragraphs.map((current, paragraphIndex) => paragraphIndex === idx ? value : current).join('\n\n')))} data-placeholder={idx === 0 ? 'Your paragraph text will appear here.' : undefined}><InlineRichText>{paragraph}</InlineRichText></p>)}</div>}
      {block.type === 'image' && (block.src ? <figure><img src={block.src} alt={block.alt || ''} />{block.caption && <figcaption {...editableProps('Edit image caption', (value) => updateBlockById(block.id, 'caption', value))}>{block.caption}</figcaption>}</figure> : <div className="builder-preview-placeholder"><span>▧</span><strong>Add an image</strong><small>Choose this block to upload or add a URL.</small></div>)}
      {block.type === 'gallery' && ((block.images || []).length ? <div className="builder-preview-gallery">{block.images.map((src, idx) => <img src={src} alt={`Gallery item ${idx + 1}`} key={`${src}-${idx}`} />)}</div> : <div className="builder-preview-placeholder"><span>▦</span><strong>Add a gallery</strong><small>Upload or add several images.</small></div>)}
      {block.type === 'quote' && <blockquote style={blockPanelStyle(block.style, inlineTextStyle)}><span {...editableProps('Edit quote', (value) => updateBlockById(block.id, 'text', value))} data-placeholder="Your featured quote">{block.text || ''}</span>{block.attribution && <cite {...editableProps('Edit quote attribution', (value) => updateBlockById(block.id, 'attribution', value))}>{block.attribution}</cite>}</blockquote>}
      {block.type === 'list' && (block.ordered ? <ol style={inlineTextStyle}>{(block.items || []).map((item, idx) => <li key={`${idx}-${item}`} style={inlineTextStyle} {...editableProps(`Edit list item ${idx + 1}`, (value) => updateBlockById(block.id, 'items', (block.items || []).map((current, itemIndex) => itemIndex === idx ? value : current)))}>{item}</li>)}</ol> : <ul style={inlineTextStyle}>{(block.items || []).map((item, idx) => <li key={`${idx}-${item}`} style={inlineTextStyle} {...editableProps(`Edit list item ${idx + 1}`, (value) => updateBlockById(block.id, 'items', (block.items || []).map((current, itemIndex) => itemIndex === idx ? value : current)))}>{item}</li>)}</ul>)}
      {block.type === 'callout' && <aside className="builder-preview-callout" style={blockPanelStyle(block.style, inlineTextStyle)}><strong style={inlineTextStyle} {...editableProps('Edit callout title', (value) => updateBlockById(block.id, 'title', value))} data-placeholder="A useful detail">{block.title || ''}</strong><p style={inlineTextStyle} {...editableProps('Edit callout text', (value) => updateBlockById(block.id, 'text', value))} data-placeholder="Highlight a key takeaway here.">{block.text || ''}</p></aside>}
      {block.type === 'video' && (videoPreviewUrl(block.url) ? <div className="builder-preview-video-frame"><iframe src={videoPreviewUrl(block.url)} title={block.caption || 'Video preview'} loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" /></div> : <div className="builder-preview-placeholder builder-preview-video"><span>▷</span><strong>{block.caption || 'Video block'}</strong><small>{block.url || 'Add a YouTube or Vimeo link in the block settings.'}</small></div>)}
      {block.type === 'button' && <div className={`builder-preview-button-wrap is-${block.align || 'left'}`}><a className={`builder-content-button is-${block.variant || 'primary'}`} style={blockButtonStyle(block.style)} href={block.url || '#'} onClick={(event) => event.preventDefault()}><span contentEditable suppressContentEditableWarning role="textbox" aria-label="Edit button label" data-inline-edit="true" spellCheck onInput={() => onDirty?.()} onFocus={select} onBlur={(event) => updateBlockById(block.id, 'label', event.currentTarget.innerText)}>{block.label || 'Learn more'}</span><b aria-hidden="true">↗︎</b></a></div>}
      {block.type === 'cta' && <aside className="builder-preview-cta" style={blockPanelStyle(block.style, inlineTextStyle)}><strong style={inlineTextStyle} {...editableProps('Edit call to action heading', (value) => updateBlockById(block.id, 'title', value))}>{block.title || 'Add a heading'}</strong><p style={inlineTextStyle} {...editableProps('Edit call to action text', (value) => updateBlockById(block.id, 'text', value))}>{block.text || ''}</p><a className="builder-content-button is-primary" href={block.url || '#'} onClick={(event) => event.preventDefault()}><span {...editableProps('Edit call to action button label', (value) => updateBlockById(block.id, 'label', value))}>{block.label || 'Learn more'}</span><b aria-hidden="true">↗︎</b></a></aside>}
      {block.type === 'divider' && <hr className="builder-content-divider" />}
      {block.type === 'spacer' && <div className="builder-content-spacer" style={{ height: `${Math.max(0, Math.min(360, Number(block.height) || 48))}px` }} aria-label={`${block.height || 48} pixels of spacing`} />}
      {selectedBlock && <span className="builder-selection-label">{blockTypes.find(([type]) => type === block.type)?.[1] || block.type}</span>}
    </div>;
  }

  return <section className="admin-section visual-editor-section">
    <div className="admin-section-heading visual-editor-heading"><div className="visual-editor-title"><div className="visual-editor-overline"><p className="admin-kicker">CONTENT STUDIO <span>·</span> {article ? 'BLOG' : 'PORTFOLIO'}</p>{onExit && <button className="builder-back-button" type="button" onClick={onExit}><span aria-hidden="true">←</span> Back to {article ? 'Blog' : 'Projects'}</button>}</div><h1>{article ? 'Article builder' : 'Project builder'}</h1><p>Build the story with a live preview. Changes stay in draft until you publish.</p></div>
      <div className="visual-editor-heading-actions"><label className="builder-document-select"><span>Editing</span><select aria-label={`Choose ${article ? 'article' : 'project'}`} value={selected?.id || ''} onChange={(event) => event.target.value ? onEdit(items.find((item) => item.id === event.target.value)) : onNew()}><option value="">New {article ? 'article' : 'project'}</option>{items.filter((item) => item.id).map((item) => <option value={item.id} key={item.id}>{item.title || 'Untitled'}</option>)}</select></label><button className="admin-secondary builder-new-button" type="button" onClick={onNew}>+ New</button><div className="builder-publish-actions"><AdminActionButton className="admin-secondary" type="button" onClick={() => onSave(undefined)} loading={busy && busyAction === 'save'} disabled={uploading || busy && busyAction !== 'save'} loadingLabel="Saving…">{form.status === 'published' ? 'Save changes' : 'Save draft'}</AdminActionButton><AdminActionButton className="admin-primary builder-publish" type="button" onClick={() => onPublish()} loading={busy && busyAction === 'publish'} disabled={uploading || busy && busyAction !== 'publish'} loadingLabel="Publishing…">Publish</AdminActionButton></div></div>
    </div>
    <div className="visual-editor-shell">
      <aside className="visual-editor-panel">
        <div className="visual-editor-panel-top"><span>{article ? 'ARTICLE' : 'PROJECT'} / {selected?.id ? 'EDITING' : 'NEW'}</span><b>{blocks.length.toString().padStart(2, '0')} blocks</b></div>
        <nav className="visual-editor-tabs" aria-label="Editor tools" role="group">
          {[['elements', 'Elements'], ['structure', 'Structure'], ['page', 'Page']].map(([value, label]) => <button type="button" className={panel === value ? 'active' : ''} aria-pressed={panel === value} key={value} onClick={() => setPanel(value)}>{label}</button>)}
        </nav>
        <div className="visual-editor-panel-body">
          {panel === 'elements' && <>
            <p className="builder-panel-eyebrow">ADD TO YOUR {article ? 'ARTICLE' : 'CASE STUDY'}</p>
            <p className="builder-panel-help">Add a block to the end of your story. Select it on the canvas or in Structure to edit it.</p>
            <div className="builder-element-groups">{blockGroups.map(([group, types]) => <section className="builder-element-group" key={group}><h3>{group}</h3><div className="builder-element-grid">{types.map((type) => { const [, label, icon] = blockTypes.find(([blockType]) => blockType === type) || [type, type, '+']; return <button type="button" key={type} onClick={() => addBlock(type)}><b>{icon}</b><span>{label}</span></button>; })}</div></section>)}</div>
            <div className="builder-panel-divider" />
            <BlockSettings block={activeBlock} update={updateBlock} busy={uploading} onUpload={(target, files) => uploadForBlock(files, target)} />
            {activeBlock && <div className="builder-block-actions"><button type="button" onClick={() => { const index = blocks.findIndex((block) => block.id === activeBlockId); moveBlock(index, -1); }}>Move up</button><button type="button" onClick={() => { const index = blocks.findIndex((block) => block.id === activeBlockId); moveBlock(index, 1); }}>Move down</button><button type="button" className="danger" onClick={() => { setBlocks(blocks.filter((block) => block.id !== activeBlockId)); setActiveBlockId(''); }}>Remove block</button></div>}
          </>}
          {panel === 'structure' && <>
            <p className="builder-panel-eyebrow">STORY OUTLINE</p><p className="builder-panel-help">Select a block to edit it. Use the arrows to arrange the reading flow.</p>
            {blocks.length ? <ol className="builder-outline">{blocks.map((block, index) => <li key={block.id} className={block.id === activeBlockId ? 'active' : ''}><button type="button" onClick={() => { setActiveBlockId(block.id); setPanel('elements'); }}><span>{String(index + 1).padStart(2, '0')}</span><strong>{blockLabel(block)}</strong></button><div><button type="button" aria-label={`Move ${block.type} up`} onClick={() => moveBlock(index, -1)} disabled={index === 0}>↑</button><button type="button" aria-label={`Move ${block.type} down`} onClick={() => moveBlock(index, 1)} disabled={index === blocks.length - 1}>↓</button></div></li>)}</ol> : <p className="builder-hint">Add a block to start building this story.</p>}
          </>}
          {panel === 'page' && <DocumentSettings resource={resource} form={form} onChange={onChange} busy={uploading} onUpload={(key, files) => uploadForBlock(files, key)} />}
        </div>
      </aside>
      <main className="visual-editor-stage">
        <div className="visual-editor-stage-toolbar"><div><span className="builder-live-dot" /><strong>Live preview</strong><small>Click text to edit directly</small></div><div className="builder-viewport-switch" role="group" aria-label="Preview size">{[['desktop', 'Desktop'], ['tablet', 'Tablet'], ['mobile', 'Mobile']].map(([value, label]) => <button key={value} type="button" className={viewport === value ? 'active' : ''} aria-pressed={viewport === value} onClick={() => setViewport(value)}>{label}</button>)}</div></div>
        <div className="visual-editor-canvas-scroll"><article className={`visual-editor-canvas is-${viewport}`} style={{ maxWidth: `${canvasWidth}px` }}>
          <div className={`builder-page-preview ${article ? 'is-article' : 'is-project'}`}>
            <p className="builder-preview-kicker">{article ? (form.categories?.[0] || 'FIELD NOTES') : (form.projectType || 'SELECTED WORK')}</p>
            <h1 contentEditable suppressContentEditableWarning role="textbox" aria-label={`Edit ${article ? 'article' : 'project'} title`} data-inline-edit="true" data-placeholder={article ? 'Your article title' : 'Your project title'} spellCheck onInput={() => onDirty?.()} onBlur={(event) => onChange('title', event.currentTarget.innerText.replace(/\u00a0/g, ' ').replace(/\n+$/g, ''))}>{form.title || ''}</h1>
            <p className="builder-preview-summary" contentEditable suppressContentEditableWarning role="textbox" aria-label={`Edit ${article ? 'article excerpt' : 'project summary'}`} data-inline-edit="true" data-placeholder="Add a short introduction to set the context for this story." spellCheck onInput={() => onDirty?.()} onBlur={(event) => onChange(article ? 'excerpt' : 'summary', event.currentTarget.innerText.replace(/\u00a0/g, ' ').replace(/\n+$/g, ''))}>{article ? form.excerpt || '' : form.summary || ''}</p>
            <div className="builder-preview-byline"><span>{article ? (form.author || 'Author name') : (form.services?.[0] || 'Design and development')}</span><span>{article ? 'A few minutes to read' : (form.technologies || []).slice(0, 3).join(' · ')}</span></div>
            {form.coverImage ? <figure className="builder-preview-cover"><img src={form.coverImage} alt={form.coverAlt || ''} />{form.coverAlt && <figcaption>{form.coverAlt}</figcaption>}</figure> : <div className="builder-preview-placeholder builder-cover-placeholder"><span>▧</span><strong>Cover image</strong><small>Add an image from Page settings.</small></div>}
            <div className="builder-preview-content">{blocks.length ? blocks.map(renderPreviewBlock) : <div className="builder-preview-empty"><span>+</span><h2>Start your story</h2><p>Add a heading, text, image, or another content block from the Elements panel.</p><button type="button" onClick={() => { setPanel('elements'); addBlock('heading'); }}>Add your first block</button></div>}</div>
            {!article && form.videoUrl && <div className="builder-preview-video-link"><span>VIDEO</span><a href={form.videoUrl} target="_blank" rel="noreferrer">Watch project video ↗︎</a></div>}
          </div>
        </article></div>
        <div className="visual-editor-stage-footer"><span>{form?.status === 'published' ? `Live on the public site · Save changes to update the published ${article ? 'article' : 'project'}.` : `Preview only · ${article ? 'Article' : 'Project'} content is not public until published.`}</span>{notice?.text && <span className={`builder-save-notice ${notice.type}`} role="status">{notice.text}</span>}</div>
      </main>
    </div>
    {selected?.id && <div className="visual-editor-foot-actions"><AdminActionButton className="admin-quiet danger" type="button" onClick={onArchive} loading={busy && busyAction === 'archive'} disabled={uploading || busy && busyAction !== 'archive'} loadingLabel={article ? 'Moving to trash…' : 'Archiving…'}>{article ? 'Move article to trash' : 'Archive this project'}</AdminActionButton>{onDelete && <AdminActionButton className="admin-quiet danger" type="button" onClick={onDelete} loading={busy && busyAction === 'delete'} disabled={uploading || busy && busyAction !== 'delete'} loadingLabel="Deleting…">Delete permanently</AdminActionButton>}</div>}
    {(loading || opening) && <div className="visual-editor-loading" role="status"><AdminSpinner label={opening ? 'Opening saved item' : 'Loading saved items'} size="small" /> {opening ? openingLabel || 'Opening your content…' : 'Loading saved items…'}</div>}
  </section>;
}

export default VisualContentBuilder;
