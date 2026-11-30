import { useState } from 'react';
import { BellRing, CheckCircle2, ChevronDown, ChevronRight, Plus, Sparkles } from 'lucide-react';
import { filterToday, toVnDateKey } from '../lib/domain';
import type { Quadrant, Reminder, TaskList } from '../types/models';
import { ReminderItem } from '../components/ReminderItem';

export interface TodayScreenProps {
  reminders: Reminder[];
  lists: TaskList[];
  isWorkerConfigured: boolean;
  onToggleComplete: (id: string) => void;
  onMoveQuadrant: (id: string, target: Quadrant) => void;
  onSelectReminder: (reminder: Reminder) => void;
  onOpenSettings: () => void;
  onQuickAddToday: () => void;
}

export function TodayScreen({
  reminders,
  lists,
  isWorkerConfigured,
  onToggleComplete,
  onMoveQuadrant,
  onSelectReminder,
  onOpenSettings,
  onQuickAddToday,
}: TodayScreenProps) {
  const [showCompleted, setShowCompleted] = useState(false);

  const listMap = new Map(lists.map((l) => [l.id, l]));
  const todayKey = toVnDateKey(new Date().toISOString());

  const dueTodayOrOverdue = filterToday(reminders);
  const completedToday = reminders.filter(
    (r) =>
      !r.deletedAt &&
      r.isCompleted &&
      ((r.completedAt && toVnDateKey(r.completedAt) === todayKey) ||
        (r.dueDate && toVnDateKey(r.dueDate) <= todayKey))
  );

  return (
    <div className="flex-1 overflow-y-auto overflow-x-hidden px-4 py-4 space-y-4 max-w-lg mx-auto w-full">
      {!isWorkerConfigured && (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3.5 flex items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <BellRing className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="text-xs text-amber-900 dark:text-amber-200">
              <p className="font-semibold">Chưa kết nối Worker nhắc Zalo</p>
              <p className="opacity-85 mt-0.5">
                App vẫn hoạt động offline 100%. Kết nối Zalo Bot để nhận thông báo đúng giờ.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenSettings}
            className="min-h-[44px] px-3.5 py-2 shrink-0 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold transition active:scale-95"
          >
            Cài đặt
          </button>
        </div>
      )}

      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-sm font-semibold text-slate-700 dark:text-slate-300">
            Cần hoàn thành ({dueTodayOrOverdue.length})
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Bao gồm việc hôm nay và quá hạn
          </p>
        </div>

        <button
          type="button"
          onClick={onQuickAddToday}
          className="min-h-[44px] px-3 py-2 rounded-xl bg-teal-500/10 text-teal-700 dark:text-teal-300 hover:bg-teal-500/20 text-xs font-semibold inline-flex items-center gap-1.5 transition"
        >
          <Plus className="w-4 h-4" />
          <span>Thêm việc hôm nay</span>
        </button>
      </div>

      <p className="text-[11px] text-slate-600 dark:text-slate-300 bg-teal-500/10 border border-teal-500/25 px-3 py-2 rounded-xl leading-relaxed">
        💬 <strong>Tạo lời nhắc nhanh từ Zalo:</strong> Nhắn{' '}
        <code>/nhac Họp nhóm 15h hôm nay !q1</code> hoặc <code>nhắc: Gọi khách 9h mai</code> cho Bot
        Zalo để tự lên lịch &amp; đồng bộ về App.
      </p>

      {dueTodayOrOverdue.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-800 p-8 text-center space-y-2">
          <Sparkles className="w-8 h-8 text-teal-500 mx-auto" />
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
            Không còn việc tồn đọng hôm nay!
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Chạm nút + bên dưới để lên lịch việc mới bằng tiếng Việt nhanh.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {dueTodayOrOverdue.map((reminder) => {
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

      {completedToday.length > 0 && (
        <div className="pt-2">
          <button
            type="button"
            onClick={() => setShowCompleted((v) => !v)}
            className="min-h-[44px] w-full flex items-center justify-between px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-900 text-xs font-semibold text-slate-600 dark:text-slate-300"
          >
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-teal-600" />
              <span>Đã hoàn thành hôm nay ({completedToday.length})</span>
            </span>
            {showCompleted ? (
              <ChevronDown className="w-4 h-4" />
            ) : (
              <ChevronRight className="w-4 h-4" />
            )}
          </button>

          {showCompleted && (
            <div className="mt-2 space-y-2">
              {completedToday.map((reminder) => {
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
        </div>
      )}
    </div>
  );
}
