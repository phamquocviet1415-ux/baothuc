import { useMemo, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Star, X } from 'lucide-react';
import {
  CAL_END,
  CAL_START,
  CAN,
  CAN_ELEMENT,
  CHI,
  CHI_ANIMAL,
  CHI_HOURS,
  CHI_ELEMENT,
  PROFILE,
  NUMEROLOGY_MEANING,
  elementCounts,
  evaluateMonth,
  favourableElements,
  monthsInRange,
  napAm,
  numerology,
  sunSign,
  yearStatus,
  type DayInfo,
  type Element,
} from '../lib/thongthu';

type View = 'month' | 'year' | 'profile';

const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const WEEKDAY_FULL = ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ Nhật'];
const ELEMENT_COLOR: Record<Element, string> = {
  Kim: 'bg-slate-400',
  Thủy: 'bg-sky-500',
  Mộc: 'bg-emerald-500',
  Hỏa: 'bg-rose-500',
  Thổ: 'bg-amber-600',
};

function initialMonth(): { year: number; month: number } {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  const key = y * 12 + m;
  if (key < CAL_START.year * 12 + CAL_START.month) return CAL_START;
  if (key > CAL_END.year * 12 + CAL_END.month) return CAL_END;
  return { year: y, month: m };
}

function isToday(d: DayInfo): boolean {
  const now = new Date();
  return d.solar.day === now.getDate() && d.solar.month === now.getMonth() + 1 && d.solar.year === now.getFullYear();
}

function lunarLabel(d: DayInfo): string {
  return d.lunar.day === 1 ? `${d.lunar.day}/${d.lunar.month}${d.lunar.leap ? 'N' : ''}` : String(d.lunar.day);
}

function VerdictIcon({ verdict, className = 'w-3 h-3' }: { verdict: DayInfo['verdict']; className?: string }) {
  if (verdict === 'good') return <Star className={`${className} text-red-600 fill-red-600`} aria-label="Ngày tốt" />;
  if (verdict === 'bad')
    return <X className={`${className} text-slate-900 dark:text-slate-100`} strokeWidth={3.5} aria-label="Ngày xấu" />;
  return null;
}

