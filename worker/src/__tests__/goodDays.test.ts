import { afterEach, describe, expect, it, vi } from 'vitest';
import { createInMemoryWorkerStore } from '../storage';
import { handleRequest, runCronTick } from '../index';
import { addDays, dayFor, findGoodDays, formatMorningLines, parseLichArg } from '../goodDays';
import { jdFromDate } from '../../../src/lib/lunar';
import type { WorkerEnv } from '../types';

const ENV: WorkerEnv = {
  ZALO_BOT_TOKEN: '123:abc',
  APP_SECRET: 'app-secret',
  ZALO_WEBHOOK_SECRET: 'webhook-secret-123',
  ALLOWED_ORIGIN: '*',
};

function recordingFetch() {
  const sent: string[] = [];
  const fn = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
    if (init?.body) {
      const parsed = JSON.parse(String(init.body)) as { text?: string };
      if (parsed.text) sent.push(parsed.text);
    }
    return new Response(JSON.stringify({ ok: true, result: { message_id: 'm1' } }), { status: 200 });
  });
  return { sent, fetch: fn as unknown as typeof fetch, mock: fn };
}

/** ISO instant for a Vietnam local date at the given hour (UTC+7). */
function vnIso(date: { day: number; month: number; year: number }, hour: number, minute = 0): string {
  return new Date(Date.UTC(date.year, date.month - 1, date.day, hour - 7, minute)).toISOString();
}

const FROM = { day: 1, month: 12, year: 2026 };
const goodDay = findGoodDays(FROM, 1, 60)[0];
const eveBeforeGood = addDays(goodDay.solar, -1);

function findNonGoodEve() {
  for (let i = 0; i < 60; i++) {
    const d = addDays(FROM, i);
    if (dayFor(addDays(d, 1)).verdict !== 'good') return d;
  }
  throw new Error('no non-good day found');
}

afterEach(() => {
  vi.useRealTimers();
});

