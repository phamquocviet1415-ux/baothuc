import type {
  AlertOffset,
  AlertRow,
  AlertStatus,
  D1DatabaseLike,
  DiagnosticsSummary,
  NoteRow,
  NoteSyncPayloadItem,
  ReminderRow,
  SyncPayloadItem,
  TodayReminderSummary,
  UpcomingAlertSummary,
} from './types';

const VALID_OFFSETS = new Set<number>([60, 30, 0]);
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

export interface WorkerStore {
  getReminder(id: string): Promise<ReminderRow | null>;
  upsertReminderRow(row: ReminderRow): Promise<void>;
  listReminders(): Promise<ReminderRow[]>;
  listAlertsForReminder(reminderId: string): Promise<AlertRow[]>;
  getAlert(alertId: string): Promise<AlertRow | null>;
  upsertAlertRow(row: AlertRow): Promise<void>;
  deleteAlertsForReminderNotInOffsets(reminderId: string, keepOffsets: number[]): Promise<void>;
  skipPendingAlertsForReminder(reminderId: string): Promise<void>;
  markAlertStatus(alertId: string, status: AlertStatus, notifiedAt?: string | null): Promise<void>;

  getSetting(key: string): Promise<string | null>;
  setSetting(key: string, value: string): Promise<void>;
  deleteSetting(key: string): Promise<void>;

  listDuePendingAlerts(nowIso: string): Promise<
    Array<
      AlertRow & {
        title: string;
        due_at: string | null;
        quadrant: ReminderRow['quadrant'];
      }
    >
  >;
  claimAlertForSending(alertId: string, claimedAtIso?: string): Promise<boolean>;
  releaseStuckSendingAlerts(staleBeforeIso: string): Promise<number>;
  recordAlertResult(
    alertId: string,
    result: { status: AlertStatus; notifiedAt?: string | null; lastError?: string | null }
  ): Promise<void>;
  deleteReminderAndAlerts(reminderId: string): Promise<void>;
  getDiagnosticsSummary(): Promise<DiagnosticsSummary>;
  listUpcomingPendingAlerts(limit?: number): Promise<UpcomingAlertSummary[]>;
  listTodayIncompleteReminders(vnDateKey: string): Promise<TodayReminderSummary[]>;

  getNote(id: string): Promise<NoteRow | null>;
  upsertNoteRow(row: NoteRow): Promise<void>;
  listNotes(includeDeleted?: boolean): Promise<NoteRow[]>;
}

function getEndOfVnDayIso(vnDateKey: string): string {
  const [y, m, d] = vnDateKey.split('-').map(Number);
  const endUtcMs = Date.UTC(y, m - 1, d + 1, 0, 0, 0, 0) - VN_OFFSET_MS;
  return new Date(endUtcMs).toISOString();
}

function normalizeOffsets(rawOffsets: number[]): AlertOffset[] {
  const seen = new Set<AlertOffset>();
  for (const offset of rawOffsets) {
    if (VALID_OFFSETS.has(offset)) {
      seen.add(offset as AlertOffset);
    }
  }
  return Array.from(seen);
}

/**
 * Upserts reminder rows and regenerates multi-offset (60/30/0) alert rows,
 * skipping stale updates and preserving already-sent alerts when notify_at is unchanged.
 */
export async function upsertReminderBatch(
  store: WorkerStore,
  items: SyncPayloadItem[],
  nowIso: string
): Promise<number> {
  const nowMs = new Date(nowIso).getTime();
  let upserted = 0;

  for (const item of items) {
    const existing = await store.getReminder(item.id);
    if (existing && existing.updated_at > item.updatedAt) {
      continue;
    }

    await store.upsertReminderRow({
      id: item.id,
      title: item.title,
      due_at: item.dueAt,
      quadrant: item.quadrant,
      is_completed: item.isCompleted ? 1 : 0,
      deleted_at: item.deletedAt,
      updated_at: item.updatedAt,
    });
    upserted += 1;

    if (!item.dueAt || item.isCompleted || item.deletedAt) {
      await store.skipPendingAlertsForReminder(item.id);
      continue;
    }

    const dueMs = new Date(item.dueAt).getTime();
    if (Number.isNaN(dueMs)) {
      await store.skipPendingAlertsForReminder(item.id);
      continue;
    }

    const offsets = normalizeOffsets(item.alertOffsets);
    await store.deleteAlertsForReminderNotInOffsets(item.id, offsets);

    for (const offset of offsets) {
      const notifyAtMs = dueMs - offset * 60_000;
      const notifyAt = new Date(notifyAtMs).toISOString();
      const alertId = `${item.id}:${offset}`;
      const existingAlert = await store.getAlert(alertId);

      if (
        existingAlert &&
        existingAlert.notify_at === notifyAt &&
        (existingAlert.status === 'sent' ||
          existingAlert.status === 'sending' ||
          existingAlert.status === 'failed')
      ) {
        continue;
      }

      const status: AlertStatus = offset > 0 && notifyAtMs < nowMs ? 'skipped' : 'pending';
      await store.upsertAlertRow({
        id: alertId,
        reminder_id: item.id,
        offset_min: offset,
        notify_at: notifyAt,
        notified_at: null,
        status,
        attempts: 0,
        last_error: null,
      });
    }
  }

  return upserted;
}

