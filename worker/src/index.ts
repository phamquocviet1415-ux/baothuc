import {
  createD1WorkerStore,
  upsertReminderBatch,
  type WorkerStore,
} from './storage';
import type { Quadrant, SyncPayloadItem, WorkerEnv } from './types';
import { callZaloApi, classifyZaloError, formatAlertMessage } from './zalo';
import { parseVietnameseQuickAdd } from '../../src/lib/vnParser';
import { computeDueAtIso, getQuadrant, shouldAutoUrgent } from '../../src/lib/domain';
import {
  addDays,
  dayFor,
  findGoodDays,
  formatDayDetail,
  formatEveningGoodDay,
  formatGoodDayList,
  formatMorningLines,
  parseLichArg,
  vnNow,
} from './goodDays';

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const STALE_SENDING_MS = 5 * 60_000;
const MAX_ALERT_AGE_MS = 24 * 3600_000;
const UNLINKED_ERROR = 'Chưa liên kết tài khoản Zalo. Hãy nhắn tin bất kỳ cho Bot trên Zalo trước.';

interface ZaloWebhookBody {
  event_name?: string;
  message?: {
    chat?: { id?: string | number };
    from?: { display_name?: string };
    text?: string;
  };
}

interface ZaloSetWebhookResult {
  verification?: {
    ok?: boolean;
    url?: string;
    outcome?: string;
    hint?: string;
  };
}

function buildCorsHeaders(env: WorkerEnv): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN || '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  };
}

function jsonResponse(body: unknown, status: number, env: WorkerEnv): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...buildCorsHeaders(env),
    },
  });
}

