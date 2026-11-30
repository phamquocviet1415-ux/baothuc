import { describe, it, expect, vi } from 'vitest';
import { createInMemoryWorkerStore, upsertReminderBatch } from '../storage';
import { handleRequest, runCronTick } from '../index';
import type { WorkerEnv } from '../types';

const ENV: WorkerEnv = {
  ZALO_BOT_TOKEN: '123:abc',
  APP_SECRET: 'app-secret',
  ZALO_WEBHOOK_SECRET: 'webhook-secret-123',
  ALLOWED_ORIGIN: '*',
};

const AUTH_HEADERS = {
  Authorization: 'Bearer app-secret',
  'Content-Type': 'application/json',
};

describe('Worker webhook, API & cron dispatcher', () => {
  it('handles CORS preflight OPTIONS and adds CORS headers on responses', async () => {
    const store = createInMemoryWorkerStore();
    const customEnv: WorkerEnv = { ...ENV, ALLOWED_ORIGIN: 'https://app.example.com' };

    const optRes = await handleRequest(
      new Request('https://w.dev/api/status', { method: 'OPTIONS' }),
      customEnv,
      store
    );
    expect(optRes.status).toBe(204);
    expect(optRes.headers.get('Access-Control-Allow-Origin')).toBe('https://app.example.com');
    expect(optRes.headers.get('Access-Control-Allow-Methods')).toBe('GET, POST, PUT, OPTIONS');
    expect(optRes.headers.get('Access-Control-Allow-Headers')).toBe('Content-Type, Authorization');

    const unauthRes = await handleRequest(
      new Request('https://w.dev/api/status', { method: 'GET' }),
      customEnv,
      store
    );
    expect(unauthRes.status).toBe(401);
    expect(unauthRes.headers.get('Access-Control-Allow-Origin')).toBe('https://app.example.com');
  });

  it('rejects webhook with wrong X-Bot-Api-Secret-Token (403) and auto-links first valid user', async () => {
    const store = createInMemoryWorkerStore();
    const fakeFetch = vi.fn().mockImplementation(async () =>
      new Response(JSON.stringify({ ok: true, result: { message_id: 'm1' } }), { status: 200 })
    );

    const bad = await handleRequest(
      new Request('https://w.dev/zalo/webhook', { method: 'POST', body: '{}' }),
      ENV,
      store,
      fakeFetch as unknown as typeof fetch
    );
    expect(bad.status).toBe(403);

    const good = await handleRequest(
      new Request('https://w.dev/zalo/webhook', {
        method: 'POST',
        headers: { 'X-Bot-Api-Secret-Token': 'webhook-secret-123' },
        body: JSON.stringify({
          event_name: 'message.text.received',
          message: {
            from: { id: 'u1', display_name: 'Phạm Quốc Việt' },
            chat: { id: 'chat-1', chat_type: 'PRIVATE' },
            text: 'Xin chào',
          },
        }),
      }),
      ENV,
      store,
      fakeFetch as unknown as typeof fetch
    );
    expect(good.status).toBe(200);
    expect(await store.getSetting('chat_id')).toBe('chat-1');
    expect(await store.getSetting('linked_display_name')).toBe('Phạm Quốc Việt');
    expect(fakeFetch).toHaveBeenCalledTimes(1);

    // Foreign user message is ignored once linked
    fakeFetch.mockClear();
    const foreign = await handleRequest(
      new Request('https://w.dev/zalo/webhook', {
        method: 'POST',
        headers: { 'X-Bot-Api-Secret-Token': 'webhook-secret-123' },
        body: JSON.stringify({
          event_name: 'message.text.received',
          message: {
            from: { id: 'stranger', display_name: 'Lạ' },
            chat: { id: 'chat-stranger', chat_type: 'PRIVATE' },
            text: '/status',
          },
        }),
      }),
      ENV,
      store,
      fakeFetch as unknown as typeof fetch
    );
    expect(foreign.status).toBe(200);
    expect(fakeFetch).not.toHaveBeenCalled();

    // Linked user commands: /status, /test, fallback help
    await handleRequest(
      new Request('https://w.dev/zalo/webhook', {
        method: 'POST',
        headers: { 'X-Bot-Api-Secret-Token': 'webhook-secret-123' },
        body: JSON.stringify({
          message: { chat: { id: 'chat-1' }, text: '/status' },
        }),
      }),
      ENV,
      store,
      fakeFetch as unknown as typeof fetch
    );
    await handleRequest(
      new Request('https://w.dev/zalo/webhook', {
        method: 'POST',
        headers: { 'X-Bot-Api-Secret-Token': 'webhook-secret-123' },
        body: JSON.stringify({
          message: { chat: { id: 'chat-1' }, text: '/test' },
        }),
      }),
      ENV,
      store,
      fakeFetch as unknown as typeof fetch
    );
    await handleRequest(
      new Request('https://w.dev/zalo/webhook', {
        method: 'POST',
        headers: { 'X-Bot-Api-Secret-Token': 'webhook-secret-123' },
        body: JSON.stringify({
          message: { chat: { id: 'chat-1' }, text: 'hello' },
        }),
      }),
      ENV,
      store,
      fakeFetch as unknown as typeof fetch
    );
    expect(fakeFetch).toHaveBeenCalledTimes(3);
  });

  it('supports authenticated API routes: setup, reminders, status, test, test-scheduled, settings, unlink', async () => {
    const store = createInMemoryWorkerStore();
    const fakeFetch = vi.fn().mockImplementation(async (url: string) => {
      if (url.endsWith('/setWebhook')) {
        return new Response(
          JSON.stringify({
            ok: true,
            result: { verification: { ok: true, url: 'https://w.dev/zalo/webhook', outcome: 'webhook.ok' } },
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/getMe')) {
        return new Response(
          JSON.stringify({ ok: true, result: { account_name: 'BaoThucBot' } }),
          { status: 200 }
        );
      }
      if (url.endsWith('/getWebhookInfo')) {
        return new Response(
          JSON.stringify({ ok: true, result: { url: 'https://w.dev/zalo/webhook' } }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ ok: true, result: { message_id: 'm1' } }), { status: 200 });
    });

    // POST /api/setup
    const setupRes = await handleRequest(
      new Request('https://w.dev/api/setup', { method: 'POST', headers: AUTH_HEADERS }),
      ENV,
      store,
      fakeFetch as unknown as typeof fetch
    );
    expect(setupRes.status).toBe(200);
    const setupJson = (await setupRes.json()) as { ok: boolean; verification: { ok: boolean } };
    expect(setupJson.ok).toBe(true);
    expect(setupJson.verification.ok).toBe(true);

    // POST /api/test before linking returns 400
    const unlinkedTest = await handleRequest(
      new Request('https://w.dev/api/test', { method: 'POST', headers: AUTH_HEADERS, body: '{}' }),
      ENV,
      store,
      fakeFetch as unknown as typeof fetch
    );
    expect(unlinkedTest.status).toBe(400);

    // Link user
    await store.setSetting('chat_id', 'chat-1');
    await store.setSetting('linked_display_name', 'Việt');
    await store.setSetting('linked_at', '2026-11-29T07:00:00.000Z');

    // PUT /api/reminders
    const futureDue = new Date(Date.now() + 60 * 60_000).toISOString();
    const putRes = await handleRequest(
      new Request('https://w.dev/api/reminders', {
        method: 'PUT',
        headers: AUTH_HEADERS,
        body: JSON.stringify({
          items: [
            {
              id: 'r1',
              title: 'Họp dự án',
              dueAt: futureDue,
              alertOffsets: [0],
              quadrant: 'Q1',
              isCompleted: false,
              deletedAt: null,
              updatedAt: new Date().toISOString(),
            },
          ],
        }),
      }),
      ENV,
      store,
      fakeFetch as unknown as typeof fetch
    );
    expect(putRes.status).toBe(200);
    expect(await putRes.json()).toEqual({ ok: true, upserted: 1 });

    // POST /api/test
    const testRes = await handleRequest(
      new Request('https://w.dev/api/test', {
        method: 'POST',
        headers: AUTH_HEADERS,
        body: JSON.stringify({ text: 'Tin kiểm tra' }),
      }),
      ENV,
      store,
      fakeFetch as unknown as typeof fetch
    );
    expect(testRes.status).toBe(200);
    const testJson = (await testRes.json()) as { ok: boolean };
    expect(testJson.ok).toBe(true);

    // POST /api/test-scheduled
    const schedRes = await handleRequest(
      new Request('https://w.dev/api/test-scheduled', { method: 'POST', headers: AUTH_HEADERS }),
      ENV,
      store,
      fakeFetch as unknown as typeof fetch
    );
    expect(schedRes.status).toBe(200);
    const schedJson = (await schedRes.json()) as { ok: boolean; id: string };
    expect(schedJson.ok).toBe(true);
    expect(schedJson.id.startsWith('test-')).toBe(true);

    // PUT /api/settings
    const settingsRes = await handleRequest(
      new Request('https://w.dev/api/settings', {
        method: 'PUT',
        headers: AUTH_HEADERS,
        body: JSON.stringify({ morningSummary: false }),
      }),
      ENV,
      store,
      fakeFetch as unknown as typeof fetch
    );
    expect(settingsRes.status).toBe(200);
    expect(await settingsRes.json()).toEqual({ ok: true, morningSummary: false });

    // GET /api/status
    const statusRes = await handleRequest(
      new Request('https://w.dev/api/status', { method: 'GET', headers: AUTH_HEADERS }),
      ENV,
      store,
      fakeFetch as unknown as typeof fetch
    );
    expect(statusRes.status).toBe(200);
    const statusJson = (await statusRes.json()) as {
      ok: boolean;
      bot: { ok: boolean; accountName?: string };
      webhook: { ok: boolean; matchesWorker: boolean };
      linked: { ok: boolean; chatId?: string; displayName?: string };
      pending: number;
      morningSummary: boolean;
    };
    expect(statusJson.ok).toBe(true);
    expect(statusJson.bot).toEqual({ ok: true, accountName: 'BaoThucBot', error: undefined });
    expect(statusJson.webhook).toEqual({
      ok: true,
      url: 'https://w.dev/zalo/webhook',
      matchesWorker: true,
    });
    expect(statusJson.linked.ok).toBe(true);
    expect(statusJson.linked.chatId).toBe('chat-1');
    expect(statusJson.pending).toBe(2);
    expect(statusJson.morningSummary).toBe(false);

    // POST /api/unlink
    const unlinkRes = await handleRequest(
      new Request('https://w.dev/api/unlink', { method: 'POST', headers: AUTH_HEADERS }),
      ENV,
      store,
      fakeFetch as unknown as typeof fetch
    );
    expect(unlinkRes.status).toBe(200);
    expect(await store.getSetting('chat_id')).toBeNull();
  });

  it('cron claims pending alerts atomically, sends Zalo message, skips >24h old alerts, and removes test-* tasks', async () => {
    const store = createInMemoryWorkerStore();
    await store.setSetting('chat_id', 'chat-1');
    const nowIso = '2026-11-29T08:00:00.000Z';

    await upsertReminderBatch(
      store,
      [
        {
          id: 'due-now',
          title: 'Uống nước',
          dueAt: '2026-11-29T08:00:00.000Z',
          alertOffsets: [0],
          quadrant: 'Q1',
          isCompleted: false,
          deletedAt: null,
          updatedAt: nowIso,
        },
        {
          id: 'test-123',
          title: '🧪 Nhắc thử hẹn giờ',
          dueAt: '2026-11-29T08:00:00.000Z',
          alertOffsets: [0],
          quadrant: 'Q1',
          isCompleted: false,
          deletedAt: null,
          updatedAt: nowIso,
        },
        {
          id: 'stale-25h',
          title: 'Việc cũ 25h',
          dueAt: '2026-11-28T06:00:00.000Z',
          alertOffsets: [0],
          quadrant: 'Q4',
          isCompleted: false,
          deletedAt: null,
          updatedAt: nowIso,
        },
      ],
      nowIso
    );

    const fakeFetch = vi.fn().mockImplementation(async () =>
      new Response(JSON.stringify({ ok: true, result: { message_id: 'm2' } }), { status: 200 })
    );

    const res1 = await runCronTick(ENV, store, nowIso, fakeFetch as unknown as typeof fetch);
    expect(res1.sent).toBe(2);
    expect(res1.skipped).toBe(1);
    expect(await store.getReminder('test-123')).toBeNull();

    // Second concurrent/subsequent tick does not re-send
    const res2 = await runCronTick(ENV, store, nowIso, fakeFetch as unknown as typeof fetch);
    expect(res2.sent).toBe(0);
  });

  it('distinguishes transient vs permanent Zalo errors during cron and releases stuck sending alerts', async () => {
    const store = createInMemoryWorkerStore();
    await store.setSetting('chat_id', 'chat-1');
    const nowIso = '2026-11-29T08:00:00.000Z';
    await upsertReminderBatch(
      store,
      [
        {
          id: 'r-err',
          title: 'Test lỗi',
          dueAt: nowIso,
          alertOffsets: [0],
          quadrant: 'Q1',
          isCompleted: false,
          deletedAt: null,
          updatedAt: nowIso,
        },
      ],
      nowIso
    );

    const transientFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: false, error_code: 503, description: 'Bảo trì' }), { status: 503 })
    );
    await runCronTick(ENV, store, nowIso, transientFetch as unknown as typeof fetch);
    expect((await store.listAlertsForReminder('r-err'))[0].status).toBe('pending');

    // Simulate alert stuck in 'sending' for > 5 minutes before next cron tick
    await store.claimAlertForSending('r-err:0', '2026-11-29T07:50:00.000Z');

    const permFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: false, error_code: 422, description: 'Blocked' }), { status: 422 })
    );
    const res = await runCronTick(ENV, store, nowIso, permFetch as unknown as typeof fetch);
    expect(res.failed).toBe(1);
    expect((await store.listAlertsForReminder('r-err'))[0].status).toBe('failed');
  });

  it('sends morning summary heartbeat once per day at 07:00 Asia/Ho_Chi_Minh', async () => {
    const store = createInMemoryWorkerStore();
    await store.setSetting('chat_id', 'chat-1');
    // 00:05Z = 07:05 Asia/Ho_Chi_Minh on 2026-11-29
    const morningIso = '2026-11-29T00:05:00.000Z';
    await upsertReminderBatch(
      store,
      [
        {
          id: 'today-1',
          title: 'Đóng tiền điện',
          dueAt: '2026-11-29T05:00:00.000Z', // 12:00 VN
          alertOffsets: [0],
          quadrant: 'Q1',
          isCompleted: false,
          deletedAt: null,
          updatedAt: morningIso,
        },
      ],
      morningIso
    );

    const fakeFetch = vi.fn().mockImplementation(async () =>
      new Response(JSON.stringify({ ok: true, result: { message_id: 'm-sun' } }), { status: 200 })
    );

    await runCronTick(ENV, store, morningIso, fakeFetch as unknown as typeof fetch);
    expect(fakeFetch).toHaveBeenCalledTimes(1);
    expect(await store.getSetting('last_summary_date')).toBe('2026-11-29');

    // Running again at 07:10 VN does not send duplicate morning summary
    await runCronTick(ENV, store, '2026-11-29T00:10:00.000Z', fakeFetch as unknown as typeof fetch);
    expect(fakeFetch).toHaveBeenCalledTimes(1);
  });

  it('stores & searches Excel rows/notes via PUT /api/notes and Zalo chat keyword / file webhook', async () => {
    const store = createInMemoryWorkerStore();
    await store.setSetting('chat_id', 'chat-1');

    // 1. PUT /api/notes with an Excel dataset
    const putRes = await handleRequest(
      new Request('https://w.dev/api/notes', {
        method: 'PUT',
        headers: AUTH_HEADERS,
        body: JSON.stringify({
          items: [
            {
              id: 'excel-1',
              kind: 'excel',
              title: 'Bảng khách hàng',
              content: 'Danh sách KH',
              fileName: 'khach-hang.xlsx',
              headers: ['Tên', 'SĐT', 'Công nợ'],
              rows: [
                { Tên: 'Nguyễn Văn An', SĐT: '0901234567', 'Công nợ': '1.500.000đ' },
                { Tên: 'Trần Thị Bình', SĐT: '0911222333', 'Công nợ': '0đ' },
              ],
              rowCount: 2,
              source: 'app',
              deletedAt: null,
              updatedAt: '2026-11-30T10:00:00.000Z',
            },
          ],
        }),
      }),
      ENV,
      store
    );
    expect(putRes.status).toBe(200);

    // 2. Plain keyword in Zalo chat searches Excel rows automatically
    const sentMessages: string[] = [];
    const fakeFetch = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith('.csv')) {
        return new Response('Mã SP,Giá\nSP01,250000\n', { status: 200 });
      }
      if (init?.body) {
        const parsed = JSON.parse(String(init.body)) as { text?: string };
        if (parsed.text) sentMessages.push(parsed.text);
      }
      return new Response(JSON.stringify({ ok: true, result: { message_id: 'm1' } }), { status: 200 });
    });

    await handleRequest(
      new Request('https://w.dev/zalo/webhook', {
        method: 'POST',
        headers: { 'X-Bot-Api-Secret-Token': 'webhook-secret-123' },
        body: JSON.stringify({
          message: { chat: { id: 'chat-1' }, text: 'Nguyễn Văn An' },
        }),
      }),
      ENV,
      store,
      fakeFetch as unknown as typeof fetch
    );
    expect(sentMessages[0]).toContain('0901234567');
    expect(sentMessages[0]).toContain('1.500.000đ');

    // 3. Direct file upload in Zalo chat (message.file.received)
    sentMessages.length = 0;
    await handleRequest(
      new Request('https://w.dev/zalo/webhook', {
        method: 'POST',
        headers: { 'X-Bot-Api-Secret-Token': 'webhook-secret-123' },
        body: JSON.stringify({
          event_name: 'message.file.received',
          message: {
            chat: { id: 'chat-1' },
            file_url: 'https://files.zalo.me/bang-gia.csv',
            file_name: 'bang-gia.csv',
          },
        }),
      }),
      ENV,
      store,
      fakeFetch as unknown as typeof fetch
    );
    expect(sentMessages[0]).toContain('Đã nạp file Excel: "bang-gia.csv"');

    // Searching the newly uploaded CSV row from Zalo chat works immediately
    sentMessages.length = 0;
    await handleRequest(
      new Request('https://w.dev/zalo/webhook', {
        method: 'POST',
        headers: { 'X-Bot-Api-Secret-Token': 'webhook-secret-123' },
        body: JSON.stringify({
          message: { chat: { id: 'chat-1' }, text: 'SP01' },
        }),
      }),
      ENV,
      store,
      fakeFetch as unknown as typeof fetch
    );
    expect(sentMessages[0]).toContain('250000');
  });

  it('creates quick reminder from Zalo chat (/nhac or nhắc:) and exposes it via GET /api/reminders', async () => {
    const store = createInMemoryWorkerStore();
    await store.setSetting('chat_id', 'chat-1');

    const sentMessages: string[] = [];
    const fakeFetch = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
      if (init?.body) {
        const parsed = JSON.parse(String(init.body)) as { text?: string };
        if (parsed.text) sentMessages.push(parsed.text);
      }
      return new Response(JSON.stringify({ ok: true, result: { message_id: 'm1' } }), { status: 200 });
    });

    const webhookRes = await handleRequest(
      new Request('https://w.dev/zalo/webhook', {
        method: 'POST',
        headers: { 'X-Bot-Api-Secret-Token': 'webhook-secret-123' },
        body: JSON.stringify({
          message: {
            chat: { id: 'chat-1' },
            text: '/nhac Họp khách hàng 15h ngày mai !q1',
          },
        }),
      }),
      ENV,
      store,
      fakeFetch as unknown as typeof fetch
    );
    expect(webhookRes.status).toBe(200);
    expect(sentMessages[0]).toContain('Đã tạo lời nhắc & đồng bộ lên App');
    expect(sentMessages[0]).toContain('Họp khách hàng');
    expect(sentMessages[0]).toContain('Q1 Làm ngay');

    // GET /api/reminders returns the newly created reminder for PWA sync
    const getRes = await handleRequest(
      new Request('https://w.dev/api/reminders', {
        method: 'GET',
        headers: AUTH_HEADERS,
      }),
      ENV,
      store
    );
    expect(getRes.status).toBe(200);
    const body = (await getRes.json()) as {
      ok: boolean;
      items: Array<{ title: string; quadrant: string; dueAt: string | null; alertOffsets: number[] }>;
    };
    expect(body.ok).toBe(true);
    expect(body.items).toHaveLength(1);
    expect(body.items[0].title).toBe('Họp khách hàng');
    expect(body.items[0].quadrant).toBe('Q1');
    expect(body.items[0].dueAt).toBeTruthy();
    expect(body.items[0].alertOffsets.sort((a, b) => a - b)).toEqual([0, 30, 60]);
  });
});
