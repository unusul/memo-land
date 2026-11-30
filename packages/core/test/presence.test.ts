import { expect, test } from 'vitest';
import { lastSeen, withSeen } from '../src/index.js';
import { t1, t2 } from './fixtures.js';

/*
 * Last access (user's choices, 2026-11-30): each member's last day with the group, in a hidden activity of the group,
 * written at most once a day; two born at once are read together, the latest day winning.
 */

test('testTheLastAccessOfEachMember', () => {
  expect(lastSeen([], 'g1')).toEqual({});
  const first = withSeen([], 'g1', 'pippo', '2026-11-30', 'P1', t1)!;
  expect(first).toMatchObject({ id: 'P1', groupId: 'g1', presence: { seen: { pippo: '2026-11-30' } } });
  expect(withSeen([first], 'g1', 'pippo', '2026-11-30', 'P2', t2)).toBeUndefined();
  const both = withSeen([first], 'g1', 'pluto', '2026-11-29', 'P2', t2)!;
  expect([both.id, both.presence]).toEqual(['P1', { seen: { pippo: '2026-11-30', pluto: '2026-11-29' } }]);
  const other = { ...withSeen([], 'g1', 'pluto', '2026-12-01', 'P3', t2)!, createdAt: t2 };
  expect(lastSeen([both, other], 'g1')).toEqual({ pippo: '2026-11-30', pluto: '2026-12-01' });
  expect(lastSeen([both], 'g2')).toEqual({});
});
