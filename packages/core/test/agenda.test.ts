import { expect, test } from 'vitest';
import { addItem, archive, buildAgenda, complete, needsAttention, snooze } from '../src/index.js';
import type { Activity } from '../src/index.js';
import { costTask, domainGroup, inviteGroup, seriesForPippo, t1, waitingMemo } from './fixtures.js';

test('testAgendaMergesGroupsAndSeparatesWaiting', () => {
  const r = buildAgenda([{ group: domainGroup, activities: [seriesForPippo, waitingMemo] }, { group: inviteGroup, activities: [costTask] }],
    '2026-11-02T00:00', '2026-11-08T23:59');
  expect(Object.keys(r.days)).toEqual(['2026-11-03', '2026-11-05', '2026-11-06']);
  expect(r.days['2026-11-06']?.[0]).toMatchObject({ activityId: 'cost', groupId: 'inv1', accountId: 'u1', title: 'cost analysis', shape: 'task' });
  expect(r.waiting.map(a => a.id)).toEqual([waitingMemo.id]);
});

test('testDateOnlyItemsComeFirstInDay', () => {
  const event = { ...costTask, id: 'e1', props: { schedule: { start: '2026-11-06T15:00' } } };
  const r = buildAgenda([{ group: inviteGroup, activities: [event, costTask] }], '2026-11-06T00:00', '2026-11-06T23:59');
  expect(r.days['2026-11-06']?.map(i => i.activityId)).toEqual([costTask.id, 'e1']);
});

test('testArchivedAndSnoozedAreExcluded', () => {
  const r = buildAgenda([{ group: inviteGroup, activities: [
    archive(costTask, 'u1', t1),
    snooze({ ...costTask, id: 's' }, '2026-12-01', 'u1', t1),
  ] }], '2026-11-01T00:00', '2026-11-30T23:59');
  expect(r.days).toEqual({});
  expect(r.waiting).toEqual([]);
});

/**
 * A done activity stays on its day, marked done, as a done time of a series (user's choice, 2026-11-18). Before, it
 * left the Agenda and the Calendar.
 */
test('testADoneActivityStaysOnItsDayDone', () => {
  const r = buildAgenda([{ group: inviteGroup, activities: [{ ...costTask, id: 'd', status: 'done' }] }], '2026-11-01T00:00', '2026-11-30T23:59');
  expect(r.days['2026-11-06']?.map(i => [i.activityId, i.done])).toEqual([['d', true]]);
});

test('testOverdueCountsOnlyWhatIsMineOrFree', () => {
  const mine = { ...costTask, id: 'mine', props: { due: '2026-11-06', assignment: { state: 'accepted' as const, assignee: 'u1', assignedBy: 'u2' } } };
  const theirs = { ...costTask, id: 'theirs', props: { due: '2026-11-06', assignment: { state: 'accepted' as const, assignee: 'u2', assignedBy: 'u2' } } };
  const future = { ...costTask, id: 'future', props: { due: '2026-11-20' } };
  const today = { ...costTask, id: 'today', props: { due: '2026-11-11' } };
  const event = { ...costTask, id: 'event', props: { schedule: { start: '2026-11-02T10:00' } } };
  const r = needsAttention([{ group: inviteGroup, activities: [costTask, mine, theirs, future, today, event,
    archive({ ...costTask, id: 'gone' }, 'u1', t1), snooze({ ...costTask, id: 'later' }, '2026-12-01', 'u1', t1)] }], 'u1', '2026-11-11');
  expect(r.overdue.map(o => o.activity.id)).toEqual(['cost', 'mine']);
  expect(r.overdue[0]).toMatchObject({ groupId: 'inv1', since: '2026-11-06' });
});

/**
 * A calendar series that asks nobody to do it has no overdue occurrences (they are events that passed); a series from
 * completion does.
 */
test('testOverdueSeries', () => {
  const calendar = { ...costTask, id: 'cal', props: { due: '2026-11-02', repeat: { mode: 'calendar' as const, rrule: 'FREQ=WEEKLY' } } };
  const fromDone = { ...costTask, id: 'fc', props: { due: '2026-10-01', repeat: { mode: 'fromCompletion' as const, every: { unit: 'month' as const, count: 1 } } } };
  const r = needsAttention([{ group: inviteGroup, activities: [calendar, fromDone] }], 'u1', '2026-11-11');
  expect(r.overdue.map(o => o.activity.id)).toEqual(['fc']);
});

const toMeAccepted = { state: 'accepted' as const, assignee: 'u1', assignedBy: 'u2' };

/**
 * An event gone by and not done is overdue only when it asks to be done: someone assigned, or a list in it (user's
 * choice, 2026-12-04). Before, no event was ever overdue: an assigned one from yesterday went by without a word. Not
 * every past event: a dinner of yesterday would stay among the overdue until ticked.
 */
test('testAnEventGoneByIsOverdueOnlyWhenItAsksToBeDone', () => {
  const at = { schedule: { start: '2026-11-10T20:00' } };
  const plain = { ...costTask, id: 'plain', props: at };
  const mine = { ...costTask, id: 'mine', props: { ...at, assignment: toMeAccepted } };
  const theirs = { ...costTask, id: 'theirs', props: { ...at, assignment: { ...toMeAccepted, assignee: 'u2' } } };
  const withList = addItem({ ...costTask, id: 'list', props: at }, 'latte', 'u1', t1);
  const today = { ...costTask, id: 'today', props: { schedule: { start: '2026-11-11T08:00' }, assignment: toMeAccepted } };
  const r = needsAttention([{ group: inviteGroup, activities: [plain, mine, theirs, withList, today] }], 'u1', '2026-11-11');
  expect(r.overdue.map(o => o.activity.id)).toEqual(['mine', 'list']);
  expect(r.overdue[0]).toMatchObject({ since: '2026-11-10' });
});

/**
 * A series that asks to be done shows only its last time gone by, while that one is not done (user's choice,
 * 2026-12-04): ticking it, or a later one, takes the row away; a time covered by someone else is theirs.
 */
test('testASeriesShowsOnlyItsLastTimeMissed', () => {
  const weekly = { ...costTask, id: 'bin', props: { due: '2026-10-06', repeat: { mode: 'calendar' as const, rrule: 'FREQ=WEEKLY' }, assignment: toMeAccepted } };
  const overdueOf = (a: Activity, me = 'u1') => needsAttention([{ group: inviteGroup, activities: [a] }], me, '2026-11-11').overdue;
  expect(overdueOf(weekly)).toMatchObject([{ since: '2026-11-10', key: '2026-11-10' }]);
  expect(overdueOf(complete(weekly, 'u1', '2026-11-10', t1, '2026-11-10'))).toEqual([]);
  const covered = { ...weekly, overrides: { '2026-11-10': { assignee: 'u2', takenBy: 'u2' } } };
  expect(overdueOf(covered)).toEqual([]);
  expect(overdueOf(covered, 'u2')).toMatchObject([{ since: '2026-11-10' }]);
});

test('testProposalsWaitingForMe', () => {
  const toMe = { ...costTask, id: 'p1', props: { due: '2026-11-20', assignment: { state: 'proposed' as const, assignee: 'u1', assignedBy: 'u2' } } };
  const toThem = { ...costTask, id: 'p2', props: { assignment: { state: 'proposed' as const, assignee: 'u2', assignedBy: 'u1' } } };
  const r = needsAttention([{ group: inviteGroup, activities: [toMe, toThem] }], 'u1', '2026-11-11');
  expect(r.proposed.map(p => p.activity.id)).toEqual(['p1']);
  expect(r.count).toBe(1);
});
