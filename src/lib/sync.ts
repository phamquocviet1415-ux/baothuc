import { db, getSetting, setSetting } from '../db/db';
import { computeDueAtIso, getQuadrant, quadrantFlags } from './domain';
import type { AlertOffset, Quadrant, Reminder } from '../types/models';

export interface SyncPayloadItem {
  id: string;
  title: string;
  dueAt: string | null;
  alertOffsets: number[];
  quadrant: Quadrant;
  isCompleted: boolean;
  deletedAt: string | null;
  updatedAt: string;
}

export interface WorkerStatus {
  ok: boolean;
  reachable: boolean;
  authOk: boolean;
  bot?: { ok: boolean; accountName?: string; error?: string };
  webhook?: { ok: boolean; url?: string; matchesWorker?: boolean };
  linked?: { ok: boolean; chatId?: string; displayName?: string; linkedAt?: string };
  pending?: number;
  failedCount?: number;
  failedAlerts?: Array<{ id: string; title: string; lastError: string; notifyAt: string }>;
  next?: { title: string; notifyAt: string; offsetMin: number } | null;
  lastSend?: { at?: string; ok?: boolean; error?: string };
  lastCronAt?: string;
  morningSummary?: boolean;
  goodDayAlert?: boolean;
}

interface WorkerConfig {
  baseUrl: string;
  appSecret: string;
}

const CACHED_STATUS_KEY = 'cachedWorkerStatus';
const MISSING_CONFIG_ERROR = 'Chưa cấu hình URL Worker hoặc APP_SECRET';

async function getWorkerConfig(): Promise<WorkerConfig | null> {
  const [rawUrl, rawSecret] = await Promise.all([
    getSetting('apiBaseUrl'),
    getSetting('appSecret'),
  ]);
  const baseUrl = rawUrl?.trim().replace(/\/+$/, '') ?? '';
  const appSecret = rawSecret?.trim() ?? '';
  if (!baseUrl || !appSecret) {
    return null;
  }
  return { baseUrl, appSecret };
}

