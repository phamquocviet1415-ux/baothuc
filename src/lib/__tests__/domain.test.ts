import { describe, it, expect } from 'vitest';
import type { Reminder } from '../../types/models';
import {
  getQuadrant,
  quadrantFlags,
  shouldAutoUrgent,
  toVnDateKey,
  computeDueAtIso,
  computeNextDueDate,
  filterToday,
  groupScheduledByDate,
  buildMonthCalendarGrid,
} from '../domain';

function makeReminder(overrides: Partial<Reminder> = {}): Reminder {
  return {
    id: overrides.id ?? 'r-1',
    listId: overrides.listId ?? 'list-1',
    title: overrides.title ?? 'Test reminder',
    hasTime: overrides.hasTime ?? false,
    isCompleted: overrides.isCompleted ?? false,
    isImportant: overrides.isImportant ?? false,
    isUrgent: overrides.isUrgent ?? false,
    quadrantSortOrder: overrides.quadrantSortOrder ?? 0,
    alertOffsets: overrides.alertOffsets ?? [],
    updatedAt: overrides.updatedAt ?? '2026-11-29T00:00:00.000Z',
    ...overrides,
  };
}

describe('quadrant mapping & auto-urgent', () => {
  it('maps Q1..Q4 flags accurately', () => {
    expect(getQuadrant({ isImportant: true, isUrgent: true })).toBe('Q1');
    expect(getQuadrant({ isImportant: true, isUrgent: false })).toBe('Q2');
    expect(getQuadrant({ isImportant: false, isUrgent: true })).toBe('Q3');
    expect(getQuadrant({ isImportant: false, isUrgent: false })).toBe('Q4');
    expect(quadrantFlags('Q1')).toEqual({ isImportant: true, isUrgent: true });
    expect(quadrantFlags('Q2')).toEqual({ isImportant: true, isUrgent: false });
    expect(quadrantFlags('Q3')).toEqual({ isImportant: false, isUrgent: true });
    expect(quadrantFlags('Q4')).toEqual({ isImportant: false, isUrgent: false });
  });

  it('auto-urgent is true when due within 24h or overdue, false when > 24h or undefined', () => {
    const now = new Date('2026-11-29T07:00:00.000Z');
    expect(shouldAutoUrgent('2026-11-29T15:00:00.000Z', now)).toBe(true);
    expect(shouldAutoUrgent('2026-11-28T15:00:00.000Z', now)).toBe(true);
    expect(shouldAutoUrgent('2026-12-01T15:00:00.000Z', now)).toBe(false);
    expect(shouldAutoUrgent(undefined, now)).toBe(false);
  });
});

describe('toVnDateKey, computeDueAtIso & computeNextDueDate', () => {
  it('converts ISO timestamps to Asia/Ho_Chi_Minh YYYY-MM-DD date keys', () => {
    expect(toVnDateKey('2026-11-29T16:59:59.999Z')).toBe('2026-11-29');
    expect(toVnDateKey('2026-11-29T17:00:00.000Z')).toBe('2026-11-30');
    expect(toVnDateKey('2026-11-29T00:00:00+07:00')).toBe('2026-11-29');
  });

  it('anchors all-day tasks to 08:00 Asia/Ho_Chi_Minh (01:00 UTC)', () => {
    expect(computeDueAtIso('2026-11-29T00:00:00+07:00', false)).toBe('2026-11-29T01:00:00.000Z');
    expect(computeDueAtIso('2026-11-29T15:30:00+07:00', true)).toBe('2026-11-29T08:30:00.000Z');
    expect(computeDueAtIso(undefined, false)).toBeNull();
  });

  it('advances overdue repeating tasks past now and clamps monthly 31 -> Feb 28 -> Mar 28', () => {
    const now = new Date('2026-11-29T10:00:00+07:00');
    const nextDaily = computeNextDueDate('2026-11-25T09:00:00+07:00', 'FREQ=DAILY', now);
    expect(new Date(nextDaily).toISOString()).toBe(new Date('2026-11-30T09:00:00+07:00').toISOString());

    const feb = computeNextDueDate('2026-01-31T09:00:00+07:00', 'FREQ=MONTHLY', new Date('2026-01-31T10:00:00+07:00'));
    expect(new Date(feb).toISOString()).toBe(new Date('2026-02-28T09:00:00+07:00').toISOString());
    const mar = computeNextDueDate(feb, 'FREQ=MONTHLY', new Date('2026-02-28T10:00:00+07:00'));
    expect(new Date(mar).toISOString()).toBe(new Date('2026-03-28T09:00:00+07:00').toISOString());

    const nextWeekly = computeNextDueDate('2026-11-22T09:00:00+07:00', 'FREQ=WEEKLY', new Date('2026-11-29T09:00:00+07:00'));
    expect(new Date(nextWeekly).toISOString()).toBe(new Date('2026-12-06T09:00:00+07:00').toISOString());
  });
});

