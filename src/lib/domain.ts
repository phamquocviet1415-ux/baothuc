import type { Quadrant, Reminder, RRuleFreq } from '../types/models';

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const AUTO_URGENT_WINDOW_MS = 24 * 60 * 60 * 1000;

const QUADRANT_FLAGS: Record<Quadrant, { isImportant: boolean; isUrgent: boolean }> = {
  Q1: { isImportant: true, isUrgent: true },
  Q2: { isImportant: true, isUrgent: false },
  Q3: { isImportant: false, isUrgent: true },
  Q4: { isImportant: false, isUrgent: false },
};

/** Maps importance and urgency flags to an Eisenhower quadrant (Q1..Q4). */
export function getQuadrant(r: Pick<Reminder, 'isImportant' | 'isUrgent'>): Quadrant {
  if (r.isImportant && r.isUrgent) return 'Q1';
  if (r.isImportant) return 'Q2';
  if (r.isUrgent) return 'Q3';
  return 'Q4';
}

/** Returns the importance and urgency flags corresponding to a quadrant. */
export function quadrantFlags(q: Quadrant): { isImportant: boolean; isUrgent: boolean } {
  return { ...QUADRANT_FLAGS[q] };
}

/** Returns true when a due date is overdue or within the next 24 hours. */
export function shouldAutoUrgent(dueDateIso: string | undefined, now: Date = new Date()): boolean {
  if (!dueDateIso) return false;
  const dueMs = new Date(dueDateIso).getTime();
  if (Number.isNaN(dueMs)) return false;
  return dueMs - now.getTime() <= AUTO_URGENT_WINDOW_MS;
}

/** Formats an ISO timestamp as a YYYY-MM-DD calendar key in Asia/Ho_Chi_Minh (+07:00). */
export function toVnDateKey(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(`Invalid ISO timestamp: ${iso}`);
  }
  const vn = new Date(parsed.getTime() + VN_OFFSET_MS);
  const year = vn.getUTCFullYear();
  const month = String(vn.getUTCMonth() + 1).padStart(2, '0');
  const day = String(vn.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Computes the effective UTC ISO trigger instant for a reminder.
 * All-day tasks (hasTime = false) anchor to 08:00 Asia/Ho_Chi_Minh (01:00 UTC).
 */
export function computeDueAtIso(dueDateIso: string | undefined, hasTime: boolean): string | null {
  if (!dueDateIso) return null;
  const parsed = new Date(dueDateIso);
  if (Number.isNaN(parsed.getTime())) return null;
  if (hasTime) return parsed.toISOString();

  const dateKey = toVnDateKey(dueDateIso);
  return new Date(`${dateKey}T08:00:00+07:00`).toISOString();
}

function advanceOnceVn(vnMs: number, rrule: RRuleFreq): number {
  const vn = new Date(vnMs);
  const year = vn.getUTCFullYear();
  const month = vn.getUTCMonth();
  const day = vn.getUTCDate();
  const hours = vn.getUTCHours();
  const minutes = vn.getUTCMinutes();
  const seconds = vn.getUTCSeconds();
  const ms = vn.getUTCMilliseconds();

  if (rrule === 'FREQ=DAILY') {
    return Date.UTC(year, month, day + 1, hours, minutes, seconds, ms);
  }
  if (rrule === 'FREQ=WEEKLY') {
    return Date.UTC(year, month, day + 7, hours, minutes, seconds, ms);
  }

  // Clamp monthly day-of-month to the target month's length (e.g., Jan 31 -> Feb 28).
  const targetMonth = month + 1;
  const daysInTargetMonth = new Date(Date.UTC(year, targetMonth + 1, 0)).getUTCDate();
  const clampedDay = Math.min(day, daysInTargetMonth);
  return Date.UTC(year, targetMonth, clampedDay, hours, minutes, seconds, ms);
}

/**
 * Computes the next due date ISO string in Asia/Ho_Chi_Minh calendar rules,
 * advancing overdue occurrences until the result is strictly after `now`.
 */
export function computeNextDueDate(
  dueDateIso: string,
  rrule: RRuleFreq,
  now: Date = new Date()
): string {
  const parsed = new Date(dueDateIso);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(`Invalid dueDateIso: ${dueDateIso}`);
  }

  const nowMs = now.getTime();
  let candidateVnMs = parsed.getTime() + VN_OFFSET_MS;
  let candidateUtcMs: number;

  do {
    candidateVnMs = advanceOnceVn(candidateVnMs, rrule);
    candidateUtcMs = candidateVnMs - VN_OFFSET_MS;
  } while (candidateUtcMs <= nowMs);

  return new Date(candidateUtcMs).toISOString();
}

type ScheduledReminder = Reminder & { dueDate: string };

function isActiveScheduledReminder(r: Reminder): r is ScheduledReminder {
  return !r.deletedAt && !r.isCompleted && Boolean(r.dueDate);
}

function compareByDueDateAsc(a: ScheduledReminder, b: ScheduledReminder): number {
  return new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime();
}

/**
 * Returns incomplete, non-deleted reminders due today or earlier in Asia/Ho_Chi_Minh,
 * sorted by `dueDate` ascending.
 */
export function filterToday(reminders: Reminder[], now: Date = new Date()): Reminder[] {
  const todayKey = toVnDateKey(now.toISOString());
  return reminders
    .filter(isActiveScheduledReminder)
    .filter((r) => toVnDateKey(r.dueDate) <= todayKey)
    .sort(compareByDueDateAsc);
}

/**
 * Groups incomplete, non-deleted scheduled reminders by VN calendar dateKey (`YYYY-MM-DD`),
 * sorting both date groups and items within each group ascending.
 */
export function groupScheduledByDate(
  reminders: Reminder[]
): Array<{ dateKey: string; items: Reminder[] }> {
  const groups = new Map<string, ScheduledReminder[]>();

  for (const r of reminders) {
    if (!isActiveScheduledReminder(r)) continue;
    const dateKey = toVnDateKey(r.dueDate);
    const list = groups.get(dateKey);
    if (list) {
      list.push(r);
    } else {
      groups.set(dateKey, [r]);
    }
  }

  return Array.from(groups.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([dateKey, items]) => ({
      dateKey,
      items: items.sort(compareByDueDateAsc),
    }));
}

export interface CalendarDayCell {
  day: number;
  dateKey: string;
}

/**
 * Builds a Monday-first (T2..CN) calendar grid for a given year and 1-based month (1..12).
 * Empty leading/trailing weekday slots are represented as `null`.
 */
export function buildMonthCalendarGrid(
  year: number,
  month1Based: number
): Array<CalendarDayCell | null> {
  const firstDayUtc = new Date(Date.UTC(year, month1Based - 1, 1));
  const daysInMonth = new Date(Date.UTC(year, month1Based, 0)).getUTCDate();
  // getUTCDay(): 0 = Sun, 1 = Mon .. 6 = Sat -> convert to Monday-first index (0 = Mon .. 6 = Sun)
  const leadingEmpty = (firstDayUtc.getUTCDay() + 6) % 7;

  const cells: Array<CalendarDayCell | null> = [];
  for (let i = 0; i < leadingEmpty; i++) {
    cells.push(null);
  }

  const monthStr = String(month1Based).padStart(2, '0');
  for (let day = 1; day <= daysInMonth; day++) {
    const dayStr = String(day).padStart(2, '0');
    cells.push({
      day,
      dateKey: `${year}-${monthStr}-${dayStr}`,
    });
  }

  while (cells.length % 7 !== 0) {
    cells.push(null);
  }

  return cells;
}
