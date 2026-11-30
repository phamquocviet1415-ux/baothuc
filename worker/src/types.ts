export type Quadrant = 'Q1' | 'Q2' | 'Q3' | 'Q4';
export type AlertStatus = 'pending' | 'sending' | 'sent' | 'skipped' | 'failed';
export type AlertOffset = 60 | 30 | 0;
export type ZaloErrorKind = 'permanent' | 'transient' | 'quota';

export interface SyncPayloadItem {
  id: string;
  title: string;
  dueAt: string | null;
  alertOffsets: number[];
  quadrant: Quadrant;
  isCompleted: boolean;
  deletedAt: string | null;
  updatedAt: string;
}

export interface ReminderRow {
  id: string;
  title: string;
  due_at: string | null;
  quadrant: Quadrant;
  is_completed: number;
  deleted_at: string | null;
  updated_at: string;
}

export interface AlertRow {
  id: string;
  reminder_id: string;
  offset_min: number;
  notify_at: string;
  notified_at: string | null;
  status: AlertStatus;
  attempts: number;
  last_error: string | null;
}

export interface DueAlertWithReminder {
  id: string;
  reminder_id: string;
  offset_min: number;
  notify_at: string;
  notified_at: string | null;
  status: AlertStatus;
  attempts: number;
  last_error: string | null;
  title: string;
  due_at: string | null;
  quadrant: Quadrant;
}

export interface DiagnosticsSummary {
  pending: number;
  failedCount: number;
  failedAlerts: Array<{
    id: string;
    title: string;
    lastError: string;
    notifyAt: string;
  }>;
  next: {
    title: string;
    notifyAt: string;
    offsetMin: number;
  } | null;
}

export interface UpcomingAlertSummary {
  title: string;
  notifyAt: string;
  offsetMin: number;
}

export interface TodayReminderSummary {
  id: string;
  title: string;
  due_at: string;
  quadrant: Quadrant;
}

export type NoteDocKind = 'note' | 'excel';

export interface NoteSyncPayloadItem {
  id: string;
  kind: NoteDocKind;
  title: string;
  content: string;
  fileName?: string | null;
  headers: string[];
  rows: Array<Record<string, string>>;
  rowCount: number;
  source?: 'app' | 'zalo';
  deletedAt: string | null;
  updatedAt: string;
}

export interface NoteRow {
  id: string;
  kind: NoteDocKind;
  title: string;
  content: string;
  file_name: string | null;
  headers_json: string;
  rows_json: string;
  row_count: number;
  source: string;
  deleted_at: string | null;
  updated_at: string;
}

export interface ZaloApiResponse<T = unknown> {
  ok: boolean;
  result?: T;
  description?: string;
  error_code?: number;
  httpStatus: number;
}

export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{
    results: T[];
    success: boolean;
    meta?: Record<string, unknown>;
  }>;
  run(): Promise<{
    success: boolean;
    meta?: {
      changes?: number;
      [key: string]: unknown;
    };
  }>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
  batch(statements: D1PreparedStatementLike[]): Promise<unknown[]>;
}

export interface WorkerEnv {
  ZALO_BOT_TOKEN: string;
  APP_SECRET: string;
  ZALO_WEBHOOK_SECRET: string;
  ALLOWED_ORIGIN?: string;
  DB?: D1DatabaseLike;
}