async function readJsonBody<T>(req: Request): Promise<T | null> {
  try {
    const raw = await req.text();
    if (!raw.trim()) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function formatZaloError(errorCode?: number, httpStatus?: number, description?: string): string {
  const code = errorCode ?? httpStatus ?? 'ERR';
  return `[${code}] ${description ?? 'Lỗi gửi Zalo'}`;
}

function formatVnShort(iso: string): string {
  const ms = new Date(iso).getTime();
  if (Number.isNaN(ms)) return iso;
  const vn = new Date(ms + VN_OFFSET_MS);
  const hh = String(vn.getUTCHours()).padStart(2, '0');
  const mm = String(vn.getUTCMinutes()).padStart(2, '0');
  const dd = String(vn.getUTCDate()).padStart(2, '0');
  const mo = String(vn.getUTCMonth() + 1).padStart(2, '0');
  return `${hh}:${mm} ${dd}/${mo}`;
}

async function handleZaloWebhook(
  req: Request,
  env: WorkerEnv,
  store: WorkerStore,
  fetchImpl: typeof fetch
): Promise<Response> {
  const secret = req.headers.get('X-Bot-Api-Secret-Token');
  if (!env.ZALO_WEBHOOK_SECRET || secret !== env.ZALO_WEBHOOK_SECRET) {
    return jsonResponse({ ok: false, error: 'Forbidden' }, 403, env);
  }

  const body = await readJsonBody<ZaloWebhookBody>(req);
  const rawChatId = body?.message?.chat?.id;
  if (rawChatId === undefined || rawChatId === null || rawChatId === '') {
    return jsonResponse({ ok: true }, 200, env);
  }

  const chatId = String(rawChatId);
  const displayName = String(body?.message?.from?.display_name || 'Zalo User');
  const text = (typeof body?.message?.text === 'string' ? body.message.text : '').trim();
  const linkedChatId = await store.getSetting('chat_id');

  if (!linkedChatId) {
    await Promise.all([
      store.setSetting('chat_id', chatId),
      store.setSetting('linked_display_name', displayName),
      store.setSetting('linked_at', new Date().toISOString()),
    ]);
    await callZaloApi(
      env.ZALO_BOT_TOKEN,
      'sendMessage',
      {
        chat_id: chatId,
        text: '✅ Đã liên kết với Reminders Eisenhower! Gõ /status để xem lịch nhắc hoặc /test để kiểm tra.',
      },
      fetchImpl
    );
    return jsonResponse({ ok: true, linked: true }, 200, env);
  }

  if (linkedChatId !== chatId) {
    return jsonResponse({ ok: true, ignored: true }, 200, env);
  }

  const lower = text.toLowerCase();
  let replyText =
    '💡 Lệnh hỗ trợ:\n• /nhac <nội dung> (hoặc "nhắc: <nội dung>") để tạo lời nhắc đồng bộ lên App (vd: /nhac Họp nhóm 15h mai !q1)\n• /ngaytot: các ngày tốt sắp tới theo Lịch Thông Thư\n• /lich (hôm nay), /lich mai, /lich 20/12: xem ngày tốt xấu\n• /status (xem lịch nhắc), /test (kiểm tra kết nối)';

  const quickReminderMatch = text.match(
    /^(?:\/nhac|\/remind|\/add|\/todo|nhắc(?:\s+tôi)?\s*:?|nhac(?:\s+toi)?\s*:?|\+)\s+(.+)$/i
  );

  // Also detect natural quick-add messages that contain an explicit quadrant tag (!q1..!q4, !qt, !kc)
  const hasExplicitReminderTag = /(?:^|\s)!(?:q[1-4]|qt|kc)\b/i.test(text);

  // Also check if a plain Vietnamese message contains a recognizable date or time token (e.g. "Họp 15h mai")
  const tentativeParse = !lower.startsWith('/')
    ? parseVietnameseQuickAdd(text, new Date())
    : null;
  const hasNaturalDateTimeAndTitle = Boolean(
    tentativeParse &&
      tentativeParse.dueDate &&
      tentativeParse.cleanTitle.trim().length >= 2
  );

  if (
    quickReminderMatch ||
    (!lower.startsWith('/') && (hasExplicitReminderTag || hasNaturalDateTimeAndTitle))
  ) {
    const rawReminderInput = quickReminderMatch ? quickReminderMatch[1].trim() : text.trim();
    const now = new Date();
    const nowIso = now.toISOString();
    const parsed = parseVietnameseQuickAdd(rawReminderInput, now);
    const title = parsed.cleanTitle.trim() || rawReminderInput;

    const isImportant = parsed.isImportant ?? false;
    const isUrgent =
      parsed.isUrgent ?? (parsed.dueDate ? shouldAutoUrgent(parsed.dueDate, now) : false);
    const quadrant: Quadrant = parsed.quadrant ?? getQuadrant({ isImportant, isUrgent });
    const dueAt = parsed.dueDate ? computeDueAtIso(parsed.dueDate, parsed.hasTime) : null;
    const alertOffsets = dueAt ? [60, 30, 0] : [];
    const id = crypto.randomUUID();

    await upsertReminderBatch(
      store,
      [
        {
          id,
          title,
          dueAt,
          alertOffsets,
          quadrant,
          isCompleted: false,
          deletedAt: null,
          updatedAt: nowIso,
        },
      ],
      nowIso
    );

    const qLabel =
      quadrant === 'Q1'
        ? '🔥 Q1 Làm ngay'
        : quadrant === 'Q2'
          ? '📅 Q2 Lên lịch'
          : quadrant === 'Q3'
            ? '👥 Q3 Ủy quyền'
            : '⏩ Q4 Để sau';

    const lines = [`✅ Đã tạo lời nhắc & đồng bộ lên App:`, `📌 ${title}`, `• Ô ma trận: ${qLabel}`];
    if (dueAt) {
      lines.push(
        `• Thời gian hẹn: ${formatVnShort(dueAt)}${parsed.hasTime ? '' : ' (cả ngày - 08:00)'}`,
        `• Nhắc Zalo: Trước 1 giờ, Trước 30 phút, Đúng giờ`
      );
    } else {
      lines.push('• Chưa đặt giờ nhắc (đã lưu vào danh sách việc trên App)');
    }
    replyText = lines.join('\n');
    await callZaloApi(
      env.ZALO_BOT_TOKEN,
      'sendMessage',
      { chat_id: chatId, text: replyText },
      fetchImpl
    );
    return jsonResponse({ ok: true, reminderCreated: true, id }, 200, env);
  }

  if (lower.startsWith('/ngaytot') || lower.startsWith('/ngay_tot') || lower.startsWith('/ngày tốt')) {
    replyText = formatGoodDayList(vnNow(Date.now()));
  } else if (lower.startsWith('/lich') || lower.startsWith('/lịch')) {
    const arg = text.trim().replace(/^\/(?:lich|lịch)\s*/i, '');
    const date = parseLichArg(arg, vnNow(Date.now()));
    replyText = date
      ? formatDayDetail(dayFor(date))
      : '❓ Không hiểu ngày. Dùng: /lich, /lich mai, /lich 20/12 hoặc /lich 20/12/2027';
  } else if (lower.startsWith('/status')) {
    const [diag, upcoming] = await Promise.all([
      store.getDiagnosticsSummary(),
      store.listUpcomingPendingAlerts(3),
    ]);
    const lines = [`📊 Đang chờ: ${diag.pending} mốc nhắc (${diag.failedCount} lỗi).`];
    if (upcoming.length > 0) {
      lines.push('Sắp tới:');
      for (const item of upcoming) {
        lines.push(`• ${item.title} (${formatVnShort(item.notifyAt)})`);
      }
    } else if (diag.next) {
      lines.push(`Kế tiếp: ${diag.next.title} (${formatVnShort(diag.next.notifyAt)})`);
    } else {
      lines.push('Không có mốc nhắc nào đang chờ.');
    }
    replyText = lines.join('\n');
  } else if (lower.startsWith('/test')) {
    replyText = '✅ Bot Zalo đang hoạt động bình thường!';
  }

  await callZaloApi(env.ZALO_BOT_TOKEN, 'sendMessage', { chat_id: chatId, text: replyText }, fetchImpl);
  return jsonResponse({ ok: true }, 200, env);
}

async function handleApiRoute(
  req: Request,
  url: URL,
  env: WorkerEnv,
  store: WorkerStore,
  fetchImpl: typeof fetch
): Promise<Response> {
  const expectedAuth = `Bearer ${env.APP_SECRET}`;
  if (!env.APP_SECRET || req.headers.get('Authorization') !== expectedAuth) {
    return jsonResponse({ ok: false, error: 'Unauthorized' }, 401, env);
  }

  const { pathname } = url;

  if (req.method === 'PUT' && pathname === '/api/reminders') {
    const body = await readJsonBody<{ items?: SyncPayloadItem[] } | SyncPayloadItem[]>(req);
    const items = Array.isArray(body) ? body : body?.items;
    if (!Array.isArray(items)) {
      return jsonResponse({ ok: false, error: 'Invalid reminders payload' }, 400, env);
    }
    const upserted = await upsertReminderBatch(store, items, new Date().toISOString());
    return jsonResponse({ ok: true, upserted }, 200, env);
  }

  if (req.method === 'GET' && pathname === '/api/reminders') {
    const rows = await store.listReminders();
    const items = await Promise.all(
      rows
        .filter((r) => !r.id.startsWith('test-'))
        .map(async (r) => {
          const alerts = await store.listAlertsForReminder(r.id);
          const alertOffsets = alerts.map((a) => a.offset_min);
          return {
            id: r.id,
            title: r.title,
            dueAt: r.due_at,
            alertOffsets: alertOffsets.length > 0 ? alertOffsets : r.due_at ? [60, 30, 0] : [],
            quadrant: r.quadrant,
            isCompleted: r.is_completed !== 0,
            deletedAt: r.deleted_at,
            updatedAt: r.updated_at,
          };
        })
    );
    return jsonResponse({ ok: true, items }, 200, env);
  }

  if (req.method === 'POST' && pathname === '/api/setup') {
    const webhookUrl = new URL('/zalo/webhook', req.url).toString();
    const zaloRes = await callZaloApi<ZaloSetWebhookResult>(
      env.ZALO_BOT_TOKEN,
      'setWebhook',
      { url: webhookUrl, secret_token: env.ZALO_WEBHOOK_SECRET },
      fetchImpl
    );
    const ok = zaloRes.ok && zaloRes.result?.verification?.ok !== false;
    const verification = zaloRes.result?.verification ?? {
      ok: zaloRes.ok,
      url: webhookUrl,
      outcome: zaloRes.ok ? 'webhook.ok' : 'error',
      hint: zaloRes.description,
    };
    return jsonResponse({ ok, verification, error: zaloRes.description }, 200, env);
  }

  if (req.method === 'POST' && pathname === '/api/test') {
    const chatId = await store.getSetting('chat_id');
    if (!chatId) {
      return jsonResponse({ ok: false, error: UNLINKED_ERROR }, 400, env);
    }
    const body = await readJsonBody<{ text?: string }>(req);
    const nowIso = new Date().toISOString();
    const text = body?.text?.trim() || `✅ Tin thử từ Reminders Eisenhower lúc ${nowIso}`;
    const zaloRes = await callZaloApi(
      env.ZALO_BOT_TOKEN,
      'sendMessage',
      { chat_id: chatId, text },
      fetchImpl
    );
    const errStr = zaloRes.ok
      ? ''
      : formatZaloError(zaloRes.error_code, zaloRes.httpStatus, zaloRes.description);

    await Promise.all([
      store.setSetting('last_send_at', nowIso),
      store.setSetting('last_send_ok', zaloRes.ok ? 'true' : 'false'),
      store.setSetting('last_send_error', errStr),
    ]);

    return jsonResponse(
      {
        ok: zaloRes.ok,
        sentAt: nowIso,
        zaloResponse: zaloRes.result,
        error: zaloRes.ok ? undefined : errStr,
      },
      200,
      env
    );
  }

  if (req.method === 'POST' && pathname === '/api/test-scheduled') {
    const chatId = await store.getSetting('chat_id');
    if (!chatId) {
      return jsonResponse({ ok: false, error: UNLINKED_ERROR }, 400, env);
    }
    const nowMs = Date.now();
    const updatedAt = new Date(nowMs).toISOString();
    const dueAt = new Date(nowMs + 2 * 60_000).toISOString();
    const id = `test-${crypto.randomUUID()}`;
    await upsertReminderBatch(
      store,
      [
        {
          id,
          title: '🧪 Nhắc thử hẹn giờ',
          dueAt,
          alertOffsets: [0],
          quadrant: 'Q1',
          isCompleted: false,
          deletedAt: null,
          updatedAt,
        },
      ],
      updatedAt
    );
    return jsonResponse({ ok: true, id, dueAt }, 200, env);
  }

  if (req.method === 'POST' && pathname === '/api/test-good-day') {
    const chatId = await store.getSetting('chat_id');
    if (!chatId) {
      return jsonResponse({ ok: false, error: UNLINKED_ERROR }, 400, env);
    }
    const res = await sendGoodDayTest(env, chatId, Date.now(), fetchImpl);
    return jsonResponse(res, res.ok ? 200 : 502, env);
  }

  if (req.method === 'POST' && pathname === '/api/unlink') {
    await Promise.all([
      store.deleteSetting('chat_id'),
      store.deleteSetting('linked_display_name'),
      store.deleteSetting('linked_at'),
    ]);
    return jsonResponse({ ok: true }, 200, env);
  }

  if (req.method === 'PUT' && pathname === '/api/settings') {
    const body = await readJsonBody<{ morningSummary?: boolean; goodDayAlert?: boolean }>(req);
    if (typeof body?.morningSummary === 'boolean') {
      await store.setSetting('morning_summary', body.morningSummary ? 'true' : 'false');
    }
    if (typeof body?.goodDayAlert === 'boolean') {
      await store.setSetting('good_day_alert', body.goodDayAlert ? 'true' : 'false');
    }
    const [morningSummary, goodDayAlert] = await Promise.all([
      store.getSetting('morning_summary'),
      store.getSetting('good_day_alert'),
    ]);
    return jsonResponse(
      { ok: true, morningSummary: morningSummary !== 'false', goodDayAlert: goodDayAlert !== 'false' },
      200,
      env
    );
  }

  if (req.method === 'GET' && pathname === '/api/status') {
    const expectedWebhookUrl = new URL('/zalo/webhook', req.url).toString();
    const [
      meRes,
      whRes,
      chatId,
      displayName,
      linkedAt,
      lastSendAt,
      lastSendOk,
      lastSendError,
      lastCronAt,
      morningSummary,
      goodDayAlert,
      diag,
    ] = await Promise.all([
      callZaloApi<{ account_name?: string }>(env.ZALO_BOT_TOKEN, 'getMe', undefined, fetchImpl),
      callZaloApi<{ url?: string }>(env.ZALO_BOT_TOKEN, 'getWebhookInfo', undefined, fetchImpl),
      store.getSetting('chat_id'),
      store.getSetting('linked_display_name'),
      store.getSetting('linked_at'),
      store.getSetting('last_send_at'),
      store.getSetting('last_send_ok'),
      store.getSetting('last_send_error'),
      store.getSetting('last_cron_at'),
      store.getSetting('morning_summary'),
      store.getSetting('good_day_alert'),
      store.getDiagnosticsSummary(),
    ]);

    return jsonResponse(
      {
        ok: true,
        bot: {
          ok: meRes.ok,
          accountName: meRes.result?.account_name,
          error: meRes.description,
        },
        webhook: {
          ok: whRes.ok,
          url: whRes.result?.url,
          matchesWorker: whRes.result?.url === expectedWebhookUrl,
        },
        linked: {
          ok: Boolean(chatId),
          chatId: chatId || undefined,
          displayName: displayName || undefined,
          linkedAt: linkedAt || undefined,
        },
        pending: diag.pending,
        failedCount: diag.failedCount,
        failedAlerts: diag.failedAlerts,
        next: diag.next,
        lastSend: lastSendAt
          ? {
              at: lastSendAt,
              ok: lastSendOk === 'true',
              error: lastSendError || undefined,
            }
          : undefined,
        lastCronAt: lastCronAt || undefined,
        morningSummary: morningSummary !== 'false',
        goodDayAlert: goodDayAlert !== 'false',
      },
      200,
      env
    );
  }

  return jsonResponse({ ok: false, error: 'Not Found' }, 404, env);
}

/** Handles incoming HTTP requests for CORS preflight, Zalo webhook, and authenticated API routes. */
export async function handleRequest(
  req: Request,
  env: WorkerEnv,
  store: WorkerStore,
  fetchImpl: typeof fetch = fetch
): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: buildCorsHeaders(env) });
  }

  const url = new URL(req.url);
  if (req.method === 'POST' && url.pathname === '/zalo/webhook') {
    return handleZaloWebhook(req, env, store, fetchImpl);
  }

  if (url.pathname.startsWith('/api/')) {
    return handleApiRoute(req, url, env, store, fetchImpl);
  }

  return jsonResponse({ ok: false, error: 'Not Found' }, 404, env);
}

