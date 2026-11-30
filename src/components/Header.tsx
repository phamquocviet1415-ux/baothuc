import { RefreshCw, Settings } from 'lucide-react';
import type { WorkerStatus } from '../lib/sync';

export interface HeaderProps {
  title: string;
  isOnline: boolean;
  isConfigured: boolean;
  status: WorkerStatus | null;
  isSyncing?: boolean;
  onSyncNow?: () => void;
  onOpenSettings: () => void;
}

const CRON_STALE_MS = 5 * 60 * 1000;

export function computeZaloBadge(
  isOnline: boolean,
  isConfigured: boolean,
  status: WorkerStatus | null,
  nowMs: number = Date.now()
): { dot: string; label: string; toneClass: string } {
  if (!isOnline) {
    return {
      dot: '⚪',
      label: 'Offline',
      toneClass:
        'bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700',
    };
  }

  if (!isConfigured || !status) {
    return {
      dot: '🟡',
      label: 'Chưa liên kết',
      toneClass:
        'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30',
    };
  }

  const cronStale =
    Boolean(status.lastCronAt) &&
    nowMs - new Date(status.lastCronAt!).getTime() > CRON_STALE_MS;

  const hasError =
    !status.reachable ||
    !status.authOk ||
    status.bot?.ok === false ||
    status.webhook?.matchesWorker === false ||
    (status.failedCount ?? 0) > 0 ||
    status.lastSend?.ok === false ||
    cronStale;

  if (hasError) {
    return {
      dot: '🔴',
      label: 'Lỗi Zalo',
      toneClass:
        'bg-red-500/10 text-red-700 dark:text-red-300 border-red-500/30',
    };
  }

  if (!status.linked?.ok) {
    return {
      dot: '🟡',
      label: 'Chưa liên kết',
      toneClass:
        'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30',
    };
  }

  return {
    dot: '🟢',
    label: 'Zalo',
    toneClass:
      'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
  };
}

export function Header({
  title,
  isOnline,
  isConfigured,
  status,
  isSyncing,
  onSyncNow,
  onOpenSettings,
}: HeaderProps) {
  const badge = computeZaloBadge(isOnline, isConfigured, status);

  return (
    <header className="shrink-0 flex items-center justify-between px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2.5 bg-white/90 dark:bg-slate-900/90 backdrop-blur border-b border-slate-200/80 dark:border-slate-800">
      <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100 truncate">
        {title}
      </h1>

      <div className="flex items-center gap-1.5">
        {onSyncNow && (
          <button
            type="button"
            onClick={onSyncNow}
            disabled={isSyncing}
            title="Đồng bộ dữ liệu từ Zalo Bot ngay"
            aria-label="Đồng bộ dữ liệu từ Zalo Bot ngay"
            className="h-11 w-11 rounded-full inline-flex items-center justify-center text-teal-600 dark:text-teal-400 hover:bg-teal-500/10 active:scale-95 transition"
          >
            <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
          </button>
        )}

        <button
          type="button"
          onClick={onOpenSettings}
          aria-label={`Trạng thái kết nối Zalo: ${badge.label}. Chạm để mở Cài đặt`}
          className={`min-h-[44px] px-3 py-1.5 rounded-full border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors active:scale-95 ${badge.toneClass}`}
        >
          <span aria-hidden="true">{badge.dot}</span>
          <span>{badge.label}</span>
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="Mở cài đặt"
          className="h-11 w-11 rounded-full inline-flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-95 transition"
        >
          <Settings className="w-5 h-5" />
        </button>
      </div>
    </header>
  );
}
