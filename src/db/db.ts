import Dexie, { type EntityTable } from 'dexie';
import type { AlertOffset, NoteDocument, Quadrant, Reminder, TaskList } from '../types/models';
import { computeNextDueDate, getQuadrant, quadrantFlags, shouldAutoUrgent } from '../lib/domain';

export interface SettingEntry {
  key: string;
  value: string;
}

class RemindersEisenhowerDatabase extends Dexie {
  lists!: EntityTable<TaskList, 'id'>;
  reminders!: EntityTable<Reminder, 'id'>;
  notes!: EntityTable<NoteDocument, 'id'>;
  settings!: EntityTable<SettingEntry, 'key'>;

  constructor() {
    super('RemindersEisenhowerDB');
    this.version(1).stores({
      lists: 'id, sortOrder, updatedAt',
      reminders: 'id, listId, dueDate, isCompleted, quadrantSortOrder, spawnedFromId, updatedAt',
      settings: 'key',
    });
    this.version(2).stores({
      lists: 'id, sortOrder, updatedAt',
      reminders: 'id, listId, dueDate, isCompleted, quadrantSortOrder, spawnedFromId, updatedAt',
      notes: 'id, kind, updatedAt',
      settings: 'key',
    });
  }
}

export const db = new RemindersEisenhowerDatabase();

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

async function nextQuadrantSortOrder(quadrant: Quadrant, excludeId?: string): Promise<number> {
  const inQuadrant = await db.reminders
    .filter((r) => !r.deletedAt && r.id !== excludeId && getQuadrant(r) === quadrant)
    .toArray();
  if (inQuadrant.length === 0) return 0;
  return Math.max(...inQuadrant.map((r) => r.quadrantSortOrder)) + 1;
}

async function resolveDefaultListId(): Promise<string> {
  const activeLists = await db.lists.filter((l) => !l.deletedAt).toArray();
  const defaultList = activeLists.find((l) => l.isDefault) ?? activeLists[0];
  return defaultList?.id ?? 'default';
}

