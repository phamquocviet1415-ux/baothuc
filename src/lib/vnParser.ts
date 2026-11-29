import type { Quadrant, RRuleFreq } from '../types/models';
import { quadrantFlags } from './domain';

export type ChipKind = 'date' | 'time' | 'quadrant' | 'important' | 'urgent' | 'rrule';

export interface ParsedChip {
  id: string;
  kind: ChipKind;
  label: string;
  rawToken: string;
}

export interface ParseResult {
  cleanTitle: string;
  dueDate?: string; // ISO
  hasTime: boolean;
  quadrant?: Quadrant;
  isImportant?: boolean;
  isUrgent?: boolean;
  rrule?: RRuleFreq;
  chips: ParsedChip[];
}

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

interface TokenSpan {
  start: number;
  end: number;
}

interface VnDateParts {
  year: number;
  month: number;
  day: number;
  dow: number;
}

type DateSpec =
  | { type: 'offset'; days: number; label: string }
  | { type: 'weekday'; dow: number; label: string }
  | { type: 'dmy'; day: number; month: number; year?: number; label: string };

interface CandidateMatch {
  id: string;
  kind: ChipKind;
  label: string;
  rawToken: string;
  start: number;
  end: number;
  time?: { hour: number; minute: number };
  date?: DateSpec;
  quadrant?: Quadrant;
  flag?: 'important' | 'urgent';
  rrule?: RRuleFreq;
  dependsOnTimeId?: string;
}

function stripDiacritics(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

function getVnDateParts(date: Date): VnDateParts {
  const vn = new Date(date.getTime() + VN_OFFSET_MS);
  return {
    year: vn.getUTCFullYear(),
    month: vn.getUTCMonth() + 1,
    day: vn.getUTCDate(),
    dow: vn.getUTCDay(),
  };
}

function addDaysVn(
  parts: Pick<VnDateParts, 'year' | 'month' | 'day'>,
  days: number
): { year: number; month: number; day: number } {
  const d = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days));
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
  };
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function buildVnIso(year: number, month: number, day: number, hour = 0, minute = 0): string {
  const yyyy = String(year).padStart(4, '0');
  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  const hh = String(hour).padStart(2, '0');
  const min = String(minute).padStart(2, '0');
  return new Date(`${yyyy}-${mm}-${dd}T${hh}:${min}:00+07:00`).toISOString();
}

function overlaps(start: number, end: number, spans: TokenSpan[]): boolean {
  return spans.some((s) => start < s.end && end > s.start);
}

function makeChipId(kind: ChipKind, start: number, rawToken: string): string {
  return `${kind}:${start}:${rawToken.toLowerCase()}`;
}

function resolvePeriodHour(hour: number, periodRaw: string | undefined): number | null {
  if (!periodRaw) {
    return hour >= 0 && hour <= 23 ? hour : null;
  }

  const period = stripDiacritics(periodRaw).toLowerCase();
  if (period === 'sang') {
    if (hour === 12) return 0;
    return hour >= 0 && hour <= 11 ? hour : null;
  }
  if (period === 'trua') {
    if (hour === 11 || hour === 12) return hour;
    if (hour >= 1 && hour <= 3) return hour + 12;
    return null;
  }
  if (period === 'chieu') {
    if (hour >= 1 && hour <= 6) return hour + 12;
    if (hour >= 13 && hour <= 18) return hour;
    return null;
  }
  if (period === 'toi') {
    if (hour >= 6 && hour <= 11) return hour + 12;
    if (hour >= 18 && hour <= 23) return hour;
    return null;
  }
  if (period === 'dem') {
    if (hour >= 10 && hour <= 11) return hour + 12;
    if (hour === 12) return 0;
    if ((hour >= 0 && hour <= 3) || (hour >= 22 && hour <= 23)) return hour;
    return null;
  }
  return null;
}

