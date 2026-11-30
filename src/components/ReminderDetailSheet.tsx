import { useEffect, useState } from 'react';
import {
  Bell,
  CalendarDays,
  FastForward,
  Flame,
  Trash2,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react';
import {
  getQuadrant,
  quadrantFlags,
  shouldAutoUrgent,
  toVnDateKey,
} from '../lib/domain';
import type {
  AlertOffset,
  Quadrant,
  Reminder,
  RRuleFreq,
  TaskList,
} from '../types/models';

export interface ReminderDetailSheetProps {
  reminder: Reminder | null;
  lists: TaskList[];
  onClose: () => void;
  onSave: (id: string, patch: Partial<Reminder>) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

const ALERT_OPTIONS: Array<{ offset: AlertOffset; label: string }> = [
  { offset: 60, label: 'Trước 1 giờ' },
  { offset: 30, label: 'Trước 30 phút' },
  { offset: 0, label: 'Đúng giờ' },
];

const QUADRANT_OPTIONS: Array<{
  key: Quadrant;
  label: string;
  Icon: LucideIcon;
  colorClass: string;
}> = [
  {
    key: 'Q1',
    label: 'Q1 Làm ngay',
    Icon: Flame,
    colorClass: 'bg-red-600 text-white border-red-600',
  },
  {
    key: 'Q2',
    label: 'Q2 Lên lịch',
    Icon: CalendarDays,
    colorClass: 'bg-blue-600 text-white border-blue-600',
  },
  {
    key: 'Q3',
    label: 'Q3 Ủy quyền',
    Icon: Users,
    colorClass: 'bg-amber-500 text-white border-amber-500',
  },
  {
    key: 'Q4',
    label: 'Q4 Để sau',
    Icon: FastForward,
    colorClass: 'bg-slate-600 text-white border-slate-600',
  },
];

function extractVnTimeInput(iso: string): string {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  return formatter.format(new Date(iso));
}

function buildVnIsoFromDateAndTime(dateKey: string, hasTime: boolean, timeStr: string): string {
  const clock = hasTime && /^\d{2}:\d{2}$/.test(timeStr) ? timeStr : '00:00';
  return new Date(`${dateKey}T${clock}:00+07:00`).toISOString();
}

export function ReminderDetailSheet({
  reminder,
  lists,
  onClose,
  onSave,
  onDelete,
}: ReminderDetailSheetProps) {
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [dateKey, setDateKey] = useState('');
  const [hasTime, setHasTime] = useState(false);
  const [timeStr, setTimeStr] = useState('09:00');
  const [isImportant, setIsImportant] = useState(false);
  const [isUrgent, setIsUrgent] = useState(false);
  const [rrule, setRrule] = useState<RRuleFreq | ''>('');
  const [listId, setListId] = useState('');
  const [alertOffsets, setAlertOffsets] = useState<AlertOffset[]>([0]);
  const [autoUrgentHint, setAutoUrgentHint] = useState(false);

  useEffect(() => {
    if (!reminder) return;
    setTitle(reminder.title);
    setNotes(reminder.notes ?? '');
    if (reminder.dueDate) {
      setDateKey(toVnDateKey(reminder.dueDate));
      setTimeStr(reminder.hasTime ? extractVnTimeInput(reminder.dueDate) : '09:00');
    } else {
      setDateKey('');
      setTimeStr('09:00');
    }
    setHasTime(reminder.hasTime);
    setIsImportant(reminder.isImportant);
    setIsUrgent(reminder.isUrgent);
    setRrule(reminder.rrule ?? '');
    setListId(reminder.listId);
    setAlertOffsets(
      Array.isArray(reminder.alertOffsets) ? [...reminder.alertOffsets] : [0]
    );
    setAutoUrgentHint(false);
  }, [reminder]);

  if (!reminder) return null;

  const currentQuadrant = getQuadrant({ isImportant, isUrgent });

  function handleDateChange(newDateKey: string) {
    setDateKey(newDateKey);
    if (newDateKey) {
      const candidateIso = buildVnIsoFromDateAndTime(newDateKey, hasTime, timeStr);
      if (shouldAutoUrgent(candidateIso)) {
        setIsUrgent(true);
        setAutoUrgentHint(true);
      }
    } else {
      setAutoUrgentHint(false);
    }
  }

  function handleSelectQuadrant(q: Quadrant) {
    const flags = quadrantFlags(q);
    setIsImportant(flags.isImportant);
    setIsUrgent(flags.isUrgent);
  }

  function toggleAlertOffset(offset: AlertOffset) {
    setAlertOffsets((prev) =>
      prev.includes(offset) ? prev.filter((o) => o !== offset) : [...prev, offset]
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!reminder) return;
    const trimmed = title.trim();
    if (!trimmed) return;

    const dueDate = dateKey
      ? buildVnIsoFromDateAndTime(dateKey, hasTime, timeStr)
      : undefined;

    await onSave(reminder.id, {
      title: trimmed,
      notes: notes.trim() ? notes.trim() : undefined,
      dueDate,
      hasTime: Boolean(dateKey && hasTime),
      isImportant,
      isUrgent,
      rrule: rrule || undefined,
      listId,
      alertOffsets: dateKey ? alertOffsets : [],
    });
    onClose();
  }

  async function handleDelete() {
    if (!reminder) return;
    await onDelete(reminder.id);
    onClose();
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Chi tiết lời nhắc"
      className="fixed inset-0 z-50 flex flex-col justify-end overflow-hidden bg-slate-950/50 backdrop-blur-sm"
    >
      <div className="fixed inset-0" onClick={onClose} />

      <form
        onSubmit={handleSubmit}
        className="relative z-10 w-full max-w-lg mx-auto max-h-[88dvh] overflow-y-auto overflow-x-hidden overscroll-contain touch-pan-y rounded-t-3xl bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl space-y-3.5"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold">Chi tiết & Chỉnh sửa</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng chi tiết lời nhắc"
            className="h-11 w-11 -mr-2 inline-flex items-center justify-center rounded-full text-slate-400"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-2.5">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Tiêu đề lời nhắc"
            className="w-full min-h-[48px] px-3.5 rounded-2xl bg-slate-100 dark:bg-slate-800 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-teal-500"
          />

          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Ghi chú thêm (tùy chọn)..."
            rows={2}
            className="w-full p-3.5 rounded-2xl bg-slate-100 dark:bg-slate-800 text-xs focus:outline-none focus:ring-2 focus:ring-teal-500"
          />
        </div>

        {/* Quadrant Picker */}
        <div className="space-y-1.5">
          <label className="text-xs font-bold text-slate-600 dark:text-slate-300">
            Ô Ma trận Eisenhower
          </label>
          <div className="grid grid-cols-2 gap-2">
            {QUADRANT_OPTIONS.map((opt) => {
              const active = currentQuadrant === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => handleSelectQuadrant(opt.key)}
                  aria-pressed={active}
                  className={`min-h-[44px] px-3 py-2 rounded-xl text-xs font-semibold border transition inline-flex items-center justify-center gap-1.5 ${
                    active
                      ? opt.colorClass
                      : 'bg-slate-100 dark:bg-slate-800 border-transparent text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <opt.Icon className="w-4 h-4 shrink-0" />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
          {autoUrgentHint && (
            <p className="text-[11px] text-amber-600 dark:text-amber-400 inline-flex items-center gap-1">
              <Flame className="w-3.5 h-3.5" />
              <span>Đã tự động bật Khẩn cấp vì hạn trong vòng 24 giờ tới (bạn có thể đổi lại).</span>
            </p>
          )}
        </div>

        {/* Date & Time */}
        <div className="grid grid-cols-2 gap-2.5">
          <div className="space-y-1">
            <label htmlFor="detail-due-date" className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              Ngày hẹn
            </label>
            <input
              id="detail-due-date"
              type="date"
              value={dateKey}
              onChange={(e) => handleDateChange(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-medium"
            />
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <label htmlFor="detail-due-time" className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Giờ cụ thể
              </label>
              <input
                type="checkbox"
                checked={hasTime}
                disabled={!dateKey}
                onChange={(e) => setHasTime(e.target.checked)}
                aria-label="Đặt giờ cụ thể"
                className="w-4 h-4 accent-teal-600"
              />
            </div>
            <input
              id="detail-due-time"
              type="time"
              value={timeStr}
              disabled={!dateKey || !hasTime}
              onChange={(e) => setTimeStr(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-medium disabled:opacity-40"
            />
          </div>
        </div>

        {/* Repeat & List */}
        <div className="grid grid-cols-2 gap-2.5">
          <div className="space-y-1">
            <label htmlFor="detail-rrule" className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              Lặp lại
            </label>
            <select
              id="detail-rrule"
              value={rrule}
              onChange={(e) => setRrule(e.target.value as RRuleFreq | '')}
              className="w-full min-h-[44px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-medium"
            >
              <option value="">Không lặp</option>
              <option value="FREQ=DAILY">Hằng ngày</option>
              <option value="FREQ=WEEKLY">Hằng tuần</option>
              <option value="FREQ=MONTHLY">Hằng tháng</option>
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="detail-list" className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              Danh sách
            </label>
            <select
              id="detail-list"
              value={listId}
              onChange={(e) => setListId(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-medium"
            >
              {lists.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.title}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Zalo Alert Offsets */}
        {dateKey && (
          <div className="p-3 rounded-2xl bg-slate-100/80 dark:bg-slate-800/60 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold">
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
            {!hasTime && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Việc cả ngày tính mốc theo 08:00 sáng
              </p>
            )}
          </div>
        )}

        {/* Footer actions */}
        <div className="flex items-center justify-between gap-3 pt-2">
          <button
            type="button"
            onClick={handleDelete}
            className="min-h-[44px] px-3.5 rounded-xl bg-red-500/10 text-red-600 dark:text-red-400 hover:bg-red-500/20 text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Trash2 className="w-4 h-4" />
            <span>Xóa việc</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold"
            >
              Hủy
            </button>
            <button
              type="submit"
              className="min-h-[44px] px-5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold"
            >
              Lưu thay đổi
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
