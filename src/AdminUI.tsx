import { createPortal } from 'react-dom';
import { Component } from 'react';
import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
export function AdminSpinner({ label = 'Loading', size = 'small', className = '' }) {
  return <span className={`admin-spinner is-${size} ${className}`.trim()} role="status" aria-label={label} />;
}

const MIN_BUSY_MS = 550;

// Keeps a busy state visible for a moment so very fast actions still show feedback.
function useMinimumBusy(loading: boolean) {
  const [shown, setShown] = useState(loading);
  const startedAt = useRef(0);
  useEffect(() => {
    if (loading) { startedAt.current = Date.now(); setShown(true); return undefined; }
    const remaining = MIN_BUSY_MS - (Date.now() - startedAt.current);
    if (remaining <= 0) { setShown(false); return undefined; }
    const timer = window.setTimeout(() => setShown(false), remaining);
    return () => window.clearTimeout(timer);
  }, [loading]);
  return loading || shown;
}

export function AdminActionButton({
  children,
  loading = false,
  loadingLabel = 'Working…',
  disabled = false,
  className = '',
  ...props
}) {
  const busy = useMinimumBusy(Boolean(loading));
  return <button {...props} className={`${className}${busy ? ' is-busy' : ''}`} disabled={disabled || busy} aria-busy={busy || undefined}>
    {busy ? <><AdminSpinner label={loadingLabel} size="button" /><span>{loadingLabel}</span></> : children}
  </button>;
}

export function AdminLoadingState({ label = 'Loading content', variant = 'rows', count = 3, className = '' }) {
  const entries = Array.from({ length: count }, (_, index) => index);
  const itemEntries = variant === 'dashboard' ? entries.slice(0, 2) : entries;
  return <div className={`admin-loading-state is-${variant} ${className}`.trim()} role="status" aria-label={label} aria-busy="true">
    <span className="sr-only">{label}</span>
    {variant === 'dashboard' && <div className="admin-loading-stats" aria-hidden="true">{entries.slice(0, 4).map((index) => <div className="admin-skeleton-card" key={index}><i /><b /><em /></div>)}</div>}
    <div className="admin-loading-items" aria-hidden="true">
      {itemEntries.map((index) => <div className="admin-skeleton-item" key={index}>
        {variant !== 'panel' && <i className="admin-skeleton-thumb" />}
        <span className="admin-skeleton-copy"><b /><em /><em /></span>
      </div>)}
    </div>
  </div>;
}


/**
 * Keeps one broken screen from blanking the whole admin. If a section fails to
 * draw, the rest of the admin stays usable and the section offers to reload.
 */
export class AdminSectionBoundary extends Component<{ children: ReactNode; name?: string }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: unknown) { console.error('Admin section failed to render:', error); }
  render() {
    if (!this.state.failed) return this.props.children;
    return <section className="admin-section"><div className="admin-editor admin-empty-panel" role="alert"><p><strong>This screen ran into a problem and couldn’t be shown.</strong></p><p>The rest of the admin still works. Try again, or open another section from the menu.</p><p><button type="button" className="admin-primary" onClick={() => this.setState({ failed: false })}>Try again</button></p></div></section>;
  }
}

/**
 * Dialogs and full-screen layers are drawn at the top of the admin, not inside the section that
 * opened them. A section that is animated or transformed would otherwise become the box they
 * are centred in, and they would appear off-centre or below the visible screen.
 */
export function AdminLayer({ children }: { children: ReactNode }) {
  if (typeof document === 'undefined') return <>{children}</>;
  return createPortal(children, document.querySelector('.admin-app') || document.body);
}