const WEEKDAY_MAP: Record<string, { dow: number; label: string }> = {
  '2': { dow: 1, label: 'Thứ 2' },
  hai: { dow: 1, label: 'Thứ 2' },
  '3': { dow: 2, label: 'Thứ 3' },
  ba: { dow: 2, label: 'Thứ 3' },
  '4': { dow: 3, label: 'Thứ 4' },
  tu: { dow: 3, label: 'Thứ 4' },
  '5': { dow: 4, label: 'Thứ 5' },
  nam: { dow: 4, label: 'Thứ 5' },
  '6': { dow: 5, label: 'Thứ 6' },
  sau: { dow: 5, label: 'Thứ 6' },
  '7': { dow: 6, label: 'Thứ 7' },
  bay: { dow: 6, label: 'Thứ 7' },
};

const RRULE_LABELS: Record<RRuleFreq, string> = {
  'FREQ=DAILY': 'Hằng ngày',
  'FREQ=WEEKLY': 'Hằng tuần',
  'FREQ=MONTHLY': 'Hằng tháng',
};

function isTrailingOnlyTagsOrRrule(
  fromIndex: number,
  input: string,
  trailingSpans: TokenSpan[]
): boolean {
  let pos = fromIndex;
  while (pos < input.length) {
    if (/\s/.test(input[pos])) {
      pos += 1;
      continue;
    }
    const span = trailingSpans.find((s) => s.start === pos);
    if (span) {
      pos = span.end;
      continue;
    }
    return false;
  }
  return true;
}

function findTagMatches(input: string): CandidateMatch[] {
  const results: CandidateMatch[] = [];
  const tagRegex = /(?<![\p{L}\p{N}_])!(q[1-4]|qt|kc)(?![\p{L}\p{N}_])/giu;
  for (const match of input.matchAll(tagRegex)) {
    const rawToken = match[0];
    const code = match[1].toLowerCase();
    const start = match.index!;
    const end = start + rawToken.length;

    if (code.startsWith('q') && code.length === 2 && code !== 'qt') {
      const q = code.toUpperCase() as Quadrant;
      results.push({
        id: makeChipId('quadrant', start, rawToken),
        kind: 'quadrant',
        label: q,
        rawToken,
        start,
        end,
        quadrant: q,
      });
    } else if (code === 'qt') {
      results.push({
        id: makeChipId('important', start, rawToken),
        kind: 'important',
        label: 'Quan trọng',
        rawToken,
        start,
        end,
        flag: 'important',
      });
    } else if (code === 'kc') {
      results.push({
        id: makeChipId('urgent', start, rawToken),
        kind: 'urgent',
        label: 'Khẩn cấp',
        rawToken,
        start,
        end,
        flag: 'urgent',
      });
    }
  }
  return results;
}

function findRRuleMatches(input: string, claimed: TokenSpan[]): CandidateMatch[] {
  const results: CandidateMatch[] = [];
  const rruleRegex =
    /(?<![\p{L}\p{N}_])(?:hằng|hàng|hang|mỗi|moi)\s+(ngày|ngay|tuần|tuan|tháng|thang)(?![\p{L}\p{N}_])/giu;

  for (const match of input.matchAll(rruleRegex)) {
    const rawToken = match[0];
    const start = match.index!;
    const end = start + rawToken.length;
    if (overlaps(start, end, claimed)) continue;

    const unit = stripDiacritics(match[1]).toLowerCase();
    const rrule: RRuleFreq =
      unit === 'ngay' ? 'FREQ=DAILY' : unit === 'tuan' ? 'FREQ=WEEKLY' : 'FREQ=MONTHLY';

    results.push({
      id: makeChipId('rrule', start, rawToken),
      kind: 'rrule',
      label: RRULE_LABELS[rrule],
      rawToken,
      start,
      end,
      rrule,
    });
  }
  return results;
}

