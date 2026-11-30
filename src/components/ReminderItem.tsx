import {
  Bell,
  Calendar,
  CalendarDays,
  Check,
  FastForward,
  Flame,
  Repeat,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { computeDueAtIso, getQuadrant, toVnDateKey } from '../lib/domain';
import type { AlertOffset, Quadrant, Reminder, RRuleFreq } from '../types/models';

export interface ReminderItemProps {
  reminder: Reminder;
  listTitle?: string;
  listColorHex?: string;
  onToggleComplete: (id: string) => void;
  onMoveQuadrant: (id: string, target: Quadrant) => void;
  onSelect: (reminder: Reminder) => void;
}

const RRULE_LABELS: Record<RRuleFreq, string> = {
  'FREQ=DAILY': 'Hằng ngày',
  'FREQ=WEEKLY': 'Hằng tuần',
  'FREQ=MONTHLY': 'Hằng tháng',
};

const OFFSET_SHORT: Record<AlertOffset, string> = {
  0: 'Đúng giờ',
  30: '-30p',
  60: '-1g',
};

const QUADRANT_ICONS: Array<{
  quadrant: Quadrant;
  label: string;
  Icon: LucideIcon;
  activeClass: string;
  inactiveClass: string;
}> = [
  {
    quadrant: 'Q1',
    label: 'Chuyển sang Q1 Làm ngay',
    Icon: Flame,
    activeClass:
      'bg-red-500/15 text-red-600 dark:text-red-400 ring-1 ring-red-500/50 scale-105',
    inactiveClass: 'text-slate-400 dark:text-slate-500 hover:text-red-500',
  },
  {
    quadrant: 'Q2',
    label: 'Chuyển sang Q2 Lên lịch',
    Icon: CalendarDays,
    activeClass:
      'bg-blue-500/15 text-blue-600 dark:text-blue-400 ring-1 ring-blue-500/50 scale-105',
    inactiveClass: 'text-slate-400 dark:text-slate-500 hover:text-blue-500',
  },
  {
    quadrant: 'Q3',
    label: 'Chuyển sang Q3 Ủy quyền',
    Icon: Users,
    activeClass:
      'bg-amber-500/15 text-amber-600 dark:text-amber-400 ring-1 ring-amber-500/50 scale-105',
    inactiveClass: 'text-slate-400 dark:text-slate-500 hover:text-amber-500',
  },
  {
    quadrant: 'Q4',
    label: 'Chuyển sang Q4 Để sau',
    Icon: FastForward,
    activeClass:
      'bg-slate-500/15 text-slate-700 dark:text-slate-200 ring-1 ring-slate-500/50 scale-105',
    inactiveClass: 'text-slate-400 dark:text-slate-500 hover:text-slate-600',
  },
];

export function formatVnDueBadge(
  dueDateIso: string,
  hasTime: boolean,
  now: Date = new Date()
): { text: string; isOverdue: boolean } {
  const todayKey = toVnDateKey(now.toISOString());
  const dueKey = toVnDateKey(dueDateIso);
  const [y, m, d] = dueKey.split('-');
  const todayYear = todayKey.slice(0, 4);

  let datePart = `${d}/${m}`;
  if (dueKey === todayKey) {
    datePart = 'Hôm nay';
  } else if (y !== todayYear) {
    datePart = `${d}/${m}/${y}`;
  }

  let timePart = '';
  if (hasTime) {
    const formatter = new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    timePart = `${formatter.format(new Date(dueDateIso))} `;
  }

  const effectiveDueIso = computeDueAtIso(dueDateIso, hasTime);
  const isOverdue = hasTime
    ? Boolean(effectiveDueIso && new Date(effectiveDueIso).getTime() < now.getTime())
    : dueKey < todayKey;

  return {
    text: `${timePart}${datePart}`,
    isOverdue,
  };
}

function formatZaloOffsetsLabel(offsets: AlertOffset[]): string | null {
  if (!offsets || offsets.length === 0) return null;
  const sorted = [...offsets].sort((a, b) => a - b);
  return sorted.map((o) => OFFSET_SHORT[o] ?? `${o}p`).join(', ');
}

export function ReminderItem({
  reminder,
  listTitle,
  listColorHex,
  onToggleComplete,
  onMoveQuadrant,
  onSelect,
}: ReminderItemProps) {
  const quadrant = getQuadrant(reminder);
  const dueInfo = reminder.dueDate
    ? formatVnDueBadge(reminder.dueDate, reminder.hasTime)
    : null;
  const zaloLabel = reminder.dueDate ? formatZaloOffsetsLabel(reminder.alertOffsets) : null;

  return (
    <div
      className={`group flex items-start gap-2 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 px-3 py-2.5 shadow-sm transition ${
        reminder.isCompleted ? 'opacity-65' : ''
      }`}
    >
      <button
        type="button"
        onClick={() => onToggleComplete(reminder.id)}
        aria-label={
          reminder.isCompleted
            ? `Bỏ đánh dấu hoàn thành: ${reminder.title}`
            : `Đánh dấu hoàn thành: ${reminder.title}`
        }
        className="h-11 w-11 -ml-1 -my-1 shrink-0 inline-flex items-center justify-center rounded-xl active:scale-90 transition"
      >
        <span
          className={`w-6 h-6 rounded-full border-2 inline-flex items-center justify-center transition-colors ${
            reminder.isCompleted
              ? 'bg-teal-600 border-teal-600 text-white'
              : quadrant === 'Q1'
                ? 'border-red-500 hover:bg-red-500/10'
                : quadrant === 'Q2'
                  ? 'border-blue-600 hover:bg-blue-600/10'
                  : quadrant === 'Q3'
                    ? 'border-amber-500 hover:bg-amber-500/10'
                    : 'border-slate-400 hover:bg-slate-400/10'
          }`}
        >
          {reminder.isCompleted && <Check className="w-3.5 h-3.5 stroke-[3]" />}
        </span>
      </button>

      <div className="flex-1 min-w-0">
        <button
          type="button"
          onClick={() => onSelect(reminder)}
          className="w-full text-left py-0.5 focus:outline-none"
        >
          <div
            className={`w-full text-sm font-medium leading-snug break-words ${
              reminder.isCompleted
                ? 'line-through text-slate-400 dark:text-slate-500'
                : 'text-slate-900 dark:text-slate-100'
            }`}
          >
            {reminder.title}
          </div>

          {reminder.notes && (
            <p className="mt-0.5 w-full text-xs text-slate-500 dark:text-slate-400 line-clamp-2 break-words">
              {reminder.notes}
            </p>
          )}
        </button>

        <div className="mt-1.5 flex items-center justify-between gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => onSelect(reminder)}
            className="flex flex-wrap items-center gap-1.5 text-left focus:outline-none"
          >
            {dueInfo && (
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium ${
                  dueInfo.isOverdue && !reminder.isCompleted
                    ? 'bg-red-500/10 text-red-600 dark:text-red-400 border border-red-500/30 font-semibold'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                <Calendar className="w-3 h-3" />
                <span>{dueInfo.text}</span>
              </span>
            )}

            {reminder.rrule && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-indigo-500/10 text-indigo-600 dark:text-indigo-300">
                <Repeat className="w-3 h-3" />
                <span>{RRULE_LABELS[reminder.rrule]}</span>
              </span>
            )}

            {zaloLabel && (
              <span
                title={`Nhắc Zalo: ${zaloLabel}`}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-teal-500/10 text-teal-700 dark:text-teal-300"
              >
                <Bell className="w-3 h-3" />
                <span>{zaloLabel}</span>
              </span>
            )}

            {listTitle && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                <span
                  className="w-2 h-2 rounded-full"
                  style={{ backgroundColor: listColorHex ?? '#0d9488' }}
                />
                <span>{listTitle}</span>
              </span>
            )}
          </button>

          {!reminder.isCompleted && (
            <div
              className="shrink-0 flex items-center gap-0.5 -mr-1 ml-auto"
              aria-label="Đổi nhanh ô ma trận"
            >
              {QUADRANT_ICONS.map(({ quadrant: qKey, label, Icon, activeClass, inactiveClass }) => {
                const isCurrent = quadrant === qKey;
                return (
                  <button
                    key={qKey}
                    type="button"
                    onClick={() => {
                      if (!isCurrent) onMoveQuadrant(reminder.id, qKey);
                    }}
                    aria-label={label}
                    aria-pressed={isCurrent}
                    title={label}
                    className={`h-8 w-8 inline-flex items-center justify-center rounded-lg active:scale-90 transition ${
                      isCurrent ? activeClass : inactiveClass
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
