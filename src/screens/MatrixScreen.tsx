import { useState } from 'react';
import {
  CalendarDays,
  FastForward,
  Flame,
  Plus,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { getQuadrant } from '../lib/domain';
import type { Quadrant, Reminder, TaskList } from '../types/models';
import { ReminderItem } from '../components/ReminderItem';

export interface MatrixScreenProps {
  reminders: Reminder[];
  lists: TaskList[];
  onToggleComplete: (id: string) => void;
  onMoveQuadrant: (id: string, target: Quadrant) => void;
  onSelectReminder: (reminder: Reminder) => void;
  onQuickAddInQuadrant: (quadrant: Quadrant) => void;
}

interface QuadrantMeta {
  key: Quadrant;
  title: string;
  subtitle: string;
  Icon: LucideIcon;
  iconColorClass: string;
  cardClass: string;
  activeCardClass: string;
  badgeClass: string;
}

const QUADRANTS: QuadrantMeta[] = [
  {
    key: 'Q1',
    title: 'Q1 - Làm ngay',
    subtitle: 'Quan trọng & Khẩn cấp',
    Icon: Flame,
    iconColorClass: 'text-red-500',
    cardClass:
      'bg-red-500/5 border-red-500/25 text-red-700 dark:text-red-300 hover:bg-red-500/10',
    activeCardClass:
      'bg-red-500/15 border-red-500 text-red-800 dark:text-red-200 ring-2 ring-red-500/40',
    badgeClass: 'bg-red-600 text-white',
  },
  {
    key: 'Q2',
    title: 'Q2 - Lên lịch',
    subtitle: 'Quan trọng & Không khẩn cấp',
    Icon: CalendarDays,
    iconColorClass: 'text-blue-600 dark:text-blue-400',
    cardClass:
      'bg-blue-500/5 border-blue-500/25 text-blue-700 dark:text-blue-300 hover:bg-blue-500/10',
    activeCardClass:
      'bg-blue-500/15 border-blue-600 text-blue-800 dark:text-blue-200 ring-2 ring-blue-500/40',
    badgeClass: 'bg-blue-600 text-white',
  },
  {
    key: 'Q3',
    title: 'Q3 - Ủy quyền',
    subtitle: 'Không quan trọng & Khẩn cấp',
    Icon: Users,
    iconColorClass: 'text-amber-500',
    cardClass:
      'bg-amber-500/5 border-amber-500/25 text-amber-700 dark:text-amber-300 hover:bg-amber-500/10',
    activeCardClass:
      'bg-amber-500/15 border-amber-500 text-amber-800 dark:text-amber-200 ring-2 ring-amber-500/40',
    badgeClass: 'bg-amber-500 text-white',
  },
  {
    key: 'Q4',
    title: 'Q4 - Để sau',
    subtitle: 'Không quan trọng & Không khẩn cấp',
    Icon: FastForward,
    iconColorClass: 'text-slate-500 dark:text-slate-400',
    cardClass:
      'bg-slate-500/5 border-slate-500/25 text-slate-700 dark:text-slate-300 hover:bg-slate-500/10',
    activeCardClass:
      'bg-slate-500/15 border-slate-500 text-slate-800 dark:text-slate-200 ring-2 ring-slate-500/40',
    badgeClass: 'bg-slate-600 text-white',
  },
];

export function MatrixScreen({
  reminders,
  lists,
  onToggleComplete,
  onMoveQuadrant,
  onSelectReminder,
  onQuickAddInQuadrant,
}: MatrixScreenProps) {
  const [activeQuadrant, setActiveQuadrant] = useState<Quadrant>('Q1');
  const listMap = new Map(lists.map((l) => [l.id, l]));

  const activeReminders = reminders.filter((r) => !r.deletedAt && !r.isCompleted);

  const itemsByQuadrant: Record<Quadrant, Reminder[]> = {
    Q1: [],
    Q2: [],
    Q3: [],
    Q4: [],
  };

  for (const r of activeReminders) {
    itemsByQuadrant[getQuadrant(r)].push(r);
  }

  for (const q of ['Q1', 'Q2', 'Q3', 'Q4'] as Quadrant[]) {
    itemsByQuadrant[q].sort((a, b) => a.quadrantSortOrder - b.quadrantSortOrder);
  }

  const activeIdx = QUADRANTS.findIndex((q) => q.key === activeQuadrant);

  return (
    <div className="flex-1 flex flex-col overflow-hidden max-w-lg mx-auto w-full">
      {/* Top half: 2x2 Eisenhower Grid */}
      <div className="shrink-0 px-4 pt-3 pb-2">
        <div className="grid grid-cols-2 gap-2.5">
          {QUADRANTS.map((q) => {
            const isSelected = q.key === activeQuadrant;
            const count = itemsByQuadrant[q.key].length;
            return (
              <button
                key={q.key}
                type="button"
                onClick={() => setActiveQuadrant(q.key)}
                aria-pressed={isSelected}
                className={`min-h-[84px] p-3 rounded-2xl border text-left flex flex-col justify-between transition-all active:scale-[0.98] ${
                  isSelected ? q.activeCardClass : q.cardClass
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-sm font-bold">
                    <q.Icon className={`w-4 h-4 shrink-0 ${q.iconColorClass}`} />
                    <span>{q.title}</span>
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-xs font-bold ${q.badgeClass}`}
                  >
                    {count}
                  </span>
                </div>
                <p className="text-[11px] opacity-80 leading-tight mt-1">{q.subtitle}</p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Bottom half: Sliding Quadrant Task Panels */}
      <div className="flex-1 overflow-hidden relative">
        <div
          className="h-full flex transition-transform duration-300 ease-out"
          style={{ transform: `translateX(-${activeIdx * 100}%)` }}
        >
          {QUADRANTS.map((q) => {
            const items = itemsByQuadrant[q.key];
            return (
              <section
                key={q.key}
                aria-label={q.title}
                className="w-full shrink-0 h-full overflow-y-auto overflow-x-hidden px-4 pt-2 pb-6 space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <q.Icon className={`w-4 h-4 ${q.iconColorClass}`} />
                    <h2 className="text-sm font-bold text-slate-800 dark:text-slate-200">
                      {q.title} ({items.length})
                    </h2>
                  </div>

                  <button
                    type="button"
                    onClick={() => onQuickAddInQuadrant(q.key)}
                    className="min-h-[44px] px-3 py-1.5 rounded-xl bg-slate-200/70 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold inline-flex items-center gap-1 transition"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Thêm vào {q.key}</span>
                  </button>
                </div>

                {items.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-800 p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                    Chưa có việc nào trong ô {q.title}.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {items.map((reminder) => {
                      const list = listMap.get(reminder.listId);
                      return (
                        <ReminderItem
                          key={reminder.id}
                          reminder={reminder}
                          listTitle={list?.title}
                          listColorHex={list?.colorHex}
                          onToggleComplete={onToggleComplete}
                          onMoveQuadrant={onMoveQuadrant}
                          onSelect={onSelectReminder}
                        />
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
