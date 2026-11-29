import { describe, it, expect, beforeEach } from 'vitest';
import {
  db,
  ensureSeedData,
  createReminder,
  updateReminder,
  toggleCompleteReminder,
  moveReminderQuadrant,
  softDeleteReminder,
  createList,
  updateList,
  softDeleteList,
  getSetting,
  setSetting,
} from '../db';
import { getQuadrant } from '../../lib/domain';

beforeEach(async () => {
  await db.delete();
  await db.open();
});

describe('RemindersEisenhowerDB', () => {
  it('seeds default list "Cá nhân" and 4 reminders across Q1..Q4 once (even concurrently)', async () => {
    await Promise.all([ensureSeedData(), ensureSeedData()]);
    await ensureSeedData();
    const lists = await db.lists.filter((l) => !l.deletedAt).toArray();
    const reminders = await db.reminders.filter((r) => !r.deletedAt).toArray();
    expect(lists).toHaveLength(1);
    expect(lists[0].title).toBe('Cá nhân');
    expect(lists[0].isDefault).toBe(true);
    expect(reminders).toHaveLength(4);
    expect(new Set(reminders.map(getQuadrant))).toEqual(new Set(['Q1', 'Q2', 'Q3', 'Q4']));
    expect(await getSetting('seeded')).toBe('true');
  });

  it('spawns next future reminder when completing a repeating task and deletes spawned child on uncheck', async () => {
    await ensureSeedData();
    const now = new Date('2026-11-29T10:00:00+07:00');
    const r = await createReminder({
      title: 'Uống thuốc',
      dueDate: '2026-11-27T08:00:00+07:00',
      hasTime: true,
      rrule: 'FREQ=DAILY',
      alertOffsets: [30, 0],
    }, now);

    const { updated, spawned } = await toggleCompleteReminder(r.id, now);
    expect(updated.isCompleted).toBe(true);
    expect(updated.completedAt).toBe(now.toISOString());
    expect(spawned).toBeDefined();
    expect(spawned!.spawnedFromId).toBe(r.id);
    expect(spawned!.alertOffsets).toEqual([30, 0]);
    expect(spawned!.isImportant).toBe(r.isImportant);
    expect(spawned!.isUrgent).toBe(r.isUrgent);
    expect(new Date(spawned!.dueDate!).getTime()).toBeGreaterThan(now.getTime());

    const unchecked = await toggleCompleteReminder(r.id, now);
    expect(unchecked.updated.isCompleted).toBe(false);
    expect(unchecked.updated.completedAt).toBeUndefined();
    const childAfter = await db.reminders.get(spawned!.id);
    expect(childAfter?.deletedAt).toBeTruthy();

    // Edited spawned child is preserved when parent is unchecked (title or other fields like quadrant/dueDate/alerts)
    const { spawned: spawned2 } = await toggleCompleteReminder(r.id, now);
    await updateReminder(spawned2!.id, { title: 'Uống thuốc + vitamin' }, now);
    await toggleCompleteReminder(r.id, now);
    expect((await db.reminders.get(spawned2!.id))?.deletedAt).toBeUndefined();

    const { spawned: spawned3 } = await toggleCompleteReminder(r.id, now);
    await moveReminderQuadrant(spawned3!.id, 'Q2', now);
    await toggleCompleteReminder(r.id, now);
    expect((await db.reminders.get(spawned3!.id))?.deletedAt).toBeUndefined();

    const { spawned: spawned4 } = await toggleCompleteReminder(r.id, now);
    await updateReminder(spawned4!.id, { dueDate: '2026-12-05T08:00:00+07:00', alertOffsets: [60, 0] }, now);
    await toggleCompleteReminder(r.id, now);
    expect((await db.reminders.get(spawned4!.id))?.deletedAt).toBeUndefined();
  });

  it('blocks deleting default list and soft-deletes custom list + its reminders', async () => {
    await ensureSeedData();
    const def = (await db.lists.toArray())[0];
    await expect(softDeleteList(def.id)).rejects.toThrow();

    const work = await createList({ title: 'Công việc', colorHex: '#2563eb', iconName: 'Briefcase' });
    const task = await createReminder({ title: 'Viết báo cáo', listId: work.id });
    const count = await softDeleteList(work.id);
    expect(count).toBe(1);
    expect((await db.lists.get(work.id))?.deletedAt).toBeTruthy();
    expect((await db.reminders.get(task.id))?.deletedAt).toBeTruthy();
  });

  it('defaults alertOffsets to [0], auto-urgents dueDate within 24h, and increments quadrantSortOrder', async () => {
    await ensureSeedData();
    const now = new Date('2026-11-29T10:00:00+07:00');
    const r1 = await createReminder({
      title: 'Nộp thuế gấp',
      dueDate: '2026-11-29T18:00:00+07:00',
      hasTime: true,
      isImportant: true,
    }, now);
    expect(r1.alertOffsets).toEqual([0]);
    expect(r1.isUrgent).toBe(true);
    expect(getQuadrant(r1)).toBe('Q1');
    // Seeded Q1 has quadrantSortOrder 0, so r1 gets 1
    expect(r1.quadrantSortOrder).toBe(1);

    const r2 = await createReminder({
      title: 'Kế hoạch tháng sau',
      dueDate: '2026-12-20T09:00:00+07:00',
      isImportant: true,
    }, now);
    expect(r2.isUrgent).toBe(false);
    expect(getQuadrant(r2)).toBe('Q2');
    expect(r2.quadrantSortOrder).toBe(1);
  });

  it('updates reminder, moves quadrant with max+1 sortOrder, soft-deletes reminder, updates list and settings', async () => {
    await ensureSeedData();
    const now = new Date('2026-11-29T10:00:00+07:00');
    const r = await createReminder({
      title: 'Đọc sách',
      isImportant: false,
      isUrgent: false,
    }, now);
    expect(getQuadrant(r)).toBe('Q4');

    const later = new Date('2026-11-29T11:00:00+07:00');
    const updated = await updateReminder(r.id, { title: 'Đọc sách kỹ thuật', notes: 'Chương 4' }, later);
    expect(updated.title).toBe('Đọc sách kỹ thuật');
    expect(updated.notes).toBe('Chương 4');
    expect(updated.updatedAt).toBe(later.toISOString());

    const moved = await moveReminderQuadrant(r.id, 'Q2', later);
    expect(getQuadrant(moved)).toBe('Q2');
    expect(moved.isImportant).toBe(true);
    expect(moved.isUrgent).toBe(false);
    expect(moved.quadrantSortOrder).toBe(1);
    expect(moved.updatedAt).toBe(later.toISOString());

    await softDeleteReminder(r.id, later);
    expect((await db.reminders.get(r.id))?.deletedAt).toBe(later.toISOString());

    const custom = await createList({ title: 'Học tập', colorHex: '#7c3aed', iconName: 'Book' }, now);
    const renamed = await updateList(custom.id, { title: 'Tự học' }, later);
    expect(renamed.title).toBe('Tự học');
    expect(renamed.updatedAt).toBe(later.toISOString());

    await setSetting('apiBaseUrl', 'https://example.workers.dev');
    expect(await getSetting('apiBaseUrl')).toBe('https://example.workers.dev');
    expect(await getSetting('missingKey')).toBeUndefined();
  });

  it('assigns distinct quadrantSortOrder values for concurrent createReminder calls', async () => {
    await ensureSeedData();
    const now = new Date('2026-11-29T10:00:00+07:00');
    const [a, b, c] = await Promise.all([
      createReminder({ title: 'A', isImportant: true, isUrgent: false }, now),
      createReminder({ title: 'B', isImportant: true, isUrgent: false }, now),
      createReminder({ title: 'C', isImportant: true, isUrgent: false }, now),
    ]);
    expect([a.quadrantSortOrder, b.quadrantSortOrder, c.quadrantSortOrder].sort()).toEqual([1, 2, 3]);
  });
});