describe('filterToday & groupScheduledByDate', () => {
  it('filterToday includes overdue and today (VN date), excludes tomorrow, unscheduled, completed, and deleted, sorted ascending', () => {
    const now = new Date('2026-11-29T10:00:00+07:00');
    const reminders: Reminder[] = [
      makeReminder({ id: 'today-late', dueDate: '2026-11-29T23:30:00+07:00' }), // 16:30Z -> still Nov 29 VN
      makeReminder({ id: 'overdue', dueDate: '2026-11-28T08:00:00+07:00' }),
      makeReminder({ id: 'today-early', dueDate: '2026-11-29T08:00:00+07:00' }),
      makeReminder({ id: 'tomorrow', dueDate: '2026-11-30T00:05:00+07:00' }), // Nov 29 17:05Z -> Nov 30 VN
      makeReminder({ id: 'no-date', dueDate: undefined }),
      makeReminder({ id: 'completed', dueDate: '2026-11-29T09:00:00+07:00', isCompleted: true }),
      makeReminder({ id: 'deleted', dueDate: '2026-11-29T09:00:00+07:00', deletedAt: '2026-11-29T01:00:00.000Z' }),
    ];

    const result = filterToday(reminders, now);
    expect(result.map((r) => r.id)).toEqual(['overdue', 'today-early', 'today-late']);
  });

  it('groupScheduledByDate groups active scheduled reminders by VN dateKey, sorting groups and items ascending', () => {
    const reminders: Reminder[] = [
      makeReminder({ id: 'd2-b', dueDate: '2026-12-01T14:00:00+07:00' }),
      makeReminder({ id: 'd1-b', dueDate: '2026-11-29T23:00:00+07:00' }),
      makeReminder({ id: 'd1-a', dueDate: '2026-11-29T08:00:00+07:00' }),
      makeReminder({ id: 'd2-a', dueDate: '2026-12-01T08:00:00+07:00' }),
      makeReminder({ id: 'no-date', dueDate: undefined }),
      makeReminder({ id: 'completed', dueDate: '2026-11-29T10:00:00+07:00', isCompleted: true }),
      makeReminder({ id: 'deleted', dueDate: '2026-12-01T10:00:00+07:00', deletedAt: '2026-11-29T02:00:00.000Z' }),
    ];

    const groups = groupScheduledByDate(reminders);
    expect(groups.map((g) => g.dateKey)).toEqual(['2026-11-29', '2026-12-01']);
    expect(groups[0].items.map((r) => r.id)).toEqual(['d1-a', 'd1-b']);
    expect(groups[1].items.map((r) => r.id)).toEqual(['d2-a', 'd2-b']);
  });

  it('buildMonthCalendarGrid builds a Monday-first (T2..CN) calendar grid for a month', () => {
    // November 2026: Nov 1 is Sunday (index 6 in Mon-first week), Nov 30 is Monday
    const cells = buildMonthCalendarGrid(2026, 11);
    expect(cells.length % 7).toBe(0);
    // 6 leading nulls (Mon..Sat before Sun Nov 1)
    expect(cells.slice(0, 6).every((c) => c === null)).toBe(true);
    expect(cells[6]).toEqual({ day: 1, dateKey: '2026-11-01' });
    const nov30 = cells.find((c) => c?.day === 30);
    expect(nov30).toEqual({ day: 30, dateKey: '2026-11-30' });
  });
});
