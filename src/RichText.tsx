import { useRef } from 'react';

function safeInlineParts(value) {
  const expression = /(\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`\n]+`|\[[^\]]+\]\((?:https?:\/\/|mailto:)[^)\s]+\))/g;
  return String(value || '').split(expression).filter(Boolean).map((part, index) => {
    if (part.startsWith('**') && part.endsWith('**')) return <strong key={index}>{part.slice(2, -2)}</strong>;
    if (part.startsWith('*') && part.endsWith('*')) return <em key={index}>{part.slice(1, -1)}</em>;
    if (part.startsWith('`') && part.endsWith('`')) return <code key={index}>{part.slice(1, -1)}</code>;
    const link = part.match(/^\[([^\]]+)\]\(((?:https?:\/\/|mailto:)[^)\s]+)\)$/);
    if (link) return <a href={link[2]} key={index} rel={link[2].startsWith('http') ? 'noreferrer' : undefined} target={link[2].startsWith('http') ? '_blank' : undefined}>{link[1]}</a>;
    return part;
  });
}

export function InlineRichText({ children }) {
  return <>{safeInlineParts(children)}</>;
}

export function RichTextField({ label, value, onChange }) {
  const inputRef = useRef(null);
  function applyFormat(kind) {
    const input = inputRef.current;
    if (!input) return;
    const text = String(value || '');
    const start = input.selectionStart ?? text.length;
    const end = input.selectionEnd ?? start;
    const selection = text.slice(start, end) || (kind === 'link' ? 'link text' : 'text');
    let before = '';
    let after = '';
    if (kind === 'bold') { before = '**'; after = '**'; }
    if (kind === 'italic') { before = '*'; after = '*'; }
    if (kind === 'link') { before = '['; after = '](https://example.com)'; }
    const formatted = `${before}${selection}${after}`;
    const next = `${text.slice(0, start)}${formatted}${text.slice(end)}`;
    onChange(next);
    requestAnimationFrame(() => {
      input.focus();
      const selectionStart = start + before.length;
      input.setSelectionRange(selectionStart, selectionStart + selection.length);
    });
  }
  return <div className="builder-rich-text"><div className="builder-rich-text-toolbar" role="group" aria-label="Text formatting">
    <button type="button" aria-label="Bold" title="Bold" onClick={() => applyFormat('bold')}><strong>B</strong></button>
    <button type="button" aria-label="Italic" title="Italic" onClick={() => applyFormat('italic')}><em>I</em></button>
    <button type="button" aria-label="Add link" title="Add link" onClick={() => applyFormat('link')}>↗︎</button>
    <span>Markdown formatting is supported</span>
  </div><label className="builder-field"><span>{label}</span><textarea ref={inputRef} rows={7} value={value ?? ''} onChange={(event) => onChange(event.target.value)} placeholder="Write your paragraph. Select a phrase and format it with the toolbar." /></label></div>;
}
