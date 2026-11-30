import { useState, useMemo } from 'react';
import {
  Calendar,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  FolderKanban,
  Layers,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  buildMonthCalendarGrid,
  filterToday,
  getQuadrant,
  groupScheduledByDate,
  toVnDateKey,
} from '../lib/domain';
import type { Quadrant, Reminder, TaskList } from '../types/models';
import { ReminderItem } from '../components/ReminderItem';

export interface ListsScreenProps {
  reminders: Reminder[];
  lists: TaskList[];
  onToggleComplete: (id: string) => void;
  onMoveQuadrant: (id: string, target: Quadrant) => void;
  onSelectReminder: (reminder: Reminder) => void;
  onCreateList: (input: { title: string; colorHex: string; iconName: string }) => Promise<void>;
  onUpdateList: (id: string, patch: Partial<TaskList>) => Promise<void>;
  onDeleteList: (listId: string) => Promise<void>;
  onQuickAddInList: (listId?: string) => void;
}

type ActiveView =
  | { kind: 'smart'; key: 'today' | 'scheduled' | 'all' }
  | { kind: 'list'; listId: string };

const LIST_COLORS = [
  '#0d9488',
  '#2563eb',
  '#7c3aed',
  '#db2777',
  '#ea580c',
  '#16a34a',
  '#475569',
];

function formatDateHeading(dateKey: string): string {
  const [y, m, d] = dateKey.split('-');
  return `Ngày ${d}/${m}/${y}`;
}

