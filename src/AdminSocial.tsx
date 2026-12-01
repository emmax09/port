// The admin's Social queue: a ready-made post for each platform for every published article.
// Nothing here is sent to any platform by the site. The owner reviews each post, copies it or
// opens the platform's own compose window, posts it, and records what happened.
import { useCallback, useEffect, useState } from 'react';
import { adminRequest } from './api.ts';
import { AdminActionButton, AdminLoadingState } from './AdminUI.tsx';
import { Icon } from './AdminAnalytics.tsx';
import { Glyph, Pager } from './AdminEditorial.tsx';

const PER_PAGE = 10;
const STATUSES: [string, string, string][] = [['pending', 'Pending', 'is-wait'], ['approved', 'Approved', 'is-good'], ['published', 'Published', 'is-plain'], ['failed', 'Failed', 'is-bad']];
const WRITER: Record<string, string> = { writer: 'Written by the AI writer', template: 'Made from the article summary', admin: 'Edited by you' };

function PostCard({ post, csrfToken, onChange }: { post: any; csrfToken: string; onChange: (message: string) => void }) {
  const [caption, setCaption] = useState(post.caption); const [hashtags, setHashtags] = useState(post.hashtags);
  const [busy, setBusy] = useState(''); const [error, setError] = useState(''); const [copied, setCopied] = useState(false);
  const [recording, setRecording] = useState(''); const [extra, setExtra] = useState('');
  const edited = caption !== post.caption || hashtags !== post.hashtags; const locked = post.status === 'published';
  const tone = STATUSES.find(([key]) => key === post.status) || STATUSES[0];
  const send = async (key: string, body: Record<string, unknown>, done: string) => {
    setBusy(key); setError('');
    try { await adminRequest(`/social/${post.id}`, { method: 'PUT', body, csrfToken }); setRecording(''); setExtra(''); onChange(done); }
    catch (reason: any) { setError(reason.message); }
    finally { setBusy(''); }
  };
  const join = post.platform === 'x' ? ' ' : '\n\n';
  const text = [caption, hashtags].filter(Boolean).join(join);
  const full = post.platform === 'instagram' ? text : `${text}${join}${post.link}`;
  const length = post.platform === 'x' ? caption.length + (hashtags ? hashtags.length + 1 : 0) + 24 : text.length;
  const copy = async () => { try { await navigator.clipboard.writeText(full); setCopied(true); window.setTimeout(() => setCopied(false), 1800); } catch { setError('Copying was blocked by the browser. Select the text and copy it by hand.'); } };

  return <li className="so-post">
    <div className="so-post-head"><span className={`so-platform is-${post.platform}`}>{post.platformName}</span><span className={`ab-badge ${tone[2]}`}>{tone[1]}</span>
      <a className="so-article" href={post.slug ? `/blog/${post.slug}` : undefined} target="_blank" rel="noreferrer">{post.article}</a>{post.articleStatus && post.articleStatus !== 'published' && <span className="ab-badge is-wait">Article not published yet</span>}</div>
    <div className="so-body">
      {post.image ? <img src={post.image} alt="" loading="lazy" /> : <span className="so-noimage">No image</span>}
      <div className="so-fields">
        <label className="admin-field"><span>Caption <em>{WRITER[post.writtenBy] || ''}</em></span><textarea rows={post.platform === 'x' ? 3 : 5} value={caption} onChange={(event) => setCaption(event.target.value)} disabled={locked} maxLength={post.limit} /></label>
        <label className="admin-field"><span>Hashtags</span><input value={hashtags} onChange={(event) => setHashtags(event.target.value)} disabled={locked} /></label>
        <p className={`so-count${length > post.limit ? ' is-over' : ''}`}>{length.toLocaleString()} of {post.limit.toLocaleString()} characters{post.platform === 'x' ? ', counting the link' : ''}. {post.platform === 'instagram' ? <>Instagram does not allow links in captions: put this one in your bio or a story. </> : <>The tracked link is added after the text. </>}<code>{post.link}</code></p>
        {post.status === 'failed' && post.error && <p className="ed-problem">Failed: {post.error}</p>}
        {error && <p className="admin-notice error" role="alert">{error}</p>}
        {recording && <div className="so-record"><label className="admin-field"><span>{recording === 'published' ? <>Link to the post <em>optional</em></> : <>What went wrong <em>optional</em></>}</span><input value={extra} onChange={(event) => setExtra(event.target.value)} placeholder={recording === 'published' ? 'https://…' : ''} maxLength={300} /></label>
          <AdminActionButton className="admin-primary" type="button" loading={busy === recording} loadingLabel="Saving…" onClick={() => void send(recording, recording === 'published' ? { status: 'published', externalUrl: extra } : { status: 'failed', error: extra }, recording === 'published' ? 'Recorded as published.' : 'Recorded as failed.')}>{recording === 'published' ? 'Record as published' : 'Record as failed'}</AdminActionButton>
          <button type="button" className="admin-secondary" onClick={() => { setRecording(''); setExtra(''); }}>Cancel</button></div>}
        {!recording && <div className="so-buttons">
          {edited && !locked && <AdminActionButton className="admin-primary" type="button" loading={busy === 'save'} loadingLabel="Saving…" onClick={() => void send('save', { caption, hashtags }, 'Saved.')}>Save changes</AdminActionButton>}
          {post.status === 'pending' && !edited && <AdminActionButton className="admin-primary" type="button" loading={busy === 'approve'} loadingLabel="Saving…" onClick={() => void send('approve', { status: 'approved' }, 'Approved.')}>Approve</AdminActionButton>}
          {!locked && <button type="button" className="admin-secondary" onClick={() => void copy()}><Glyph name={copied ? 'check' : 'copy'} />{copied ? 'Copied' : 'Copy post'}</button>}
          {!locked && post.composeUrl && !edited && <a className="admin-secondary" href={post.composeUrl} target="_blank" rel="noreferrer noopener"><Glyph name="out" />Open {post.platformName}</a>}
          {['pending', 'approved', 'failed'].includes(post.status) && !edited && <button type="button" className="admin-secondary" onClick={() => setRecording('published')}>I posted it</button>}
          {['pending', 'approved'].includes(post.status) && !edited && <button type="button" className="admin-secondary" onClick={() => setRecording('failed')}>It failed</button>}
          {post.status !== 'pending' && <button type="button" className="admin-secondary" disabled={busy === 'pending'} onClick={() => void send('pending', { status: 'pending' }, 'Moved back to pending.')}>Back to pending</button>}
        </div>}
      </div>
    </div>
  </li>;
}

