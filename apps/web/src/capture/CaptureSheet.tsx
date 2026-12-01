import { useEffect, useState } from 'react';
import { newActivity } from '@attivita/core';
import type { EngineLimits } from '@attivita/core';
import { instantNow, newId } from '../dates.js';
import { MAX_CLIP_CHARS, addClip, toggleHighlight } from '../groups/barPrefs.js';
import { deviceKind, lastClip, noteLastClip, readClipboard } from '../clips/device.js';
import { enqueueDraft, flushOutbox } from '../offline/outbox.js';
import type { QueuedFile } from '../offline/outbox.js';
import { useSession } from '../session/SessionContext.js';
import { useToast } from '../shell/toast.js';
import { useWs } from '../workspace/useWorkspace.js';
import { AttachMenu } from './AttachMenu.js';
import { shrinkImage } from './images.js';

type Shrink = (file: File, limits: EngineLimits) => Promise<File>;

export function readBytes(f: Blob): Promise<Uint8Array> {
  if (typeof f.arrayBuffer === 'function') return f.arrayBuffer().then(b => new Uint8Array(b));
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(new Uint8Array(r.result as ArrayBuffer));
    r.onerror = () => reject(r.error);
    r.readAsArrayBuffer(f);
  });
}

/**
 * Quick capture: text plus pasted, dropped or picked files; saved to the outbox first, so it works offline. `shared`:
 * the text or link another app sent with Condividi (Android), already in the field.
 */
export function CaptureSheet({ onSaved, onClose, shrink = shrinkImage, shared }: { onSaved(): void; onClose(): void; shrink?: Shrink; shared?: string | undefined }) {
  const { account, primary: engine, outbox } = useSession();
  const ws = useWs();
  const [text, setText] = useState(shared ?? '');
  // What the device's clipboard holds, offered under the field (user's choices, 2026-11-17): the field stays empty, as
  // filling it meant clearing it each time something else was to be written; not offered again once used or saved.
  const [clip, setClip] = useState('');
  const toast = useToast();
  useEffect(() => {
    if (shared) return;
    let gone = false;
    void readClipboard().then(t => { if (!gone && t && t !== lastClip()) setClip(t.slice(0, MAX_CLIP_CHARS)); });
    return () => { gone = true; };
  }, [shared]);
  /**
   * «Invia appunti»: the text into the person's Appunti, on every device, for 7 days; the sheet closes, as after Salva,
   * and the line at the bottom says where it went (user's bug, 2026-12-01: the sheet stayed open, «Salvato in Appunti»
   * inside it).
   */
  function keepClip(t: string) {
    addClip(account, { id: newId(), text: t.slice(0, MAX_CLIP_CHARS), at: instantNow(), from: deviceKind() });
    noteLastClip(t);
    toast({ text: 'Salvato in Appunti: lo trovi in Io, per 7 giorni.' });
    onClose();
  }
  const [files, setFiles] = useState<File[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const maxMb = Math.round(engine.limits.maxAttachmentBytes / 1_000_000);

  async function add(incoming: File[]) {
    for (const f of incoming) {
      const small = await shrink(f, engine.limits);
      if (small.size > engine.limits.maxAttachmentBytes) {
        setNotice(`L'allegato ${f.name} supera i ${maxMb} MB anche dopo la riduzione: non l'ho aggiunto.`);
      } else {
        setFiles(list => [...list, small]);
      }
    }
  }

  function onPaste(e: React.ClipboardEvent) {
    const pasted = Array.from(e.clipboardData?.files ?? []);
    if (pasted.length) { e.preventDefault(); void add(pasted); }
  }

  /** With `inView` the draft also goes «In evidenza», on top of the agenda. */
  async function save(e: React.FormEvent, inView = false) {
    e.preventDefault();
    if (!text.trim() && files.length === 0) return;
    setSaving(true);
    const [first = '', ...rest] = text.trim().split('\n');
    const title = first.trim() || files[0]?.name || 'Bozza';
    const draft = newActivity({ id: newId(), accountId: account, title, body: rest.join('\n').trim() }, instantNow());
    try {
      const queued: QueuedFile[] = await Promise.all(files.map(async f => ({ name: f.name, mimeType: f.type || 'application/octet-stream', bytes: await readBytes(f) })));
      await enqueueDraft(outbox, account, draft, queued, instantNow());
      if (inView) toggleHighlight(account, draft.id);
    } catch {
      setNotice('Non sono riuscito a salvare la bozza su questo dispositivo: riprova.');
      setSaving(false);
      return;
    }
    onSaved();
    if (navigator.onLine) await flushOutbox(outbox, engine).then(() => ws.reload()).catch(() => undefined);
    setSaving(false);
  }

  return (
    <div role="dialog" aria-modal="true" aria-label="Nuova bozza" className="sheet" onPaste={onPaste}
      onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); void add(Array.from(e.dataTransfer.files)); }}>
      <form className="stack" onSubmit={save}>
        <label htmlFor="capture-text" className="label">Idea</label>
        <textarea id="capture-text" autoFocus rows={3} placeholder="Scrivi, incolla uno screenshot o trascina un file" value={text} onChange={e => setText(e.target.value)} />
        {clip && (
          <div className="clip-preview" role="group" aria-label="Dagli appunti">
            <span className="clip-text">Dagli appunti: «{clip.length > 80 ? `${clip.slice(0, 80)}…` : clip}»</span>
            <span className="btns">
              {/* Two, in this order (user's choice, 2026-11-18; before, «Usa» then «Da appunti»). */}
              <button type="button" className="btn" onClick={() => keepClip(clip)}>Invia appunti</button>
              <button type="button" className="btn" onClick={() => { setText(clip); noteLastClip(clip); setClip(''); }}>Usa qui</button>
            </span>
          </div>
        )}
        {files.length > 0 && <ul className="attachments">{files.map((f, i) => <li key={i}>{f.name} <button type="button" className="link" aria-label={`Togli ${f.name}`} onClick={() => setFiles(l => l.filter((_, j) => j !== i))}>togli</button></li>)}</ul>}
        {notice && <p className="error" role="alert">{notice}</p>}
        <div className="btns">
          <AttachMenu className="btn" onFiles={f => { setNotice(null); void add(f); }} onProblem={setNotice} />
          {/* The three ways out stay together: on a phone they go under + Allega as one row, on the right. */}
          <span className="btns end">
            <button type="button" className="btn" onClick={onClose}>Annulla</button>
            {/* Something shared from another app may be kept as a clip instead of a draft (user's choice, 2026-11-17). */}
            {shared && <button type="button" className="btn" disabled={!text.trim()} onClick={() => keepClip(text.trim())}>Invia appunti</button>}
            <button type="button" className="btn" disabled={saving || (!text.trim() && files.length === 0)} onClick={e => void save(e, true)}>In evidenza</button>
            <button type="submit" className="btn primary" disabled={saving || (!text.trim() && files.length === 0)}>Salva</button>
          </span>
        </div>
        <p className="muted small">Le bozze le vedi solo tu. Senza rete restano sul dispositivo e partono appena torna la connessione.</p>
      </form>
    </div>
  );
}
