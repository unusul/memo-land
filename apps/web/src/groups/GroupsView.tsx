import { useEffect, useState } from 'react';
import { addMember, can, groupTypeOf, leaveGroup, removeMember, reopen, roleIn } from '@attivita/core';
import { anchorOf, lastSeen, sectionLabelOf, shapeOf } from '@attivita/core';
import { shortDay } from '../activity/DatePicker.js';
import type { Activity, Group, GroupType, Role, Shape } from '@attivita/core';
import { waitingIn } from './listGroup.js';
import { Bell, KIND_COLOR, activityAlerted } from '../agenda/AgendaView.js';
import type { OpenTarget } from '../agenda/AgendaView.js';
import { whenOf } from '../agenda/when.js';
import { describeRepeat } from '../activity/timing.js';
import { MAX_PINS, movePin, orderSharedGroups, pin, pinsOf, setIcon, unpin, useBarPrefs } from './barPrefs.js';
import { GroupIcon } from './GroupIcon.js';
import { GroupName } from './GroupName.js';
import { ManagedBy } from './ManagedBy.js';
import { Icon } from '../shell/icons.js';
import { IconGrid } from './IconGrid.js';
import { ModelPage, ModelRows } from './Models.js';
import { instantNow, localNow, newId } from '../dates.js';
import { KIND_LABEL, ROLE_LABEL, errorText, shortName, youName } from '../labels.js';
import { useSession } from '../session/SessionContext.js';
import { configFromInvite, googleConfigOf, inviteLink } from '../session/google-config.js';
import { useWs } from '../workspace/useWorkspace.js';
import { useBackLayer } from '../shell/back.js';
import { SwipeRow } from '../shell/SwipeRow.js';
import { MenuChoice, PopMenu } from '../shell/PopMenu.js';
import { PanelActions } from '../shell/PanelActions.js';
import { GoogleGroupWizard, InviteLink, appBase } from './GoogleGroupWizard.js';
import { GroupLabels, useGroupLabels } from './GroupLabels.js';

export const groupName = (g: Group) => (g.kind === 'personal' ? 'Personale' : g.name);

/**
 * Noi: the shared groups (the personal one is in Io), one row each: tapping the row opens the group, ⋯ opens its
 * management page. The groups in the bar first, in the bar's order, then the others; the archived under a closed row.
 * Before, each group was a tall card with all its buttons, and the way into the group was an unclear count icon.
 */
