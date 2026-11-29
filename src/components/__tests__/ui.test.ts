import { describe, it, expect } from 'vitest';
import { computeZaloBadge } from '../Header';
import { formatVnDueBadge } from '../ReminderItem';

describe('UI helper functions (Header Zalo badge & ReminderItem due badge)', () => {
  it('computes Zalo connection status pill states accurately', () => {
    const nowMs = new Date('2026-11-29T08:00:00.000Z').getTime();

    // Offline
    expect(computeZaloBadge(false, true, null, nowMs).label).toBe('Offline');
    expect(computeZaloBadge(false, true, null, nowMs).dot).toBe('⚪');

    // Not configured
    expect(computeZaloBadge(true, false, null, nowMs).label).toBe('Chưa liên kết');
    expect(computeZaloBadge(true, false, null, nowMs).dot).toBe('🟡');

    // Configured, healthy, linked
    const healthyStatus = {
      ok: true,
      reachable: true,
      authOk: true,
      bot: { ok: true, accountName: 'MyBot' },
      webhook: { ok: true, matchesWorker: true },
      linked: { ok: true, chatId: '123', displayName: 'Viet' },
      failedCount: 0,
      lastSend: { ok: true, at: '2026-11-29T07:59:00.000Z' },
      lastCronAt: '2026-11-29T07:59:30.000Z',
    };
    expect(computeZaloBadge(true, true, healthyStatus, nowMs)).toMatchObject({
      dot: '🟢',
      label: 'Zalo',
    });

    // Unlinked
    expect(
      computeZaloBadge(true, true, { ...healthyStatus, linked: { ok: false } }, nowMs)
    ).toMatchObject({
      dot: '🟡',
      label: 'Chưa liên kết',
    });

    // Stale cron (> 5m) -> Red error
    expect(
      computeZaloBadge(
        true,
        true,
        { ...healthyStatus, lastCronAt: '2026-11-29T07:50:00.000Z' },
        nowMs
      )
    ).toMatchObject({
      dot: '🔴',
      label: 'Lỗi Zalo',
    });

    // Failed alerts > 0 -> Red error
    expect(
      computeZaloBadge(true, true, { ...healthyStatus, failedCount: 1 }, nowMs)
    ).toMatchObject({
      dot: '🔴',
      label: 'Lỗi Zalo',
    });
  });

  it('formats Vietnamese due date badge and detects overdue reminders in Asia/Ho_Chi_Minh', () => {
    const now = new Date('2026-11-29T08:00:00.000Z'); // 15:00 VN

    // Today future time
    const laterToday = formatVnDueBadge('2026-11-29T09:30:00.000Z', true, now);
    expect(laterToday.text).toBe('16:30 Hôm nay');
    expect(laterToday.isOverdue).toBe(false);

    // Today past time -> overdue
    const earlierToday = formatVnDueBadge('2026-11-29T07:00:00.000Z', true, now);
    expect(earlierToday.text).toBe('14:00 Hôm nay');
    expect(earlierToday.isOverdue).toBe(true);

    // All-day today -> not overdue on the same calendar day
    const allDayToday = formatVnDueBadge('2026-11-29T00:00:00+07:00', false, now);
    expect(allDayToday.text).toBe('Hôm nay');
    expect(allDayToday.isOverdue).toBe(false);
  });
});