function findTimeMatches(input: string, claimed: TokenSpan[]): CandidateMatch[] {
  const results: CandidateMatch[] = [];
  const timeRegex =
    /(?<![\p{L}\p{N}_:/])(\d{1,2})(?:[hg](\d{2})?|:(\d{2}))(?:\s+(sáng|sang|trưa|trua|chiều|chieu|tối|toi|đêm|dem))?(?![\p{L}\p{N}_:/])/giu;

  for (const match of input.matchAll(timeRegex)) {
    const fullToken = match[0];
    const start = match.index!;
    const rawHour = Number(match[1]);
    const rawMinuteStr = match[2] ?? match[3];
    const minute = rawMinuteStr !== undefined ? Number(rawMinuteStr) : 0;
    const period = match[4];

    if (minute < 0 || minute > 59) continue;

    let hour = resolvePeriodHour(rawHour, period);
    let rawToken = fullToken;
    let end = start + fullToken.length;

    // If the period word didn't fit (e.g. "15h sáng ..."), keep only the clock part if valid.
    if (hour === null && period) {
      const clockOnly = resolvePeriodHour(rawHour, undefined);
      if (clockOnly !== null) {
        hour = clockOnly;
        rawToken = fullToken.slice(0, fullToken.length - period.length).trimEnd();
        end = start + rawToken.length;
      }
    }

    if (hour === null) continue;
    if (overlaps(start, end, claimed)) continue;

    const label = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
    results.push({
      id: makeChipId('time', start, rawToken),
      kind: 'time',
      label,
      rawToken,
      start,
      end,
      time: { hour, minute },
    });
  }

  return results;
}