describe('Thông Thư good-day reminders via Zalo', () => {
  it('parses /lich arguments', () => {
    const today = { day: 13, month: 12, year: 2026 };
    expect(parseLichArg('', today)).toEqual(today);
    expect(parseLichArg('mai', today)).toEqual({ day: 14, month: 12, year: 2026 });
    expect(parseLichArg('20/12', today)).toEqual({ day: 20, month: 12, year: 2026 });
    expect(parseLichArg('5/1', today)).toEqual({ day: 5, month: 1, year: 2027 });
    expect(parseLichArg('3/2/27', today)).toEqual({ day: 3, month: 2, year: 2027 });
    expect(parseLichArg('31/2', today)).toBeNull();
    expect(parseLichArg('abc', today)).toBeNull();
  });

  it('sends a heads-up at 20:00 the evening before a good day, once', async () => {
    const store = createInMemoryWorkerStore();
    await store.setSetting('chat_id', 'chat-1');
    const rec = recordingFetch();

    await runCronTick(ENV, store, vnIso(eveBeforeGood, 20, 0), rec.fetch);
    await runCronTick(ENV, store, vnIso(eveBeforeGood, 20, 1), rec.fetch);

    expect(rec.sent).toHaveLength(1);
    expect(rec.sent[0]).toContain('NHẮC NGÀY TỐT');
    expect(rec.sent[0]).toMatch(/điểm \+\d+/);
    expect(rec.sent[0]).toContain(`${goodDay.solar.day}/${goodDay.solar.month}/${goodDay.solar.year}`);
    expect(rec.sent[0]).toContain('Giờ tốt');
  });

  it('also warns about bad and ordinary days, always with the score', async () => {
    const store = createInMemoryWorkerStore();
    await store.setSetting('chat_id', 'chat-1');
    const rec = recordingFetch();
    const eve = findNonGoodEve();
    const tomorrow = dayFor(addDays(eve, 1));
    await runCronTick(ENV, store, vnIso(eve, 20, 0), rec.fetch);
    expect(rec.sent).toHaveLength(1);
    expect(rec.sent[0]).toMatch(tomorrow.verdict === 'bad' ? /CẢNH BÁO NGÀY XẤU/ : /NGÀY MAI BÌNH THƯỜNG/);
    expect(rec.sent[0]).toContain(`điểm ${tomorrow.score > 0 ? `+${tomorrow.score}` : tomorrow.score}`);
    expect(rec.sent[0]).toContain('Ngày tốt kế tiếp');

    // Both kinds of day appear in the range and each gets its own heading
    const kinds = new Set<string>();
    for (let i = 0; i < 30; i++) kinds.add(dayFor(addDays(FROM, i)).verdict);
    expect(kinds).toEqual(new Set(['good', 'bad', 'neutral']));
  });

  it('retries until 22:00 when Zalo fails, then stops; respects the off switch', async () => {
    const store = createInMemoryWorkerStore();
    await store.setSetting('chat_id', 'chat-1');
    const failing = vi.fn().mockImplementation(async () =>
      new Response(JSON.stringify({ ok: false, error_code: 500, description: 'down' }), { status: 500 })
    );
    await runCronTick(ENV, store, vnIso(eveBeforeGood, 20, 0), failing as unknown as typeof fetch);
    expect(failing).toHaveBeenCalledTimes(1);
    const rec = recordingFetch();
    await runCronTick(ENV, store, vnIso(eveBeforeGood, 21, 45), rec.fetch);
    expect(rec.sent).toHaveLength(1);

    const late = createInMemoryWorkerStore();
    await late.setSetting('chat_id', 'chat-1');
    const rec2 = recordingFetch();
    await runCronTick(ENV, late, vnIso(eveBeforeGood, 22, 0), rec2.fetch);
    await runCronTick(ENV, late, vnIso(eveBeforeGood, 19, 59), rec2.fetch);
    expect(rec2.sent).toHaveLength(0);

    const off = createInMemoryWorkerStore();
    await off.setSetting('chat_id', 'chat-1');
    await off.setSetting('good_day_alert', 'false');
    await runCronTick(ENV, off, vnIso(eveBeforeGood, 20, 0), rec2.fetch);
    expect(rec2.sent).toHaveLength(0);
  });

  it('adds the Thông Thư line to the 07:00 summary', async () => {
    const store = createInMemoryWorkerStore();
    await store.setSetting('chat_id', 'chat-1');
    const rec = recordingFetch();
    await runCronTick(ENV, store, vnIso(goodDay.solar, 7, 2), rec.fetch);
    expect(rec.sent).toHaveLength(1);
    expect(rec.sent[0]).toContain('Tóm tắt buổi sáng');
    expect(rec.sent[0]).toContain('Thông Thư hôm nay');
    expect(rec.sent[0]).toContain('NGÀY TỐT');
    expect(formatMorningLines(findNonGoodEve()).join('\n')).toMatch(/Ngày tốt kế tiếp|NGÀY TỐT/);
  });

  it('still sends a good-day morning note when the summary is off', async () => {
    const store = createInMemoryWorkerStore();
    await store.setSetting('chat_id', 'chat-1');
    await store.setSetting('morning_summary', 'false');
    const rec = recordingFetch();
    await runCronTick(ENV, store, vnIso(goodDay.solar, 7, 0), rec.fetch);
    expect(rec.sent).toHaveLength(1);
    expect(rec.sent[0]).not.toContain('Tóm tắt buổi sáng');
    expect(rec.sent[0]).toContain('Thông Thư hôm nay');
  });

  it('answers /ngaytot and /lich from Zalo', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(vnIso(FROM, 9, 0)));
    const store = createInMemoryWorkerStore();
    await store.setSetting('chat_id', 'chat-1');
    const rec = recordingFetch();
    for (const text of ['/ngaytot', '/lich 20/12', '/lich hôm qua']) {
      await handleRequest(
        new Request('https://w.dev/zalo/webhook', {
          method: 'POST',
          headers: { 'X-Bot-Api-Secret-Token': 'webhook-secret-123' },
          body: JSON.stringify({ message: { chat: { id: 'chat-1' }, text } }),
        }),
        ENV,
        store,
        rec.fetch
      );
    }
    expect(rec.sent).toHaveLength(3);
    expect(rec.sent[0]).toContain('ngày tốt sắp tới');
    expect(rec.sent[0]).toContain(`${goodDay.solar.day}/${goodDay.solar.month}`);
    expect(rec.sent[1]).toContain('20/12/2026');
    expect(rec.sent[1]).toContain('Nên:');
    expect(rec.sent[2]).toContain('Không hiểu ngày');
    expect(jdFromDate(20, 12, 2026)).toBe(dayFor({ day: 20, month: 12, year: 2026 }).jd);
  });
});

describe('good-day test message', () => {
  it('POST /api/test-good-day sends a sample of tonight\'s forecast', async () => {
    const store = createInMemoryWorkerStore();
    await store.setSetting('chat_id', 'chat-1');
    const rec = recordingFetch();
    const res = await handleRequest(
      new Request('https://w.dev/api/test-good-day', {
        method: 'POST',
        headers: { Authorization: 'Bearer app-secret' },
      }),
      ENV,
      store,
      rec.fetch
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; date: string };
    expect(body.ok).toBe(true);
    expect(rec.sent).toHaveLength(1);
    expect(rec.sent[0]).toContain('TIN THỬ');
    expect(rec.sent[0]).toMatch(/điểm [+-]?\d+/);
  });

  it('cron honours a one-shot good_day_test_request flag', async () => {
    const store = createInMemoryWorkerStore();
    await store.setSetting('chat_id', 'chat-1');
    await store.setSetting('good_day_test_request', '1');
    const rec = recordingFetch();
    await runCronTick(ENV, store, vnIso(FROM, 10, 0), rec.fetch);
    await runCronTick(ENV, store, vnIso(FROM, 10, 1), rec.fetch);
    expect(rec.sent).toHaveLength(1);
    expect(rec.sent[0]).toContain('TIN THỬ');
    expect(await store.getSetting('good_day_test_request')).toBeNull();
  });
});