async function maybeSendMorningSummary(
  env: WorkerEnv,
  store: WorkerStore,
  chatId: string,
  nowMs: number,
  fetchImpl: typeof fetch
): Promise<void> {
  const vn = vnNow(nowMs);
  if (vn.hour !== 7) return;

  const [morningSummary, goodDayAlert, lastSummaryDate] = await Promise.all([
    store.getSetting('morning_summary'),
    store.getSetting('good_day_alert'),
    store.getSetting('last_summary_date'),
  ]);
  if (lastSummaryDate === vn.key) return;

  let lines: string[];
  if (morningSummary !== 'false') {
    const items = await store.listTodayIncompleteReminders(vn.key);
    lines = [`☀️ Tóm tắt buổi sáng (${vn.key}): Bạn có ${items.length} việc cần làm hôm nay.`];
    for (const item of items.slice(0, 5)) {
      lines.push(`• ${item.title}`);
    }
    if (goodDayAlert !== 'false') lines.push('', ...formatMorningLines(vn));
  } else if (goodDayAlert !== 'false' && dayFor(vn).verdict === 'good') {
    // Summary is off: still remind on the morning of a good day.
    lines = formatMorningLines(vn);
  } else {
    return;
  }

  const res = await callZaloApi(
    env.ZALO_BOT_TOKEN,
    'sendMessage',
    { chat_id: chatId, text: lines.join('\n') },
    fetchImpl
  );
  if (res.ok) {
    await store.setSetting('last_summary_date', vn.key);
  }
}