export function ListsScreen({
  reminders,
  lists,
  onToggleComplete,
  onMoveQuadrant,
  onSelectReminder,
  onCreateList,
  onUpdateList,
  onDeleteList,
  onQuickAddInList,
}: ListsScreenProps) {
  const [activeView, setActiveView] = useState<ActiveView>({
    kind: 'smart',
    key: 'scheduled',
  });
  const [showNewListForm, setShowNewListForm] = useState(false);
  const [newListTitle, setNewListTitle] = useState('');
  const [newListColor, setNewListColor] = useState(LIST_COLORS[0]);
  const [editingList, setEditingList] = useState<TaskList | null>(null);
  const [editListTitle, setEditListTitle] = useState('');
  const [editListColor, setEditListColor] = useState(LIST_COLORS[0]);
  const [confirmDeleteList, setConfirmDeleteList] = useState<TaskList | null>(null);

  const todayKey = useMemo(() => toVnDateKey(new Date().toISOString()), []);
  const [initialYear, initialMonth] = useMemo(() => {
    const [y, m] = todayKey.split('-').map(Number);
    return [y, m];
  }, [todayKey]);

  const [calendarYear, setCalendarYear] = useState<number>(initialYear);
  const [calendarMonth, setCalendarMonth] = useState<number>(initialMonth);
  const [selectedDateKey, setSelectedDateKey] = useState<string | null>(todayKey);

  const activeReminders = reminders.filter((r) => !r.deletedAt && !r.isCompleted);
  const todayItems = filterToday(reminders);
  const scheduledGroups = groupScheduledByDate(reminders);
  const scheduledCount = scheduledGroups.reduce((acc, g) => acc + g.items.length, 0);

  const scheduledMap = useMemo(() => {
    const map = new Map<string, Reminder[]>();
    for (const g of scheduledGroups) {
      map.set(g.dateKey, g.items);
    }
    return map;
  }, [scheduledGroups]);

  const calendarCells = useMemo(
    () => buildMonthCalendarGrid(calendarYear, calendarMonth),
    [calendarYear, calendarMonth]
  );

  function goPrevMonth() {
    if (calendarMonth === 1) {
      setCalendarYear((y) => y - 1);
      setCalendarMonth(12);
    } else {
      setCalendarMonth((m) => m - 1);
    }
  }

  function goNextMonth() {
    if (calendarMonth === 12) {
      setCalendarYear((y) => y + 1);
      setCalendarMonth(1);
    } else {
      setCalendarMonth((m) => m + 1);
    }
  }

  function jumpToToday() {
    const [y, m] = todayKey.split('-').map(Number);
    setCalendarYear(y);
    setCalendarMonth(m);
    setSelectedDateKey(todayKey);
  }

  const countByListId = new Map<string, number>();
  for (const r of activeReminders) {
    countByListId.set(r.listId, (countByListId.get(r.listId) ?? 0) + 1);
  }

  async function handleCreateList(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = newListTitle.trim();
    if (!trimmed) return;
    await onCreateList({
      title: trimmed,
      colorHex: newListColor,
      iconName: 'Folder',
    });
    setNewListTitle('');
    setShowNewListForm(false);
  }

  function startEditList(list: TaskList) {
    setEditingList(list);
    setEditListTitle(list.title);
    setEditListColor(list.colorHex);
    setShowNewListForm(false);
  }

  async function handleUpdateListSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingList) return;
    const trimmed = editListTitle.trim();
    if (!trimmed) return;
    await onUpdateList(editingList.id, {
      title: trimmed,
      colorHex: editListColor,
    });
    setEditingList(null);
  }

  async function handleConfirmDelete() {
    if (!confirmDeleteList) return;
    const targetId = confirmDeleteList.id;
    await onDeleteList(targetId);
    setConfirmDeleteList(null);
    if (activeView.kind === 'list' && activeView.listId === targetId) {
      setActiveView({ kind: 'smart', key: 'all' });
    }
  }

  const selectedList =
    activeView.kind === 'list'
      ? lists.find((l) => l.id === activeView.listId)
      : undefined;

  return (
    <div className="flex-1 overflow-y-auto overflow-x-hidden px-4 py-4 space-y-5 max-w-lg mx-auto w-full">
      {/* Smart Lists Grid */}
      <div className="grid grid-cols-3 gap-2.5">
        <button
          type="button"
          onClick={() => setActiveView({ kind: 'smart', key: 'today' })}
          className={`min-h-[76px] p-3 rounded-2xl border text-left flex flex-col justify-between transition ${
            activeView.kind === 'smart' && activeView.key === 'today'
              ? 'bg-teal-500/15 border-teal-600 text-teal-800 dark:text-teal-200 ring-2 ring-teal-500/30'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
          }`}
        >
          <div className="flex items-center justify-between">
            <Calendar className="w-5 h-5 text-teal-600" />
            <span className="text-base font-bold">{todayItems.length}</span>
          </div>
          <span className="text-xs font-semibold mt-1">Hôm nay</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveView({ kind: 'smart', key: 'scheduled' })}
          className={`min-h-[76px] p-3 rounded-2xl border text-left flex flex-col justify-between transition ${
            activeView.kind === 'smart' && activeView.key === 'scheduled'
              ? 'bg-blue-500/15 border-blue-600 text-blue-800 dark:text-blue-200 ring-2 ring-blue-500/30'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
          }`}
        >
          <div className="flex items-center justify-between">
            <CalendarDays className="w-5 h-5 text-blue-600" />
            <span className="text-base font-bold">{scheduledCount}</span>
          </div>
          <span className="text-xs font-semibold mt-1">Lịch trình</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveView({ kind: 'smart', key: 'all' })}
          className={`min-h-[76px] p-3 rounded-2xl border text-left flex flex-col justify-between transition ${
            activeView.kind === 'smart' && activeView.key === 'all'
              ? 'bg-indigo-500/15 border-indigo-600 text-indigo-800 dark:text-indigo-200 ring-2 ring-indigo-500/30'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
          }`}
        >
          <div className="flex items-center justify-between">
            <Layers className="w-5 h-5 text-indigo-600" />
            <span className="text-base font-bold">{activeReminders.length}</span>
          </div>
          <span className="text-xs font-semibold mt-1">Tất cả</span>
        </button>
      </div>

      {/* User Lists Section */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Danh sách của tôi
          </h2>
          <button
            type="button"
            onClick={() => {
              setEditingList(null);
              setShowNewListForm((v) => !v);
            }}
            className="min-h-[44px] px-3 py-1.5 rounded-xl bg-teal-500/10 text-teal-700 dark:text-teal-300 text-xs font-semibold inline-flex items-center gap-1"
          >
            <Plus className="w-4 h-4" />
            <span>Tạo danh sách</span>
          </button>
        </div>

        {showNewListForm && (
          <form
            onSubmit={handleCreateList}
            className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold">Danh sách mới</span>
              <button
                type="button"
                onClick={() => setShowNewListForm(false)}
                aria-label="Đóng khung tạo danh sách"
                className="h-11 w-11 -mr-2 inline-flex items-center justify-center rounded-lg text-slate-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              value={newListTitle}
              onChange={(e) => setNewListTitle(e.target.value)}
              placeholder="Tên danh sách (vd: Công việc, Mua sắm...)"
              className="w-full min-h-[44px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
              autoFocus
            />
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                {LIST_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setNewListColor(hex)}
                    aria-label={`Chọn màu ${hex}`}
                    className="h-11 w-11 inline-flex items-center justify-center rounded-xl"
                  >
                    <span
                      className={`w-7 h-7 rounded-full ${
                        newListColor === hex
                          ? 'ring-2 ring-offset-2 ring-slate-900 dark:ring-white'
                          : ''
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  </button>
                ))}
              </div>
              <button
                type="submit"
                className="min-h-[44px] px-4 rounded-xl bg-teal-600 text-white text-xs font-semibold shrink-0"
              >
                Lưu
              </button>
            </div>
          </form>
        )}

        {editingList && (
          <form
            onSubmit={handleUpdateListSubmit}
            className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold">
                Sửa danh sách &ldquo;{editingList.title}&rdquo;
              </span>
              <button
                type="button"
                onClick={() => setEditingList(null)}
                aria-label="Đóng khung sửa danh sách"
                className="h-11 w-11 -mr-2 inline-flex items-center justify-center rounded-lg text-slate-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              value={editListTitle}
              onChange={(e) => setEditListTitle(e.target.value)}
              placeholder="Tên danh sách"
              className="w-full min-h-[44px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
              autoFocus
            />
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                {LIST_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setEditListColor(hex)}
                    aria-label={`Chọn màu ${hex}`}
                    className="h-11 w-11 inline-flex items-center justify-center rounded-xl"
                  >
                    <span
                      className={`w-7 h-7 rounded-full ${
                        editListColor === hex
                          ? 'ring-2 ring-offset-2 ring-slate-900 dark:ring-white'
                          : ''
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  </button>
                ))}
              </div>
              <button
                type="submit"
                className="min-h-[44px] px-4 rounded-xl bg-teal-600 text-white text-xs font-semibold shrink-0"
              >
                Cập nhật
              </button>
            </div>
          </form>
        )}

        <div className="flex flex-wrap gap-2">
          {lists.map((list) => {
            const isSelected =
              activeView.kind === 'list' && activeView.listId === list.id;
            const count = countByListId.get(list.id) ?? 0;
            const isProtected = list.isDefault || list.title === 'Cá nhân';

            return (
              <div
                key={list.id}
                className={`inline-flex items-center rounded-xl border transition ${
                  isSelected
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 border-transparent'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setActiveView({ kind: 'list', listId: list.id })}
                  className="min-h-[44px] px-3 py-1.5 inline-flex items-center gap-2 text-xs font-semibold"
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full"
                    style={{ backgroundColor: list.colorHex }}
                  />
                  <span>{list.title}</span>
                  <span className="opacity-70">({count})</span>
                </button>

                {!isProtected && (
                  <>
                    <button
                      type="button"
                      onClick={() => startEditList(list)}
                      aria-label={`Sửa danh sách ${list.title}`}
                      className="h-11 w-11 inline-flex items-center justify-center text-slate-400 hover:text-teal-500 hover:bg-teal-500/10"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteList(list)}
                      aria-label={`Xóa danh sách ${list.title}`}
                      className="h-11 w-11 inline-flex items-center justify-center text-red-500 hover:bg-red-500/10 rounded-r-xl"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Delete confirmation box */}
      {confirmDeleteList && (
        <div className="p-4 rounded-2xl border border-red-500/40 bg-red-500/10 space-y-2.5">
          <p className="text-xs font-semibold text-red-800 dark:text-red-200">
            Xác nhận xóa danh sách &ldquo;{confirmDeleteList.title}&rdquo;?
          </p>
          <p className="text-xs text-red-700 dark:text-red-300">
            Toàn bộ{' '}
            <strong>
              {
                reminders.filter(
                  (r) => !r.deletedAt && r.listId === confirmDeleteList.id
                ).length
              }{' '}
              lời nhắc
            </strong>{' '}
            trong danh sách này cũng sẽ bị xóa và hủy lịch nhắc Zalo.
          </p>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setConfirmDeleteList(null)}
              className="min-h-[44px] px-3 rounded-xl bg-white dark:bg-slate-800 text-xs font-semibold"
            >
              Hủy
            </button>
            <button
              type="button"
              onClick={handleConfirmDelete}
              className="min-h-[44px] px-3.5 rounded-xl bg-red-600 text-white text-xs font-semibold"
            >
              Xóa danh sách
            </button>
          </div>
        </div>
      )}

      {/* Active View Tasks */}
      <div className="space-y-3 pt-1">
        {activeView.kind === 'smart' && activeView.key === 'today' && (
          <div className="space-y-2">
            <h3 className="text-sm font-bold">Hôm nay & Quá hạn ({todayItems.length})</h3>
            {todayItems.length === 0 ? (
              <p className="text-xs text-slate-500 py-4">Không có lời nhắc nào hôm nay.</p>
            ) : (
              todayItems.map((r) => (
                <ReminderItem
                  key={r.id}
                  reminder={r}
                  onToggleComplete={onToggleComplete}
                  onMoveQuadrant={onMoveQuadrant}
                  onSelect={onSelectReminder}
                />
              ))
            )}
          </div>
        )}

        {activeView.kind === 'smart' && activeView.key === 'scheduled' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">Lịch trình theo ngày ({scheduledCount})</h3>
              {selectedDateKey && (
                <button
                  type="button"
                  onClick={() => setSelectedDateKey(null)}
                  className="min-h-[36px] px-2.5 py-1 rounded-lg bg-slate-200/70 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Xem tất cả ngày
                </button>
              )}
            </div>

            {/* Interactive Month Calendar */}
            <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <CalendarDays className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                  <span className="text-sm font-bold">
                    Tháng {calendarMonth}/{calendarYear}
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={jumpToToday}
                    className="min-h-[38px] px-2.5 rounded-xl bg-teal-500/10 text-teal-700 dark:text-teal-300 text-xs font-semibold"
                  >
                    Hôm nay
                  </button>
                  <button
                    type="button"
                    onClick={goPrevMonth}
                    aria-label="Tháng trước"
                    className="h-10 w-10 inline-flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={goNextMonth}
                    aria-label="Tháng sau"
                    className="h-10 w-10 inline-flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Weekday Headers (T2..CN) */}
              <div className="grid grid-cols-7 gap-1 text-center">
                {['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map((wd) => (
                  <div
                    key={wd}
                    className="text-[11px] font-bold text-slate-400 dark:text-slate-500 py-1"
                  >
                    {wd}
                  </div>
                ))}
              </div>

              {/* Calendar Days Grid */}
              <div className="grid grid-cols-7 gap-1.5">
                {calendarCells.map((cell, idx) => {
                  if (!cell) {
                    return <div key={`empty-${idx}`} className="h-11" />;
                  }

                  const dayItems = scheduledMap.get(cell.dateKey) ?? [];
                  const hasSchedule = dayItems.length > 0;
                  const isSelected = selectedDateKey === cell.dateKey;
                  const isToday = cell.dateKey === todayKey;
                  const hasQ1 = dayItems.some((r) => getQuadrant(r) === 'Q1');
                  const isOverdueDay = hasSchedule && cell.dateKey < todayKey;

                  let cellClasses =
                    'bg-slate-50 dark:bg-slate-800/40 text-slate-700 dark:text-slate-300 border-transparent hover:bg-slate-100 dark:hover:bg-slate-800';

                  if (isSelected) {
                    cellClasses =
                      'bg-teal-600 text-white border-teal-600 shadow-sm ring-2 ring-teal-500/40 font-bold';
                  } else if (isOverdueDay) {
                    cellClasses =
                      'bg-rose-500/15 dark:bg-rose-500/20 text-rose-700 dark:text-rose-200 border-rose-500/40 font-bold';
                  } else if (hasSchedule && hasQ1) {
                    cellClasses =
                      'bg-amber-500/20 dark:bg-amber-500/25 text-amber-800 dark:text-amber-200 border-amber-500/40 font-bold';
                  } else if (hasSchedule) {
                    cellClasses =
                      'bg-teal-500/15 dark:bg-teal-500/25 text-teal-800 dark:text-teal-200 border-teal-500/40 font-bold';
                  } else if (isToday) {
                    cellClasses =
                      'bg-slate-100 dark:bg-slate-800 text-teal-700 dark:text-teal-300 border-teal-500 font-bold';
                  }

                  return (
                    <button
                      key={cell.dateKey}
                      type="button"
                      onClick={() =>
                        setSelectedDateKey((prev) =>
                          prev === cell.dateKey ? null : cell.dateKey
                        )
                      }
                      aria-label={`Ngày ${cell.day}, ${dayItems.length} lời nhắc`}
                      aria-pressed={isSelected}
                      className={`h-11 rounded-xl border text-xs flex flex-col items-center justify-center relative transition ${cellClasses}`}
                    >
                      <span>{cell.day}</span>
                      {hasSchedule && (
                        <span
                          className={`mt-0.5 px-1 min-w-[16px] h-3.5 rounded-full text-[9px] leading-none inline-flex items-center justify-center font-bold ${
                            isSelected
                              ? 'bg-white text-teal-700'
                              : isOverdueDay
                                ? 'bg-rose-600 text-white'
                                : hasQ1
                                  ? 'bg-amber-600 text-white'
                                  : 'bg-teal-600 text-white'
                          }`}
                        >
                          {dayItems.length}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Legend */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                <div className="flex items-center gap-3">
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-sm bg-teal-500/30 border border-teal-500/60" />
                    Có lịch
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-sm bg-amber-500/30 border border-amber-500/60" />
                    Có việc Q1
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-sm bg-rose-500/30 border border-rose-500/60" />
                    Quá hạn
                  </span>
                </div>
                <span>Chạm ngày để xem</span>
              </div>
            </div>

            {/* Filtered Day List or All Scheduled Days */}
            {selectedDateKey ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-bold text-teal-700 dark:text-teal-400">
                    {formatDateHeading(selectedDateKey)} (
                    {(scheduledMap.get(selectedDateKey) ?? []).length} việc)
                  </div>
                  <button
                    type="button"
                    onClick={() => onQuickAddInList(undefined)}
                    className="min-h-[36px] px-2.5 py-1 rounded-xl bg-teal-500/10 text-teal-700 dark:text-teal-300 text-xs font-semibold inline-flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Thêm lời nhắc</span>
                  </button>
                </div>

                {(scheduledMap.get(selectedDateKey) ?? []).length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center rounded-2xl border border-dashed border-slate-200 dark:border-slate-800">
                    Không có lời nhắc nào trong {formatDateHeading(selectedDateKey).toLowerCase()}.
                  </p>
                ) : (
                  (scheduledMap.get(selectedDateKey) ?? []).map((r) => (
                    <ReminderItem
                      key={r.id}
                      reminder={r}
                      onToggleComplete={onToggleComplete}
                      onMoveQuadrant={onMoveQuadrant}
                      onSelect={onSelectReminder}
                    />
                  ))
                )}
              </div>
            ) : scheduledGroups.length === 0 ? (
              <p className="text-xs text-slate-500 py-4">Chưa có lời nhắc nào đặt ngày hẹn.</p>
            ) : (
              scheduledGroups.map((group) => (
                <div key={group.dateKey} className="space-y-2">
                  <button
                    type="button"
                    onClick={() => setSelectedDateKey(group.dateKey)}
                    className="text-xs font-bold text-teal-700 dark:text-teal-400 hover:underline"
                  >
                    {formatDateHeading(group.dateKey)} ({group.items.length})
                  </button>
                  {group.items.map((r) => (
                    <ReminderItem
                      key={r.id}
                      reminder={r}
                      onToggleComplete={onToggleComplete}
                      onMoveQuadrant={onMoveQuadrant}
                      onSelect={onSelectReminder}
                    />
                  ))}
                </div>
              ))
            )}
          </div>
        )}

        {activeView.kind === 'smart' && activeView.key === 'all' && (
          <div className="space-y-4">
            <h3 className="text-sm font-bold">Tất cả lời nhắc chưa xong ({activeReminders.length})</h3>
            {lists.map((list) => {
              const items = activeReminders.filter((r) => r.listId === list.id);
              if (items.length === 0) return null;
              return (
                <div key={list.id} className="space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold">
                    <span
                      className="w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: list.colorHex }}
                    />
                    <span>
                      {list.title} ({items.length})
                    </span>
                  </div>
                  {items.map((r) => (
                    <ReminderItem
                      key={r.id}
                      reminder={r}
                      onToggleComplete={onToggleComplete}
                      onMoveQuadrant={onMoveQuadrant}
                      onSelect={onSelectReminder}
                    />
                  ))}
                </div>
              );
            })}
          </div>
        )}

        {activeView.kind === 'list' && selectedList && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FolderKanban
                  className="w-4 h-4"
                  style={{ color: selectedList.colorHex }}
                />
                <h3 className="text-sm font-bold">{selectedList.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => onQuickAddInList(selectedList.id)}
                className="min-h-[44px] px-3 py-1.5 rounded-xl bg-teal-500/10 text-teal-700 dark:text-teal-300 text-xs font-semibold inline-flex items-center gap-1"
              >
                <Plus className="w-4 h-4" />
                <span>Thêm việc</span>
              </button>
            </div>

            {reminders
              .filter((r) => !r.deletedAt && r.listId === selectedList.id)
              .sort((a, b) => Number(a.isCompleted) - Number(b.isCompleted))
              .map((r) => (
                <ReminderItem
                  key={r.id}
                  reminder={r}
                  onToggleComplete={onToggleComplete}
                  onMoveQuadrant={onMoveQuadrant}
                  onSelect={onSelectReminder}
                />
              ))}
          </div>
        )}
      </div>
    </div>
  );
}
