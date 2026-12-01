// The "adjust image" panel that opens whenever a picture is uploaded in the admin.
// It lets the owner zoom, drag to reposition, rotate and choose a shape before the
// picture is saved. Call `adjustImages(files, options)` from any upload: it resolves
// with the adjusted files (or an empty list if the upload was cancelled).
import { useCallback, useEffect, useRef, useState } from 'react';

export type AdjustOptions = {
  /** Fixed width ÷ height. Leave out to let the owner choose a shape. */
  aspect?: number;
  /** What the picture is for, shown in the panel's heading (e.g. "profile photo"). */
  purpose?: string;
  /** Show the crop as a circle (avatars). */
  round?: boolean;
};
type Job = { files: File[]; options: AdjustOptions; resolve: (files: File[]) => void };

const SHAPES: [string, number | null][] = [['Original', null], ['Square', 1], ['4:3', 4 / 3], ['3:2', 3 / 2], ['16:9', 16 / 9], ['Portrait', 4 / 5]];
const MAX_ZOOM = 4;
const MAX_SIDE = 2400;
const MAX_BYTES = 4.6 * 1024 * 1024; // The server accepts up to 5 MB.
const ADJUSTABLE = ['image/png', 'image/jpeg', 'image/webp'];

let openPanel: ((job: Job) => void) | null = null;

/** Opens the panel for each picture in turn. Files that cannot be adjusted (GIF, PDF) pass straight through. */
export function adjustImages(files: File[] | FileList | null | undefined, options: AdjustOptions = {}): Promise<File[]> {
  const list = Array.from(files || []);
  if (!list.length) return Promise.resolve([]);
  if (!openPanel || !list.some((file) => ADJUSTABLE.includes(file.type))) return Promise.resolve(list);
  return new Promise((resolve) => openPanel!({ files: list, options, resolve }));
}
export async function adjustImage(file: File | null | undefined, options: AdjustOptions = {}): Promise<File | null> {
  if (!file) return null;
  return (await adjustImages([file], options))[0] || null;
}

const readAsDataUrl = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(new Error('That picture could not be read.'));
  reader.readAsDataURL(file);
});
const loadImage = (source: string) => new Promise<HTMLImageElement>((resolve, reject) => {
  const image = new Image();
  image.onload = () => resolve(image);
  image.onerror = () => reject(new Error('That picture could not be opened. Try a PNG or JPG file.'));
  image.src = source;
});
const canvasBlob = (canvas: HTMLCanvasElement, type: string, quality: number) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));

