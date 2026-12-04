import { addLabel, can, groupLabels, labelOf, moveLabel, withGroupLabels } from '@attivita/core';
import type { Group } from '@attivita/core';
import { useState } from 'react';
import { instantNow, newId } from '../dates.js';
import { errorText } from '../labels.js';
import { Icon } from '../shell/icons.js';
import { useSession } from '../session/SessionContext.js';
import { useWs } from '../workspace/useWorkspace.js';

/** A group's labels (2026-11-26): its list, «memo» until someone changes it. */
export function useGroupLabels(groupId: string | null): string[] {
  const ws = useWs();
  return groupId === null ? [] : groupLabels(ws.labelSets, groupId);
}

/** The button that opens and closes a group's labels where its sections are (user's choice, 2026-12-04). */
export function LabelsButton({ open, onToggle }: { open: boolean; onToggle(): void }) {
  // An icon beside the pencil (user's choice, 2026-12-04), as the group's other small buttons.
  return <button type="button" className="icon-choice small" aria-label="Etichette" title="Etichette" aria-expanded={open} onClick={onToggle}><Icon name="tag" /></button>;
}

/**
 * The group's labels on its page in Noi (user's choices, 2026-11-26): one word in lower case each, «memo» from the
 * start; who edits the group's activities adds or takes them away. An activity keeps a label taken away, unseen.
 */
export function GroupLabels({ group: g }: { group: Group }) {
  const ws = useWs();
  const session = useSession();
  const account = ws.engineOf(g.id)?.account ?? session.account;
  const labels = useGroupLabels(g.id);
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const editable = can(g, account, 'editActivity');
  const save = async (next: string[]) => {
    try { await ws.save(withGroupLabels(ws.labelSets, g.id, next, newId(), account, instantNow())); setProblem(null); return true; } catch (e) { setProblem(errorText(e)); return false; }
  };
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    let next: string[];
    try { next = addLabel(labels, text); } catch (err) { setProblem(errorText(err)); return; }
    if (await save(next)) setText('');
  };
  return (
    <section className="group-labels" aria-label={`Etichette di ${g.name}`}>
      <p className="label">Etichette</p>
      {labels.length === 0 ? <p className="muted small">Nessuna etichetta.</p> : (
        <ul className="label-rows" aria-label="Etichette del gruppo">
          {labels.map((l, i) => (
            <li key={l} className="kv-row">
              <span className="pill tag">{l}</span>
              {editable && (
                <span className="icon-row">
                  <button type="button" className="icon-choice small" aria-label={`Sposta su ${l}`} title="Sposta su" disabled={i === 0} onClick={() => void save(moveLabel(labels, l, -1))}><Icon name="up" size={18} /></button>
                  <button type="button" className="icon-choice small" aria-label={`Sposta giù ${l}`} title="Sposta giù" disabled={i === labels.length - 1} onClick={() => void save(moveLabel(labels, l, 1))}><Icon name="down" size={18} /></button>
                  <button type="button" className="btn" aria-label={`Togli ${l}`} onClick={() => void save(labels.filter(x => x !== l))}>Togli</button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {editable && (
        <form className="vault-fields" onSubmit={e => void add(e)}>
          <input aria-label="Nuova etichetta" placeholder="Una parola, es. casa" value={text} maxLength={30} onChange={e => setText(labelOf(e.target.value))} />
          <button type="submit" className="btn" disabled={!text}>Aggiungi</button>
        </form>
      )}
      {problem && <p className="error" role="alert">{problem}</p>}
    </section>
  );
}
