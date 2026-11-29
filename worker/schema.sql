CREATE TABLE IF NOT EXISTS reminders (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  due_at TEXT,
  quadrant TEXT NOT NULL,
  is_completed INTEGER NOT NULL DEFAULT 0,
  deleted_at TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS alerts (
  id TEXT PRIMARY KEY,
  reminder_id TEXT NOT NULL,
  offset_min INTEGER NOT NULL,
  notify_at TEXT NOT NULL,
  notified_at TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT
);

CREATE INDEX IF NOT EXISTS idx_alerts_status_notify ON alerts(status, notify_at);
CREATE INDEX IF NOT EXISTS idx_alerts_reminder ON alerts(reminder_id);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
