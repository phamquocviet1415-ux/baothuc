import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  db,
  createReminder,
  setSetting,
  softDeleteReminder,
  toggleCompleteReminder,
  updateReminder,
} from '../../db/db';
import {
  callSendTest,
  callSetupWebhook,
  callTestScheduled,
  callUnlink,
  callUpdateRemoteSettings,
  collectUnsyncedPayloads,
  fetchWorkerStatus,
  syncPendingReminders,
} from '../sync';

beforeEach(async () => {
  await db.delete();
  await db.open();
});

describe('sync engine', () => {
  it('only selects reminders with dueDate or previously synced reminders that changed', async () => {
    const fixedNow = new Date('2026-11-20T00:00:00.000Z');
    const noDate = await createReminder({ title: 'Không có ngày' }, fixedNow);
    const withDate = await createReminder(
      {
        title: 'Có ngày',
        dueDate: '2026-11-30T08:00:00+07:00',
        hasTime: true,
      },
      fixedNow
    );
    const items = collectUnsyncedPayloads([noDate, withDate]);
    expect(items.map((i) => i.id)).toEqual([withDate.id]);
    expect(items[0]).toEqual({
      id: withDate.id,
      title: 'Có ngày',
      dueAt: '2026-11-30T01:00:00.000Z',
      alertOffsets: [0],
      quadrant: 'Q4',
      isCompleted: false,
      deletedAt: null,
      updatedAt: withDate.updatedAt,
    });
  });

  it('includes previously synced reminders when dueDate is removed, completed, or soft-deleted', async () => {
    const t0 = new Date('2026-11-29T01:00:00.000Z');
    const t1 = new Date('2026-11-29T02:00:00.000Z');

    const alreadySyncedClean = await createReminder(
      {
        title: 'Đã đồng bộ',
        dueDate: '2026-11-30T08:00:00+07:00',
        hasTime: true,
        syncedAt: t0.toISOString(),
      },
      t0
    );

    const dateRemoved = await createReminder(
      {
        title: 'Bỏ ngày',
        dueDate: '2026-11-30T08:00:00+07:00',
        syncedAt: t0.toISOString(),
      },
      t0
    );
    const dateRemovedUpdated = await updateReminder(dateRemoved.id, { dueDate: undefined }, t1);

    const completed = await createReminder(
      {
        title: 'Hoàn thành',
        dueDate: '2026-11-30T08:00:00+07:00',
        syncedAt: t0.toISOString(),
      },
      t0
    );
    const { updated: completedUpdated } = await toggleCompleteReminder(completed.id, t1);

    const deleted = await createReminder(
      {
        title: 'Đã xóa',
        dueDate: '2026-11-30T08:00:00+07:00',
        syncedAt: t0.toISOString(),
      },
      t0
    );
    await softDeleteReminder(deleted.id, t1);
    const deletedUpdated = (await db.reminders.get(deleted.id))!;

    const items = collectUnsyncedPayloads([
      alreadySyncedClean,
      dateRemovedUpdated,
      completedUpdated,
      deletedUpdated,
    ]);

    expect(items.map((i) => i.id)).toEqual([
      dateRemovedUpdated.id,
      completedUpdated.id,
      deletedUpdated.id,
    ]);
    expect(items[0].dueAt).toBeNull();
    expect(items[1].isCompleted).toBe(true);
    expect(items[2].deletedAt).toBe(t1.toISOString());
  });

  it('computes all-day dueAt as 08:00 Asia/Ho_Chi_Minh (01:00 UTC)', async () => {
    const allDay = await createReminder({
      title: 'Cả ngày',
      dueDate: '2026-11-30T12:00:00+07:00',
      hasTime: false,
      isImportant: true,
      isUrgent: true,
    });
    const items = collectUnsyncedPayloads([allDay]);
    expect(items[0].dueAt).toBe('2026-11-30T01:00:00.000Z');
    expect(items[0].quadrant).toBe('Q1');
  });

  it('skips sync when apiBaseUrl or appSecret is missing', async () => {
    await createReminder({
      title: 'Có ngày',
      dueDate: '2026-11-30T09:00:00+07:00',
      hasTime: true,
    });
    const fakeFetch = vi.fn();
    const res = await syncPendingReminders(fakeFetch as unknown as typeof fetch);
    expect(res).toEqual({ synced: 0, skipped: true });
    expect(fakeFetch).not.toHaveBeenCalled();
  });

  it('pushes PUT /api/reminders with Bearer APP_SECRET and marks syncedAt', async () => {
    await setSetting('apiBaseUrl', 'https://worker.example.com/');
    await setSetting('appSecret', 'secret123');
    const r = await createReminder({
      title: 'Gửi Zalo',
      dueDate: '2026-11-30T09:00:00+07:00',
      hasTime: true,
      alertOffsets: [30, 0],
    });
    const fakeFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true, upserted: 1 }), { status: 200 })
    );
    const res = await syncPendingReminders(fakeFetch as unknown as typeof fetch);
    expect(res).toEqual({ synced: 1, skipped: false });
    expect(fakeFetch).toHaveBeenCalledWith(
      'https://worker.example.com/api/reminders',
      expect.objectContaining({
        method: 'PUT',
        headers: expect.objectContaining({
          'Content-Type': 'application/json',
          Authorization: 'Bearer secret123',
        }),
      })
    );
    const after = await db.reminders.get(r.id);
    expect(after?.syncedAt).toBe(after?.updatedAt);
  });

  it('does not overwrite syncedAt if reminder was modified concurrently during PUT', async () => {
    await setSetting('apiBaseUrl', 'https://worker.example.com');
    await setSetting('appSecret', 'secret123');
    const t0 = new Date('2026-11-29T01:00:00.000Z');
    const t1 = new Date('2026-11-29T02:00:00.000Z');
    const r = await createReminder(
      {
        title: 'Ban đầu',
        dueDate: '2026-11-30T09:00:00+07:00',
        hasTime: true,
      },
      t0
    );

    const fakeFetch = vi.fn().mockImplementation(async () => {
      await updateReminder(r.id, { title: 'Đã sửa khi đang gửi' }, t1);
      return new Response(JSON.stringify({ ok: true, upserted: 1 }), { status: 200 });
    });

    await syncPendingReminders(fakeFetch as unknown as typeof fetch);
    const after = await db.reminders.get(r.id);
    expect(after?.title).toBe('Đã sửa khi đang gửi');
    expect(after?.updatedAt).toBe(t1.toISOString());
    expect(after?.syncedAt).toBeUndefined();
  });

  it('does not mark syncedAt when server returns error status', async () => {
    await setSetting('apiBaseUrl', 'https://worker.example.com');
    await setSetting('appSecret', 'secret123');
    const r = await createReminder({
      title: 'Lỗi mạng',
      dueDate: '2026-11-30T09:00:00+07:00',
      hasTime: true,
    });
    const fakeFetch = vi.fn().mockResolvedValue(new Response('Server Error', { status: 500 }));
    const res = await syncPendingReminders(fakeFetch as unknown as typeof fetch);
    expect(res).toEqual({ synced: 0, skipped: false });
    const after = await db.reminders.get(r.id);
    expect(after?.syncedAt).toBeUndefined();
  });
});

