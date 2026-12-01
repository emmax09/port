// Renders assistant replies with light formatting (paragraphs, bullet and numbered
// lists, **bold**, links) without ever injecting HTML: everything is built as React
// elements, so text from the server or a visitor can't run as markup.
import type { ReactNode } from 'react';

const INLINE = /(\*\*[^*\n]+\*\*|https?:\/\/[^\s)]+|\(\/[a-z0-9\-/#?=&.]*\)|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/gi;

function safeHref(url: string) {
  try {
    const parsed = new URL(url, window.location.origin);
    return ['http:', 'https:'].includes(parsed.protocol) ? parsed.href : '';
  } catch { return ''; }
}

function inline(text: string, keyPrefix: string): ReactNode[] {
  // While a reply is streaming in, hide a half-finished "**" so it never flashes.
  const value = (text.match(/\*\*/g) || []).length % 2 ? text.replace(/\*\*(?!.*\*\*)/, '') : text;
  const parts = value.split(INLINE);
  return parts.map((part, index) => {
    const key = `${keyPrefix}-${index}`;
    if (!part) return null;
    if (/^\*\*[^*]+\*\*$/.test(part)) return <strong key={key}>{part.slice(2, -2)}</strong>;
    if (/^https?:\/\//i.test(part)) {
      const trimmed = part.replace(/[.,;:!?]+$/, '');
      const href = safeHref(trimmed);
      const label = trimmed.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
      return href ? <span key={key}><a href={href} target="_blank" rel="noopener noreferrer nofollow">{label}</a>{part.slice(trimmed.length)}</span> : part;
    }
    if (/^\(\/[a-z0-9\-/#?=&.]*\)$/i.test(part)) {
      const path = part.slice(1, -1);
      return <span key={key}>(<a href={path}>{path}</a>)</span>;
    }
    if (/^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i.test(part)) return <a key={key} href={`mailto:${part}`}>{part}</a>;
    return part;
  });
}

export function ChatRichText({ text, streaming = false }: { text: string; streaming?: boolean }) {
  const blocks = String(text || '').replace(/\r/g, '').split(/\n{2,}/);
  return <div className="chat-rich">
    {blocks.map((block, blockIndex) => {
      const lines = block.split('\n').filter((line, index, all) => line.trim() || index < all.length - 1);
      const isLast = blockIndex === blocks.length - 1;
      const caret = streaming && isLast ? <span className="chat-caret" aria-hidden="true" /> : null;
      const bullets = lines.every((line) => /^\s*(?:[-•*]\s+)/.test(line));
      const numbered = lines.every((line) => /^\s*\d+[.)]\s+/.test(line));
      if (lines.length && bullets) return <ul key={blockIndex}>{lines.map((line, index) => <li key={index}>{inline(line.replace(/^\s*[-•*]\s+/, ''), `${blockIndex}-${index}`)}{index === lines.length - 1 ? caret : null}</li>)}</ul>;
      if (lines.length && numbered) return <ol key={blockIndex}>{lines.map((line, index) => <li key={index}>{inline(line.replace(/^\s*\d+[.)]\s+/, ''), `${blockIndex}-${index}`)}{index === lines.length - 1 ? caret : null}</li>)}</ol>;
      // A heading-like first line followed by a list ("Key features:\n- a\n- b").
      const listStart = lines.findIndex((line) => /^\s*(?:[-•*]|\d+[.)])\s+/.test(line));
      if (listStart > 0 && lines.slice(listStart).every((line) => /^\s*(?:[-•*]|\d+[.)])\s+/.test(line))) {
        const ordered = /^\s*\d/.test(lines[listStart]);
        const items = lines.slice(listStart).map((line, index) => <li key={index}>{inline(line.replace(/^\s*(?:[-•*]|\d+[.)])\s+/, ''), `${blockIndex}-l${index}`)}{index === lines.length - listStart - 1 ? caret : null}</li>);
        return <div key={blockIndex}><p>{lines.slice(0, listStart).map((line, index) => <span key={index}>{index > 0 && <br />}{inline(line, `${blockIndex}-p${index}`)}</span>)}</p>{ordered ? <ol>{items}</ol> : <ul>{items}</ul>}</div>;
      }
      return <p key={blockIndex}>{lines.map((line, index) => <span key={index}>{index > 0 && <br />}{inline(line, `${blockIndex}-${index}`)}</span>)}{caret}</p>;
    })}
  </div>;
}