/** Sends a sample of the evening heads-up for the next good day (from tomorrow on). */
async function sendGoodDayTest(
  env: WorkerEnv,
  chatId: string,
  nowMs: number,
  fetchImpl: typeof fetch
): Promise<{ ok: boolean; date?: string; error?: string }> {
  const next = findGoodDays(addDays(vnNow(nowMs), 1), 1, 120)[0];
  if (!next) return { ok: false, error: 'Không tìm thấy ngày tốt trong 120 ngày tới' };
  const text = `🧪 TIN THỬ — đây là mẫu tin sẽ gửi lúc 20:00 tối hôm trước ngày tốt.\n\n${formatEveningGoodDay(next).replace(
    'ngày mai là ngày tốt',
    `ngày ${next.solar.day}/${next.solar.month} là ngày tốt`
  )}`;
  const res = await callZaloApi(env.ZALO_BOT_TOKEN, 'sendMessage', { chat_id: chatId, text }, fetchImpl);
  return res.ok
    ? { ok: true, date: `${next.solar.year}-${String(next.solar.month).padStart(2, '0')}-${String(next.solar.day).padStart(2, '0')}` }
    : { ok: false, error: formatZaloError(res.error_code, res.httpStatus, res.description ?? 'Send failed') };
}

/** At 20:00 VN, if tomorrow is a good day for the profile, send a heads-up once. */
async function maybeSendGoodDayEve(
  env: WorkerEnv,
  store: WorkerStore,
  chatId: string,
  nowMs: number,
  fetchImpl: typeof fetch
): Promise<void> {
  const vn = vnNow(nowMs);
  if (vn.hour !== 20) return;
  const [goodDayAlert, lastEve] = await Promise.all([
    store.getSetting('good_day_alert'),
    store.getSetting('last_good_day_eve'),
  ]);
  if (goodDayAlert === 'false' || lastEve === vn.key) return;

  const tomorrow = dayFor(addDays(vn, 1));
  if (tomorrow.verdict !== 'good') {
    await store.setSetting('last_good_day_eve', vn.key);
    return;
  }
  const res = await callZaloApi(
    env.ZALO_BOT_TOKEN,
    'sendMessage',
    { chat_id: chatId, text: formatEveningGoodDay(tomorrow) },
    fetchImpl
  );
  if (res.ok) {
    await store.setSetting('last_good_day_eve', vn.key);
  }
}

