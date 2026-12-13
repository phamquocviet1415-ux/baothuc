import { describe, it, expect, beforeEach } from 'vitest';
import {
  db,
  ensureSeedData,
  DATA_RESET_ID,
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
  it('seeds only the default list "Cá nhân" once (even concurrently), with no sample reminders', async () => {
    await Promise.all([ensureSeedData(), ensureSeedData()]);
    await ensureSeedData();
    const lists = await db.lists.filter((l) => !l.deletedAt).toArray();
    const reminders = await db.reminders.filter((r) => !r.deletedAt).toArray();
    expect(lists).toHaveLength(1);
    expect(lists[0].title).toBe('Cá nhân');
    expect(lists[0].isDefault).toBe(true);
    expect(reminders).toHaveLength(0);
    expect(await getSetting('seeded')).toBe('true');
    expect(await getSetting('dataResetId')).toBe(DATA_RESET_ID);
  });

  it('wipes old reminders, lists and notes once per DATA_RESET_ID but keeps worker settings', async () => {
    await setSetting('seeded', 'true');
    await setSetting('apiBaseUrl', 'https://example.workers.dev');
    await db.lists.put({ id: 'old-list', title: 'Cũ', colorHex: '#000000', iconName: 'User', sortOrder: 0, isDefault: true, updatedAt: '2026-11-01T00:00:00Z' });
    await db.reminders.put({ id: 'old-r', listId: 'old-list', title: 'Việc cũ', hasTime: false, isCompleted: false, isImportant: false, isUrgent: false, quadrantSortOrder: 0, alertOffsets: [0], updatedAt: '2026-11-01T00:00:00Z' });
    await db.notes.put({ id: 'old-n', kind: 'note', title: 'Ghi chú cũ', content: '', headers: [], rows: [], rowCount: 0, source: 'app', updatedAt: '2026-11-01T00:00:00Z' });

    await ensureSeedData();
    expect(await db.reminders.count()).toBe(0);
    expect(await db.notes.count()).toBe(0);
    const lists = await db.lists.toArray();
    expect(lists).toHaveLength(1);
    expect(lists[0].id).not.toBe('old-list');
    expect(await getSetting('apiBaseUrl')).toBe('https://example.workers.dev');

    // Data created after the reset survives later app starts
    const r = await createReminder({ title: 'Việc mới' });
    await ensureSeedData();
    expect(await db.reminders.get(r.id)).toBeDefined();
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
    expect(r1.quadrantSortOrder).toBe(0);

    const r2 = await createReminder({
      title: 'Kế hoạch tháng sau',
      dueDate: '2026-12-20T09:00:00+07:00',
      isImportant: true,
    }, now);
    expect(r2.isUrgent).toBe(false);
    expect(getQuadrant(r2)).toBe('Q2');
    expect(r2.quadrantSortOrder).toBe(0);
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
    expect(moved.quadrantSortOrder).toBe(0);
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
    expect([a.quadrantSortOrder, b.quadrantSortOrder, c.quadrantSortOrder].sort()).toEqual([0, 1, 2]);
  });
});
