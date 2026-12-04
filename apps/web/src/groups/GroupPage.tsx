import { useState } from 'react';
import type { OpenTarget } from '../agenda/AgendaView.js';
import { GroupLabels } from './GroupLabels.js';
import { KIND_LABEL } from '../labels.js';
import { useSession } from '../session/SessionContext.js';
import { useWs } from '../workspace/useWorkspace.js';
import { GroupName } from './GroupName.js';
import { can, groupTypeOf } from '@attivita/core';
import { ListGroupView } from './listGroup.js';
import { ManagedBy } from './ManagedBy.js';
import { ClosedLists, GroupList, groupName } from './GroupsView.js';

/** One group's page, reached from the menu: every open activity of the group, dated or not; a list group shows its list. */
export function GroupPage({ groupId, onOpen }: { groupId: string; onOpen(t: OpenTarget): void }) {
  const ws = useWs();
  const session = useSession();
  // The group whose labels are open: another group's page starts with them closed.
  const [labelsOf, setLabelsOf] = useState<string | null>(null);
  const g = ws.groups.find(x => x.id === groupId);
  if (!g) return <p className="muted">{ws.loaded ? 'Questo gruppo non c\'è più o non ne fai più parte.' : 'Carico…'}</p>;
  const label = groupName(g);
  const me = ws.engineOf(g.id)?.account ?? session.account;
  const activities = groupTypeOf(g) === 'activities';
  const labelsOpen = activities && labelsOf === g.id;
  return (
    <section aria-labelledby="group-h" className="stack">
      <header className="row" id="group-h">
        <GroupName group={g} label={label} account={me} level="h2" />
        <span className="pills"><span className="pill">{KIND_LABEL[g.kind]}</span><ManagedBy groupId={g.id} /></span>
        {/* The labels where their sections are (user's choice, 2026-12-04); a list group has no sections. */}
        {activities && <button type="button" className="btn" aria-expanded={labelsOpen} onClick={() => setLabelsOf(labelsOpen ? null : g.id)}>Etichette</button>}
      </header>
      {labelsOpen && <GroupLabels group={g} />}
      {g.archived && <p className="muted small">Gruppo archiviato: si legge soltanto. Lo riapre il proprietario, da Noi.</p>}
      {!activities ? <ListGroupView group={g} account={me} /> : <>
        <GroupList label={label} group={g} activities={ws.activities.filter(a => a.groupId === g.id && a.status === 'open')} onOpen={onOpen} />
        <ClosedLists activities={ws.activities.filter(a => a.groupId === g.id && a.status !== 'open')} onOpen={onOpen} canReopen={() => !g.archived && can(g, me, 'editActivity')} />
      </>}
    </section>
  );
}