/** Dispatches due pending alerts atomically, handles retries/failures, and sends the 07:00 VN heartbeat and the 20:00 good-day heads-up. */
export async function runCronTick(
  env: WorkerEnv,
  store: WorkerStore,
  nowIso: string,
  fetchImpl: typeof fetch = fetch
): Promise<{ sent: number; failed: number; skipped: number }> {
  await store.setSetting('last_cron_at', nowIso);

  const nowMs = new Date(nowIso).getTime();
  const staleBeforeIso = new Date(nowMs - STALE_SENDING_MS).toISOString();
  await store.releaseStuckSendingAlerts(staleBeforeIso);

  const [chatId, dueAlerts] = await Promise.all([
    store.getSetting('chat_id'),
    store.listDuePendingAlerts(nowIso),
  ]);

  let sent = 0;
  let failed = 0;
  let skipped = 0;

  for (const alert of dueAlerts) {
    const ageMs = nowMs - new Date(alert.notify_at).getTime();
    if (ageMs > MAX_ALERT_AGE_MS) {
      await store.recordAlertResult(alert.id, { status: 'skipped', notifiedAt: nowIso });
      if (alert.reminder_id.startsWith('test-')) {
        await store.deleteReminderAndAlerts(alert.reminder_id);
      }
      skipped += 1;
      continue;
    }

    if (!chatId) {
      continue;
    }

    const claimed = await store.claimAlertForSending(alert.id, nowIso);
    if (!claimed) {
      continue;
    }

    const msg = formatAlertMessage(
      alert.title,
      alert.due_at ?? alert.notify_at,
      alert.quadrant,
      alert.offset_min
    );
    const res = await callZaloApi(
      env.ZALO_BOT_TOKEN,
      'sendMessage',
      { chat_id: chatId, text: msg },
      fetchImpl
    );

    if (res.ok) {
      await Promise.all([
        store.recordAlertResult(alert.id, { status: 'sent', notifiedAt: nowIso, lastError: null }),
        store.setSetting('last_send_at', nowIso),
        store.setSetting('last_send_ok', 'true'),
        store.setSetting('last_send_error', ''),
      ]);
      if (alert.reminder_id.startsWith('test-')) {
        await store.deleteReminderAndAlerts(alert.reminder_id);
      }
      sent += 1;
      continue;
    }

    const kind = classifyZaloError(res.error_code, res.httpStatus);
    const errStr = formatZaloError(
      res.error_code,
      res.httpStatus,
      res.description ?? 'Send failed'
    );
    await Promise.all([
      store.setSetting('last_send_at', nowIso),
      store.setSetting('last_send_ok', 'false'),
      store.setSetting('last_send_error', errStr),
    ]);

    if (kind === 'transient') {
      await store.recordAlertResult(alert.id, {
        status: 'pending',
        notifiedAt: null,
        lastError: errStr,
      });
    } else {
      await store.recordAlertResult(alert.id, {
        status: 'failed',
        notifiedAt: nowIso,
        lastError: errStr,
      });
      failed += 1;
    }
  }

  if (chatId) {
    await maybeSendMorningSummary(env, store, chatId, nowMs, fetchImpl);
    await maybeSendGoodDayEve(env, store, chatId, nowMs, fetchImpl);
    // One-shot test request (set from the D1 console): send the sample, then clear the flag.
    if (await store.getSetting('good_day_test_request')) {
      await store.deleteSetting('good_day_test_request');
      await sendGoodDayTest(env, chatId, nowMs, fetchImpl);
    }
  }

  return { sent, failed, skipped };
}

export default {
  async fetch(req: Request, env: WorkerEnv): Promise<Response> {
    if (!env.DB) {
      return jsonResponse({ ok: false, error: 'D1 binding DB is missing' }, 500, env);
    }
    const store = createD1WorkerStore(env.DB);
    return handleRequest(req, env, store);
  },

  async scheduled(
    controller: { scheduledTime?: number },
    env: WorkerEnv,
    ctx: { waitUntil(promise: Promise<unknown>): void }
  ): Promise<void> {
    if (!env.DB) return;
    const store = createD1WorkerStore(env.DB);
    const nowIso = new Date(controller.scheduledTime ?? Date.now()).toISOString();
    ctx.waitUntil(runCronTick(env, store, nowIso));
  },
};