export function SocialCenter({ csrfToken }: { csrfToken: string }) {
  const [data, setData] = useState<any>(null);
  const [status, setStatus] = useState('pending'); const [platform, setPlatform] = useState(''); const [page, setPage] = useState(1);
  const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [loading, setLoading] = useState(true);
  const load = useCallback(async (which: string, where: string) => {
    setLoading(true);
    try { setData(await adminRequest(`/social?status=${which}&platform=${where}`)); setError(''); }
    catch (reason: any) { setError(reason.message); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(status, platform); }, [status, platform, load]);
  const items = data?.items || []; const pages = Math.max(1, Math.ceil(items.length / PER_PAGE)); const current = Math.min(page, pages);

  return <section className="admin-section seo-section leads-section bookings-section autoblog-section analytics-section editorial-section social-section">
    <div className="admin-section-heading"><div><p className="admin-kicker">GROWTH</p><h1>Social queue</h1><p>A post for each platform, ready for every published article. You review, post and record the result; the site sends nothing by itself.</p></div><AdminActionButton className="admin-secondary" type="button" onClick={() => void load(status, platform)} loading={loading && Boolean(data)} loadingLabel="Refreshing…">Refresh</AdminActionButton></div>
    {error && <p className="admin-notice error" role="alert">{error}</p>}
    {notice && <p className="admin-notice success" role="status">{notice}</p>}
    {!data ? <div className="sec-card"><AdminLoadingState label="Loading the queue" variant="rows" count={5} /></div> : <div className="seo-stack">
      <section className="sec-card">
        <div className="seo-card-head"><h3>Platforms</h3><p>Automatic posting is switched off. A platform marked “Prepared” has its settings on the server, ready for when automatic posting is added and approved; until then every post is made by hand from this queue.</p></div>
        <ul className="so-platforms">{data.platforms.map((item) => <li key={item.platform}><strong>{item.name}</strong><span className={`ab-badge ${item.configured ? 'is-wait' : 'is-plain'}`}>{item.configured ? 'Prepared, posting by hand' : 'Not connected'}</span><small>{item.note}</small></li>)}</ul>
      </section>
      <section className="sec-card ab-activity">
        <div className="ab-toolbar">
          <div className="ab-filters" role="group" aria-label="Status">{STATUSES.map(([key, label]) => <button key={key} type="button" className={status === key ? 'active' : ''} aria-pressed={status === key} onClick={() => { setStatus(key); setPage(1); setNotice(''); }}>{label}<em>{data.counts[key] || 0}</em></button>)}</div>
          <div className="ab-toolbar-fields"><label><span className="sr-only">Platform</span><select value={platform} onChange={(event) => { setPlatform(event.target.value); setPage(1); }}><option value="">All platforms</option>{data.platforms.map((item) => <option key={item.platform} value={item.platform}>{item.name}</option>)}</select></label></div>
        </div>
        {items.length ? <ul className={`so-list${loading ? ' is-loading' : ''}`}>{items.slice((current - 1) * PER_PAGE, current * PER_PAGE).map((post) => <PostCard key={`${post.id}-${post.status}-${post.caption.length}`} post={post} csrfToken={csrfToken} onChange={(message) => { setNotice(message); void load(status, platform); }} />)}</ul>
          : <div className="ab-none"><Icon name="share" size={22} /><p>{status === 'pending' ? 'No posts are waiting. They appear here when an article is published.' : `No ${status} posts.`}</p></div>}
        <Pager page={current} total={items.length} onChange={setPage} perPage={PER_PAGE} />
      </section>
    </div>}
  </section>;
}
