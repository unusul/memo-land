import { useEffect } from 'react';
import { roleIn, withSeen } from '@attivita/core';
import { instantNow, newId, today } from '../dates.js';
import { useSession } from '../session/SessionContext.js';
import { useWs } from './useWorkspace.js';

/**
 * The person's last access (user's choices, 2026-11-30): once a day, for each group in use where the person may write,
 * the day goes in the group's record, in silence; a failure (two at once) is tried again at the next opening. Not for
 * a guest, who may not write in the group's activities.
 */
export function usePresence(): void {
  const ws = useWs();
  const { account } = useSession();
  const day = today();
  const key = `${day}|${ws.groups.map(g => g.id).join(',')}|${ws.loaded}`;
  useEffect(() => {
    if (!ws.loaded) return;
    for (const g of ws.groups) {
      if (g.archived || g.kind === 'personal') continue;
      const me = ws.engineOf(g.id)?.account ?? account;
      const role = roleIn(g, me);
      if (role === undefined || role === 'guest') continue;
      const next = withSeen(ws.presences, g.id, me, day, newId(), instantNow());
      if (next) ws.save(next, true).catch(() => undefined);
    }
    // Once per day and set of groups: the record's own reload brings the day, so it is not written twice.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}