export function GroupsView({ onOpenGroup = () => undefined }: { onOpenGroup?(groupId: string): void } = {}) {
  const ws = useWs();
  const { account, demo } = useSession();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [where, setWhere] = useState<'central' | 'google'>('central');
  const [type, setType] = useState<GroupType>('activities');
  const [problem, setProblem] = useState<string | null>(null);
  const [invite] = useState(() => configFromInvite(window.location.search));
  const [wizard, setWizard] = useState(invite !== null);
  // The group whose management page is open; the phone's back returns to the rows.
  const [managing, setManaging] = useState<string | null>(null);
  useBackLayer(managing !== null, () => setManaging(null));
  // The list model whose page is open (2026-11-16); the phone's back returns to Noi.
  const [modelId, setModelId] = useState<string | null>(null);
  useBackLayer(modelId !== null, () => setModelId(null));
  useBarPrefs();
  const pins = pinsOf(account);
  const shared = orderSharedGroups(ws.groups, account);
  const archived = ws.groups.filter(g => g.kind !== 'personal' && g.archived).sort((x, y) => x.name.localeCompare(y.name, 'it'));
  /** Archiving and reopening are the owner's: absent `archived` is a group in use, as on groups made before. */
  async function setArchived(g: Group, on: boolean) {
    const { archived: _old, ...rest } = g;
    try { await ws.saveGroup(on ? { ...rest, archived: true } : rest); setProblem(null); } catch (err) { setProblem(errorText(err)); }
  }
  const pinned = shared.filter(g => pins.includes(g.id));
  const others = shared.filter(g => !pins.includes(g.id));
  // A group left, or archived, from its page is no longer one to manage: back to the rows.
  const managed = managing ? shared.find(g => g.id === managing) : undefined;
  useEffect(() => { if (managing && !managed) setManaging(null); }, [managing, managed]);
  // A model deleted, or out of reach, is no longer one to show.
  const model = modelId ? ws.models.find(m => m.id === modelId) : undefined;
  useEffect(() => { if (modelId && !model) setModelId(null); }, [modelId, model]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    // On Google the wizard makes the group, once the project is connected; it gets the name already written.
    if (where === 'google') { setCreating(false); setWizard(true); return; }
    const g: Group = {
      id: `inv:${newId()}`, kind: 'invite', name: name.trim(), ownerId: account,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Rome', members: { [account]: 'owner' }, version: 1,
      ...(type === 'list' ? { type } : {}),
    };
    try { await ws.saveGroup(g); setCreating(false); setName(''); setType('activities'); } catch (err) { setProblem(errorText(err)); }
  }

  if (model) return <ModelPage model={model} onBack={() => setModelId(null)} />;
  if (managed) {
    const at = pinned.findIndex(g => g.id === managed.id);
    return (
      <GroupManage group={managed} onBack={() => setManaging(null)} onArchive={() => void setArchived(managed, true)} problem={problem}
        bar={{
          at, count: pinned.length,
          pin: () => setProblem(pin(account, managed.id) ? null : `In barra ci stanno ${MAX_PINS} gruppi: togline uno prima.`),
          unpin: () => { unpin(account, managed.id); setProblem(null); },
          move: by => movePin(account, managed.id, by),
        }} />
    );
  }

  const rows = (list: Group[]) => list.map(g => <GroupRow key={g.id} group={g} onOpen={() => onOpenGroup(g.id)} onManage={() => { setProblem(null); setManaging(g.id); }} />);
  return (
    <section aria-labelledby="groups-h" className="stack">
      <div className="noi-head">
        <h2 id="groups-h">Noi</h2>
        {!creating && !wizard && <button className="btn" onClick={() => setCreating(true)}><Icon name="plus" size={18} /> Nuovo gruppo</button>}
      </div>
      {creating && (
        <form className="card stack new-group" onSubmit={create}>
          <label htmlFor="new-group" className="label">Nome del nuovo gruppo</label>
          <input id="new-group" aria-label="Nome" required autoFocus value={name} onChange={e => setName(e.target.value)} />
          <fieldset className="where">
            <legend className="label">Tipo</legend>
            <label><input type="radio" name="type" checked={type === 'activities'} onChange={() => setType('activities')} /> Attività</label>
            <label><input type="radio" name="type" checked={type === 'list'} onChange={() => setType('list')} /> Lista</label>
          </fieldset>
          {/* A group on Google needs a real Google account: in the demo new groups stay in memory. */}
          {!demo && <fieldset className="where">
            <legend className="label">Dove stanno i dati</legend>
            <label><input type="radio" name="where" checked={where === 'central'} onChange={() => setWhere('central')} /> Gestito da terzi</label>
            <label><input type="radio" name="where" checked={where === 'google'} onChange={() => setWhere('google')} /> Gestione privata</label>
            <p className="muted small">Gestito da terzi: i dati stanno sul server di chi pubblica questa app; il gruppo è pronto subito.<br />
              Gestione privata: i dati stanno nel tuo account Google; va collegato un progetto Firebase, circa 5 minuti.</p>
          </fieldset>}
          <div className="btns">
            <button className="btn primary" type="submit" disabled={!name.trim()}>{where === 'google' ? 'Continua su Google' : 'Crea'}</button>
            <button className="btn" type="button" onClick={() => setCreating(false)}>Annulla</button>
          </div>
        </form>
      )}
      {wizard && <GoogleGroupWizard invite={invite ?? undefined} initialName={name.trim()} type={type} onDone={() => { setWizard(false); setName(''); setType('activities'); }} />}
      {pinned.length > 0 && <>
        <p className="label">In barra</p>
        <ul className="group-rows" aria-label="In barra">{rows(pinned)}</ul>
      </>}
      {others.length > 0 && <>
        {pinned.length > 0 && <p className="label">Altri gruppi</p>}
        <ul className="group-rows" aria-label="Altri gruppi">{rows(others)}</ul>
      </>}
      <ModelRows groups={shared.filter(g => can(g, ws.engineOf(g.id)?.account ?? account, 'editActivity'))} onOpen={setModelId} />
      {archived.length > 0 && (
        <details className="closed" aria-label={`Archiviati (${archived.length})`}>
          <summary>Archiviati ({archived.length})</summary>
          <ul className="items">
            {archived.map(g => (
              <li key={g.id} className="closed-row">
                <button className="item" style={{ '--grp': 'var(--muted)' } as React.CSSProperties} onClick={() => onOpenGroup(g.id)}>
                  <span className="bar" /><span><span className="t">{g.name}</span></span><span />
                </button>
                {roleIn(g, ws.engineOf(g.id)?.account ?? account) === 'owner' && (
                  <button className="icon-choice small" aria-label={`Riapri ${g.name}`} title="Riapri il gruppo" onClick={() => void setArchived(g, false)}><Icon name="reopen" /></button>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
      {problem && <p className="error" role="alert">{problem}</p>}
    </section>
  );
}

const people = (n: number) => (n === 1 ? '1 persona' : `${n} persone`);

/** One group in Noi: the row opens it, ⋯ opens its management page; swiped, towards the right opens, towards the left manages. */
function GroupRow({ group: g, onOpen, onManage }: { group: Group; onOpen(): void; onManage(): void }) {
  const ws = useWs();
  const { account } = useSession();
  const label = groupName(g);
  const { n, words } = waitingIn(g, ws.activities);
  const what = groupTypeOf(g) === 'list' ? 'lista' : KIND_LABEL[g.kind];
  return (
    <li style={{ '--grp': KIND_COLOR[g.kind] } as React.CSSProperties}>
      <SwipeRow right={{ label: 'Apri', icon: 'chevron', tone: 'go', run: onOpen }} left={{ label: 'Gestisci', icon: 'more', tone: 'go', run: onManage }}>
      <div className="group-row">
      <button className="group-open" aria-label={`Apri ${label}${n ? `, ${words}` : ''}`} onClick={onOpen}>
        <span className="grp-icon" aria-hidden="true"><GroupIcon group={g} account={account} /></span>
        <span className="group-names"><span className="t">{label}</span><span className="muted small">{what} · {people(Object.keys(g.members).length)}</span></span>
        {n > 0 && <span className="group-n" aria-hidden="true">{n}</span>}
      </button>
      <button className="icon-choice small" aria-label={`Gestisci ${label}`} title="Gestisci" onClick={onManage}><Icon name="more" size={18} /></button>
      </div>
      </SwipeRow>
    </li>
  );
}

interface BarPlace { at: number; count: number; pin(): void; unpin(): void; move(by: -1 | 1): void }

/**
 * A group's management page, from ⋯ in Noi: name and icon, what it holds, the people and the invitations, its place in
 * the bar, archive or leave. The controls keep the names they had on the old card.
 */
function GroupManage({ group: g, onBack, onArchive, bar, problem: outer }: { group: Group; onBack(): void; onArchive(): void; bar: BarPlace; problem: string | null }) {
  const ws = useWs();
  const session = useSession();
  const engine = ws.engineOf(g.id);
  // On a Google project the identity is the Google account that signed in there.
  const account = engine?.account ?? session.account;
  const google = googleConfigOf(engine);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('member');
  const [leaving, setLeaving] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const choose = (icon: Parameters<typeof setIcon>[2]) => { setIcon(session.account, g.id, icon); setPicking(false); };
  const [problem, setProblem] = useState<string | null>(null);
  const label = groupName(g);
  const mine = roleIn(g, account);
  const owner = g.kind === 'invite' && mine === 'owner';
  const canLeave = g.kind !== 'personal' && g.ownerId !== account;
  const seen = lastSeen(ws.presences, g.id);
  /** Who may be taken out by the person: not the owner, not oneself (that is «Esci dal gruppo»). */
  const removable = (m: string) => m !== account && m !== g.ownerId && can(g, account, 'removeMember');
  const seeing = g.kind !== 'personal' && mine !== undefined && mine !== 'guest';

  async function invite(e: React.FormEvent, close: () => void) {
    e.preventDefault();
    try { await ws.saveGroup(addMember(g, email.trim().toLowerCase(), role, account)); close(); setEmail(''); setProblem(null); } catch (err) { setProblem(errorText(err)); }
  }

  /** Activities is the absence of a type, as on groups made before types. */
  async function retype(t: GroupType) {
    const { type: _old, ...rest } = g;
    try { await ws.saveGroup(t === 'list' ? { ...rest, type: t } : rest); setProblem(null); } catch (err) { setProblem(errorText(err)); }
  }

  /**
   * Takes a person out of the group (user's request, 2026-11-30), after a confirmation: an invite never taken up too,
   * since an invite puts the person among the members at once. Their activities become free, as when one leaves.
   */
  async function remove(m: string) {
    try {
      const { group, changed } = removeMember(g, m, account, ws.activities.filter(a => a.groupId === g.id), 'tolto dal gruppo', instantNow());
      for (const a of changed) await ws.save(a);
      await ws.saveGroup(group);
      setRemoving(null);
      setProblem(null);
    } catch (err) {
      setProblem(errorText(err));
    }
  }

  async function leave() {
    try {
      const { group, changed } = leaveGroup(g, account, ws.activities.filter(a => a.groupId === g.id), 'uscito dal gruppo', instantNow());
      for (const a of changed) await ws.save(a);
      await ws.saveGroup(group);
    } catch (err) {
      setProblem(errorText(err));
    }
  }

  return (
    <article aria-label={label} className="card stack manage" style={{ '--grp': KIND_COLOR[g.kind] } as React.CSSProperties}>
      <header className="manage-head">
        <button type="button" className="icon-choice small" aria-label="Indietro" title="Indietro" onClick={onBack}><Icon name="back" size={18} /></button>
        <button className="grp-icon pick" aria-label={`Icona di ${label}`} aria-expanded={picking} onClick={() => setPicking(v => !v)}><GroupIcon group={g} account={session.account} /></button>
        <GroupName group={g} label={label} account={account} level="h2" />
      </header>
      <p className="muted small manage-info">
        <span className="pills"><span className="pill">{KIND_LABEL[g.kind]}</span><ManagedBy groupId={g.id} /></span>
        {mine && <span>tu: {ROLE_LABEL[mine]}</span>}
      </p>
      {picking && (
        <IconGrid label={`Scegli l'icona di ${label}`} onChoose={choose}
          first={<button className="icon-choice" aria-label="Iniziale" title="Iniziale" onClick={() => choose(null)}><span className="initial">{label.charAt(0).toUpperCase()}</span></button>} />
      )}
      {owner && <>
        <p className="label">Cosa contiene</p>
        <div className="seg" role="radiogroup" aria-label={`Tipo di ${label}`}>
          {([['activities', 'Attività'], ['list', 'Lista']] as const).map(([t, words]) => (
            <button key={t} role="radio" aria-checked={groupTypeOf(g) === t}
              onClick={() => { if (groupTypeOf(g) !== t) void retype(t); }}>{words}</button>
          ))}
        </div>
      </>}
      <p className="label">Persone</p>
      <ul className="people">
        {/* The last access of each member, to the members (user's choices, 2026-11-30); none for a guest, who cannot write it. */}
        {Object.entries(g.members).map(([m, r]) => (
          <li key={m}>
            <span>{m === account ? youName(m) : shortName(m)}</span>
            <span className="people-side">
              <span className="muted small">{ROLE_LABEL[r]}{seeing && r !== 'guest' && ` · ${seen[m] ? `ultimo accesso ${shortDay(seen[m]!)}` : 'non ancora entrato'}`}</span>
              {removable(m) && removing !== m && <button type="button" className="link quiet" aria-label={`Togli ${shortName(m)} dal gruppo`} onClick={() => setRemoving(m)}>Togli</button>}
            </span>
            {removing === m && (
              <span className="people-confirm" role="group" aria-label={`Togli ${shortName(m)}`}>
                <span className="small">Togli {shortName(m)} da {label}? Le sue attività tornano libere.</span>
                <button type="button" className="btn primary" onClick={() => void remove(m)}>Togli</button>
                <button type="button" className="btn" onClick={() => setRemoving(null)}>Annulla</button>
              </span>
            )}
          </li>
        ))}
      </ul>
      {/* A panel under Invita, over the page (2026-11-16). Annulla closes it keeping what was typed, a press outside does
          nothing (2026-11-17): sending an invite stays a tap of its own. */}
      {can(g, account, 'invite') && (
        <PopMenu className="btn" buttonLabel={`Invita in ${label}`} label={<><Icon name="invite" size={18} /> Invita</>} menuLabel={`Invita in ${label}`} panel>
          {close => (
            <form className="form" onSubmit={e => void invite(e, close)}>
              <input aria-label="Email" type="email" required autoFocus placeholder="nome@esempio.it" value={email} onChange={e => setEmail(e.target.value)} />
              <PopMenu className="btn" buttonLabel="Ruolo" label={`${role === 'member' ? 'membro' : 'ospite'} ▾`} menuLabel="Ruolo" roomBelow={120}>
                {closeRole => (['member', 'guest'] as const).map(r => (
                  <MenuChoice key={r} label={r === 'member' ? 'membro' : 'ospite'} checked={role === r} onChoose={() => { setRole(r); closeRole(); }} />
                ))}
              </PopMenu>
              <PanelActions disabled={!email.trim()} applyLabel="Invia invito" onCancel={close} />
            </form>
          )}
        </PopMenu>
      )}
      {google && can(g, account, 'invite') && <InviteLink link={inviteLink(google, appBase())} />}
      <GroupLabels group={g} />
      <p className="label">Barra in basso</p>
      {bar.at >= 0 ? (
        <div className="kv-row">
          <span>In barra, {bar.at + 1}° posto</span>
          <span className="icon-row">
            <button className="icon-choice small" aria-label={`Sposta su ${label}`} title="Sposta su" disabled={bar.at === 0} onClick={() => bar.move(-1)}><Icon name="up" size={18} /></button>
            <button className="icon-choice small" aria-label={`Sposta giù ${label}`} title="Sposta giù" disabled={bar.at === bar.count - 1} onClick={() => bar.move(1)}><Icon name="down" size={18} /></button>
            <button className="btn" aria-label={`Togli ${label} dalla barra`} onClick={bar.unpin}>Togli</button>
          </span>
        </div>
      ) : (
        <div className="kv-row">
          <span className="muted small">Non è in barra: ci va da solo se lo usi spesso.</span>
          <button className="btn" aria-label={`Metti ${label} in barra`} onClick={bar.pin}><Icon name="pin" size={18} /> Metti in barra</button>
        </div>
      )}
      {(owner || canLeave) && <p className="label">Altro</p>}
      <div className="btns">
        {owner && <button className="btn" aria-label={`Archivia ${label}`} onClick={onArchive}><Icon name="archive" size={18} /> Archivia il gruppo</button>}
        {canLeave && !leaving && <button className="btn" aria-label={`Esci da ${label}`} onClick={() => setLeaving(true)}><Icon name="leave" size={18} /> Esci dal gruppo</button>}
        {leaving && <>
          <span className="small">Le attività assegnate a te torneranno libere.</span>
          <button className="btn primary" onClick={() => void leave()}>Conferma uscita</button>
          <button className="btn" onClick={() => setLeaving(false)}>Annulla</button>
        </>}
      </div>
      {(problem ?? outer) && <p className="error" role="alert">{problem ?? outer}</p>}
    </article>
  );
}

/** Section titles of a group's list, in the order they are shown: Eventi before Ricorrenti (user's request, 2026-11-25). */
const LIST_SECTIONS: Array<[Shape, string]> = [
  ['task', 'Cose da fare'], ['event', 'Eventi'], ['recurring', 'Ricorrenti'], ['idea', 'Idee'], ['waiting', 'In attesa'], ['snoozed', 'Rimandate'],
];

/**
 * Whose it is, under the title in a group's list, as the Agenda says it: «libera», «tu», a name, a proposal. Nothing in
 * Personale, for an information, or for an idea nobody has: there it would say nothing.
 */
function whoseText(a: Activity, shape: Shape, g: Group, me: string): string | undefined {
  const asg = a.props.assignment;
  if (g.kind === 'personal' || a.info || (shape === 'idea' && !asg)) return undefined;
  if (!asg) return 'libera';
  if (asg.state === 'proposed') return asg.assignee === me ? `proposta a te da ${shortName(asg.assignedBy)}` : `proposta a ${shortName(asg.assignee)}`;
  return asg.assignee === me ? youName(me) : shortName(asg.assignee);
}

/**
 * The line under the title (user's choices, 2026-11-17): whose it is, the rhythm of a series, a list's progress; left
 * out when it has nothing to say. Before, only a list's progress, and the date as the engine keeps it.
 */
function listMeta(a: Activity, shape: Shape, g: Group, me: string): string {
  const list = a.checklist && a.checklist.items.length > 0 ? `lista ${a.checklist.items.filter(i => i.done).length}/${a.checklist.items.length}` : undefined;
  return [whoseText(a, shape, g, me), a.props.repeat && describeRepeat(a.props.repeat, undefined, anchorOf(a)), list].filter(Boolean).join(' · ');
}

/** Every open activity of the group, dated or not, by form: the way to reach ideas and tasks with no date. */
export function GroupList({ label, group: g, activities, onOpen }: { label: string; group: Group; activities: Activity[]; onOpen(t: OpenTarget): void }) {
  const { account } = useSession();
  const ws = useWs();
  useBarPrefs();
  // The bells are the person's on this group's engine, as the bell's panel keeps them.
  const me = ws.engineOf(g.id)?.account ?? account;
  // An activity with a label goes under its first label, in the group's order, and there only (user's choices,
  // 2026-11-26); the others under their form, as before.
  const labels = useGroupLabels(g.id);
  const byShape = new Map<Shape, Activity[]>();
  const byLabel = new Map<string, Activity[]>();
  for (const a of activities) {
    const label = sectionLabelOf(a, labels);
    if (label !== undefined) { byLabel.set(label, [...(byLabel.get(label) ?? []), a]); continue; }
    const shape = shapeOf(a, g.id);
    byShape.set(shape, [...(byShape.get(shape) ?? []), a]);
  }
  const sections: Array<[string, string, Activity[]]> = [
    ...labels.filter(l => byLabel.has(l)).map(l => [`label:${l}`, l, byLabel.get(l)!] as [string, string, Activity[]]),
    ...LIST_SECTIONS.filter(([shape]) => byShape.has(shape)).map(([shape, title]) => [shape, title, byShape.get(shape)!] as [string, string, Activity[]]),
  ];
  return (
    <section aria-label={`Elenco di ${label}`} className="group-list">
      {activities.length === 0 && <p className="muted small">Nessuna attività aperta.</p>}
      {sections.map(([key, title, list]) => (
        <div key={key} className="attention">
          <h4>{title}</h4>
          <ul className="items">
            {list.map(a => {
              const meta = listMeta(a, shapeOf(a, g.id), g, account);
              // An information as in the Agenda: grey, with its label, not whose it is.
              return (
                <li key={a.id}>
                  <button className={`item${a.info ? ' info' : ''}`} style={{ '--grp': a.info ? 'var(--muted)' : KIND_COLOR[g.kind] } as React.CSSProperties} onClick={() => onOpen({ activityId: a.id })}>
                    <span className="bar" /><span><span className="t">{a.title}</span>{a.info && <span className="pill info">info</span>}{a.props.priority === 'high' && <span className="pill high">alta</span>}{activityAlerted(a, me) && <Bell />}
                      {meta && <><br /><span className="meta">{meta}</span></>}</span>
                    <span className="time">{whenOf(a) ?? ''}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}

/**
 * The done and the archived activities, under two closed rows at the bottom of a list: the most recent first, each with
 * an icon to reopen it when `canReopen` says the person may.
 */
export function ClosedLists({ activities, canReopen, onOpen }: { activities: Activity[]; canReopen(a: Activity): boolean; onOpen(t: OpenTarget): void }) {
  const ws = useWs();
  const { account } = useSession();
  const [problem, setProblem] = useState<string | null>(null);
  const recent = [...activities].sort((x, y) => y.updatedAt.localeCompare(x.updatedAt));
  const sections: Array<[string, Activity[]]> = [['Fatte', recent.filter(a => a.status === 'done')], ['Archiviate', recent.filter(a => a.status === 'archived')]];
  const back = async (a: Activity) => {
    try { await ws.save(reopen(a, ws.engineOf(a.groupId ?? '')?.account ?? account, instantNow(), localNow())); setProblem(null); } catch (e) { setProblem(errorText(e)); }
  };
  return (
    <>
      {sections.filter(([, list]) => list.length > 0).map(([title, list]) => (
        <details key={title} className="closed" aria-label={`${title} (${list.length})`}>
          <summary>{title} ({list.length})</summary>
          <ul className="items">
            {list.map(a => (
              <li key={a.id} className="closed-row">
                <button className="item" style={{ '--grp': 'var(--muted)' } as React.CSSProperties} onClick={() => onOpen({ activityId: a.id })}>
                  <span className="bar" /><span><span className="t">{a.title}</span></span><span className="time">{a.updatedAt.slice(5, 10).split('-').reverse().join('/')}</span>
                </button>
                {canReopen(a) && <button className="icon-choice small" aria-label={`Riapri ${a.title}`} title="Riapri" onClick={() => void back(a)}><Icon name="reopen" /></button>}
              </li>
            ))}
          </ul>
        </details>
      ))}
      {problem && <p className="error" role="alert">{problem}</p>}
    </>
  );
}