/** Mounted once in the admin. Shows the panel when an upload asks for it. */
export function ImageAdjustHost() {
  const [job, setJob] = useState<Job | null>(null);
  const [index, setIndex] = useState(0);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [source, setSource] = useState('');
  const [error, setError] = useState('');
  const [shape, setShape] = useState<number | null>(null);
  const [zoom, setZoom] = useState(1);
  const [turns, setTurns] = useState(0);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [stage, setStage] = useState({ width: 560, height: 380 });
  const [busy, setBusy] = useState(false);
  const results = useRef<File[]>([]);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const drag = useRef<{ id: number; startX: number; startY: number; x: number; y: number } | null>(null);

  useEffect(() => {
    openPanel = (next) => { results.current = []; setIndex(0); setJob(next); };
    return () => { openPanel = null; };
  }, []);

  const file = job?.files[index] || null;
  const fixed = job?.options.aspect || null;

  // Load each picture as it comes up. Files that cannot be adjusted are kept as they are.
  useEffect(() => {
    if (!job || !file) return undefined;
    let active = true;
    setImage(null); setSource(''); setError(''); setZoom(1); setTurns(0); setOffset({ x: 0, y: 0 }); setShape(fixed);
    if (!ADJUSTABLE.includes(file.type)) { results.current.push(file); advance(); return undefined; }
    readAsDataUrl(file).then(async (data) => { const loaded = await loadImage(data); if (active) { setSource(data); setImage(loaded); } })
      .catch((reason) => { if (active) setError(reason.message); });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job, index]);

  // The work area follows the size of the panel.
  useEffect(() => {
    if (!job) return undefined;
    const measure = () => { const box = stageRef.current?.getBoundingClientRect(); if (box?.width) setStage({ width: box.width, height: box.height }); };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [job, image]);

  const finish = useCallback((files: File[]) => { const current = job; setJob(null); setImage(null); setSource(''); current?.resolve(files); }, [job]);
  function advance() {
    if (!job) return;
    if (index + 1 < job.files.length) setIndex(index + 1);
    else finish(results.current);
  }
  const cancel = useCallback(() => finish([]), [finish]);

  useEffect(() => {
    if (!job) return undefined;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && !busy) cancel(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [job, busy, cancel]);

  if (!job || !file) return null;

  // Geometry. A quarter turn swaps the picture's width and height.
  const sideways = turns % 2 === 1;
  const naturalWidth = image ? (sideways ? image.naturalHeight : image.naturalWidth) : 1;
  const naturalHeight = image ? (sideways ? image.naturalWidth : image.naturalHeight) : 1;
  const ratio = shape || naturalWidth / naturalHeight;
  const pad = 28;
  const frameWidth = Math.max(40, Math.min(stage.width - pad * 2, (stage.height - pad * 2) * ratio));
  const frameHeight = frameWidth / ratio;
  const cover = Math.max(frameWidth / naturalWidth, frameHeight / naturalHeight);
  const scale = cover * zoom;
  const limitX = Math.max(0, (naturalWidth * scale - frameWidth) / 2);
  const limitY = Math.max(0, (naturalHeight * scale - frameHeight) / 2);
  const clamp = (value: number, limit: number) => Math.max(-limit, Math.min(limit, value));
  const x = clamp(offset.x, limitX); const y = clamp(offset.y, limitY);

  const changeZoom = (next: number) => setZoom(Math.max(1, Math.min(MAX_ZOOM, Number(next.toFixed(2)))));
  const reset = () => { setZoom(1); setTurns(0); setOffset({ x: 0, y: 0 }); setShape(fixed); };
  const untouched = zoom === 1 && turns === 0 && x === 0 && y === 0 && shape === fixed && !fixed;

  function pointerDown(event: React.PointerEvent) {
    if (!image || busy) return;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    drag.current = { id: event.pointerId, startX: event.clientX, startY: event.clientY, x, y };
  }
  function pointerMove(event: React.PointerEvent) {
    const start = drag.current;
    if (!start || start.id !== event.pointerId) return;
    setOffset({ x: clamp(start.x + event.clientX - start.startX, limitX), y: clamp(start.y + event.clientY - start.startY, limitY) });
  }
  function pointerUp(event: React.PointerEvent) { if (drag.current?.id === event.pointerId) drag.current = null; }
  function keyNudge(event: React.KeyboardEvent) {
    const step = event.shiftKey ? 24 : 6;
    const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] } as Record<string, number[]>;
    if (moves[event.key]) { event.preventDefault(); setOffset({ x: clamp(x + moves[event.key][0], limitX), y: clamp(y + moves[event.key][1], limitY) }); }
    if (event.key === '+' || event.key === '=') { event.preventDefault(); changeZoom(zoom + 0.1); }
    if (event.key === '-') { event.preventDefault(); changeZoom(zoom - 0.1); }
  }

  async function apply() {
    if (!image || busy) return;
    setBusy(true); setError('');
    try {
      // The cut-out area in the picture's own pixels, so no detail is thrown away.
      let outWidth = Math.round(frameWidth / scale); let outHeight = Math.round(frameHeight / scale);
      const shrink = Math.min(1, MAX_SIDE / Math.max(outWidth, outHeight));
      outWidth = Math.max(1, Math.round(outWidth * shrink)); outHeight = Math.max(1, Math.round(outHeight * shrink));
      const type = file.type === 'image/png' ? 'image/png' : file.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
      let blob: Blob | null = null;
      for (let attempt = 0; attempt < 6; attempt += 1) {
        const canvas = document.createElement('canvas');
        canvas.width = outWidth; canvas.height = outHeight;
        const context = canvas.getContext('2d');
        if (!context) throw new Error('This browser could not prepare the picture.');
        if (type === 'image/jpeg') { context.fillStyle = '#ffffff'; context.fillRect(0, 0, outWidth, outHeight); }
        context.imageSmoothingQuality = 'high';
        const k = outWidth / frameWidth;
        context.translate(outWidth / 2 + x * k, outHeight / 2 + y * k);
        context.rotate((turns * Math.PI) / 2);
        const drawWidth = image.naturalWidth * scale * k; const drawHeight = image.naturalHeight * scale * k;
        context.drawImage(image, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight);
        blob = await canvasBlob(canvas, type, 0.9);
        if (!blob) throw new Error('The picture could not be prepared. Try a different file.');
        if (blob.size <= MAX_BYTES) break;
        // Still too heavy to upload: make it a little smaller and try again.
        outWidth = Math.round(outWidth * 0.82); outHeight = Math.round(outHeight * 0.82);
      }
      if (!blob || blob.size > MAX_BYTES) throw new Error('This picture is too large even after shrinking. Zoom in more or choose a smaller file.');
      const extension = type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg';
      results.current.push(new File([blob], `${file.name.replace(/\.[^.]+$/, '') || 'image'}.${extension}`, { type, lastModified: Date.now() }));
      advance();
    } catch (reason: any) { setError(reason?.message || 'The picture could not be prepared.'); }
    finally { setBusy(false); }
  }
  function useOriginal() { results.current.push(file); advance(); }
  function useOriginalsForRest() { results.current.push(...job.files.slice(index)); finish(results.current); }

  const total = job.files.length;
  const purpose = job.options.purpose || 'image';
  const percent = Math.round(zoom * 100);
  return <div className="image-adjust-overlay" role="presentation">
    <section className="image-adjust-dialog" role="dialog" aria-modal="true" aria-labelledby="image-adjust-title">
      <header className="image-adjust-head">
        <div><p className="admin-kicker">ADJUST BEFORE UPLOADING{total > 1 ? ` · ${index + 1} OF ${total}` : ''}</p><h2 id="image-adjust-title">Adjust your {purpose}</h2><p>Drag the picture to reposition it. Zoom to bring the subject closer.</p></div>
        <button type="button" className="image-adjust-close" onClick={cancel} disabled={busy} aria-label="Cancel upload">×</button>
      </header>

      <div className="image-adjust-stage" ref={stageRef}>
        {image ? <>
          <div className="image-adjust-surface" tabIndex={0} role="application" aria-label="Picture position. Drag, or use the arrow keys to move and plus or minus to zoom."
            onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={pointerUp} onKeyDown={keyNudge}
            onWheel={(event) => changeZoom(zoom + (event.deltaY < 0 ? 0.08 : -0.08))}>
            <img src={source} alt="" draggable={false} style={{ width: `${image.naturalWidth * scale}px`, height: `${image.naturalHeight * scale}px`, transform: `translate(calc(-50% + ${x}px), calc(-50% + ${y}px)) rotate(${turns * 90}deg)` }} />
            <div className={`image-adjust-frame${job.options.round ? ' is-round' : ''}`} style={{ width: `${frameWidth}px`, height: `${frameHeight}px` }} aria-hidden="true"><i /><i /></div>
          </div>
        </> : <p className="image-adjust-loading">{error || 'Opening the picture…'}</p>}
      </div>

      <div className="image-adjust-controls">
        <div className="image-adjust-zoom">
          <button type="button" onClick={() => changeZoom(zoom - 0.2)} disabled={!image || zoom <= 1} aria-label="Zoom out">−</button>
          <input type="range" min={1} max={MAX_ZOOM} step={0.01} value={zoom} onChange={(event) => changeZoom(Number(event.target.value))} disabled={!image} aria-label="Zoom" />
          <button type="button" onClick={() => changeZoom(zoom + 0.2)} disabled={!image || zoom >= MAX_ZOOM} aria-label="Zoom in">+</button>
          <output>{percent}%</output>
        </div>
        <div className="image-adjust-tools">
          {!fixed && <div className="image-adjust-shapes" role="radiogroup" aria-label="Shape">{SHAPES.map(([label, value]) => <button key={label} type="button" role="radio" aria-checked={shape === value} className={shape === value ? 'active' : ''} disabled={!image} onClick={() => { setShape(value); setOffset({ x: 0, y: 0 }); }}>{label}</button>)}</div>}
          <button type="button" className="image-adjust-tool" onClick={() => { setTurns((turns + 1) % 4); setOffset({ x: 0, y: 0 }); }} disabled={!image}>Rotate</button>
          <button type="button" className="image-adjust-tool" onClick={reset} disabled={!image}>Reset</button>
        </div>
      </div>

      {error && image && <p className="admin-notice error" role="alert">{error}</p>}
      <footer className="image-adjust-actions">
        <button type="button" className="admin-quiet" onClick={cancel} disabled={busy}>Cancel</button>
        <span className="image-adjust-spacer" />
        {total > 1 && index + 1 < total && <button type="button" className="admin-quiet" onClick={useOriginalsForRest} disabled={busy}>Use originals for the rest</button>}
        {!fixed && <button type="button" className="admin-secondary" onClick={useOriginal} disabled={busy || !image}>Use original</button>}
        <button type="button" className="admin-primary" onClick={untouched ? useOriginal : apply} disabled={busy || !image}>{busy ? 'Preparing…' : total > 1 && index + 1 < total ? 'Apply and next' : 'Apply and upload'}</button>
      </footer>
    </section>
  </div>;
}
