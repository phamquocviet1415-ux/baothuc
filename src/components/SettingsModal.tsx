import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Loader2,
  RefreshCw,
  Send,
  Star,
  Sun,
  Unlink,
  Webhook,
  X,
  XCircle,
} from 'lucide-react';
import { getSetting, setSetting } from '../db/db';
import {
  callSendTest,
  callSetupWebhook,
  callTestScheduled,
  callUnlink,
  callSendGoodDayTest,
  callUpdateRemoteSettings,
  fetchWorkerStatus,
  syncPendingReminders,
  type WorkerStatus,
} from '../lib/sync';

export interface SettingsModalProps {
  isOpen: boolean;
  status: WorkerStatus | null;
  onStatusChange: (status: WorkerStatus) => void;
  onConfigSaved: () => void;
  onClose: () => void;
}

const CRON_STALE_MS = 5 * 60 * 1000;

function formatVnDateTime(iso: string | undefined): string {
  if (!iso) return 'Chưa có';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    day: '2-digit',
    month: '2-digit',
  }).format(d);
}

export function SettingsModal({
  isOpen,
  status,
  onStatusChange,
  onConfigSaved,
  onClose,
}: SettingsModalProps) {
  const [apiBaseUrl, setApiBaseUrl] = useState('');
  const [appSecret, setAppSecret] = useState('');
  const [showSecret, setShowSecret] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isSettingUpWebhook, setIsSettingUpWebhook] = useState(false);
  const [webhookFeedback, setWebhookFeedback] = useState<string | null>(null);
  const [testText, setTestText] = useState('');
  const [isSendingTest, setIsSendingTest] = useState(false);
  const [goodDayTest, setGoodDayTest] = useState<{ busy: boolean; message?: string; ok?: boolean }>({ busy: false });
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [isSchedulingTest, setIsSchedulingTest] = useState(false);
  const [scheduledResult, setScheduledResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [showFailedDetails, setShowFailedDetails] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    (async () => {
      const [savedUrl, savedSecret] = await Promise.all([
        getSetting('apiBaseUrl'),
        getSetting('appSecret'),
      ]);
      if (!active) return;
      setApiBaseUrl(savedUrl ?? '');
      setAppSecret(savedSecret ?? '');
    })();
    return () => {
      active = false;
    };
  }, [isOpen]);

  // Auto-poll every 3 seconds when modal is open and Worker is reachable/authenticated but not yet linked
  useEffect(() => {
    if (!isOpen) return;
    if (!status?.reachable || !status?.authOk || status?.linked?.ok) return;

    const timer = window.setInterval(async () => {
      const latest = await fetchWorkerStatus();
      onStatusChange(latest);
    }, 3000);

    return () => window.clearInterval(timer);
  }, [isOpen, status?.reachable, status?.authOk, status?.linked?.ok, onStatusChange]);

  if (!isOpen) return null;

  const cronStale =
    Boolean(status?.lastCronAt) &&
    Date.now() - new Date(status!.lastCronAt!).getTime() > CRON_STALE_MS;

  async function handleSaveAndCheck(e: React.FormEvent) {
    e.preventDefault();
    setIsSaving(true);
    setWebhookFeedback(null);
    try {
      const cleanUrl = apiBaseUrl.trim().replace(/\/+$/, '');
      const cleanSecret = appSecret.trim();
      await setSetting('apiBaseUrl', cleanUrl);
      await setSetting('appSecret', cleanSecret);
      onConfigSaved();
      if (!cleanUrl || !cleanSecret) {
        onStatusChange({ ok: false, reachable: false, authOk: false });
        return;
      }
      await syncPendingReminders();
      let latest = await fetchWorkerStatus();
      if (latest.reachable && latest.authOk && latest.webhook?.matchesWorker === false) {
        const setupRes = await callSetupWebhook();
        if (setupRes.verification) {
          setWebhookFeedback(
            `Webhook: ${setupRes.verification.outcome ?? 'Đã gọi setWebhook'} ${
              setupRes.verification.hint ? `(${setupRes.verification.hint})` : ''
            }`
          );
        }
        latest = await fetchWorkerStatus();
      }
      onStatusChange(latest);
    } finally {
      setIsSaving(false);
    }
  }

  async function handleManualSetupWebhook() {
    setIsSettingUpWebhook(true);
    setWebhookFeedback(null);
    try {
      const res = await callSetupWebhook();
      if (res.ok && res.verification) {
        setWebhookFeedback(
          `Kết quả từ Zalo: ${res.verification.outcome ?? 'OK'}${
            res.verification.hint ? ` — ${res.verification.hint}` : ''
          }`
        );
      } else {
        setWebhookFeedback(`Lỗi cài webhook: ${res.error ?? 'Không xác định'}`);
      }
      const latest = await fetchWorkerStatus();
      onStatusChange(latest);
    } finally {
      setIsSettingUpWebhook(false);
    }
  }

  async function handleUnlink() {
    await callUnlink();
    const latest = await fetchWorkerStatus();
    onStatusChange(latest);
  }

  async function handleToggleMorningSummary() {
    const nextVal = !(status?.morningSummary ?? true);
    const res = await callUpdateRemoteSettings({ morningSummary: nextVal });
    if (res.ok) {
      const latest = await fetchWorkerStatus();
      onStatusChange(latest);
    }
  }

  async function handleToggleGoodDayAlert() {
    const nextVal = !(status?.goodDayAlert ?? true);
    const res = await callUpdateRemoteSettings({ goodDayAlert: nextVal });
    if (res.ok) {
      const latest = await fetchWorkerStatus();
      onStatusChange(latest);
    }
  }

  async function handleSendGoodDayTest() {
    setGoodDayTest({ busy: true });
    const res = await callSendGoodDayTest();
    setGoodDayTest({
      busy: false,
      ok: res.ok,
      message: res.ok
        ? `✅ Đã gửi mẫu bản tin cho ngày ${res.date?.split('-').reverse().join('/') ?? ''}`
        : `❌ ${res.error ?? 'Gửi thất bại'}`,
    });
  }

  async function handleSendTest() {
    setIsSendingTest(true);
    setTestResult(null);
    try {
      const res = await callSendTest(testText.trim() || undefined);
      if (res.ok) {
        setTestResult({
          ok: true,
          message: `✅ Đã gửi lúc ${formatVnDateTime(res.sentAt)}`,
        });
      } else {
        setTestResult({
          ok: false,
          message: `❌ Lỗi gửi Zalo: ${res.error ?? 'Không rõ nguyên nhân'}`,
        });
      }
      const latest = await fetchWorkerStatus();
      onStatusChange(latest);
    } finally {
      setIsSendingTest(false);
    }
  }

  async function handleScheduledTest() {
    setIsSchedulingTest(true);
    setScheduledResult(null);
    try {
      const res = await callTestScheduled();
      if (res.ok) {
        setScheduledResult({
          ok: true,
          message: `⏳ Đã tạo lịch nhắc thử trên D1 (hẹn gửi lúc ${formatVnDateTime(
            res.dueAt
          )}). Cron mỗi phút sẽ tự gửi qua Zalo rồi xóa việc thử.`,
        });
      } else {
        setScheduledResult({
          ok: false,
          message: `❌ Lỗi đặt nhắc thử: ${res.error ?? 'Không rõ nguyên nhân'}`,
        });
      }
      const latest = await fetchWorkerStatus();
      onStatusChange(latest);
    } finally {
      setIsSchedulingTest(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Cài đặt Kết nối Zalo Bot"
      className="fixed inset-0 z-50 flex flex-col justify-end sm:justify-center overflow-hidden bg-slate-950/60 backdrop-blur-sm"
    >
      <div className="fixed inset-0" onClick={onClose} />

      <div className="relative z-10 w-full max-w-lg mx-auto max-h-[90dvh] overflow-y-auto overflow-x-hidden overscroll-contain touch-pan-y rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-2xl space-y-5">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
          <div>
            <h2 className="text-base font-bold">Cài đặt › Kết nối Zalo Bot</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Nhắc tự động qua Cloudflare Worker & D1 ngay cả khi đóng app
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng cài đặt"
            className="h-11 w-11 -mr-2 inline-flex items-center justify-center rounded-full text-slate-400"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form URL Worker + APP_SECRET */}
        <form onSubmit={handleSaveAndCheck} className="space-y-3">
          <div className="space-y-1">
            <label htmlFor="worker-url-input" className="text-xs font-semibold">
              URL Worker
            </label>
            <input
              id="worker-url-input"
              type="url"
              value={apiBaseUrl}
              onChange={(e) => setApiBaseUrl(e.target.value)}
              placeholder="https://baothuc-zalo-worker.<subdomain>.workers.dev"
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="app-secret-input" className="text-xs font-semibold">
              Mật khẩu APP_SECRET
            </label>
            <div className="relative flex items-center">
              <input
                id="app-secret-input"
                type={showSecret ? 'text' : 'password'}
                value={appSecret}
                onChange={(e) => setAppSecret(e.target.value)}
                placeholder="Nhập APP_SECRET đã cài trên Worker"
                className="w-full min-h-[44px] pl-3.5 pr-11 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
              <button
                type="button"
                onClick={() => setShowSecret((v) => !v)}
                aria-label={showSecret ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                className="absolute right-0 h-11 w-11 inline-flex items-center justify-center text-slate-500"
              >
                {showSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={isSaving}
            className="w-full min-h-[44px] rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center justify-center gap-2 transition"
          >
            {isSaving ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <RefreshCw className="w-4 h-4" />
            )}
            <span>Lưu & kiểm tra</span>
          </button>
        </form>

        {/* 6-step Diagnostic Checklist */}
        <div className="p-3.5 rounded-2xl bg-slate-100/80 dark:bg-slate-800/60 space-y-2.5 text-xs">
          <h3 className="font-bold text-slate-800 dark:text-slate-100">
            Chẩn đoán hệ thống (6 bước)
          </h3>

          {/* Step 1: Reachable */}
          <div className="flex items-start gap-2">
            {status?.reachable ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <XCircle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
            )}
            <div>
              <span className="font-semibold">1. Gọi được Worker: </span>
              <span>
                {status?.reachable
                  ? 'Kết nối thành công'
                  : 'Chưa kết nối được (kiểm tra URL hoặc mạng)'}
              </span>
            </div>
          </div>

          {/* Step 2: Auth */}
          <div className="flex items-start gap-2">
            {status?.authOk ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <XCircle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
            )}
            <div>
              <span className="font-semibold">2. Mật khẩu APP_SECRET: </span>
              <span>
                {status?.authOk
                  ? 'Hợp lệ'
                  : status?.reachable
                    ? 'Sai APP_SECRET (HTTP 401)'
                    : 'Chưa xác thực'}
              </span>
            </div>
          </div>

          {/* Step 3: Bot getMe */}
          <div className="flex items-start gap-2">
            {status?.bot?.ok ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <XCircle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
            )}
            <div>
              <span className="font-semibold">3. Token Zalo Bot: </span>
              <span>
                {status?.bot?.ok
                  ? `Hợp lệ (${status.bot.accountName ?? 'Zalo Bot'})`
                  : status?.bot?.error ?? 'Chưa kiểm tra được getMe'}
              </span>
            </div>
          </div>

          {/* Step 4: Webhook */}
          <div className="space-y-1.5">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2">
                {status?.webhook?.matchesWorker ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                )}
                <div>
                  <span className="font-semibold">4. Webhook trỏ đúng Worker: </span>
                  <span>
                    {status?.webhook?.matchesWorker
                      ? 'Đã khớp URL Worker'
                      : `Chưa khớp (${status?.webhook?.url || ' trống '})`}
                  </span>
                </div>
              </div>

              {status?.authOk && (
                <button
                  type="button"
                  onClick={handleManualSetupWebhook}
                  disabled={isSettingUpWebhook}
                  className="min-h-[44px] px-3 py-1.5 shrink-0 rounded-xl bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 text-[11px] font-semibold inline-flex items-center gap-1"
                >
                  <Webhook className="w-3.5 h-3.5" />
                  <span>Cài lại webhook</span>
                </button>
              )}
            </div>
            {webhookFeedback && (
              <p className="pl-6 text-[11px] text-teal-700 dark:text-teal-300 font-medium">
                {webhookFeedback}
              </p>
            )}
          </div>

          {/* Step 5: Linked account */}
          <div className="space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2">
                {status?.linked?.ok ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                )}
                <div>
                  <span className="font-semibold">5. Tài khoản Zalo nhận tin: </span>
                  {status?.linked?.ok ? (
                    <span>
                      Đã liên kết với <strong>{status.linked.displayName ?? 'Người dùng'}</strong>{' '}
                      (lúc {formatVnDateTime(status.linked.linkedAt)})
                    </span>
                  ) : (
                    <span>Chưa liên kết</span>
                  )}
                </div>
              </div>

              {status?.linked?.ok && (
                <button
                  type="button"
                  onClick={handleUnlink}
                  className="min-h-[44px] px-3 py-1.5 shrink-0 rounded-xl bg-red-500/10 text-red-600 dark:text-red-400 text-[11px] font-semibold inline-flex items-center gap-1"
                >
                  <Unlink className="w-3.5 h-3.5" />
                  <span>Hủy liên kết</span>
                </button>
              )}
            </div>

            {status?.authOk && !status?.linked?.ok && (
              <div className="ml-6 p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-900 dark:text-amber-200 space-y-1">
                <p className="font-bold">Hướng dẫn liên kết tự động:</p>
                <p>
                  Bước 1: Mở ứng dụng Zalo trên điện thoại, tìm Bot{' '}
                  <strong>{status.bot?.accountName ?? 'của bạn'}</strong>.
                </p>
                <p>
                  Bước 2: Nhắn một tin bất kỳ (VD: &ldquo;Xin chào&rdquo;) — hệ thống đang tự làm mới mỗi 3 giây và sẽ nhận diện ngay!
                </p>
              </div>
            )}
          </div>

          {/* Step 6: Cron, lastSend, pending, failed */}
          <div className="space-y-1.5 pt-1 border-t border-slate-200 dark:border-slate-700">
            <div className="flex items-start gap-2">
              {cronStale || (status?.failedCount ?? 0) > 0 || status?.lastSend?.ok === false ? (
                <AlertTriangle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              )}
              <div className="space-y-0.5 flex-1">
                <div>
                  <span className="font-semibold">6. Hoạt động tự động (Cron & Hàng đợi):</span>
                </div>
                <p>
                  • Cron chạy gần nhất: <strong>{formatVnDateTime(status?.lastCronAt)}</strong>{' '}
                  {cronStale && (
                    <span className="text-red-600 font-semibold">(Cảnh báo: quá 5 phút!)</span>
                  )}
                </p>
                <p>
                  • Lần gửi gần nhất:{' '}
                  {status?.lastSend?.at ? (
                    <span>
                      <strong>{formatVnDateTime(status.lastSend.at)}</strong> —{' '}
                      {status.lastSend.ok ? (
                        <span className="text-emerald-600 font-semibold">Thành công</span>
                      ) : (
                        <span className="text-red-600 font-semibold">
                          Lỗi: {status.lastSend.error}
                        </span>
                      )}
                    </span>
                  ) : (
                    'Chưa có'
                  )}
                </p>
                <p>
                  • Đang chờ gửi: <strong>{status?.pending ?? 0} mốc</strong>
                  {status?.next && (
                    <span>
                      {' '}
                      (Sắp tới: &ldquo;{status.next.title}&rdquo; lúc{' '}
                      {formatVnDateTime(status.next.notifyAt)})
                    </span>
                  )}
                </p>
                <div className="flex items-center gap-2">
                  <span>
                    • Mốc lỗi: <strong>{status?.failedCount ?? 0}</strong>
                  </span>
                  {(status?.failedCount ?? 0) > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowFailedDetails((v) => !v)}
                      className="min-h-[44px] px-2.5 rounded-xl underline text-red-600 dark:text-red-400 font-semibold inline-flex items-center"
                    >
                      {showFailedDetails ? 'Ẩn chi tiết' : 'Xem chi tiết lỗi'}
                    </button>
                  )}
                </div>

                {showFailedDetails && status?.failedAlerts && status.failedAlerts.length > 0 && (
                  <div className="mt-1.5 p-2 rounded-xl bg-red-500/10 border border-red-500/30 space-y-1 text-[11px]">
                    {status.failedAlerts.map((fa) => (
                      <div key={fa.id}>
                        <strong>{fa.title}</strong> ({formatVnDateTime(fa.notifyAt)}):{' '}
                        <span className="text-red-600 dark:text-red-300">{fa.lastError}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Morning Summary Toggle */}
        <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Sun className="w-5 h-5 text-amber-500 shrink-0" />
            <div>
              <p className="text-xs font-bold">Tóm tắt buổi sáng 07:00</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Gửi danh sách việc hôm nay & quá hạn lúc 07:00 sáng mỗi ngày
              </p>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={status?.morningSummary ?? true}
            onClick={handleToggleMorningSummary}
            disabled={!status?.authOk}
            className={`min-h-[44px] px-3.5 rounded-xl text-xs font-bold transition ${
              (status?.morningSummary ?? true)
                ? 'bg-teal-600 text-white'
                : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
            }`}
          >
            {(status?.morningSummary ?? true) ? 'Đang bật' : 'Đang tắt'}
          </button>
        </div>

        {/* Good-day (Thông Thư) reminder toggle */}
        <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Star className="w-5 h-5 text-red-500 fill-red-500 shrink-0" />
              <div>
                <p className="text-xs font-bold">Báo ngày tốt / xấu mỗi tối (Lịch Thông Thư)</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Mỗi tối từ 20:00 (trước 22:00): ngày mai tốt, xấu hay bình thường kèm điểm. Lệnh bot: /ngaytot, /lich
                </p>
              </div>
            </div>
  
            <button
              type="button"
              role="switch"
              aria-checked={status?.goodDayAlert ?? true}
              onClick={handleToggleGoodDayAlert}
              disabled={!status?.authOk}
              className={`min-h-[44px] px-3.5 rounded-xl text-xs font-bold transition ${
                (status?.goodDayAlert ?? true)
                  ? 'bg-teal-600 text-white'
                  : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
              }`}
            >
              {(status?.goodDayAlert ?? true) ? 'Đang bật' : 'Đang tắt'}
            </button>
          </div>
          <button
            type="button"
            onClick={handleSendGoodDayTest}
            disabled={goodDayTest.busy || !status?.linked?.ok}
            className="w-full min-h-[40px] rounded-xl text-xs font-bold border border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-500/10 disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
          >
            {goodDayTest.busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            Gửi thử bản tin tối nay
          </button>
          {goodDayTest.message && (
            <p className={`text-[11px] ${goodDayTest.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600'}`}>
              {goodDayTest.message}
            </p>
          )}
        </div>

        {/* Test Message & Scheduled Test */}
        <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-3">
          <h3 className="text-xs font-bold">Kiểm thử gửi tin Zalo</h3>

          <div className="flex items-center gap-2">
            <input
              type="text"
              value={testText}
              onChange={(e) => setTestText(e.target.value)}
              placeholder="Nội dung tin thử (để trống dùng mẫu mặc định)"
              className="flex-1 min-h-[44px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs"
            />
            <button
              type="button"
              onClick={handleSendTest}
              disabled={isSendingTest || !status?.linked?.ok}
              className="min-h-[44px] px-3.5 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-40 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Gửi thử</span>
            </button>
          </div>

          {testResult && (
            <p
              className={`text-xs font-medium ${
                testResult.ok
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-red-600 dark:text-red-400'
              }`}
            >
              {testResult.message}
            </p>
          )}

          <div className="pt-1 border-t border-slate-200 dark:border-slate-800 space-y-2">
            <button
              type="button"
              onClick={handleScheduledTest}
              disabled={isSchedulingTest || !status?.linked?.ok}
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-indigo-600/10 hover:bg-indigo-600/20 text-indigo-700 dark:text-indigo-300 disabled:opacity-40 text-xs font-semibold inline-flex items-center justify-center gap-1.5"
            >
              <Clock className="w-4 h-4" />
              <span>Thử nhắc hẹn giờ (sau 2 phút)</span>
            </button>

            {scheduledResult && (
              <p
                className={`text-xs font-medium ${
                  scheduledResult.ok
                    ? 'text-indigo-700 dark:text-indigo-300'
                    : 'text-red-600 dark:text-red-400'
                }`}
              >
                {scheduledResult.message}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