export async function upsertNoteBatch(
  store: WorkerStore,
  items: NoteSyncPayloadItem[]
): Promise<number> {
  let upserted = 0;
  for (const item of items) {
    const existing = await store.getNote(item.id);
    if (existing && existing.updated_at > item.updatedAt) {
      continue;
    }
    const rows = Array.isArray(item.rows) ? item.rows : [];
    const headers = Array.isArray(item.headers) ? item.headers : [];
    await store.upsertNoteRow({
      id: item.id,
      kind: item.kind === 'excel' ? 'excel' : 'note',
      title: String(item.title ?? '').trim() || 'Không tiêu đề',
      content: String(item.content ?? ''),
      file_name: item.fileName ?? null,
      headers_json: JSON.stringify(headers),
      rows_json: JSON.stringify(rows),
      row_count: typeof item.rowCount === 'number' ? item.rowCount : rows.length,
      source: item.source ?? 'app',
      deleted_at: item.deletedAt ?? null,
      updated_at: item.updatedAt,
    });
    upserted += 1;
  }
  return upserted;
}

export interface SearchNotesHit {
  docId: string;
  kind: 'note' | 'excel';
  title: string;
  snippet: string;
}

export async function searchNotesAndExcel(
  store: WorkerStore,
  rawQuery: string,
  maxHits = 12
): Promise<SearchNotesHit[]> {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return [];
  const tokens = q.split(/\s+/).filter(Boolean);
  const docs = await store.listNotes(false);
  const hits: SearchNotesHit[] = [];

  for (const doc of docs) {
    if (hits.length >= maxHits) break;

    if (doc.kind === 'note') {
      const haystack = `${doc.title}\n${doc.content}`.toLowerCase();
      if (tokens.every((t) => haystack.includes(t))) {
        const preview = doc.content.trim().slice(0, 180);
        hits.push({
          docId: doc.id,
          kind: 'note',
          title: doc.title,
          snippet: preview || '(Ghi chú trống)',
        });
      }
      continue;
    }

    // Excel rows search
    let rows: Array<Record<string, string>> = [];
    try {
      rows = JSON.parse(doc.rows_json) as Array<Record<string, string>>;
    } catch {
      rows = [];
    }

    const titleLower = `${doc.title} ${doc.file_name ?? ''}`.toLowerCase();
    for (let idx = 0; idx < rows.length; idx++) {
      if (hits.length >= maxHits) break;
      const row = rows[idx];
      const entries = Object.entries(row).filter(([, v]) => String(v).trim() !== '');
      const rowText = `${titleLower} ` + entries.map(([k, v]) => `${k} ${v}`).join(' ').toLowerCase();
      if (tokens.every((t) => rowText.includes(t))) {
        const formattedPairs = entries.map(([k, v]) => `${k}: ${v}`).join(' | ');
        hits.push({
          docId: doc.id,
          kind: 'excel',
          title: `${doc.title} (Dòng ${idx + 1})`,
          snippet: formattedPairs.slice(0, 240),
        });
      }
    }
  }

  return hits;
}

