import type { ZaloApiResponse, ZaloErrorKind } from './types';

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const ZALO_MESSAGE_LIMIT = 2000;
const PERMANENT_ERROR_CODES = new Set([400, 401, 404, 410, 422, 423]);
const TRANSIENT_ERROR_CODES = new Set([403, 408, 503]);

const QUADRANT_LABELS: Record<string, string> = {
  Q1: '🔴 Q1 Làm ngay',
  Q2: '🔵 Q2 Lên lịch',
  Q3: '🟠 Q3 Ủy quyền',
  Q4: '⚪ Q4 Để sau',
};

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatVnDateTime(dueAtIso: string): string {
  const parsed = new Date(dueAtIso);
  if (Number.isNaN(parsed.getTime())) {
    return dueAtIso;
  }
  const vn = new Date(parsed.getTime() + VN_OFFSET_MS);
  const hh = pad2(vn.getUTCHours());
  const mm = pad2(vn.getUTCMinutes());
  const dd = pad2(vn.getUTCDate());
  const month = pad2(vn.getUTCMonth() + 1);
  return `${hh}:${mm} ${dd}/${month}`;
}

/**
 * Formats a 3-line Zalo alert message in Asia/Ho_Chi_Minh time, truncated to <= 2000 chars.
 */
export function formatAlertMessage(
  title: string,
  dueAtIso: string,
  quadrant: string,
  offsetMin: number
): string {
  const prefix =
    offsetMin === 60
      ? '⏰ Còn 1 giờ: '
      : offsetMin === 30
        ? '⏰ Còn 30 phút: '
        : '🔔 Đến giờ: ';
  const line2 = `🕒 ${formatVnDateTime(dueAtIso)}`;
  const line3 = QUADRANT_LABELS[quadrant] ?? QUADRANT_LABELS.Q4;
  const suffix = `\n${line2}\n${line3}`;

  const maxTitleLen = Math.max(0, ZALO_MESSAGE_LIMIT - prefix.length - suffix.length);
  const safeTitle =
    title.length > maxTitleLen
      ? maxTitleLen > 1
        ? `${title.slice(0, maxTitleLen - 1)}…`
        : title.slice(0, maxTitleLen)
      : title;

  const message = `${prefix}${safeTitle}${suffix}`;
  return message.length > ZALO_MESSAGE_LIMIT ? message.slice(0, ZALO_MESSAGE_LIMIT) : message;
}

/** Classifies a Zalo Bot API error into quota, permanent, or transient retry buckets. */
export function classifyZaloError(errorCode?: number, httpStatus?: number): ZaloErrorKind {
  if (errorCode === 429 || httpStatus === 429) {
    return 'quota';
  }
  if (errorCode !== undefined && PERMANENT_ERROR_CODES.has(errorCode)) {
    return 'permanent';
  }
  if (
    (errorCode !== undefined && TRANSIENT_ERROR_CODES.has(errorCode)) ||
    (httpStatus !== undefined && httpStatus >= 500) ||
    (!errorCode && !httpStatus)
  ) {
    return 'transient';
  }
  if (httpStatus !== undefined && httpStatus >= 400 && httpStatus < 500 && httpStatus !== 408) {
    return 'permanent';
  }
  return 'transient';
}

/** Calls the Zalo Bot Platform HTTP API and normalizes network and JSON responses. */
export async function callZaloApi<T = unknown>(
  token: string,
  method: string,
  body?: Record<string, unknown>,
  fetchImpl: typeof fetch = fetch
): Promise<ZaloApiResponse<T>> {
  const url = `https://bot-api.zaloplatforms.com/bot${token}/${method}`;
  let res: Response;
  try {
    res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body ?? {}),
    });
  } catch (err) {
    return {
      ok: false,
      description: err instanceof Error ? err.message : String(err),
      httpStatus: 0,
    };
  }

  let data: Record<string, unknown>;
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    return {
      ok: false,
      description: `HTTP ${res.status}`,
      httpStatus: res.status,
    };
  }

  return {
    ok: Boolean(data.ok),
    result: data.result as T | undefined,
    description: typeof data.description === 'string' ? data.description : undefined,
    error_code: typeof data.error_code === 'number' ? data.error_code : undefined,
    httpStatus: res.status,
  };
}
