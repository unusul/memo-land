import { fireEvent, renderHook, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { lastSeen, withSeen } from '@attivita/core';
import type { ReactNode } from 'react';
import { GroupsView } from '../src/groups/GroupsView.js';
import { SessionHost } from '../src/session/SessionContext.js';
import { WorkspaceProvider } from '../src/workspace/useWorkspace.js';
import { usePresence } from '../src/workspace/presence.js';
import { PIPPO, PLUTO, benchBackend, manage, memorySession, renderWithSession } from './memory-session.js';

/*
 * Last access (user's choices, 2026-11-30): opening the app writes the day once in each group the person may write in,
 * in silence; the group's page shows each member's day to the members, none for a guest.
 */

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-11-30T09:00')); });
afterEach(() => vi.useRealTimers());

test('testOpeningTheAppWritesTheDay', async () => {
  const s = memorySession(PIPPO);
  const wrapper = ({ children }: { children: ReactNode }) => <SessionHost session={s}><WorkspaceProvider>{children}</WorkspaceProvider></SessionHost>;
  renderHook(() => usePresence(), { wrapper });
  await waitFor(async () => expect(lastSeen(await s.primary.listActivities('inv:developers'), 'inv:developers')).toEqual({ [PIPPO]: '2026-11-30' }));
  expect(lastSeen(await s.primary.listActivities('domain:altereos.com'), 'domain:altereos.com')).toEqual({ [PIPPO]: '2026-11-30' });
});

test('testTheGroupsPageShowsTheLastAccess', async () => {
  const backend = benchBackend();
  const rec = withSeen([], 'inv:developers', PLUTO, '2026-11-28', 'P1', '2026-11-28T08:00:00Z')!;
  backend.activities.set(rec.id, rec);
  renderWithSession(<GroupsView />, memorySession(PIPPO, {}, backend));
  const page = await manage('developers');
  const people = within(page.querySelector('ul.people') as HTMLElement).getAllByRole('listitem').map(li => li.textContent);
  expect(people[1]).toMatch(/^plutomembro · ultimo accesso .*28/);
  expect(people[2]).toBe('ospiteospiteTogli');
  expect(screen.queryByText('Accessi')).toBeNull();
});

/**
 * Togli beside a person (user's request, 2026-11-30), with a confirmation: an invite never taken up goes the same way.
 * Not beside the owner nor oneself; Annulla keeps everyone. Before, nobody could be taken out of a group.
 */
test('testAPersonIsTakenOutOfTheGroup', async () => {
  const s = memorySession(PIPPO);
  renderWithSession(<GroupsView />, s);
  const page = await manage('developers');
  expect(within(page).queryByRole('button', { name: /^Togli tu/ })).toBeNull();
  fireEvent.click(within(page).getByRole('button', { name: /^Togli pluto dal gruppo/ }));
  const confirm = within(page).getByRole('group', { name: /^Togli pluto/ });
  fireEvent.click(within(confirm).getByRole('button', { name: 'Annulla' }));
  expect(within(page).queryByRole('group', { name: /^Togli pluto/ })).toBeNull();
  fireEvent.click(within(page).getByRole('button', { name: /^Togli pluto dal gruppo/ }));
  fireEvent.click(within(within(page).getByRole('group', { name: /^Togli pluto/ })).getByRole('button', { name: 'Togli' }));
  await waitFor(async () => expect(Object.keys((await s.primary.getGroup('inv:developers')).members)).not.toContain(PLUTO));
});
