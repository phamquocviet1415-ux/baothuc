import { CalendarCheck2, FileSpreadsheet, LayoutGrid, ListTodo, Plus } from 'lucide-react';

export type TabKey = 'today' | 'matrix' | 'lists' | 'notes';

export interface BottomNavProps {
  activeTab: TabKey;
  todayCount: number;
  notesCount?: number;
  onSelectTab: (tab: TabKey) => void;
  onQuickAdd: () => void;
}

export function BottomNav({
  activeTab,
  todayCount,
  notesCount,
  onSelectTab,
  onQuickAdd,
}: BottomNavProps) {
  const tabs: Array<{ key: TabKey; label: string; icon: typeof CalendarCheck2; badge?: number }> = [
    { key: 'today', label: 'Hôm nay', icon: CalendarCheck2, badge: todayCount },
    { key: 'matrix', label: 'Ma trận', icon: LayoutGrid },
    { key: 'lists', label: 'Danh sách', icon: ListTodo },
    { key: 'notes', label: 'Ghi chú', icon: FileSpreadsheet, badge: notesCount },
  ];

  return (
    <nav
      aria-label="Điều hướng chính"
      className="shrink-0 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-t border-slate-200/80 dark:border-slate-800 px-2 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))]"
    >
      <div className="max-w-lg mx-auto flex items-center justify-between gap-1.5">
        <div className="flex-1 grid grid-cols-4 gap-1">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => onSelectTab(tab.key)}
                className={`min-h-[48px] rounded-xl px-2 py-1 flex flex-col items-center justify-center gap-0.5 text-xs font-medium transition-colors ${
                  isActive
                    ? 'text-teal-600 dark:text-teal-400 bg-teal-500/10 font-semibold'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <div className="relative flex items-center justify-center">
                  <Icon className="w-5 h-5" />
                  {tab.badge !== undefined && tab.badge > 0 && (
                    <span className="ml-1 px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-teal-600 text-white">
                      {tab.badge}
                    </span>
                  )}
                </div>
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onQuickAdd}
          aria-label="Thêm lời nhắc"
          className="h-12 w-12 shrink-0 rounded-2xl bg-teal-600 hover:bg-teal-500 active:scale-95 text-white shadow-md shadow-teal-600/25 inline-flex items-center justify-center transition"
        >
          <Plus className="w-6 h-6" />
        </button>
      </div>
    </nav>
  );
}
