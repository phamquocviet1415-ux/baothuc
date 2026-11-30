import { useEffect, useMemo, useState } from 'react';
import { Bell, Calendar, Flame, Send, Star, X } from 'lucide-react';
import { quadrantFlags, shouldAutoUrgent, toVnDateKey } from '../lib/domain';
import { parseVietnameseQuickAdd } from '../lib/vnParser';
import type { AlertOffset, Quadrant, Reminder, TaskList } from '../types/models';

export interface QuickAddSheetProps {
  isOpen: boolean;
  lists: TaskList[];
  defaultListId?: string;
  defaultQuadrant?: Quadrant;
  defaultToday?: boolean;
  onClose: () => void;
  onCreate: (input: Partial<Reminder> & { title: string; listId?: string }) => Promise<void>;
}

const ALERT_OPTIONS: Array<{ offset: AlertOffset; label: string }> = [
  { offset: 60, label: 'Trước 1 giờ' },
  { offset: 30, label: 'Trước 30 phút' },
  { offset: 0, label: 'Đúng giờ' },
];

function buildVnDayIso(daysFromToday: number, timeSourceIso?: string): string {
  const now = new Date();
  const todayKey = toVnDateKey(now.toISOString());
  const [y, m, d] = todayKey.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1, d + daysFromToday));
  const yyyy = target.getUTCFullYear();
  const mm = String(target.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(target.getUTCDate()).padStart(2, '0');

  let clock = '00:00';
  if (timeSourceIso) {
    const formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Ho_Chi_Minh',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const formatted = formatter.format(new Date(timeSourceIso));
    if (/^\d{2}:\d{2}$/.test(formatted)) {
      clock = formatted;
    }
  }

  return new Date(`${yyyy}-${mm}-${dd}T${clock}:00+07:00`).toISOString();
}