describe('worker status client', () => {
  it('returns unreachable when settings are missing', async () => {
    const fakeFetch = vi.fn();
    const status = await fetchWorkerStatus(fakeFetch as unknown as typeof fetch);
    expect(status).toEqual({ ok: false, reachable: false, authOk: false });
    expect(fakeFetch).not.toHaveBeenCalled();
  });

  it('fetches GET /api/status, merges flags, and caches status', async () => {
    await setSetting('apiBaseUrl', 'https://worker.example.com/');
    await setSetting('appSecret', 'secret123');
    const payload = {
      ok: true,
      bot: { ok: true, accountName: 'Nhắc Việc Bot' },
      webhook: { ok: true, url: 'https://worker.example.com/webhook', matchesWorker: true },
      linked: { ok: true, chatId: 'chat-1', displayName: 'Việt' },
      pending: 2,
      failedCount: 0,
      morningSummary: true,
    };
    const fakeFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(payload), { status: 200 })
    );

    const status = await fetchWorkerStatus(fakeFetch as unknown as typeof fetch);
    expect(fakeFetch).toHaveBeenCalledWith(
      'https://worker.example.com/api/status',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer secret123' }),
      })
    );
    expect(status).toEqual({
      ...payload,
      reachable: true,
      authOk: true,
    });

    const cachedEntry = await db.settings.get('cachedWorkerStatus');
    expect(cachedEntry?.value).toBeTruthy();
    expect(JSON.parse(cachedEntry!.value)).toEqual(status);
  });

  it('returns authOk=false and reachable=true on 401/403', async () => {
    await setSetting('apiBaseUrl', 'https://worker.example.com');
    await setSetting('appSecret', 'wrong');
    const fakeFetch = vi.fn().mockResolvedValue(new Response('Unauthorized', { status: 401 }));

    const status = await fetchWorkerStatus(fakeFetch as unknown as typeof fetch);
    expect(status).toEqual({ ok: false, reachable: true, authOk: false });
  });

  it('returns reachable=false on non-auth HTTP error (e.g. 404/500)', async () => {
    await setSetting('apiBaseUrl', 'https://worker.example.com');
    await setSetting('appSecret', 'secret123');
    const fakeFetch = vi.fn().mockResolvedValue(new Response('Not Found', { status: 404 }));

    const status = await fetchWorkerStatus(fakeFetch as unknown as typeof fetch);
    expect(status).toEqual({ ok: false, reachable: false, authOk: false });
  });

  it('returns unreachable on HTTP 200 with non-JSON body', async () => {
    await setSetting('apiBaseUrl', 'https://wrong-site.example.com');
    await setSetting('appSecret', '  secret123  ');
    const fakeFetch = vi.fn().mockResolvedValue(
      new Response('<!doctype html><html><body>SPA</body></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      })
    );

    const status = await fetchWorkerStatus(fakeFetch as unknown as typeof fetch);
    expect(fakeFetch).toHaveBeenCalledWith(
      'https://wrong-site.example.com/api/status',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer secret123' }),
      })
    );
    expect(status).toEqual({ ok: false, reachable: false, authOk: false });
  });

  it('falls back to cachedWorkerStatus with ok=false and reachable=false on network error', async () => {
    await setSetting('apiBaseUrl', 'https://worker.example.com');
    await setSetting('appSecret', 'secret123');
    await setSetting(
      'cachedWorkerStatus',
      JSON.stringify({
        ok: true,
        reachable: true,
        authOk: true,
        bot: { ok: true, accountName: 'Nhắc Việc Bot' },
        pending: 3,
      })
    );

    const fakeFetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    const status = await fetchWorkerStatus(fakeFetch as unknown as typeof fetch);
    expect(status).toEqual({
      ok: false,
      reachable: false,
      authOk: true,
      bot: { ok: true, accountName: 'Nhắc Việc Bot' },
      pending: 3,
    });
  });

  it('returns default offline status on network error without cache', async () => {
    await setSetting('apiBaseUrl', 'https://worker.example.com');
    await setSetting('appSecret', 'secret123');
    const fakeFetch = vi.fn().mockRejectedValue(new Error('Network down'));

    const status = await fetchWorkerStatus(fakeFetch as unknown as typeof fetch);
    expect(status).toEqual({ ok: false, reachable: false, authOk: false });
  });
});

