import { describe, it, expect, vi } from 'vitest';
import { createInMemoryWorkerStore, upsertReminderBatch } from '../storage';
import { formatAlertMessage, classifyZaloError, callZaloApi } from '../zalo';

describe('worker alert generation & upsert rules', () => {
  it('marks pre-alerts (60/30) already in the past at upsert time as skipped, keeping 0 pending', async () => {
    const store = createInMemoryWorkerStore();
    const nowIso = '2026-11-29T07:45:00.000Z';
    const dueAt = '2026-11-29T08:00:00.000Z'; // 15 mins from now
    await upsertReminderBatch(store, [{
      id: 'r1',
      title: 'Họp gấp',
      dueAt,
      alertOffsets: [60, 30, 0],
      quadrant: 'Q1',
      isCompleted: false,
      deletedAt: null,
      updatedAt: nowIso,
    }], nowIso);

    const alerts = await store.listAlertsForReminder('r1');
    expect(alerts.find((a) => a.offset_min === 60)?.status).toBe('skipped');
    expect(alerts.find((a) => a.offset_min === 30)?.status).toBe('skipped');
    expect(alerts.find((a) => a.offset_min === 0)?.status).toBe('pending');
  });

  it('ignores stale updates with older updatedAt and preserves sent status if notify_at is unchanged', async () => {
    const store = createInMemoryWorkerStore();
    await upsertReminderBatch(store, [{
      id: 'r1',
      title: 'Bản mới',
      dueAt: '2026-11-29T10:00:00.000Z',
      alertOffsets: [0],
      quadrant: 'Q2',
      isCompleted: false,
      deletedAt: null,
      updatedAt: '2026-11-29T08:00:00.000Z',
    }], '2026-11-29T08:00:00.000Z');
    await store.markAlertStatus('r1:0', 'sent', '2026-11-29T10:00:00.000Z');

    // Stale update ignored
    await upsertReminderBatch(store, [{
      id: 'r1',
      title: 'Bản cũ',
      dueAt: '2026-11-29T10:00:00.000Z',
      alertOffsets: [0],
      quadrant: 'Q2',
      isCompleted: false,
      deletedAt: null,
      updatedAt: '2026-11-29T07:00:00.000Z',
    }], '2026-11-29T08:05:00.000Z');
    expect((await store.getReminder('r1'))?.title).toBe('Bản mới');

    // Same dueAt update preserves 'sent', 'sending', and 'failed'
    await store.markAlertStatus('r1:30', 'failed', '2026-11-29T09:30:00.000Z');
    await upsertReminderBatch(store, [{
      id: 'r1',
      title: 'Đổi tên',
      dueAt: '2026-11-29T10:00:00.000Z',
      alertOffsets: [0, 30],
      quadrant: 'Q2',
      isCompleted: false,
      deletedAt: null,
      updatedAt: '2026-11-29T08:10:00.000Z',
    }], '2026-11-29T08:10:00.000Z');
    let alerts = await store.listAlertsForReminder('r1');
    expect(alerts.find((a) => a.offset_min === 0)?.status).toBe('sent');
    expect(alerts.find((a) => a.offset_min === 30)?.status).toBe('pending');

    await store.markAlertStatus('r1:30', 'failed', '2026-11-29T09:30:00.000Z');
    await upsertReminderBatch(store, [{
      id: 'r1',
      title: 'Đổi tên lần 2',
      dueAt: '2026-11-29T10:00:00.000Z',
      alertOffsets: [0, 30],
      quadrant: 'Q2',
      isCompleted: false,
      deletedAt: null,
      updatedAt: '2026-11-29T08:15:00.000Z',
    }], '2026-11-29T08:15:00.000Z');
    alerts = await store.listAlertsForReminder('r1');
    expect(alerts.find((a) => a.offset_min === 0)?.status).toBe('sent');
    expect(alerts.find((a) => a.offset_min === 30)?.status).toBe('failed');
  });

  it('recomputes alerts when dueAt changes, removes dropped offsets, and skips pending alerts on completion/deletion', async () => {
    const store = createInMemoryWorkerStore();
    await upsertReminderBatch(store, [{
      id: 'r2',
      title: 'Nộp báo cáo',
      dueAt: '2026-11-29T10:00:00.000Z',
      alertOffsets: [60, 30, 0],
      quadrant: 'Q1',
      isCompleted: false,
      deletedAt: null,
      updatedAt: '2026-11-29T08:00:00.000Z',
    }], '2026-11-29T08:00:00.000Z');
    await store.markAlertStatus('r2:60', 'sent', '2026-11-29T09:00:00.000Z');

    // Change dueAt and drop offset 30 -> r2:30 deleted, r2:60 reset to pending with new notify_at
    await upsertReminderBatch(store, [{
      id: 'r2',
      title: 'Nộp báo cáo',
      dueAt: '2026-11-29T12:00:00.000Z',
      alertOffsets: [60, 0],
      quadrant: 'Q1',
      isCompleted: false,
      deletedAt: null,
      updatedAt: '2026-11-29T08:30:00.000Z',
    }], '2026-11-29T08:30:00.000Z');

    let alerts = await store.listAlertsForReminder('r2');
    expect(alerts.map((a) => a.offset_min).sort((a, b) => a - b)).toEqual([0, 60]);
    expect(alerts.find((a) => a.offset_min === 60)?.status).toBe('pending');
    expect(alerts.find((a) => a.offset_min === 60)?.notify_at).toBe('2026-11-29T11:00:00.000Z');

    // Mark r2:60 sent, then complete reminder -> r2:0 skipped, r2:60 remains sent
    await store.markAlertStatus('r2:60', 'sent', '2026-11-29T11:00:00.000Z');
    await upsertReminderBatch(store, [{
      id: 'r2',
      title: 'Nộp báo cáo',
      dueAt: '2026-11-29T12:00:00.000Z',
      alertOffsets: [60, 0],
      quadrant: 'Q1',
      isCompleted: true,
      deletedAt: null,
      updatedAt: '2026-11-29T11:10:00.000Z',
    }], '2026-11-29T11:10:00.000Z');

    alerts = await store.listAlertsForReminder('r2');
    expect(alerts.find((a) => a.offset_min === 60)?.status).toBe('sent');
    expect(alerts.find((a) => a.offset_min === 0)?.status).toBe('skipped');
  });

  it('formats 3-line Zalo message, truncates to <= 2000 chars, and classifies error codes per Zalo docs', () => {
    const msg = formatAlertMessage('Họp nhóm', '2026-11-29T08:00:00.000Z', 'Q1', 30);
    expect(msg).toContain('⏰ Còn 30 phút: Họp nhóm');
    expect(msg).toContain('15:00 29/11');
    expect(msg).toContain('🔴 Q1 Làm ngay');

    const msg60 = formatAlertMessage('Đọc sách', '2026-11-29T01:00:00.000Z', 'Q2', 60);
    expect(msg60).toContain('⏰ Còn 1 giờ: Đọc sách');
    expect(msg60).toContain('08:00 29/11');
    expect(msg60).toContain('🔵 Q2 Lên lịch');

    const msg0 = formatAlertMessage('Gọi điện', '2026-11-29T16:30:00.000Z', 'Q3', 0);
    expect(msg0).toContain('🔔 Đến giờ: Gọi điện');
    expect(msg0).toContain('23:30 29/11');
    expect(msg0).toContain('🟠 Q3 Ủy quyền');

    const longMsg = formatAlertMessage('A'.repeat(2500), '2026-11-29T08:00:00.000Z', 'Q4', 0);
    expect(longMsg.length).toBeLessThanOrEqual(2000);

    expect(classifyZaloError(429, 200)).toBe('quota');
    expect(classifyZaloError(undefined, 429)).toBe('quota');
    expect(classifyZaloError(401, 200)).toBe('permanent');
    expect(classifyZaloError(422, 200)).toBe('permanent');
    expect(classifyZaloError(undefined, 404)).toBe('permanent');
    expect(classifyZaloError(503, 200)).toBe('transient');
    expect(classifyZaloError(403, 200)).toBe('transient');
    expect(classifyZaloError(undefined, 502)).toBe('transient');
    expect(classifyZaloError(undefined, undefined)).toBe('transient');
  });

  it('calls Zalo Bot API and catches network exceptions cleanly', async () => {
    const okFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true, result: { message_id: 'm1' } }), { status: 200 })
    );
    const okRes = await callZaloApi('123:tok', 'sendMessage', { chat_id: 'c1', text: 'hi' }, okFetch as unknown as typeof fetch);
    expect(okRes.ok).toBe(true);
    expect(okRes.httpStatus).toBe(200);
    expect(okFetch).toHaveBeenCalledWith(
      'https://bot-api.zaloplatforms.com/bot123:tok/sendMessage',
      expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      })
    );

    const errFetch = vi.fn().mockRejectedValue(new Error('network down'));
    const errRes = await callZaloApi('123:tok', 'getMe', undefined, errFetch as unknown as typeof fetch);
    expect(errRes).toEqual({ ok: false, description: 'network down', httpStatus: 0 });
  });
});
