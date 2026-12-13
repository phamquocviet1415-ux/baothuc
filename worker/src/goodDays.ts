/**
 * Zalo messages for the personalised Thông Thư calendar: evening heads-up
 * before a good day, morning lines, and the /lich and /ngaytot commands.
 */
import { evaluateDay, jdToDate, PROFILE, type DayInfo } from '../../src/lib/thongthu';
import { jdFromDate } from '../../src/lib/lunar';

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const WEEKDAY_FULL = ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ Nhật'];
const WEEKDAY_SHORT = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

export interface VnDate {
  day: number;
  month: number;
  year: number;
  hour: number;
  key: string;
}

export function vnNow(nowMs: number): VnDate {
  const d = new Date(nowMs + VN_OFFSET_MS);
  return {
    day: d.getUTCDate(),
    month: d.getUTCMonth() + 1,
    year: d.getUTCFullYear(),
    hour: d.getUTCHours(),
    key: d.toISOString().slice(0, 10),
  };
}

export function addDays(date: { day: number; month: number; year: number }, n: number) {
  return jdToDate(jdFromDate(date.day, date.month, date.year) + n);
}

export function dayFor(date: { day: number; month: number; year: number }): DayInfo {
  return evaluateDay(date.day, date.month, date.year);
}

const solarLabel = (d: DayInfo) => `${d.solar.day}/${d.solar.month}/${d.solar.year}`;
const lunarLabel = (d: DayInfo) =>
  `ÂL ${d.lunar.day}/${d.lunar.month}${d.lunar.leap ? ' nhuận' : ''} ${d.lunarYearCanChi}`;

export const scoreLabel = (d: DayInfo) => `điểm ${d.score > 0 ? `+${d.score}` : d.score}`;

function verdictLabel(d: DayInfo): string {
  if (d.verdict === 'good') return `⭐ NGÀY TỐT (${scoreLabel(d)})`;
  if (d.verdict === 'bad')
    return `✖️ NGÀY XẤU — NÊN TRÁNH (${scoreLabel(d)}${d.severe.length ? `; ${d.severe.join(', ')}` : ''})`;
  return `○ Ngày bình thường (${scoreLabel(d)})`;
}

function goodHours(d: DayInfo): string {
  return d.hours
    .filter((h) => h.hoangDao && h.warnings.length === 0)
    .map((h) => `${h.name} (${h.range})`)
    .join(', ');
}

/** Full description of one day, used by /lich and the evening heads-up. */
export function formatDayDetail(d: DayInfo, heading?: string): string {
  const lines: string[] = [];
  if (heading) lines.push(heading);
  lines.push(`📅 ${WEEKDAY_FULL[d.weekday]} ${solarLabel(d)} (${lunarLabel(d)})`);
  lines.push(`Ngày ${d.dayCanChi} · ${d.than12.name} ${d.than12.good ? 'hoàng đạo' : 'hắc đạo'} · trực ${d.truc.name} · sao ${d.tu28.name}`);
  lines.push(`Đánh giá cho ${PROFILE.name}: ${verdictLabel(d)}`);
  lines.push(`✅ Nên: ${d.summaryNen}`);
  lines.push(`⛔ Tránh: ${d.summaryKy}`);
  const hours = goodHours(d);
  if (hours) lines.push(`🕐 Giờ tốt: ${hours}`);
  if (d.goodStars.length) lines.push(`🌟 Sao tốt: ${d.goodStars.map((s) => s.name).join(', ')}`);
  if (d.badStars.length) lines.push(`⚠️ Sao xấu: ${d.badStars.map((s) => s.name).join(', ')}`);
  if (d.personal.length) lines.push(`👤 Riêng bạn: ${d.personal.map((p) => p.label).join('; ')}`);
  lines.push(`🧭 Xuất hành: Hỷ thần ${d.hyThan} · Tài thần ${d.taiThan} · ${d.khongMinh.name}`);
  return lines.join('\n');
}

/** Short lines appended to the 07:00 morning summary. */
export function formatMorningLines(today: { day: number; month: number; year: number }): string[] {
  const d = dayFor(today);
  const lines = [`📅 Thông Thư hôm nay: ${lunarLabel(d)} · ngày ${d.dayCanChi} · trực ${d.truc.name} — ${verdictLabel(d)}`];
  if (d.verdict === 'good') {
    lines.push(`✅ Nên: ${d.summaryNen}`);
    const hours = goodHours(d);
    if (hours) lines.push(`🕐 Giờ tốt: ${hours}`);
  } else {
    const next = findGoodDays(addDays(today, 1), 1, 60)[0];
    if (next) lines.push(`⭐ Ngày tốt kế tiếp: ${WEEKDAY_FULL[next.weekday]} ${next.solar.day}/${next.solar.month} (${lunarLabel(next)})`);
  }
  return lines;
}