export function QuickAddSheet({
  isOpen,
  lists,
  defaultListId,
  defaultQuadrant,
  defaultToday,
  onClose,
  onCreate,
}: QuickAddSheetProps) {
  const [text, setText] = useState('');
  const [ignoredChipIds, setIgnoredChipIds] = useState<Set<string>>(() => new Set());
  const [quickDateChoice, setQuickDateChoice] = useState<'today' | 'tomorrow' | null>(null);
  const [manualImportant, setManualImportant] = useState<boolean | null>(null);
  const [manualUrgent, setManualUrgent] = useState<boolean | null>(null);
  const [selectedListId, setSelectedListId] = useState<string>('');
  const [alertOffsets, setAlertOffsets] = useState<AlertOffset[]>([0]);

  // Reset form state ONLY when sheet opens (not when lists live-query updates)
  useEffect(() => {
    if (!isOpen) return;
    setText('');
    setIgnoredChipIds(new Set());
    setQuickDateChoice(defaultToday ? 'today' : null);
    setManualImportant(null);
    setManualUrgent(null);
    setSelectedListId(defaultListId ?? '');
    setAlertOffsets([0]);
  }, [isOpen, defaultListId, defaultQuadrant, defaultToday]);

  // Populate fallback default listId once lists load if none was chosen yet
  useEffect(() => {
    if (!isOpen || selectedListId) return;
    const fallbackList =
      defaultListId ?? lists.find((l) => l.isDefault)?.id ?? lists[0]?.id ?? '';
    if (fallbackList) {
      setSelectedListId(fallbackList);
    }
  }, [isOpen, selectedListId, defaultListId, lists]);

  const parsed = useMemo(
    () => parseVietnameseQuickAdd(text, new Date(), ignoredChipIds),
    [text, ignoredChipIds]
  );

  if (!isOpen) return null;

  const hasExplicitDateChip = parsed.chips.some((c) => c.kind === 'date');

  // If the user explicitly clicked [Hôm nay] or [Ngày mai], apply that day (preserving any parsed clock time);
  // otherwise use the parser's dueDate (or if an explicit date chip exists and quickDateChoice wasn't clicked after, use parsed.dueDate).
  let effectiveDueDate: string | undefined;
  if (quickDateChoice !== null && !hasExplicitDateChip) {
    effectiveDueDate = buildVnDayIso(
      quickDateChoice === 'today' ? 0 : 1,
      parsed.hasTime ? parsed.dueDate : undefined
    );
  } else if (parsed.dueDate) {
    effectiveDueDate = parsed.dueDate;
  } else if (quickDateChoice !== null) {
    effectiveDueDate = buildVnDayIso(quickDateChoice === 'today' ? 0 : 1);
  }

  const effectiveHasTime = parsed.hasTime;
  const defaultQuadFlags = defaultQuadrant ? quadrantFlags(defaultQuadrant) : undefined;

  const effectiveImportant =
    manualImportant !== null
      ? manualImportant
      : (parsed.isImportant ?? defaultQuadFlags?.isImportant ?? false);

  const effectiveUrgent =
    manualUrgent !== null
      ? manualUrgent
      : (parsed.isUrgent ??
        defaultQuadFlags?.isUrgent ??
        (effectiveDueDate ? shouldAutoUrgent(effectiveDueDate) : false));

  function toggleChipIgnore(chipId: string) {
    setIgnoredChipIds((prev) => {
      const next = new Set(prev);
      if (next.has(chipId)) {
        next.delete(chipId);
      } else {
        next.add(chipId);
      }
      return next;
    });
  }

  function handleQuickDatePill(choice: 'today' | 'tomorrow') {
    // If there is an active parsed date chip, ignore it so the manual pill takes effect cleanly
    const dateChips = parsed.chips.filter((c) => c.kind === 'date');
    if (dateChips.length > 0) {
      setIgnoredChipIds((prev) => {
        const next = new Set(prev);
        for (const dc of dateChips) next.add(dc.id);
        return next;
      });
      setQuickDateChoice(choice);
      return;
    }
    setQuickDateChoice((c) => (c === choice ? null : choice));
  }

  function toggleAlertOffset(offset: AlertOffset) {
    setAlertOffsets((prev) =>
      prev.includes(offset) ? prev.filter((o) => o !== offset) : [...prev, offset]
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const finalTitle = (parsed.cleanTitle || text).trim();
    if (!finalTitle) return;

    await onCreate({
      title: finalTitle,
      listId: selectedListId || undefined,
      dueDate: effectiveDueDate,
      hasTime: effectiveHasTime,
      isImportant: effectiveImportant,
      isUrgent: effectiveUrgent,
      rrule: parsed.rrule,
      alertOffsets: effectiveDueDate ? alertOffsets : [0],
    });
    onClose();
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Thêm lời nhắc nhanh"
      className="fixed inset-0 z-50 flex flex-col justify-end overflow-hidden bg-slate-950/50 backdrop-blur-sm"
    >
      <div className="fixed inset-0" onClick={onClose} />

      <form
        onSubmit={handleSubmit}
        className="relative z-10 w-full max-w-lg mx-auto max-h-[88dvh] overflow-y-auto overflow-x-hidden overscroll-contain touch-pan-y rounded-t-3xl bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-2xl space-y-3.5"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100">
            Thêm lời nhắc nhanh
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng khung thêm nhanh"
            className="h-11 w-11 -mr-2 inline-flex items-center justify-center rounded-full text-slate-400 hover:text-slate-600"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Input box */}
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={text}
            onChange={(e) => {
              const nextVal = e.target.value;
              setText(nextVal);
              if (!nextVal.trim()) {
                setIgnoredChipIds(new Set());
              }
            }}
            placeholder="VD: Họp nhóm 15h mai !q1 hằng tuần..."
            autoFocus
            className="flex-1 min-h-[48px] px-3.5 rounded-2xl bg-slate-100 dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500"
          />

          <button
            type="submit"
            disabled={!text.trim()}
            aria-label="Lưu lời nhắc"
            className="h-12 w-12 shrink-0 rounded-2xl bg-teal-600 hover:bg-teal-500 disabled:opacity-40 text-white inline-flex items-center justify-center transition active:scale-95"
          >
            <Send className="w-5 h-5" />
          </button>
        </div>

        {/* Interactive Parsed Preview Chips (tappable to cancel/restore into title) */}
        {parsed.chips.length > 0 && (
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              {parsed.chips.map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => toggleChipIgnore(chip.id)}
                  aria-label={`Hủy tách từ khóa ${chip.label} (${chip.rawToken})`}
                  className="min-h-[44px] px-3 py-1.5 rounded-xl bg-teal-500/15 border border-teal-500/30 text-teal-800 dark:text-teal-200 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-red-500/15 hover:border-red-500/30 hover:text-red-700 dark:hover:text-red-300 transition"
                >
                  <span>{chip.label}</span>
                  <span className="text-[10px] opacity-70">({chip.rawToken}) ✕</span>
                </button>
              ))}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Tiêu đề sẽ lưu:{' '}
              <strong className="text-slate-800 dark:text-slate-200">
                {parsed.cleanTitle || text}
              </strong>{' '}
              (chạm chip để giữ lại từ gốc)
            </p>
          </div>
        )}

        {/* Quick one-tap pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => handleQuickDatePill('today')}
            aria-pressed={quickDateChoice === 'today' && !hasExplicitDateChip}
            className={`min-h-[44px] px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 border transition ${
              quickDateChoice === 'today' && !hasExplicitDateChip
                ? 'bg-teal-600 text-white border-teal-600'
                : 'bg-slate-100 dark:bg-slate-800 border-transparent text-slate-700 dark:text-slate-300'
            }`}
          >
            <Calendar className="w-3.5 h-3.5" />
            <span>Hôm nay</span>
          </button>

          <button
            type="button"
            onClick={() => handleQuickDatePill('tomorrow')}
            aria-pressed={quickDateChoice === 'tomorrow' && !hasExplicitDateChip}
            className={`min-h-[44px] px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 border transition ${
              quickDateChoice === 'tomorrow' && !hasExplicitDateChip
                ? 'bg-blue-600 text-white border-blue-600'
                : 'bg-slate-100 dark:bg-slate-800 border-transparent text-slate-700 dark:text-slate-300'
            }`}
          >
            <Calendar className="w-3.5 h-3.5" />
            <span>Ngày mai</span>
          </button>

          <button
            type="button"
            onClick={() => setManualImportant(!effectiveImportant)}
            aria-pressed={effectiveImportant}
            className={`min-h-[44px] px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 border transition ${
              effectiveImportant
                ? 'bg-amber-500 text-white border-amber-500'
                : 'bg-slate-100 dark:bg-slate-800 border-transparent text-slate-700 dark:text-slate-300'
            }`}
          >
            <Star className="w-3.5 h-3.5" />
            <span>Quan trọng</span>
          </button>

          <button
            type="button"
            onClick={() => setManualUrgent(!effectiveUrgent)}
            aria-pressed={effectiveUrgent}
            className={`min-h-[44px] px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 border transition ${
              effectiveUrgent
                ? 'bg-red-600 text-white border-red-600'
                : 'bg-slate-100 dark:bg-slate-800 border-transparent text-slate-700 dark:text-slate-300'
            }`}
          >
            <Flame className="w-3.5 h-3.5" />
            <span>Khẩn cấp</span>
          </button>
        </div>

        {/* List selector */}
        {lists.length > 1 && (
          <div className="flex items-center gap-2">
            <label htmlFor="quick-add-list" className="text-xs font-semibold text-slate-500">
              Danh sách:
            </label>
            <select
              id="quick-add-list"
              value={selectedListId}
              onChange={(e) => setSelectedListId(e.target.value)}
              className="min-h-[44px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold"
            >
              {lists.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.title}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Zalo Alert Offsets (visible whenever the reminder has a date) */}
        {effectiveDueDate && (
          <div className="p-3 rounded-2xl bg-slate-100/80 dark:bg-slate-800/60 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
              <Bell className="w-3.5 h-3.5 text-teal-600" />
              <span>Nhắc qua Zalo</span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {ALERT_OPTIONS.map((opt) => {
                const active = alertOffsets.includes(opt.offset);
                return (
                  <button
                    key={opt.offset}
                    type="button"
                    onClick={() => toggleAlertOffset(opt.offset)}
                    aria-pressed={active}
                    className={`min-h-[44px] px-2 py-1.5 rounded-xl text-xs font-semibold border transition ${
                      active
                        ? 'bg-teal-600 text-white border-teal-600'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            {!effectiveHasTime && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Việc cả ngày tính mốc theo 08:00 sáng
              </p>
            )}
          </div>
        )}
      </form>
    </div>
  );
}
