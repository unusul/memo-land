import { newActivity } from './shape.js';
import type { AccountId, Activity, ActivityId, GroupId, Instant, LocalDate } from './types.js';

/*
 * The last access of each member (user's choices, 2026-11-30): the day each one last opened the app with the group,
 * shown to the members on the group's page. Kept in a hidden activity of the group, as the labels: no engine or rule
 * changes. Only from the version that writes it: before, nobody kept it.
 */

export const isPresence = (a: Activity): boolean => a.presence !== undefined;

const presencesOf = (sets: Activity[], groupId: GroupId) =>
  sets.filter(a => a.groupId === groupId && a.presence && a.status === 'open').sort((x, y) => x.createdAt.localeCompare(y.createdAt));

/** Each member's last day, the latest from every presence activity of the group (two may be born at once). */
export function lastSeen(sets: Activity[], groupId: GroupId): Record<AccountId, LocalDate> {
  const out: Record<AccountId, LocalDate> = {};
  for (const a of presencesOf(sets, groupId)) {
    for (const [who, day] of Object.entries(a.presence!.seen)) if (!out[who] || day > out[who]!) out[who] = day;
  }
  return out;
}

/** The presence activity to save with `account` seen on `day`, or undefined when that day is already there. */
export function withSeen(sets: Activity[], groupId: GroupId, account: AccountId, day: LocalDate, id: ActivityId, now: Instant): Activity | undefined {
  if ((lastSeen(sets, groupId)[account] ?? '') >= day) return undefined;
  const own = presencesOf(sets, groupId)[0];
  if (own) return { ...own, presence: { seen: { ...own.presence!.seen, [account]: day } }, updatedAt: now };
  return { ...newActivity({ id, accountId: account, title: 'Accessi', groupId }, now), presence: { seen: { [account]: day } } };
}