export function CalendarScreen() {
  const [view, setView] = useState<View>('month');
  const [cursor, setCursor] = useState(initialMonth);
  const [selected, setSelected] = useState<DayInfo | null>(null);
  const months = useMemo(() => monthsInRange(), []);
  const idx = months.findIndex((m) => m.year === cursor.year && m.month === cursor.month);

  return (
    <div className="flex-1 overflow-y-auto overflow-x-hidden px-4 py-4 space-y-4 max-w-lg mx-auto w-full">
      <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-slate-200/70 dark:bg-slate-800/70 text-sm font-medium">
        {(
          [
            ['month', 'Tháng'],
            ['year', 'Cả năm'],
            ['profile', 'Bản mệnh'],
          ] as Array<[View, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setView(key)}
            className={`min-h-[40px] rounded-xl transition ${
              view === key
                ? 'bg-white dark:bg-slate-900 text-teal-700 dark:text-teal-300 shadow-sm font-semibold'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {view === 'month' && (
        <MonthView
          year={cursor.year}
          month={cursor.month}
          canPrev={idx > 0}
          canNext={idx < months.length - 1}
          onPrev={() => idx > 0 && setCursor(months[idx - 1])}
          onNext={() => idx < months.length - 1 && setCursor(months[idx + 1])}
          onSelect={setSelected}
        />
      )}

      {view === 'year' && (
        <div className="space-y-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Lịch Thông Thư cá nhân hoá từ tháng 12/2026 đến hết tháng 12/2027 cho {PROFILE.name}. Chạm vào một ngày để xem chi tiết.
          </p>
          <Legend />
          {months.map((m) => (
            <MiniMonth
              key={`${m.year}-${m.month}`}
              year={m.year}
              month={m.month}
              onSelect={setSelected}
              onOpenMonth={() => {
                setCursor(m);
                setView('month');
              }}
            />
          ))}
        </div>
      )}

      {view === 'profile' && <ProfileView />}

      {selected && <DayDetailSheet day={selected} onClose={() => setSelected(null)} />}
    </div>
  );
}

function Legend() {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
      <span className="inline-flex items-center gap-1">
        <span className="w-3 h-3 rounded bg-green-100 dark:bg-green-500/20 border border-green-300 dark:border-green-500/40" />
        <VerdictIcon verdict="good" /> Ngày tốt — nên làm
      </span>
      <span className="inline-flex items-center gap-1">
        <VerdictIcon verdict="bad" /> Nên tránh
      </span>
      <span className="inline-flex items-center gap-1">
        <span className="w-3 h-3 rounded bg-amber-100 dark:bg-amber-500/20 border border-amber-300/70" /> Hoàng đạo
      </span>
    </div>
  );
}

function MonthView({
  year,
  month,
  canPrev,
  canNext,
  onPrev,
  onNext,
  onSelect,
}: {
  year: number;
  month: number;
  canPrev: boolean;
  canNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  onSelect: (d: DayInfo) => void;
}) {
  const days = useMemo(() => evaluateMonth(year, month), [year, month]);
  const lead = days[0].weekday;
  const lunarMonths = Array.from(new Set(days.map((d) => `${d.lunar.month}${d.lunar.leap ? ' nhuận' : ''}`)));
  const good = days.filter((d) => d.verdict === 'good');
  const bad = days.filter((d) => d.verdict === 'bad');

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={onPrev}
          disabled={!canPrev}
          aria-label="Tháng trước"
          className="h-10 w-10 rounded-xl inline-flex items-center justify-center bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 disabled:opacity-30"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>
        <div className="text-center">
          <div className="text-lg font-bold">
            Tháng {month}/{year}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Âm lịch tháng {lunarMonths.join(' – ')} · {days[days.length - 1].lunarYearCanChi}
          </div>
        </div>
        <button
          type="button"
          onClick={onNext}
          disabled={!canNext}
          aria-label="Tháng sau"
          className="h-10 w-10 rounded-xl inline-flex items-center justify-center bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 disabled:opacity-30"
        >
          <ChevronRight className="w-5 h-5" />
        </button>
      </div>

      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-2">
        <div className="grid grid-cols-7 text-center text-[11px] font-semibold text-slate-500 dark:text-slate-400 pb-1">
          {WEEKDAYS.map((w) => (
            <div key={w} className={w === 'CN' ? 'text-red-500' : ''}>
              {w}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {Array.from({ length: lead }, (_, i) => (
            <div key={`pad-${i}`} />
          ))}
          {days.map((d) => (
            <button
              key={d.jd}
              type="button"
              onClick={() => onSelect(d)}
              className={`relative min-h-[58px] rounded-xl px-1 pt-1 pb-0.5 flex flex-col items-center text-center border transition active:scale-95 ${
                d.verdict === 'good'
                  ? 'bg-green-100 dark:bg-green-500/20 border-green-300 dark:border-green-500/40'
                  : d.than12.good
                    ? 'bg-amber-50 dark:bg-amber-500/10 border-amber-200/80 dark:border-amber-500/20'
                    : 'bg-slate-50 dark:bg-slate-800/40 border-transparent'
              } ${isToday(d) ? 'ring-2 ring-teal-500' : ''}`}
            >
              <span
                className={`text-base font-bold leading-tight ${
                  d.weekday === 6 ? 'text-red-600 dark:text-red-400' : ''
                }`}
              >
                {d.solar.day}
              </span>
              <span
                className={`text-[10px] leading-tight ${
                  d.lunar.day === 1 ? 'text-red-600 dark:text-red-400 font-semibold' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {lunarLabel(d)}
              </span>
              <span className="text-[9px] leading-tight text-slate-400 dark:text-slate-500">{d.truc.name}</span>
              <span className="absolute top-1 right-1">
                <VerdictIcon verdict={d.verdict} className="w-2.5 h-2.5" />
              </span>
            </button>
          ))}
        </div>
      </div>

      <Legend />

      <section className="space-y-2">
        <h3 className="text-sm font-semibold text-red-700 dark:text-red-400 inline-flex items-center gap-1.5">
          <VerdictIcon verdict="good" className="w-4 h-4" /> Ngày tốt cho bạn ({good.length})
        </h3>
        {good.length === 0 && <p className="text-xs text-slate-500">Tháng này không có ngày đạt chuẩn tốt.</p>}
        {good.map((d) => (
          <DayRow key={d.jd} day={d} onSelect={onSelect} />
        ))}
      </section>

      <section className="space-y-2">
        <h3 className="text-sm font-semibold inline-flex items-center gap-1.5">
          <VerdictIcon verdict="bad" className="w-4 h-4" /> Ngày nên tránh ({bad.length})
        </h3>
        {bad.map((d) => (
          <DayRow key={d.jd} day={d} onSelect={onSelect} />
        ))}
      </section>
    </div>
  );
}

function DayRow({ day: d, onSelect }: { day: DayInfo; onSelect: (d: DayInfo) => void }) {
  const reason =
    d.verdict === 'bad'
      ? [...d.severe, ...d.badStars.map((s) => s.name), d.than12.good ? '' : `${d.than12.name} hắc đạo`]
          .filter(Boolean)
          .join(' · ')
      : [d.than12.name, `trực ${d.truc.name}`, ...d.goodStars.map((s) => s.name)].join(' · ');
  return (
    <button
      type="button"
      onClick={() => onSelect(d)}
      className={`w-full text-left rounded-xl border px-3 py-2 flex items-start gap-3 ${
        d.verdict === 'good'
          ? 'bg-green-50 dark:bg-green-500/15 border-green-300 dark:border-green-500/40'
          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
      }`}
    >
      <div className="w-12 shrink-0 text-center">
        <div className={`text-lg font-bold leading-tight ${d.verdict === 'good' ? 'text-red-600 dark:text-red-400' : ''}`}>
          {d.solar.day}/{d.solar.month}
        </div>
        <div className="text-[10px] text-slate-500">
          ÂL {d.lunar.day}/{d.lunar.month}
        </div>
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium">
          {WEEKDAY_FULL[d.weekday]} · {d.dayCanChi}
        </div>
        <div className="text-xs text-slate-500 dark:text-slate-400 truncate">{reason}</div>
        {d.verdict === 'good' && <div className="text-xs text-emerald-700 dark:text-emerald-400 truncate">Nên: {d.truc.nen}</div>}
      </div>
    </button>
  );
}

function MiniMonth({
  year,
  month,
  onSelect,
  onOpenMonth,
}: {
  year: number;
  month: number;
  onSelect: (d: DayInfo) => void;
  onOpenMonth: () => void;
}) {
  const days = useMemo(() => evaluateMonth(year, month), [year, month]);
  const lead = days[0].weekday;
  const good = days.filter((d) => d.verdict === 'good').length;
  const bad = days.filter((d) => d.verdict === 'bad').length;
  return (
    <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3">
      <button type="button" onClick={onOpenMonth} className="w-full flex items-baseline justify-between mb-2">
        <span className="font-semibold">
          Tháng {month}/{year}
        </span>
        <span className="text-xs text-slate-500">
          <span className="text-red-600">★ {good}</span> · ✕ {bad}
        </span>
      </button>
      <div className="grid grid-cols-7 gap-0.5 text-center">
        {WEEKDAYS.map((w) => (
          <div key={w} className="text-[9px] text-slate-400">
            {w}
          </div>
        ))}
        {Array.from({ length: lead }, (_, i) => (
          <div key={`pad-${i}`} />
        ))}
        {days.map((d) => (
          <button
            key={d.jd}
            type="button"
            onClick={() => onSelect(d)}
            className={`h-8 rounded-md text-[11px] leading-none flex flex-col items-center justify-center ${
              d.verdict === 'good'
                ? 'bg-green-100 text-green-800 font-bold dark:bg-green-500/20 dark:text-green-300'
                : d.verdict === 'bad'
                  ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900'
                  : 'text-slate-600 dark:text-slate-400'
            } ${isToday(d) ? 'ring-2 ring-teal-500' : ''}`}
          >
            {d.solar.day}
            <span className="text-[8px] opacity-70">{lunarLabel(d)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function Tag({ tone, children }: { tone: 'good' | 'bad' | 'neutral'; children: ReactNode }) {
  const cls =
    tone === 'good'
      ? 'bg-red-50 text-red-700 border-red-200 dark:bg-red-500/10 dark:text-red-300 dark:border-red-500/30'
      : tone === 'bad'
        ? 'bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-900 dark:border-slate-100'
        : 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
  return <span className={`inline-flex items-center rounded-lg border px-2 py-0.5 text-xs font-medium ${cls}`}>{children}</span>;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-1.5">
      <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{title}</h4>
      {children}
    </section>
  );
}

function DayDetailSheet({ day: d, onClose }: { day: DayInfo; onClose: () => void }) {
  const verdictText = d.verdict === 'good' ? 'Ngày tốt' : d.verdict === 'bad' ? 'Ngày nên tránh' : 'Ngày bình thường';
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Chi tiết ngày ${d.solar.day}/${d.solar.month}/${d.solar.year}`}
      className="fixed inset-0 z-50 flex flex-col justify-end overflow-hidden bg-slate-950/50 backdrop-blur-sm"
    >
      <div className="fixed inset-0" onClick={onClose} />
      <div className="relative z-10 w-full max-w-lg mx-auto max-h-[88dvh] overflow-y-auto overflow-x-hidden overscroll-contain touch-pan-y rounded-t-3xl bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-xs text-slate-500">{WEEKDAY_FULL[d.weekday]}</div>
            <div className="text-2xl font-bold">
              {d.solar.day}/{d.solar.month}/{d.solar.year}
            </div>
            <div className="text-sm text-slate-600 dark:text-slate-300">
              Âm lịch {d.lunar.day}/{d.lunar.month}
              {d.lunar.leap ? ' (nhuận)' : ''} · năm {d.lunarYearCanChi}
            </div>
            <div className="text-sm text-slate-600 dark:text-slate-300">
              Ngày <b>{d.dayCanChi}</b> · tháng {d.lunarMonthCanChi} · {d.napAm.name}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="h-9 w-9 shrink-0 rounded-xl inline-flex items-center justify-center bg-slate-100 dark:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div
          className={`rounded-2xl p-3 flex items-center gap-3 ${
            d.verdict === 'good'
              ? 'bg-green-100 dark:bg-green-500/20'
              : d.verdict === 'bad'
                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                : 'bg-slate-100 dark:bg-slate-800'
          }`}
        >
          <VerdictIcon verdict={d.verdict} className="w-6 h-6" />
          <div className="flex-1">
            <div className="font-semibold">
              {verdictText} <span className="text-xs font-normal opacity-70">(điểm {d.score > 0 ? `+${d.score}` : d.score})</span>
            </div>
            {d.severe.length > 0 && <div className="text-xs opacity-80">Đại kỵ: {d.severe.join(' · ')}</div>}
          </div>
        </div>

        <div className="space-y-1.5 text-sm">
          <p>
            <span className="font-semibold text-emerald-700 dark:text-emerald-400">Nên làm: </span>
            {d.summaryNen}
          </p>
          <p>
            <span className="font-semibold text-slate-900 dark:text-slate-100">Nên tránh: </span>
            {d.summaryKy}
          </p>
        </div>

        <Section title="Thông Thư">
          <div className="flex flex-wrap gap-1.5">
            <Tag tone={d.than12.good ? 'good' : 'bad'}>
              {d.than12.name} {d.than12.good ? 'Hoàng đạo' : 'Hắc đạo'}
            </Tag>
            <Tag tone={d.truc.good > 0 ? 'good' : d.truc.good < 0 ? 'bad' : 'neutral'}>Trực {d.truc.name}</Tag>
            <Tag tone={d.tu28.good ? 'good' : 'bad'}>Sao {d.tu28.full}</Tag>
            <Tag tone="neutral">
              Tiết {d.tietKhi}
              {d.termStarts ? ' (giao tiết)' : ''}
            </Tag>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Trực {d.truc.name} — nên {d.truc.nen}; kỵ {d.truc.ky}.
          </p>
        </Section>

        {d.goodStars.length > 0 && (
          <Section title="Sao tốt">
            <ul className="space-y-1 text-sm">
              {d.goodStars.map((s) => (
                <li key={s.name}>
                  <span className="text-red-600 dark:text-red-400 font-medium">★ {s.name}</span>
                  <span className="text-slate-500 dark:text-slate-400"> — {s.note}</span>
                </li>
              ))}
            </ul>
          </Section>
        )}

        {d.badStars.length > 0 && (
          <Section title="Sao xấu">
            <ul className="space-y-1 text-sm">
              {d.badStars.map((s) => (
                <li key={s.name}>
                  <span className="font-medium">✕ {s.name}</span>
                  <span className="text-slate-500 dark:text-slate-400"> — {s.note}</span>
                </li>
              ))}
            </ul>
          </Section>
        )}

        <Section title={`Riêng cho ${PROFILE.name}`}>
          {d.personal.length === 0 ? (
            <p className="text-sm text-slate-500">Ngày không xung không hợp với bản mệnh.</p>
          ) : (
            <ul className="space-y-1 text-sm">
              {d.personal.map((p) => (
                <li key={p.label} className={p.weight > 0 ? 'text-red-700 dark:text-red-400' : ''}>
                  {p.weight > 0 ? '★' : '✕'} {p.label}
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title="Giờ hoàng đạo">
          <div className="grid grid-cols-2 gap-1.5">
            {d.hours
              .filter((h) => h.hoangDao)
              .map((h) => (
                <div
                  key={h.chi}
                  className={`rounded-xl border px-2.5 py-1.5 text-sm ${
                    h.warnings.length
                      ? 'border-slate-300 dark:border-slate-700 opacity-70'
                      : 'border-red-200 bg-red-50/60 dark:border-red-500/30 dark:bg-red-500/10'
                  }`}
                >
                  <div className="font-medium">
                    {h.name} <span className="text-xs text-slate-500">{h.range}</span>
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {h.god}
                    {h.warnings.length > 0 && <span className="text-slate-900 dark:text-slate-100"> · kỵ: {h.warnings.join(', ')}</span>}
                  </div>
                </div>
              ))}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Giờ cần tránh:{' '}
            {d.hours
              .filter((h) => h.warnings.length > 0)
              .map((h) => `${h.name} (${h.range}: ${h.warnings.join(', ')})`)
              .join('; ')}
          </p>
        </Section>

        <Section title="Xuất hành">
          <p className="text-sm">
            Khổng Minh: <b className={d.khongMinh.good ? 'text-red-600 dark:text-red-400' : ''}>{d.khongMinh.name}</b> —{' '}
            {d.khongMinh.note}.
          </p>
          <p className="text-sm">
            Hỷ thần: <b>{d.hyThan}</b> · Tài thần: <b>{d.taiThan}</b>
          </p>
        </Section>
      </div>
    </div>
  );
}

function ProfileView() {
  const p = PROFILE;
  const counts = elementCounts(p);
  const fav = favourableElements(p);
  const num = numerology(p, [2026, 2027]);
  const myNapAm = napAm(p.pillars.year.can, p.pillars.year.chi);
  const yearsStatus = [2026, 2027].map((y) => yearStatus(p, y));
  const pillars: Array<[string, { can: number; chi: number }]> = [
    ['Giờ', p.pillars.hour],
    ['Ngày', p.pillars.day],
    ['Tháng', p.pillars.month],
    ['Năm', p.pillars.year],
  ];
  const maxCount = Math.max(...Object.values(counts), 1);
  const yZ = p.pillars.year.chi;

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
        <div>
          <div className="text-lg font-bold">{p.name}</div>
          <div className="text-sm text-slate-600 dark:text-slate-300">
            Sinh {p.hourLabel} ngày {p.lunarBirth.day}/{p.lunarBirth.month}/{p.lunarBirth.year} âm lịch (
            {p.solarBirth.day}/{p.solarBirth.month}/{p.solarBirth.year} dương lịch) tại {p.birthplace.name}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Giờ mặt trời thực tại {p.birthplace.name} ≈ {p.trueSolarTime} → giờ {CHI[p.pillars.hour.chi]} (
            {CHI_HOURS[p.pillars.hour.chi]})
          </div>
        </div>
        <div className="grid grid-cols-4 gap-1.5 text-center">
          {pillars.map(([label, pl]) => (
            <div key={label} className={`rounded-xl p-2 ${label === 'Ngày' ? 'bg-teal-50 dark:bg-teal-500/10' : 'bg-slate-50 dark:bg-slate-800/60'}`}>
              <div className="text-[10px] text-slate-500 uppercase">{label}</div>
              <div className="font-bold">{CAN[pl.can]}</div>
              <div className="font-bold">{CHI[pl.chi]}</div>
              <div className="text-[10px] text-slate-500">
                {CAN_ELEMENT[pl.can]} / {CHI_ELEMENT[pl.chi]}
              </div>
            </div>
          ))}
        </div>
        <div className="space-y-1">
          {(Object.keys(counts) as Element[]).map((e) => (
            <div key={e} className="flex items-center gap-2 text-xs">
              <span className="w-8">{e}</span>
              <div className="flex-1 h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div className={`h-full ${ELEMENT_COLOR[e]}`} style={{ width: `${(counts[e] / maxCount) * 100}%` }} />
              </div>
              <span className="w-4 text-right">{counts[e]}</span>
            </div>
          ))}
        </div>
        <ul className="text-sm space-y-1 text-slate-700 dark:text-slate-300">
          <li>
            Tuổi <b>{CAN[p.pillars.year.can]} {CHI[yZ]}</b> (con {CHI_ANIMAL[yZ]}) · mệnh <b>{myNapAm.name}</b>
          </li>
          <li>
            Nhật chủ <b>{CAN[p.pillars.day.can]} {fav.dayMaster}</b> sinh tháng Hợi (Thủy vượng), Thổ nhiều tiết khí →
            nhật chủ {fav.strong ? 'vượng' : 'nhược'}. Hành hợp (dụng thần): <b>{fav.favour.join(', ')}</b>; hạn chế:{' '}
            {fav.avoid.join(', ')}.
          </li>
          <li>Khuyết hành Kim — nên chi tiêu có kế hoạch, tránh quyết định tài chính vội vàng.</li>
          <li>
            Cung hoàng đạo: <b>{sunSign(p.solarBirth.day, p.solarBirth.month)}</b> (theo ngày dương lịch)
          </li>
        </ul>
      </div>

      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2">
        <h3 className="font-semibold">Thần số học</h3>
        <div className="grid grid-cols-3 gap-2 text-center">
          {(
            [
              ['Chủ đạo', num.lifePath],
              ['Sứ mệnh', num.expression],
              ['Linh hồn', num.soulUrge],
            ] as Array<[string, number]>
          ).map(([label, v]) => (
            <div key={label} className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-2">
              <div className="text-2xl font-bold text-teal-700 dark:text-teal-300">{v}</div>
              <div className="text-[11px] text-slate-500">{label}</div>
            </div>
          ))}
        </div>
        <p className="text-sm text-slate-700 dark:text-slate-300">
          Số chủ đạo {num.lifePath}: {NUMEROLOGY_MEANING[num.lifePath]}. Số sứ mệnh {num.expression}:{' '}
          {NUMEROLOGY_MEANING[num.expression]}.
        </p>
        <ul className="text-sm space-y-0.5">
          {num.personalYears.map((y) => (
            <li key={y.year}>
              Năm cá nhân {y.year}: <b>{y.value}</b> — {NUMEROLOGY_MEANING[y.value]}
            </li>
          ))}
        </ul>
      </div>

      {yearsStatus.map((y) => (
        <div key={y.year} className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2">
          <h3 className="font-semibold">
            Năm {y.year} ({y.canChi} · {y.yearNapAm.name}) — tuổi mụ {y.age}
          </h3>
          <div className="flex flex-wrap gap-1.5">
            <Tag tone={y.kimLau ? 'bad' : 'good'}>{y.kimLau ?? 'Không phạm Kim lâu'}</Tag>
            <Tag tone={y.hoangOcGood ? 'good' : 'bad'}>Hoang ốc: {y.hoangOc}</Tag>
            <Tag tone={y.batCuuTrachGood ? 'good' : 'bad'}>Bát cửu trạch: {y.batCuuTrach}</Tag>
            <Tag tone={y.tamTai ? 'bad' : 'good'}>{y.tamTai ? 'Phạm Tam tai' : 'Không Tam tai'}</Tag>
            {y.thaiTue.map((t) => (
              <Tag key={t} tone={t.includes('hợp') ? 'good' : 'bad'}>
                {t}
              </Tag>
            ))}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {y.kimLau || !y.hoangOcGood
              ? 'Năm này chưa thuận để tự đứng tên làm nhà / cưới hỏi; nếu cần, nên mượn tuổi hoặc chọn kỹ ngày giờ.'
              : 'Năm thuận cho việc lớn như làm nhà, cưới hỏi — vẫn nên chọn ngày tốt trong lịch.'}
          </p>
        </div>
      ))}

      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-1 text-sm">
        <h3 className="font-semibold">Lưu ý riêng theo tuổi {CAN[p.pillars.year.can]} {CHI[yZ]}</h3>
        <p>
          <span className="font-medium">✕ Ngày xung:</span> các ngày {CHI[(yZ + 6) % 12]}, đặc biệt Giáp Thân, Canh Thân (thiên khắc
          địa xung). Giờ Thân (15h–17h) cũng nên tránh việc quan trọng.
        </p>
        <p>
          <span className="font-medium text-red-700 dark:text-red-400">★ Ngày hợp:</span> tam hợp {CHI[(yZ + 4) % 12]},{' '}
          {CHI[(yZ + 8) % 12]}; lục hợp {CHI[(13 - yZ) % 12]}; quý nhân Sửu, Mùi, Hợi, Dậu.
        </p>
        <p>
          <span className="font-medium">Tam tai sắp tới:</span> 2028 – 2029 – 2030 (Thân, Dậu, Tuất).
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400 pt-1">
          Cách tính: 12 trực theo tiết khí; hoàng/hắc đạo, sao tốt xấu, Tam nương, Nguyệt kỵ, Dương công kỵ theo tháng/ngày âm
          lịch như sách Thông Thư; lớp cá nhân dựa trên bát tự ở trên. Lịch mang tính tham khảo.
        </p>
      </div>
    </div>
  );
}