function findUnambiguousDateMatches(
  input: string,
  claimed: TokenSpan[],
  vnNow: VnDateParts
): CandidateMatch[] {
  const candidates: CandidateMatch[] = [];

  // 1. dd/mm or dd/mm/yyyy
  const dmyRegex = /(?<![\p{L}\p{N}_/])(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?(?![\p{L}\p{N}_/])/gu;
  for (const match of input.matchAll(dmyRegex)) {
    const rawToken = match[0];
    const start = match.index!;
    const end = start + rawToken.length;
    if (overlaps(start, end, claimed)) continue;

    const day = Number(match[1]);
    const month = Number(match[2]);
    const year = match[3] ? Number(match[3]) : undefined;

    if (month < 1 || month > 12 || day < 1 || day > 31) continue;
    const checkYear = year ?? vnNow.year;
    if (day > daysInMonth(checkYear, month) && !(year === undefined && month === 2 && day === 29)) {
      continue;
    }

    const label = year
      ? `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`
      : `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}`;

    candidates.push({
      id: makeChipId('date', start, rawToken),
      kind: 'date',
      label,
      rawToken,
      start,
      end,
      date: { type: 'dmy', day, month, year, label },
    });
  }

  // 2. Multi-word unambiguous Vietnamese date phrases & weekdays
  const phraseRegex =
    /(?<![\p{L}\p{N}_])(hôm\s+nay|hom\s+nay|ngày\s+mai|ngay\s+mai|ngày\s+kia|ngay\s+kia|ngày\s+mốt|ngay\s+mot|chủ\s+nhật|chu\s+nhat|(?:thứ|thu)\s+(?:2|3|4|5|6|7|hai|ba|tư|tu|năm|nam|sáu|sau|bảy|bẩy|bay))(?![\p{L}\p{N}_])/giu;

  for (const match of input.matchAll(phraseRegex)) {
    const rawToken = match[0];
    const start = match.index!;
    const end = start + rawToken.length;
    if (overlaps(start, end, claimed)) continue;

    const normalized = stripDiacritics(rawToken).toLowerCase().replace(/\s+/g, ' ');
    let dateSpec: DateSpec | undefined;

    if (normalized === 'hom nay') {
      dateSpec = { type: 'offset', days: 0, label: 'Hôm nay' };
    } else if (normalized === 'ngay mai') {
      dateSpec = { type: 'offset', days: 1, label: 'Ngày mai' };
    } else if (normalized === 'ngay kia' || normalized === 'ngay mot') {
      dateSpec = { type: 'offset', days: 2, label: 'Ngày kia' };
    } else if (normalized === 'chu nhat') {
      dateSpec = { type: 'weekday', dow: 0, label: 'Chủ nhật' };
    } else if (normalized.startsWith('thu ')) {
      const key = normalized.slice(4);
      const entry = WEEKDAY_MAP[key];
      if (entry) {
        dateSpec = { type: 'weekday', dow: entry.dow, label: entry.label };
      }
    }

    if (!dateSpec) continue;

    candidates.push({
      id: makeChipId('date', start, rawToken),
      kind: 'date',
      label: dateSpec.label,
      rawToken,
      start,
      end,
      date: dateSpec,
    });
  }

  candidates.sort((a, b) => a.start - b.start);
  return candidates;
}

function findShortDateMatches(
  input: string,
  claimed: TokenSpan[],
  trailingSpans: TokenSpan[],
  timeMatches: CandidateMatch[]
): CandidateMatch[] {
  const results: CandidateMatch[] = [];
  const shortRegex = /(?<![\p{L}\p{N}_])(nay|mai|mốt|mot|cn)(?![\p{L}\p{N}_])/giu;

  for (const match of input.matchAll(shortRegex)) {
    const rawToken = match[0];
    const start = match.index!;
    const end = start + rawToken.length;
    if (overlaps(start, end, claimed)) continue;

    const atEnd = isTrailingOnlyTagsOrRrule(end, input, trailingSpans);
    const afterAnchor = /(?:^|[^\p{L}\p{N}_])(?:lúc|luc|vào|vao|ngày|ngay)\s+$/iu.test(
      input.slice(0, start)
    );
    const adjTime = timeMatches.find(
      (t) =>
        (t.end <= start && /^\s+$/.test(input.slice(t.end, start))) ||
        (end <= t.start && /^\s+$/.test(input.slice(end, t.start)))
    );

    if (!atEnd && !afterAnchor && !adjTime) continue;

    const normalized = stripDiacritics(rawToken).toLowerCase();
    let dateSpec: DateSpec;
    if (normalized === 'nay') {
      dateSpec = { type: 'offset', days: 0, label: 'Hôm nay' };
    } else if (normalized === 'mai') {
      dateSpec = { type: 'offset', days: 1, label: 'Ngày mai' };
    } else if (normalized === 'mot') {
      dateSpec = { type: 'offset', days: 2, label: 'Ngày kia' };
    } else {
      dateSpec = { type: 'weekday', dow: 0, label: 'Chủ nhật' };
    }

    results.push({
      id: makeChipId('date', start, rawToken),
      kind: 'date',
      label: dateSpec.label,
      rawToken,
      start,
      end,
      date: dateSpec,
      dependsOnTimeId: !atEnd && !afterAnchor && adjTime ? adjTime.id : undefined,
    });
  }

  return results;
}

function resolveDmyDate(
  spec: Extract<DateSpec, { type: 'dmy' }>,
  vnNow: VnDateParts
): { year: number; month: number; day: number } {
  if (spec.year !== undefined) {
    return { year: spec.year, month: spec.month, day: spec.day };
  }

  let year = vnNow.year;
  if (spec.month < vnNow.month || (spec.month === vnNow.month && spec.day < vnNow.day)) {
    year += 1;
  }
  // Handle Feb 29 rolling to next leap year when year wasn't specified
  while (spec.day > daysInMonth(year, spec.month)) {
    year += 1;
  }
  return { year, month: spec.month, day: spec.day };
}

function resolveDueDate(
  activeDate: CandidateMatch | undefined,
  activeTime: CandidateMatch | undefined,
  now: Date,
  vnNow: VnDateParts
): string | undefined {
  const hour = activeTime?.time?.hour ?? 0;
  const minute = activeTime?.time?.minute ?? 0;

  if (activeDate?.date) {
    const spec = activeDate.date;
    let target: { year: number; month: number; day: number };

    if (spec.type === 'offset') {
      target = addDaysVn(vnNow, spec.days);
    } else if (spec.type === 'weekday') {
      let daysAhead = (spec.dow - vnNow.dow + 7) % 7;
      if (daysAhead === 0 && activeTime) {
        const candidateMs = Date.parse(buildVnIso(vnNow.year, vnNow.month, vnNow.day, hour, minute));
        if (candidateMs <= now.getTime()) {
          daysAhead = 7;
        }
      }
      target = addDaysVn(vnNow, daysAhead);
    } else {
      target = resolveDmyDate(spec, vnNow);
    }

    return buildVnIso(target.year, target.month, target.day, hour, minute);
  }

  if (activeTime?.time) {
    const todayIso = buildVnIso(vnNow.year, vnNow.month, vnNow.day, hour, minute);
    if (Date.parse(todayIso) > now.getTime()) {
      return todayIso;
    }
    const tomorrow = addDaysVn(vnNow, 1);
    return buildVnIso(tomorrow.year, tomorrow.month, tomorrow.day, hour, minute);
  }

  return undefined;
}

function buildCleanTitle(input: string, activeCandidates: CandidateMatch[]): string {
  const sorted = [...activeCandidates].sort((a, b) => a.start - b.start);
  let cursor = 0;
  let output = '';

  for (const token of sorted) {
    if (token.start > cursor) {
      output += input.slice(cursor, token.start);
    }
    cursor = Math.max(cursor, token.end);
  }
  if (cursor < input.length) {
    output += input.slice(cursor);
  }

  return output.replace(/\s+/g, ' ').trim();
}

export function parseVietnameseQuickAdd(
  input: string,
  now: Date = new Date(),
  ignoredChipIds?: Set<string>
): ParseResult {
  const vnNow = getVnDateParts(now);
  const claimed: TokenSpan[] = [];

  const tagMatches = findTagMatches(input);
  claimed.push(...tagMatches);

  const rruleMatches = findRRuleMatches(input, claimed);
  claimed.push(...rruleMatches);

  const timeMatches = findTimeMatches(input, claimed);
  claimed.push(...timeMatches);

  const unambiguousDates = findUnambiguousDateMatches(input, claimed, vnNow);
  const chosenUnambiguous = unambiguousDates.slice(0, 1);
  claimed.push(...chosenUnambiguous);

  const shortDates =
    chosenUnambiguous.length === 0
      ? findShortDateMatches(input, claimed, [...tagMatches, ...rruleMatches], timeMatches).slice(
          0,
          1
        )
      : [];

  const allCandidates: CandidateMatch[] = [
    ...tagMatches,
    ...rruleMatches,
    ...timeMatches,
    ...chosenUnambiguous,
    ...shortDates,
  ];

  const ignored = ignoredChipIds ?? new Set<string>();
  const activeTimeIds = new Set(
    timeMatches.filter((t) => !ignored.has(t.id)).map((t) => t.id)
  );

  const activeCandidates = allCandidates
    .filter(
      (c) =>
        !ignored.has(c.id) &&
        (!c.dependsOnTimeId || activeTimeIds.has(c.dependsOnTimeId))
    )
    .sort((a, b) => a.start - b.start);

  const activeDate = activeCandidates.find((c) => c.kind === 'date');
  const activeTime = activeCandidates.find((c) => c.kind === 'time');
  const activeQuadrant = activeCandidates.find((c) => c.kind === 'quadrant');
  const activeImportant = activeCandidates.find((c) => c.kind === 'important');
  const activeUrgent = activeCandidates.find((c) => c.kind === 'urgent');
  const activeRRule = activeCandidates.find((c) => c.kind === 'rrule');

  const dueDate = resolveDueDate(activeDate, activeTime, now, vnNow);
  const hasTime = Boolean(activeTime);

  let quadrant: Quadrant | undefined;
  let isImportant: boolean | undefined;
  let isUrgent: boolean | undefined;

  if (activeQuadrant?.quadrant) {
    quadrant = activeQuadrant.quadrant;
    const flags = quadrantFlags(quadrant);
    isImportant = flags.isImportant;
    isUrgent = flags.isUrgent;
  }
  if (activeImportant) {
    isImportant = true;
  }
  if (activeUrgent) {
    isUrgent = true;
  }

  const rrule = activeRRule?.rrule;
  const cleanTitle = buildCleanTitle(input, activeCandidates);
  const chips: ParsedChip[] = activeCandidates.map(({ id, kind, label, rawToken }) => ({
    id,
    kind,
    label,
    rawToken,
  }));

  return {
    cleanTitle,
    dueDate,
    hasTime,
    quadrant,
    isImportant,
    isUrgent,
    rrule,
    chips,
  };
}