/** Why an ordinary day with a decent score still is not rated good. */
function notGoodReason(d: DayInfo): string {
  const reasons = [
    d.than12.good ? '' : `${d.than12.name} hắc đạo`,
    d.truc.name === 'Phá' ? 'trực Phá' : '',
    ...d.badStars.filter((s) => s.weight <= -2).map((s) => s.name),
  ].filter(Boolean);
  return reasons.length ? ` Chưa đạt ngày tốt vì: ${reasons.join(', ')}.` : '';
}

/** Evening forecast for tomorrow, sent every day: good, bad or ordinary, with its score. */
export function formatEveningForecast(tomorrow: DayInfo): string {
  const heading =
    tomorrow.verdict === 'good'
      ? `⭐ NHẮC NGÀY TỐT — ngày mai là ngày tốt cho bạn (${scoreLabel(tomorrow)}), hãy dành việc quan trọng cho ngày này!`
      : tomorrow.verdict === 'bad'
        ? `⚠️ CẢNH BÁO NGÀY XẤU — ngày mai nên tránh việc lớn (${scoreLabel(tomorrow)}).`
        : `📅 NGÀY MAI BÌNH THƯỜNG (${scoreLabel(tomorrow)}) — làm việc thường ngày được, việc lớn nên chờ ngày tốt.${notGoodReason(tomorrow)}`;
  const text = formatDayDetail(tomorrow, heading);
  if (tomorrow.verdict === 'good') return text;
  const next = findGoodDays(jdToDate(tomorrow.jd + 1), 1, 60)[0];
  return next
    ? `${text}\n⭐ Ngày tốt kế tiếp: ${WEEKDAY_FULL[next.weekday]} ${next.solar.day}/${next.solar.month} (${lunarLabel(next)}, ${scoreLabel(next)})`
    : text;
}

export function findGoodDays(
  from: { day: number; month: number; year: number },
  count: number,
  horizonDays: number
): DayInfo[] {
  const start = jdFromDate(from.day, from.month, from.year);
  const out: DayInfo[] = [];
  for (let i = 0; i < horizonDays && out.length < count; i++) {
    const d = dayFor(jdToDate(start + i));
    if (d.verdict === 'good') out.push(d);
  }
  return out;
}

export function formatGoodDayList(from: { day: number; month: number; year: number }): string {
  const days = findGoodDays(from, 7, 60);
  if (days.length === 0) return 'Không tìm thấy ngày tốt trong 60 ngày tới.';
  const lines = [`⭐ ${days.length} ngày tốt sắp tới cho ${PROFILE.name}:`];
  for (const d of days) {
    const stars = d.goodStars.map((s) => s.name).slice(0, 2);
    lines.push(
      `• ${WEEKDAY_SHORT[d.weekday]} ${d.solar.day}/${d.solar.month} (ÂL ${d.lunar.day}/${d.lunar.month}) ${d.dayCanChi} — ${d.than12.name}, trực ${d.truc.name}${stars.length ? `, ${stars.join(', ')}` : ''}`
    );
  }
  lines.push('Gõ /lich dd/mm để xem chi tiết một ngày.');
  return lines.join('\n');
}

/**
 * Parses the argument of /lich: empty → today, "mai" → tomorrow, "mốt"/"kia" →
 * +2, "dd/mm" or "dd/mm/yyyy" → that date (year defaults to the next occurrence).
 */
export function parseLichArg(arg: string, today: { day: number; month: number; year: number }) {
  const a = arg.trim().toLowerCase();
  if (!a || a === 'nay' || a === 'hôm nay' || a === 'hom nay') return today;
  if (a === 'mai' || a === 'ngày mai' || a === 'ngay mai') return addDays(today, 1);
  if (a === 'mốt' || a === 'mot' || a === 'kia' || a === 'ngày kia') return addDays(today, 2);
  const m = a.match(/^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?$/);
  if (!m) return null;
  const day = Number(m[1]);
  const month = Number(m[2]);
  let year = m[3] ? Number(m[3]) : today.year;
  if (year < 100) year += 2000;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  if (!m[3] && (month < today.month || (month === today.month && day < today.day))) year += 1;
  const back = jdToDate(jdFromDate(day, month, year));
  if (back.day !== day || back.month !== month) return null;
  return { day, month, year };
}