/** Creates an in-memory WorkerStore with SQL-equivalent semantics for unit tests. */
export function createInMemoryWorkerStore(): WorkerStore {
  const reminders = new Map<string, ReminderRow>();
  const alerts = new Map<string, AlertRow>();
  const settings = new Map<string, string>();
  const notes = new Map<string, NoteRow>();

  return {
    async getReminder(id) {
      const row = reminders.get(id);
      return row ? { ...row } : null;
    },

    async upsertReminderRow(row) {
      reminders.set(row.id, { ...row });
    },

    async listReminders() {
      return Array.from(reminders.values())
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
        .map((r) => ({ ...r }));
    },

    async listAlertsForReminder(reminderId) {
      return Array.from(alerts.values())
        .filter((a) => a.reminder_id === reminderId)
        .sort((a, b) => a.offset_min - b.offset_min)
        .map((a) => ({ ...a }));
    },

    async getAlert(alertId) {
      const row = alerts.get(alertId);
      return row ? { ...row } : null;
    },

    async upsertAlertRow(row) {
      alerts.set(row.id, { ...row });
    },

    async deleteAlertsForReminderNotInOffsets(reminderId, keepOffsets) {
      const keep = new Set(keepOffsets);
      for (const [id, alert] of alerts.entries()) {
        if (alert.reminder_id === reminderId && !keep.has(alert.offset_min)) {
          alerts.delete(id);
        }
      }
    },

    async skipPendingAlertsForReminder(reminderId) {
      for (const [id, alert] of alerts.entries()) {
        if (
          alert.reminder_id === reminderId &&
          (alert.status === 'pending' || alert.status === 'sending')
        ) {
          alerts.set(id, { ...alert, status: 'skipped', notified_at: null });
        }
      }
    },

    async markAlertStatus(alertId, status, notifiedAt = null) {
      const alert = alerts.get(alertId);
      if (!alert) return;
      alerts.set(alertId, {
        ...alert,
        status,
        notified_at: notifiedAt ?? alert.notified_at,
      });
    },

    async getSetting(key) {
      return settings.get(key) ?? null;
    },

    async setSetting(key, value) {
      settings.set(key, value);
    },

    async deleteSetting(key) {
      settings.delete(key);
    },

    async listDuePendingAlerts(nowIso) {
      const due = [];
      for (const alert of alerts.values()) {
        if (alert.status !== 'pending' || alert.notify_at > nowIso) continue;
        const reminder = reminders.get(alert.reminder_id);
        if (!reminder || reminder.is_completed !== 0 || reminder.deleted_at !== null) continue;
        due.push({
          ...alert,
          title: reminder.title,
          due_at: reminder.due_at,
          quadrant: reminder.quadrant,
        });
      }
      return due.sort((a, b) => a.notify_at.localeCompare(b.notify_at));
    },

    async claimAlertForSending(alertId, claimedAtIso = new Date().toISOString()) {
      const alert = alerts.get(alertId);
      if (!alert || alert.status !== 'pending') return false;
      alerts.set(alertId, {
        ...alert,
        status: 'sending',
        attempts: alert.attempts + 1,
        notified_at: claimedAtIso,
      });
      return true;
    },

    async releaseStuckSendingAlerts(staleBeforeIso) {
      let released = 0;
      for (const [id, alert] of alerts.entries()) {
        if (
          alert.status === 'sending' &&
          (alert.notified_at === null || alert.notified_at <= staleBeforeIso)
        ) {
          alerts.set(id, { ...alert, status: 'pending', notified_at: null });
          released += 1;
        }
      }
      return released;
    },

    async recordAlertResult(alertId, result) {
      const alert = alerts.get(alertId);
      if (!alert) return;
      alerts.set(alertId, {
        ...alert,
        status: result.status,
        notified_at: result.notifiedAt === undefined ? alert.notified_at : result.notifiedAt,
        last_error: result.lastError === undefined ? alert.last_error : result.lastError,
      });
    },

    async deleteReminderAndAlerts(reminderId) {
      reminders.delete(reminderId);
      for (const [id, alert] of alerts.entries()) {
        if (alert.reminder_id === reminderId) {
          alerts.delete(id);
        }
      }
    },

    async getDiagnosticsSummary() {
      const pendingList: Array<{ title: string; notifyAt: string; offsetMin: number }> = [];
      const failedList: Array<{ id: string; title: string; lastError: string; notifyAt: string }> = [];

      for (const alert of alerts.values()) {
        const reminder = reminders.get(alert.reminder_id);
        if (!reminder || reminder.deleted_at !== null) continue;
        if (alert.status === 'pending' && reminder.is_completed === 0) {
          pendingList.push({
            title: reminder.title,
            notifyAt: alert.notify_at,
            offsetMin: alert.offset_min,
          });
        } else if (alert.status === 'failed') {
          failedList.push({
            id: alert.id,
            title: reminder.title,
            lastError: alert.last_error ?? 'Lỗi không xác định',
            notifyAt: alert.notify_at,
          });
        }
      }

      pendingList.sort((a, b) => a.notifyAt.localeCompare(b.notifyAt));
      failedList.sort((a, b) => b.notifyAt.localeCompare(a.notifyAt));

      return {
        pending: pendingList.length,
        failedCount: failedList.length,
        failedAlerts: failedList.slice(0, 20),
        next: pendingList[0] ?? null,
      };
    },

    async listUpcomingPendingAlerts(limit = 3) {
      const pendingList: UpcomingAlertSummary[] = [];
      for (const alert of alerts.values()) {
        if (alert.status !== 'pending') continue;
        const reminder = reminders.get(alert.reminder_id);
        if (!reminder || reminder.is_completed !== 0 || reminder.deleted_at !== null) continue;
        pendingList.push({
          title: reminder.title,
          notifyAt: alert.notify_at,
          offsetMin: alert.offset_min,
        });
      }
      pendingList.sort((a, b) => a.notifyAt.localeCompare(b.notifyAt));
      return pendingList.slice(0, limit);
    },

    async listTodayIncompleteReminders(vnDateKey) {
      const endOfDayIso = getEndOfVnDayIso(vnDateKey);
      const rows: TodayReminderSummary[] = [];
      for (const reminder of reminders.values()) {
        if (
          reminder.is_completed === 0 &&
          reminder.deleted_at === null &&
          reminder.due_at !== null &&
          reminder.due_at < endOfDayIso
        ) {
          rows.push({
            id: reminder.id,
            title: reminder.title,
            due_at: reminder.due_at,
            quadrant: reminder.quadrant,
          });
        }
      }
      return rows.sort((a, b) => a.due_at.localeCompare(b.due_at));
    },

    async getNote(id) {
      const row = notes.get(id);
      return row ? { ...row } : null;
    },

    async upsertNoteRow(row) {
      notes.set(row.id, { ...row });
    },

    async listNotes(includeDeleted = false) {
      return Array.from(notes.values())
        .filter((n) => (includeDeleted ? true : n.deleted_at === null))
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
        .map((n) => ({ ...n }));
    },
  };
}