function authHeaders(appSecret: string, hasJsonBody: boolean): Record<string, string> {
  return hasJsonBody
    ? {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${appSecret}`,
      }
    : {
        Authorization: `Bearer ${appSecret}`,
      };
}

/**
 * Selects reminders that have not been synced since their last change and either
 * carry a dueDate or were previously synced (so cancellations/deletions propagate).
 */
export function collectUnsyncedPayloads(reminders: Reminder[]): SyncPayloadItem[] {
  return reminders
    .filter(
      (r) =>
        (!r.syncedAt || r.updatedAt > r.syncedAt) &&
        (Boolean(r.dueDate) || Boolean(r.syncedAt))
    )
    .map((r) => ({
      id: r.id,
      title: r.title,
      dueAt: r.dueDate ? computeDueAtIso(r.dueDate, r.hasTime) : null,
      alertOffsets: [...(r.alertOffsets ?? [0])],
      quadrant: getQuadrant(r),
      isCompleted: r.isCompleted,
      deletedAt: r.deletedAt ?? null,
      updatedAt: r.updatedAt,
    }));
}

/** Pushes unsynced scheduled/previously-synced reminders to the Worker API and pulls remote reminders created via Zalo Bot. */
export async function syncPendingReminders(
  fetchImpl: typeof fetch = fetch
): Promise<{ synced: number; skipped: boolean }> {
  const config = await getWorkerConfig();
  if (!config) {
    return { synced: 0, skipped: true };
  }

  let synced = 0;

  const allReminders = await db.reminders.toArray();
  const items = collectUnsyncedPayloads(allReminders);

  if (items.length > 0) {
    try {
      const res = await fetchImpl(`${config.baseUrl}/api/reminders`, {
        method: 'PUT',
        headers: authHeaders(config.appSecret, true),
        body: JSON.stringify({ items }),
      });

      if (res.ok) {
        await db.transaction('rw', db.reminders, async () => {
          const currentRows = await db.reminders.bulkGet(items.map((item) => item.id));
          const toUpdate: Reminder[] = [];

          for (let i = 0; i < items.length; i += 1) {
            const current = currentRows[i];
            const pushed = items[i];
            // Only mark synced if no newer local edit happened while the request was in flight.
            if (current && current.updatedAt === pushed.updatedAt) {
              toUpdate.push({ ...current, syncedAt: pushed.updatedAt });
            }
          }

          if (toUpdate.length > 0) {
            await db.reminders.bulkPut(toUpdate);
          }
        });
        synced = items.length;
      }
    } catch {
      return { synced: 0, skipped: false };
    }
  } else {
    return { synced: 0, skipped: false };
  }

  return { synced, skipped: false };
}

/** Pulls remote reminders (such as quick reminders created by messaging the Zalo Bot) into local Dexie. */
export async function pullRemoteReminders(
  fetchImpl: typeof fetch = fetch
): Promise<{ pulled: number; skipped: boolean }> {
  const config = await getWorkerConfig();
  if (!config) {
    return { pulled: 0, skipped: true };
  }

  let pulled = 0;
  try {
    const getRes = await fetchImpl(`${config.baseUrl}/api/reminders`, {
      headers: authHeaders(config.appSecret, false),
    });

    if (getRes.ok && typeof getRes.json === 'function') {
      const parsedBody = (await getRes.json()) as {
        ok?: boolean;
        items?: SyncPayloadItem[];
      };
      const remoteItems = Array.isArray(parsedBody?.items) ? parsedBody.items : [];

      if (remoteItems.length > 0) {
        await db.transaction('rw', db.reminders, db.lists, async () => {
          const activeLists = await db.lists.filter((l) => !l.deletedAt).toArray();
          const defaultList = activeLists.find((l) => l.isDefault) ?? activeLists[0];
          const defaultListId = defaultList?.id ?? 'default';

          for (const rem of remoteItems) {
            if (!rem || !rem.id || rem.id.startsWith('test-')) continue;
            const local = await db.reminders.get(rem.id);
            if (!local) {
              if (rem.deletedAt) continue;
              const flags = quadrantFlags(rem.quadrant ?? 'Q4');
              const validOffsets = Array.isArray(rem.alertOffsets)
                ? rem.alertOffsets.filter(
                    (o): o is AlertOffset => o === 0 || o === 30 || o === 60
                  )
                : ([0] as AlertOffset[]);

              await db.reminders.put({
                id: rem.id,
                listId: defaultListId,
                title: rem.title,
                notes: 'Tạo nhanh từ Zalo Bot',
                dueDate: rem.dueAt ?? undefined,
                hasTime: Boolean(rem.dueAt),
                isCompleted: Boolean(rem.isCompleted),
                completedAt: rem.isCompleted ? rem.updatedAt : undefined,
                isImportant: flags.isImportant,
                isUrgent: flags.isUrgent,
                quadrantSortOrder: 0,
                alertOffsets: validOffsets,
                syncedAt: rem.updatedAt,
                updatedAt: rem.updatedAt,
                deletedAt: rem.deletedAt ?? undefined,
              });
              pulled += 1;
            } else if (rem.updatedAt > local.updatedAt) {
              const flags = quadrantFlags(rem.quadrant ?? getQuadrant(local));
              await db.reminders.put({
                ...local,
                title: rem.title,
                dueDate: rem.dueAt ?? local.dueDate,
                isCompleted: Boolean(rem.isCompleted),
                isImportant: flags.isImportant,
                isUrgent: flags.isUrgent,
                deletedAt: rem.deletedAt ?? local.deletedAt,
                syncedAt: rem.updatedAt,
                updatedAt: rem.updatedAt,
              });
              pulled += 1;
            }
          }
        });
      }
    }
  } catch {
    // Ignore pull error when offline
  }

  return { pulled, skipped: false };
}

/** Fetches current Worker + Zalo Bot diagnostics, caching successful responses offline. */
export async function fetchWorkerStatus(
  fetchImpl: typeof fetch = fetch
): Promise<WorkerStatus> {
  const config = await getWorkerConfig();
  if (!config) {
    return { ok: false, reachable: false, authOk: false };
  }

  let res: Response;
  try {
    res = await fetchImpl(`${config.baseUrl}/api/status`, {
      headers: authHeaders(config.appSecret, false),
    });
  } catch {
    const cached = await getSetting(CACHED_STATUS_KEY);
    if (cached) {
      try {
        const parsed = JSON.parse(cached) as WorkerStatus;
        return { ...parsed, ok: false, reachable: false };
      } catch {
        // Ignore malformed cache and return default offline status.
      }
    }
    return { ok: false, reachable: false, authOk: false };
  }

  if (res.status === 401 || res.status === 403) {
    return { ok: false, reachable: true, authOk: false };
  }

  if (!res.ok) {
    return { ok: false, reachable: false, authOk: false };
  }

  let data: Partial<WorkerStatus>;
  try {
    const parsed: unknown = await res.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, reachable: false, authOk: false };
    }
    data = parsed as Partial<WorkerStatus>;
  } catch {
    return { ok: false, reachable: false, authOk: false };
  }

  const status: WorkerStatus = {
    ok: true,
    ...data,
    reachable: true,
    authOk: true,
  };
  await setSetting(CACHED_STATUS_KEY, JSON.stringify(status));
  return status;
}

async function callWorkerJson<T extends { ok: boolean; error?: string }>(
  path: string,
  method: 'POST' | 'PUT',
  fetchImpl: typeof fetch,
  body?: unknown
): Promise<T> {
  const config = await getWorkerConfig();
  if (!config) {
    return { ok: false, error: MISSING_CONFIG_ERROR } as T;
  }

  const hasBody = body !== undefined;
  let res: Response;
  try {
    res = await fetchImpl(`${config.baseUrl}${path}`, {
      method,
      headers: authHeaders(config.appSecret, hasBody),
      ...(hasBody ? { body: JSON.stringify(body) } : {}),
    });
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Lỗi kết nối Worker',
    } as T;
  }

  let data: Record<string, unknown> | null = null;
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    data = null;
  }

  if (!res.ok) {
    const errorMessage =
      typeof data?.error === 'string' && data.error ? data.error : `HTTP ${res.status}`;
    return {
      ...(data ?? {}),
      ok: false,
      error: errorMessage,
    } as T;
  }

  return {
    ok: true,
    ...(data ?? {}),
  } as T;
}

/** Triggers webhook registration/verification on the Worker (`POST /api/setup`). */
export function callSetupWebhook(fetchImpl: typeof fetch = fetch): Promise<{
  ok: boolean;
  verification?: { ok: boolean; url?: string; outcome?: string; hint?: string };
  error?: string;
}> {
  return callWorkerJson('/api/setup', 'POST', fetchImpl);
}

/** Sends an immediate Zalo test message via the Worker (`POST /api/test`). */
export function callSendTest(
  text?: string,
  fetchImpl: typeof fetch = fetch
): Promise<{
  ok: boolean;
  sentAt?: string;
  zaloResponse?: unknown;
  error?: string;
}> {
  return callWorkerJson('/api/test', 'POST', fetchImpl, { text });
}

/** Schedules a 1-minute end-to-end cron test reminder (`POST /api/test-scheduled`). */
export function callTestScheduled(fetchImpl: typeof fetch = fetch): Promise<{
  ok: boolean;
  dueAt?: string;
  error?: string;
}> {
  return callWorkerJson('/api/test-scheduled', 'POST', fetchImpl);
}

/** Unlinks the currently paired Zalo chat on the Worker (`POST /api/unlink`). */
export function callUnlink(fetchImpl: typeof fetch = fetch): Promise<{
  ok: boolean;
  error?: string;
}> {
  return callWorkerJson('/api/unlink', 'POST', fetchImpl);
}

/** Sends a sample good-day (Thông Thư) reminder to the linked Zalo chat (`POST /api/test-good-day`). */
export function callSendGoodDayTest(fetchImpl: typeof fetch = fetch): Promise<{
  ok: boolean;
  date?: string;
  error?: string;
}> {
  return callWorkerJson('/api/test-good-day', 'POST', fetchImpl);
}

/** Updates remote Worker settings such as the morning summary and good-day toggles (`PUT /api/settings`). */
export function callUpdateRemoteSettings(
  patch: { morningSummary?: boolean; goodDayAlert?: boolean },
  fetchImpl: typeof fetch = fetch
): Promise<{
  ok: boolean;
  morningSummary?: boolean;
  goodDayAlert?: boolean;
  error?: string;
}> {
  return callWorkerJson('/api/settings', 'PUT', fetchImpl, patch);
}