describe('settings action callers', () => {
  beforeEach(async () => {
    await setSetting('apiBaseUrl', 'https://worker.example.com/');
    await setSetting('appSecret', 'secret123');
  });

  it('calls POST /api/setup', async () => {
    const fakeFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          ok: true,
          verification: { ok: true, url: 'https://worker.example.com/webhook', outcome: 'matched' },
        }),
        { status: 200 }
      )
    );
    const res = await callSetupWebhook(fakeFetch as unknown as typeof fetch);
    expect(res.ok).toBe(true);
    expect(res.verification?.outcome).toBe('matched');
    expect(fakeFetch).toHaveBeenCalledWith(
      'https://worker.example.com/api/setup',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer secret123' }),
      })
    );
  });

  it('calls POST /api/test with { text }', async () => {
    const fakeFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true, sentAt: '2026-11-29T08:00:00Z' }), { status: 200 })
    );
    const res = await callSendTest('Xin chào', fakeFetch as unknown as typeof fetch);
    expect(res).toEqual({ ok: true, sentAt: '2026-11-29T08:00:00Z' });
    expect(fakeFetch).toHaveBeenCalledWith(
      'https://worker.example.com/api/test',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          'Content-Type': 'application/json',
          Authorization: 'Bearer secret123',
        }),
        body: JSON.stringify({ text: 'Xin chào' }),
      })
    );
  });

  it('calls POST /api/test-scheduled', async () => {
    const fakeFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true, dueAt: '2026-11-29T08:01:00Z' }), { status: 200 })
    );
    const res = await callTestScheduled(fakeFetch as unknown as typeof fetch);
    expect(res).toEqual({ ok: true, dueAt: '2026-11-29T08:01:00Z' });
    expect(fakeFetch).toHaveBeenCalledWith(
      'https://worker.example.com/api/test-scheduled',
      expect.objectContaining({ method: 'POST' })
    );
  });

  it('calls POST /api/unlink', async () => {
    const fakeFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), { status: 200 })
    );
    const res = await callUnlink(fakeFetch as unknown as typeof fetch);
    expect(res).toEqual({ ok: true });
    expect(fakeFetch).toHaveBeenCalledWith(
      'https://worker.example.com/api/unlink',
      expect.objectContaining({ method: 'POST' })
    );
  });

  it('calls PUT /api/settings with morningSummary patch', async () => {
    const fakeFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true, morningSummary: false }), { status: 200 })
    );
    const res = await callUpdateRemoteSettings(
      { morningSummary: false },
      fakeFetch as unknown as typeof fetch
    );
    expect(res).toEqual({ ok: true, morningSummary: false });
    expect(fakeFetch).toHaveBeenCalledWith(
      'https://worker.example.com/api/settings',
      expect.objectContaining({
        method: 'PUT',
        headers: expect.objectContaining({
          'Content-Type': 'application/json',
          Authorization: 'Bearer secret123',
        }),
        body: JSON.stringify({ morningSummary: false }),
      })
    );
  });
});