function sameAlertOffsets(a: AlertOffset[], b: AlertOffset[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

function isUnmodifiedSpawnedChild(child: Reminder, parent: Reminder): boolean {
  if (child.deletedAt || child.isCompleted) return false;
  if (parent.completedAt && child.updatedAt !== parent.completedAt) return false;
  if (
    child.listId !== parent.listId ||
    child.title !== parent.title ||
    child.notes !== parent.notes ||
    child.hasTime !== parent.hasTime ||
    child.isImportant !== parent.isImportant ||
    child.isUrgent !== parent.isUrgent ||
    child.rrule !== parent.rrule ||
    !sameAlertOffsets(child.alertOffsets, parent.alertOffsets)
  ) {
    return false;
  }
  if (parent.rrule && parent.completedAt) {
    const expectedDueDate = computeNextDueDate(
      parent.dueDate ?? parent.completedAt,
      parent.rrule,
      new Date(parent.completedAt)
    );
    if (child.dueDate !== expectedDueDate) return false;
  }
  return true;
}

export async function getSetting(key: string): Promise<string | undefined> {
  const entry = await db.settings.get(key);
  return entry?.value;
}

export async function setSetting(key: string, value: string): Promise<void> {
  await db.settings.put({ key, value });
}

export async function ensureSeedData(now: Date = new Date()): Promise<void> {
  await db.transaction('rw', db.lists, db.reminders, db.settings, async () => {
    const seeded = await db.settings.get('seeded');
    if (seeded?.value === 'true') return;

    const existingListCount = await db.lists.filter((l) => !l.deletedAt).count();
    if (existingListCount > 0) return;

    const nowIso = now.toISOString();
    const defaultList: TaskList = {
      id: crypto.randomUUID(),
      title: 'Cá nhân',
      colorHex: '#0d9488',
      iconName: 'User',
      sortOrder: 0,
      isDefault: true,
      updatedAt: nowIso,
    };

    const sampleReminders: Reminder[] = [
      {
        id: crypto.randomUUID(),
        listId: defaultList.id,
        title: 'Hoàn thành báo cáo tuần',
        notes: 'Tổng hợp tiến độ dự án trước buổi họp',
        dueDate: new Date(now.getTime() + 2 * HOUR_MS).toISOString(),
        hasTime: true,
        isCompleted: false,
        isImportant: true,
        isUrgent: true,
        quadrantSortOrder: 0,
        alertOffsets: [0],
        updatedAt: nowIso,
      },
      {
        id: crypto.randomUUID(),
        listId: defaultList.id,
        title: 'Lập kế hoạch mục tiêu tháng tới',
        notes: 'Ưu tiên các đầu việc dài hạn quan trọng',
        dueDate: new Date(now.getTime() + 3 * DAY_MS).toISOString(),
        hasTime: true,
        isCompleted: false,
        isImportant: true,
        isUrgent: false,
        quadrantSortOrder: 0,
        alertOffsets: [0],
        updatedAt: nowIso,
      },
      {
        id: crypto.randomUUID(),
        listId: defaultList.id,
        title: 'Phản hồi email đối tác',
        notes: 'Xác nhận lịch hẹn và tài liệu đính kèm',
        dueDate: new Date(now.getTime() + 4 * HOUR_MS).toISOString(),
        hasTime: true,
        isCompleted: false,
        isImportant: false,
        isUrgent: true,
        quadrantSortOrder: 0,
        alertOffsets: [0],
        updatedAt: nowIso,
      },
      {
        id: crypto.randomUUID(),
        listId: defaultList.id,
        title: 'Sắp xếp lại ghi chú và tài liệu cũ',
        notes: 'Lưu trữ các tệp không còn sử dụng',
        dueDate: new Date(now.getTime() + 7 * DAY_MS).toISOString(),
        hasTime: false,
        isCompleted: false,
        isImportant: false,
        isUrgent: false,
        quadrantSortOrder: 0,
        alertOffsets: [0],
        updatedAt: nowIso,
      },
    ];

    await db.lists.put(defaultList);
    await db.reminders.bulkPut(sampleReminders);
    await db.settings.put({ key: 'seeded', value: 'true' });
  });
}

export async function createReminder(
  input: Partial<Reminder> & { title: string; listId?: string },
  now: Date = new Date()
): Promise<Reminder> {
  return db.transaction('rw', db.reminders, db.lists, async () => {
    const nowIso = now.toISOString();
    const listId = input.listId ?? (await resolveDefaultListId());
    const isImportant = input.isImportant ?? false;
    const isUrgent = input.isUrgent ?? (input.dueDate ? shouldAutoUrgent(input.dueDate, now) : false);
    const quadrant = getQuadrant({ isImportant, isUrgent });
    const quadrantSortOrder =
      input.quadrantSortOrder ?? (await nextQuadrantSortOrder(quadrant));
    const alertOffsets: AlertOffset[] = input.alertOffsets ? [...input.alertOffsets] : [0];
    const isCompleted = input.isCompleted ?? false;

    const reminder: Reminder = {
      id: input.id ?? crypto.randomUUID(),
      listId,
      title: input.title,
      notes: input.notes,
      dueDate: input.dueDate,
      hasTime: input.hasTime ?? false,
      isCompleted,
      completedAt: isCompleted ? (input.completedAt ?? nowIso) : input.completedAt,
      isImportant,
      isUrgent,
      quadrantSortOrder,
      rrule: input.rrule,
      alertOffsets,
      spawnedFromId: input.spawnedFromId,
      syncedAt: input.syncedAt,
      updatedAt: nowIso,
      deletedAt: input.deletedAt,
    };

    await db.reminders.put(reminder);
    return reminder;
  });
}

export async function updateReminder(
  id: string,
  patch: Partial<Reminder>,
  now: Date = new Date()
): Promise<Reminder> {
  return db.transaction('rw', db.reminders, async () => {
    const existing = await db.reminders.get(id);
    if (!existing) {
      throw new Error(`Reminder not found: ${id}`);
    }

    const updated: Reminder = {
      ...existing,
      ...patch,
      id: existing.id,
      alertOffsets: patch.alertOffsets ? [...patch.alertOffsets] : existing.alertOffsets,
      updatedAt: now.toISOString(),
    };

    await db.reminders.put(updated);
    return updated;
  });
}

export async function toggleCompleteReminder(
  id: string,
  now: Date = new Date()
): Promise<{ updated: Reminder; spawned?: Reminder }> {
  return db.transaction('rw', db.reminders, db.lists, async () => {
    const existing = await db.reminders.get(id);
    if (!existing) {
      throw new Error(`Reminder not found: ${id}`);
    }

    const nowIso = now.toISOString();

    if (!existing.isCompleted) {
      const updated: Reminder = {
        ...existing,
        isCompleted: true,
        completedAt: nowIso,
        updatedAt: nowIso,
      };
      await db.reminders.put(updated);

      if (!existing.rrule) {
        return { updated };
      }

      const nextDueDate = computeNextDueDate(existing.dueDate ?? nowIso, existing.rrule, now);
      const spawned = await createReminder(
        {
          listId: existing.listId,
          title: existing.title,
          notes: existing.notes,
          dueDate: nextDueDate,
          hasTime: existing.hasTime,
          isImportant: existing.isImportant,
          isUrgent: existing.isUrgent,
          rrule: existing.rrule,
          alertOffsets: [...existing.alertOffsets],
          spawnedFromId: existing.id,
        },
        now
      );

      return { updated, spawned };
    }

    const updated: Reminder = {
      ...existing,
      isCompleted: false,
      completedAt: undefined,
      updatedAt: nowIso,
    };
    await db.reminders.put(updated);

    const uneditedChildren = await db.reminders
      .where('spawnedFromId')
      .equals(existing.id)
      .filter((child) => isUnmodifiedSpawnedChild(child, existing))
      .toArray();

    if (uneditedChildren.length > 0) {
      await db.reminders.bulkPut(
        uneditedChildren.map((child) => ({
          ...child,
          deletedAt: nowIso,
          updatedAt: nowIso,
        }))
      );
    }

    return { updated };
  });
}

export async function moveReminderQuadrant(
  id: string,
  target: Quadrant,
  now: Date = new Date()
): Promise<Reminder> {
  return db.transaction('rw', db.reminders, async () => {
    const existing = await db.reminders.get(id);
    if (!existing) {
      throw new Error(`Reminder not found: ${id}`);
    }

    const flags = quadrantFlags(target);
    const quadrantSortOrder = await nextQuadrantSortOrder(target, existing.id);

    const updated: Reminder = {
      ...existing,
      ...flags,
      quadrantSortOrder,
      updatedAt: now.toISOString(),
    };

    await db.reminders.put(updated);
    return updated;
  });
}

export async function softDeleteReminder(id: string, now: Date = new Date()): Promise<void> {
  await db.transaction('rw', db.reminders, async () => {
    const existing = await db.reminders.get(id);
    if (!existing) return;

    const nowIso = now.toISOString();
    await db.reminders.put({
      ...existing,
      deletedAt: nowIso,
      updatedAt: nowIso,
    });
  });
}

export async function createList(
  input: { title: string; colorHex: string; iconName: string },
  now: Date = new Date()
): Promise<TaskList> {
  return db.transaction('rw', db.lists, async () => {
    const activeLists = await db.lists.filter((l) => !l.deletedAt).toArray();
    const sortOrder =
      activeLists.length === 0 ? 0 : Math.max(...activeLists.map((l) => l.sortOrder)) + 1;

    const list: TaskList = {
      id: crypto.randomUUID(),
      title: input.title,
      colorHex: input.colorHex,
      iconName: input.iconName,
      sortOrder,
      isDefault: false,
      updatedAt: now.toISOString(),
    };

    await db.lists.put(list);
    return list;
  });
}

export async function updateList(
  id: string,
  patch: Partial<TaskList>,
  now: Date = new Date()
): Promise<TaskList> {
  return db.transaction('rw', db.lists, async () => {
    const existing = await db.lists.get(id);
    if (!existing) {
      throw new Error(`List not found: ${id}`);
    }

    const updated: TaskList = {
      ...existing,
      ...patch,
      id: existing.id,
      updatedAt: now.toISOString(),
    };

    await db.lists.put(updated);
    return updated;
  });
}

export async function softDeleteList(listId: string, now: Date = new Date()): Promise<number> {
  return db.transaction('rw', db.lists, db.reminders, async () => {
    const list = await db.lists.get(listId);
    if (!list) {
      throw new Error(`List not found: ${listId}`);
    }
    if (list.isDefault || list.title === 'Cá nhân') {
      throw new Error('Không thể xóa danh sách mặc định "Cá nhân"');
    }

    const nowIso = now.toISOString();
    await db.lists.put({
      ...list,
      deletedAt: nowIso,
      updatedAt: nowIso,
    });

    const reminders = await db.reminders
      .where('listId')
      .equals(listId)
      .filter((r) => !r.deletedAt)
      .toArray();

    if (reminders.length > 0) {
      await db.reminders.bulkPut(
        reminders.map((r) => ({
          ...r,
          deletedAt: nowIso,
          updatedAt: nowIso,
        }))
      );
    }

    return reminders.length;
  });
}

export async function createNoteDocument(
  input: Partial<NoteDocument> & { title: string; kind: NoteDocument['kind'] },
  now: Date = new Date()
): Promise<NoteDocument> {
  return db.transaction('rw', db.notes, async () => {
    const nowIso = now.toISOString();
    const rows = input.rows ? [...input.rows] : [];
    const doc: NoteDocument = {
      id: input.id ?? crypto.randomUUID(),
      kind: input.kind,
      title: input.title.trim() || 'Không tiêu đề',
      content: input.content ?? '',
      fileName: input.fileName,
      headers: input.headers ? [...input.headers] : [],
      rows,
      rowCount: input.rowCount ?? rows.length,
      source: input.source ?? 'app',
      syncedAt: input.syncedAt,
      updatedAt: input.updatedAt ?? nowIso,
      deletedAt: input.deletedAt,
    };
    await db.notes.put(doc);
    return doc;
  });
}

export async function updateNoteDocument(
  id: string,
  patch: Partial<NoteDocument>,
  now: Date = new Date()
): Promise<NoteDocument> {
  return db.transaction('rw', db.notes, async () => {
    const existing = await db.notes.get(id);
    if (!existing) {
      throw new Error(`NoteDocument not found: ${id}`);
    }
    const rows = patch.rows ? [...patch.rows] : existing.rows;
    const updated: NoteDocument = {
      ...existing,
      ...patch,
      id: existing.id,
      headers: patch.headers ? [...patch.headers] : existing.headers,
      rows,
      rowCount: patch.rowCount ?? rows.length,
      updatedAt: now.toISOString(),
    };
    await db.notes.put(updated);
    return updated;
  });
}

export async function softDeleteNoteDocument(
  id: string,
  now: Date = new Date()
): Promise<void> {
  await db.transaction('rw', db.notes, async () => {
    const existing = await db.notes.get(id);
    if (!existing) return;
    const nowIso = now.toISOString();
    await db.notes.put({
      ...existing,
      deletedAt: nowIso,
      updatedAt: nowIso,
    });
  });
}