/** Creates a WorkerStore backed by Cloudflare D1. */
export function createD1WorkerStore(db: D1DatabaseLike): WorkerStore {
  return {
    async getReminder(id) {
      return db
        .prepare(
          'SELECT id, title, due_at, quadrant, is_completed, deleted_at, updated_at FROM reminders WHERE id = ?'
        )
        .bind(id)
        .first<ReminderRow>();
    },

    async listReminders() {
      const res = await db
        .prepare(
          'SELECT id, title, due_at, quadrant, is_completed, deleted_at, updated_at FROM reminders ORDER BY updated_at DESC LIMIT 300'
        )
        .all<ReminderRow>();
      return res.results;
    },

    async upsertReminderRow(row) {
      await db
        .prepare(
          `INSERT INTO reminders (id, title, due_at, quadrant, is_completed, deleted_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             title = excluded.title,
             due_at = excluded.due_at,
             quadrant = excluded.quadrant,
             is_completed = excluded.is_completed,
             deleted_at = excluded.deleted_at,
             updated_at = excluded.updated_at`
        )
        .bind(
          row.id,
          row.title,
          row.due_at,
          row.quadrant,
          row.is_completed,
          row.deleted_at,
          row.updated_at
        )
        .run();
    },

    async listAlertsForReminder(reminderId) {
      const res = await db
        .prepare(
          `SELECT id, reminder_id, offset_min, notify_at, notified_at, status, attempts, last_error
           FROM alerts WHERE reminder_id = ? ORDER BY offset_min ASC`
        )
        .bind(reminderId)
        .all<AlertRow>();
      return res.results;
    },

    async getAlert(alertId) {
      return db
        .prepare(
          `SELECT id, reminder_id, offset_min, notify_at, notified_at, status, attempts, last_error
           FROM alerts WHERE id = ?`
        )
        .bind(alertId)
        .first<AlertRow>();
    },

    async upsertAlertRow(row) {
      await db
        .prepare(
          `INSERT INTO alerts (id, reminder_id, offset_min, notify_at, notified_at, status, attempts, last_error)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             reminder_id = excluded.reminder_id,
             offset_min = excluded.offset_min,
             notify_at = excluded.notify_at,
             notified_at = excluded.notified_at,
             status = excluded.status,
             attempts = excluded.attempts,
             last_error = excluded.last_error`
        )
        .bind(
          row.id,
          row.reminder_id,
          row.offset_min,
          row.notify_at,
          row.notified_at,
          row.status,
          row.attempts,
          row.last_error
        )
        .run();
    },

    async deleteAlertsForReminderNotInOffsets(reminderId, keepOffsets) {
      if (keepOffsets.length === 0) {
        await db.prepare('DELETE FROM alerts WHERE reminder_id = ?').bind(reminderId).run();
        return;
      }
      const placeholders = keepOffsets.map(() => '?').join(', ');
      await db
        .prepare(
          `DELETE FROM alerts WHERE reminder_id = ? AND offset_min NOT IN (${placeholders})`
        )
        .bind(reminderId, ...keepOffsets)
        .run();
    },

    async skipPendingAlertsForReminder(reminderId) {
      await db
        .prepare(
          `UPDATE alerts SET status = 'skipped', notified_at = NULL
           WHERE reminder_id = ? AND status IN ('pending', 'sending')`
        )
        .bind(reminderId)
        .run();
    },

    async markAlertStatus(alertId, status, notifiedAt = null) {
      await db
        .prepare(
          `UPDATE alerts SET status = ?, notified_at = COALESCE(?, notified_at) WHERE id = ?`
        )
        .bind(status, notifiedAt, alertId)
        .run();
    },

    async getSetting(key) {
      const row = await db
        .prepare('SELECT value FROM settings WHERE key = ?')
        .bind(key)
        .first<{ value: string }>();
      return row?.value ?? null;
    },

    async setSetting(key, value) {
      await db
        .prepare(
          `INSERT INTO settings (key, value) VALUES (?, ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value`
        )
        .bind(key, value)
        .run();
    },

    async deleteSetting(key) {
      await db.prepare('DELETE FROM settings WHERE key = ?').bind(key).run();
    },

    async listDuePendingAlerts(nowIso) {
      const res = await db
        .prepare(
          `SELECT a.id, a.reminder_id, a.offset_min, a.notify_at, a.notified_at, a.status, a.attempts, a.last_error,
                  r.title, r.due_at, r.quadrant
           FROM alerts a
           JOIN reminders r ON r.id = a.reminder_id
           WHERE a.status = 'pending'
             AND a.notify_at <= ?
             AND r.is_completed = 0
             AND r.deleted_at IS NULL
           ORDER BY a.notify_at ASC`
        )
        .bind(nowIso)
        .all<
          AlertRow & {
            title: string;
            due_at: string | null;
            quadrant: ReminderRow['quadrant'];
          }
        >();
      return res.results;
    },

    async claimAlertForSending(alertId, claimedAtIso = new Date().toISOString()) {
      const res = await db
        .prepare(
          `UPDATE alerts
           SET status = 'sending', attempts = attempts + 1, notified_at = ?
           WHERE id = ? AND status = 'pending'`
        )
        .bind(claimedAtIso, alertId)
        .run();
      return (res.meta?.changes ?? 0) > 0;
    },

    async releaseStuckSendingAlerts(staleBeforeIso) {
      const res = await db
        .prepare(
          `UPDATE alerts
           SET status = 'pending', notified_at = NULL
           WHERE status = 'sending' AND (notified_at IS NULL OR notified_at <= ?)`
        )
        .bind(staleBeforeIso)
        .run();
      return res.meta?.changes ?? 0;
    },

    async recordAlertResult(alertId, result) {
      const notifiedAtSql = result.notifiedAt === undefined ? 'notified_at' : '?';
      const lastErrorSql = result.lastError === undefined ? 'last_error' : '?';
      const binds: unknown[] = [result.status];
      if (result.notifiedAt !== undefined) binds.push(result.notifiedAt);
      if (result.lastError !== undefined) binds.push(result.lastError);
      binds.push(alertId);

      await db
        .prepare(
          `UPDATE alerts
           SET status = ?, notified_at = ${notifiedAtSql}, last_error = ${lastErrorSql}
           WHERE id = ?`
        )
        .bind(...binds)
        .run();
    },

    async deleteReminderAndAlerts(reminderId) {
      await db.batch([
        db.prepare('DELETE FROM alerts WHERE reminder_id = ?').bind(reminderId),
        db.prepare('DELETE FROM reminders WHERE id = ?').bind(reminderId),
      ]);
    },

    async getDiagnosticsSummary() {
      const pendingCountRow = await db
        .prepare(
          `SELECT COUNT(*) AS cnt
           FROM alerts a
           JOIN reminders r ON r.id = a.reminder_id
           WHERE a.status = 'pending' AND r.is_completed = 0 AND r.deleted_at IS NULL`
        )
        .first<{ cnt: number }>();

      const failedCountRow = await db
        .prepare(
          `SELECT COUNT(*) AS cnt
           FROM alerts a
           JOIN reminders r ON r.id = a.reminder_id
           WHERE a.status = 'failed' AND r.deleted_at IS NULL`
        )
        .first<{ cnt: number }>();

      const failedRows = await db
        .prepare(
          `SELECT a.id, r.title, COALESCE(a.last_error, 'Lỗi không xác định') AS lastError, a.notify_at AS notifyAt
           FROM alerts a
           JOIN reminders r ON r.id = a.reminder_id
           WHERE a.status = 'failed' AND r.deleted_at IS NULL
           ORDER BY a.notify_at DESC
           LIMIT 20`
        )
        .all<{ id: string; title: string; lastError: string; notifyAt: string }>();

      const nextRow = await db
        .prepare(
          `SELECT r.title, a.notify_at AS notifyAt, a.offset_min AS offsetMin
           FROM alerts a
           JOIN reminders r ON r.id = a.reminder_id
           WHERE a.status = 'pending' AND r.is_completed = 0 AND r.deleted_at IS NULL
           ORDER BY a.notify_at ASC
           LIMIT 1`
        )
        .first<{ title: string; notifyAt: string; offsetMin: number }>();

      return {
        pending: Number(pendingCountRow?.cnt ?? 0),
        failedCount: Number(failedCountRow?.cnt ?? 0),
        failedAlerts: failedRows.results,
        next: nextRow ?? null,
      };
    },

    async listUpcomingPendingAlerts(limit = 3) {
      const res = await db
        .prepare(
          `SELECT r.title, a.notify_at AS notifyAt, a.offset_min AS offsetMin
           FROM alerts a
           JOIN reminders r ON r.id = a.reminder_id
           WHERE a.status = 'pending' AND r.is_completed = 0 AND r.deleted_at IS NULL
           ORDER BY a.notify_at ASC
           LIMIT ?`
        )
        .bind(limit)
        .all<UpcomingAlertSummary>();
      return res.results;
    },

    async listTodayIncompleteReminders(vnDateKey) {
      const endOfDayIso = getEndOfVnDayIso(vnDateKey);
      const res = await db
        .prepare(
          `SELECT id, title, due_at, quadrant
           FROM reminders
           WHERE is_completed = 0
             AND deleted_at IS NULL
             AND due_at IS NOT NULL
             AND due_at < ?
           ORDER BY due_at ASC`
        )
        .bind(endOfDayIso)
        .all<TodayReminderSummary>();
      return res.results;
    },

    async getNote(id) {
      return db
        .prepare(
          `SELECT id, kind, title, content, file_name, headers_json, rows_json, row_count, source, deleted_at, updated_at
           FROM notes WHERE id = ?`
        )
        .bind(id)
        .first<NoteRow>();
    },

    async upsertNoteRow(row) {
      await db
        .prepare(
          `INSERT INTO notes (id, kind, title, content, file_name, headers_json, rows_json, row_count, source, deleted_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             kind = excluded.kind,
             title = excluded.title,
             content = excluded.content,
             file_name = excluded.file_name,
             headers_json = excluded.headers_json,
             rows_json = excluded.rows_json,
             row_count = excluded.row_count,
             source = excluded.source,
             deleted_at = excluded.deleted_at,
             updated_at = excluded.updated_at`
        )
        .bind(
          row.id,
          row.kind,
          row.title,
          row.content,
          row.file_name,
          row.headers_json,
          row.rows_json,
          row.row_count,
          row.source,
          row.deleted_at,
          row.updated_at
        )
        .run();
    },

    async listNotes(includeDeleted = false) {
      const sql = includeDeleted
        ? `SELECT id, kind, title, content, file_name, headers_json, rows_json, row_count, source, deleted_at, updated_at
           FROM notes ORDER BY updated_at DESC LIMIT 200`
        : `SELECT id, kind, title, content, file_name, headers_json, rows_json, row_count, source, deleted_at, updated_at
           FROM notes WHERE deleted_at IS NULL ORDER BY updated_at DESC LIMIT 200`;
      const res = await db.prepare(sql).all<NoteRow>();
      return res.results;
    },
  };
}
