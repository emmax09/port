export function AdminSpinner({ label = 'Loading', size = 'small', className = '' }) {
  return <span className={`admin-spinner is-${size} ${className}`.trim()} role="status" aria-label={label} />;
}

export function AdminActionButton({
  children,
  loading = false,
  loadingLabel = 'Working…',
  disabled = false,
  className = '',
  ...props
}) {
  return <button {...props} className={className} disabled={disabled || loading} aria-busy={loading || undefined}>
    {loading ? <><AdminSpinner label={loadingLabel} size="button" /><span>{loadingLabel}</span></> : children}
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
