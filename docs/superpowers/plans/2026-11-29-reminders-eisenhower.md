# Reminders + Ma trận Eisenhower (PWA) & Zalo Bot Worker Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a single-user, offline-first Mobile-First PWA (Apple Reminders + Eisenhower Matrix) with automated scheduled reminders delivered via a Cloudflare Worker + D1 + Cron to a Zalo Bot.

**Architecture:** The repo contains two packages: the root Vite + React + TypeScript + Tailwind + Dexie PWA (deployed to Cloudflare Pages) and `worker/`, a Cloudflare Worker with D1 SQLite storage and a 1-minute Cron Trigger that calls `https://bot-api.zaloplatforms.com/bot<TOKEN>/<method>`. The PWA operates 100% offline against IndexedDB (`RemindersEisenhowerDB`) and asynchronously pushes scheduled reminders (`PUT /api/reminders`) to the Worker when online.

**Tech Stack:** React 18, Vite 5, TypeScript 5, Tailwind CSS 3 (`100dvh`, `prefers-color-scheme` dark mode), `dexie`, `lucide-react`, `vite-plugin-pwa`, Vitest, `fake-indexeddb`, Cloudflare Workers + D1 (`wrangler`).

**Spec:** `docs/superpowers/specs/2026-11-29-reminders-eisenhower-design.md`

## Global Constraints

- Windows PowerShell blocks `npm.ps1`; always run `npm.cmd` and `npx.cmd` in shell commands.
- User timezone: `Asia/Ho_Chi_Minh` (UTC+07:00). All-day reminders (`hasTime: false`) have `dueAt` anchored to `08:00:00+07:00` of their due date.
- `public/_redirects` must contain `/* /index.html 200`.
- Dexie database name: `RemindersEisenhowerDB` with tables `lists`, `reminders`, `settings`. Primary keys use `crypto.randomUUID()`. Soft delete via `deletedAt?: string` (all queries ignore records where `deletedAt` is truthy).
- Default seed on first open: 1 default list `"Cá nhân"` (cannot be deleted) and 4 sample reminders distributed across Q1, Q2, Q3, Q4.
- Quadrants: Q1 (`isImportant: true, isUrgent: true`, Red), Q2 (`isImportant: true, isUrgent: false`, Blue), Q3 (`isImportant: false, isUrgent: true`, Amber/Orange), Q4 (`isImportant: false, isUrgent: false`, Slate/Gray).
- Auto-urgent rule: When creating/editing a task with `dueDate` within the next 24 hours (or overdue), default `isUrgent = true` in the form (user can toggle off). Never mutate silently later.
- Zalo alert offsets (`alertOffsets: number[]`): subset of `[60, 30, 0]` (minutes before `dueAt`), default `[0]`.
- Zalo Bot API: `POST https://bot-api.zaloplatforms.com/bot${TOKEN}/${method}` with JSON body, returns `{ ok: boolean, result?: any, description?: string, error_code?: number }`. Token never appears in frontend code or git.
- Mobile UI (ui-ux-pro-max rules): main container `h-[100dvh]`, safe-area padding, touch targets ≥ 44×44px, SVG icons only (`lucide-react`), system dark mode (`dark:` classes), bottom nav with 3 tabs (`Hôm nay`, `Ma trận`, `Danh sách`) + floating `+` button, persistent Zalo connection status pill in header.

## Review Focus

1. **Ambiguous short Vietnamese words in titles (`mai`, `nay`, `mốt`, `cn`):** Titles like `"Mua hoa mai"` or `"Gọi chị Mai"` must NOT strip `"mai"` or set tomorrow's date; short words only match at the end of input or immediately after `lúc` / `vào` / `ngày` / a parsed time token (tested in Task 3).
2. **Completing an overdue repeating task (e.g., daily task overdue by 3 days):** Next occurrence must advance in period steps from old `dueDate` until strictly greater than `now`, never spawning a past task; unchecking the completed parent must soft-delete the unmodified spawned child (tested in Task 2 & Task 4).
3. **Past pre-alerts (`60` or `30` min) when upserting a reminder:** If a task due in 20 minutes is created with `[60, 30, 0]`, the `60` and `30` alerts must be created with `status = 'skipped'` so cron never fires catch-up pre-alerts, while `0` remains `pending` (tested in Task 6).
4. **Duplicate Zalo message prevention & error classification on cron ticks:** Concurrent or retried cron runs must atomically claim `pending -> sending`; permanent Zalo errors (`400, 401, 410, 422, 423, 429`) transition to `failed` without infinite retries, while transient errors (`403, 503`, network/5xx) revert to `pending` (tested in Task 7).
5. **Webhook security & single-user privacy:** `POST /zalo/webhook` must reject missing/wrong `X-Bot-Api-Secret-Token` with `403`, auto-link the first valid sender when unlinked, and ignore messages from any foreign `chat.id` once linked (tested in Task 7).

---

### Task 1: Scaffold Vite + React + TypeScript + Tailwind PWA & Vitest

**Files:**
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `vite.config.ts`
- Create: `tailwind.config.js`
- Create: `postcss.config.js`
- Create: `index.html`
- Create: `public/_redirects`
- Create: `public/icon.svg`
- Create: `src/index.css`
- Create: `src/main.tsx`
- Create: `src/App.tsx`
- Create: `src/test/setup.ts`
- Test: `src/test/smoke.test.ts`

**Interfaces:**
- Produces: Configured Vite + React + Tailwind + `vite-plugin-pwa` build pipeline and Vitest test runner (`npm.cmd test`, `npm.cmd run build`).

- [ ] **Step 1: Write `package.json`, TypeScript, Vite, Tailwind, PostCSS, HTML, and `public/_redirects`**

Create `package.json` with scripts `"dev": "vite"`, `"build": "tsc -b && vite build"`, `"test": "vitest run"`, `"preview": "vite preview"`, dependencies `react@^18.3.1`, `react-dom@^18.3.1`, `dexie@^4.0.10`, `dexie-react-hooks@^1.1.7`, `lucide-react@^0.460.0`, and devDependencies `typescript@^5.6.3`, `vite@^5.4.11`, `@vitejs/plugin-react@^4.3.3`, `vite-plugin-pwa@^0.21.0`, `tailwindcss@^3.4.15`, `postcss@^8.4.49`, `autoprefixer@^10.4.20`, `vitest@^2.1.6`, `fake-indexeddb@^6.0.0`, `@types/react@^18.3.12`, `@types/react-dom@^18.3.1`.

Configure `vite.config.ts` with `@vitejs/plugin-react`, `VitePWA({ registerType: 'autoUpdate', includeAssets: ['icon.svg'], manifest: { name: 'Reminders Eisenhower', short_name: 'Reminders', start_url: '/', display: 'standalone', background_color: '#0f172a', theme_color: '#0d9488', icons: [{ src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' }] }, workbox: { globPatterns: ['**/*.{js,css,html,svg,png,ico}'] } })`, and `test: { environment: 'node', setupFiles: ['./src/test/setup.ts'] }`.

Configure `tailwind.config.js` with `darkMode: 'media'` and content `['./index.html', './src/**/*.{ts,tsx}']`. Create `public/_redirects` with exact content `/* /index.html 200`. Create `src/test/setup.ts` importing `'fake-indexeddb/auto'`.

- [ ] **Step 2: Write a smoke test in `src/test/smoke.test.ts`**

```ts
import { describe, it, expect } from 'vitest';

describe('environment smoke test', () => {
  it('has crypto.randomUUID and indexedDB available', () => {
    expect(typeof crypto.randomUUID()).toBe('string');
    expect(typeof indexedDB).toBe('object');
  });
});
```

- [ ] **Step 3: Install dependencies and verify test + build**

Run: `npm.cmd install && npm.cmd test && npm.cmd run build`
Expected: `1 passed` in Vitest and `dist/` generated with `manifest.webmanifest` and service worker.

- [ ] **Step 4: Commit**

```bash
git add .gitignore package.json package-lock.json tsconfig.json vite.config.ts tailwind.config.js postcss.config.js index.html public src
git commit -m "chore: khởi tạo dự án Vite React TS Tailwind PWA và Vitest"
```

---

### Task 2: Domain Logic — Quadrants, Auto-Urgent, VN Time (`dueAt`), Recurrence & Smart List Filters

**Files:**
- Create: `src/types/models.ts`
- Create: `src/lib/domain.ts`
- Test: `src/lib/__tests__/domain.test.ts`

**Interfaces:**
- Produces (`src/types/models.ts`):
  ```ts
  export type Quadrant = 'Q1' | 'Q2' | 'Q3' | 'Q4';
  export type RRuleFreq = 'FREQ=DAILY' | 'FREQ=WEEKLY' | 'FREQ=MONTHLY';
  export type AlertOffset = 60 | 30 | 0;

  export interface TaskList {
    id: string;
    title: string;
    colorHex: string;
    iconName: string;
    sortOrder: number;
    isDefault?: boolean;
    updatedAt: string;
    deletedAt?: string;
  }

  export interface Reminder {
    id: string;
    listId: string;
    title: string;
    notes?: string;
    dueDate?: string; // ISO string
    hasTime: boolean;
    isCompleted: boolean;
    completedAt?: string;
    isImportant: boolean;
    isUrgent: boolean;
    quadrantSortOrder: number;
    rrule?: RRuleFreq;
    alertOffsets: AlertOffset[];
    spawnedFromId?: string;
    syncedAt?: string;
    updatedAt: string;
    deletedAt?: string;
  }
  ```
- Produces (`src/lib/domain.ts`):
  - `getQuadrant(r: Pick<Reminder, 'isImportant' | 'isUrgent'>): Quadrant`
  - `quadrantFlags(q: Quadrant): { isImportant: boolean; isUrgent: boolean }`
  - `shouldAutoUrgent(dueDateIso: string | undefined, now?: Date): boolean`
  - `computeDueAtIso(dueDateIso: string | undefined, hasTime: boolean): string | null`
  - `computeNextDueDate(dueDateIso: string, rrule: RRuleFreq, now?: Date): string`
  - `filterToday(reminders: Reminder[], now?: Date): Reminder[]`
  - `groupScheduledByDate(reminders: Reminder[]): Array<{ dateKey: string; items: Reminder[] }>`

- [ ] **Step 1: Write failing unit tests in `src/lib/__tests__/domain.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import {
  getQuadrant,
  quadrantFlags,
  shouldAutoUrgent,
  computeDueAtIso,
  computeNextDueDate,
  filterToday,
  groupScheduledByDate,
} from '../domain';

describe('quadrant mapping & auto-urgent', () => {
  it('maps Q1..Q4 flags accurately', () => {
    expect(getQuadrant({ isImportant: true, isUrgent: true })).toBe('Q1');
    expect(getQuadrant({ isImportant: true, isUrgent: false })).toBe('Q2');
    expect(getQuadrant({ isImportant: false, isUrgent: true })).toBe('Q3');
    expect(getQuadrant({ isImportant: false, isUrgent: false })).toBe('Q4');
    expect(quadrantFlags('Q3')).toEqual({ isImportant: false, isUrgent: true });
  });

  it('auto-urgent is true when due within 24h or overdue, false when > 24h', () => {
    const now = new Date('2026-11-29T07:00:00.000Z');
    expect(shouldAutoUrgent('2026-11-29T15:00:00.000Z', now)).toBe(true);
    expect(shouldAutoUrgent('2026-11-28T15:00:00.000Z', now)).toBe(true);
    expect(shouldAutoUrgent('2026-12-01T15:00:00.000Z', now)).toBe(false);
  });
});

describe('computeDueAtIso & computeNextDueDate', () => {
  it('anchors all-day tasks to 08:00 Asia/Ho_Chi_Minh (01:00 UTC)', () => {
    expect(computeDueAtIso('2026-11-29T00:00:00+07:00', false)).toBe('2026-11-29T01:00:00.000Z');
    expect(computeDueAtIso('2026-11-29T15:30:00+07:00', true)).toBe('2026-11-29T08:30:00.000Z');
  });

  it('advances overdue repeating tasks past now and clamps monthly 31 -> Feb 28 -> Mar 28', () => {
    const now = new Date('2026-11-29T10:00:00+07:00');
    const nextDaily = computeNextDueDate('2026-11-25T09:00:00+07:00', 'FREQ=DAILY', now);
    expect(new Date(nextDaily).toISOString()).toBe(new Date('2026-11-30T09:00:00+07:00').toISOString());

    const feb = computeNextDueDate('2026-01-31T09:00:00+07:00', 'FREQ=MONTHLY', new Date('2026-01-31T10:00:00+07:00'));
    expect(new Date(feb).toISOString()).toBe(new Date('2026-02-28T09:00:00+07:00').toISOString());
    const mar = computeNextDueDate(feb, 'FREQ=MONTHLY', new Date('2026-02-28T10:00:00+07:00'));
    expect(new Date(mar).toISOString()).toBe(new Date('2026-03-28T09:00:00+07:00').toISOString());
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm.cmd test -- src/lib/__tests__/domain.test.ts`
Expected: FAIL (`Cannot find module '../domain'`).

- [ ] **Step 3: Implement `src/types/models.ts` and `src/lib/domain.ts`**

Implement pure date/quadrant functions using `Asia/Ho_Chi_Minh` (`+07:00`, offset +420 minutes) for calendar day boundaries (`dateKey = YYYY-MM-DD` in VN time) and 08:00 VN time calculation.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm.cmd test -- src/lib/__tests__/domain.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/types/models.ts src/lib/domain.ts src/lib/__tests__/domain.test.ts
git commit -m "feat(domain): logic ma trận Eisenhower, giờ nhắc VN, lặp lại và bộ lọc smart list"
```

---

### Task 3: Vietnamese Quick-Add Keyword Parser

**Files:**
- Create: `src/lib/vnParser.ts`
- Test: `src/lib/__tests__/vnParser.test.ts`

**Interfaces:**
- Consumes: `Quadrant`, `RRuleFreq` from `src/types/models.ts`
- Produces (`src/lib/vnParser.ts`):
  ```ts
  export type ChipKind = 'date' | 'time' | 'quadrant' | 'important' | 'urgent' | 'rrule';
  export interface ParsedChip {
    id: string;
    kind: ChipKind;
    label: string;
    rawToken: string;
  }
  export interface ParseResult {
    cleanTitle: string;
    dueDate?: string; // ISO
    hasTime: boolean;
    quadrant?: Quadrant;
    isImportant?: boolean;
    isUrgent?: boolean;
    rrule?: RRuleFreq;
    chips: ParsedChip[];
  }
  export function parseVietnameseQuickAdd(
    input: string,
    now?: Date,
    ignoredChipIds?: Set<string>
  ): ParseResult;
  ```

- [ ] **Step 1: Write failing tests in `src/lib/__tests__/vnParser.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { parseVietnameseQuickAdd } from '../vnParser';

const NOW = new Date('2026-11-30T10:00:00+07:00'); // Monday

describe('parseVietnameseQuickAdd', () => {
  it('parses "Họp nhóm 15h hôm nay !q1" into cleanTitle, 15:00 today, Q1', () => {
    const res = parseVietnameseQuickAdd('Họp nhóm 15h hôm nay !q1', NOW);
    expect(res.cleanTitle).toBe('Họp nhóm');
    expect(res.hasTime).toBe(true);
    expect(res.quadrant).toBe('Q1');
    expect(res.isImportant).toBe(true);
    expect(res.isUrgent).toBe(true);
    expect(new Date(res.dueDate!).toISOString()).toBe(new Date('2026-11-30T15:00:00+07:00').toISOString());
  });

  it('does NOT strip ambiguous short words inside normal titles ("Mua hoa mai", "Gọi chị Mai")', () => {
    const res1 = parseVietnameseQuickAdd('Mua hoa mai trang trí', NOW);
    expect(res1.cleanTitle).toBe('Mua hoa mai trang trí');
    expect(res1.dueDate).toBeUndefined();

    const res2 = parseVietnameseQuickAdd('Họp 15h mai', NOW);
    expect(res2.cleanTitle).toBe('Họp');
    expect(new Date(res2.dueDate!).toISOString()).toBe(new Date('2026-12-01T15:00:00+07:00').toISOString());
  });

  it('restores token into cleanTitle when its chip id is in ignoredChipIds', () => {
    const first = parseVietnameseQuickAdd('Báo cáo ngày mai !q2', NOW);
    const dateChip = first.chips.find((c) => c.kind === 'date')!;
    const second = parseVietnameseQuickAdd('Báo cáo ngày mai !q2', NOW, new Set([dateChip.id]));
    expect(second.dueDate).toBeUndefined();
    expect(second.cleanTitle).toContain('ngày mai');
    expect(second.quadrant).toBe('Q2');
  });

  it('handles weekday ("thứ 2" on Monday -> today if time in future, next week if past) and dd/mm rollover', () => {
    const sameDayFuture = parseVietnameseQuickAdd('Nộp bài 16h thứ 2', NOW);
    expect(new Date(sameDayFuture.dueDate!).toISOString()).toBe(new Date('2026-11-30T16:00:00+07:00').toISOString());

    const sameDayPast = parseVietnameseQuickAdd('Nộp bài 8h sáng thứ 2', NOW);
    expect(new Date(sameDayPast.dueDate!).toISOString()).toBe(new Date('2026-12-07T08:00:00+07:00').toISOString());

    const passedDate = parseVietnameseQuickAdd('Sinh nhật 15/01', NOW);
    expect(new Date(passedDate.dueDate!).getUTCFullYear()).toBe(2027);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm.cmd test -- src/lib/__tests__/vnParser.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/lib/vnParser.ts`**

Follow spec §7.3 & §7.7: support `hôm nay`/`hom nay`, `ngày mai`/`ngay mai`, `ngày kia`/`mốt`, `thứ 2..7`, `chủ nhật`/`cn`, `dd/mm(/yyyy)`, times (`15h`, `15h30`, `15:30`, `3h chiều`, `9h sáng`, `8h tối`), `!q1..!q4`, `!qt`, `!kc`, `hằng ngày`/`mỗi ngày`, `hằng tuần`/`mỗi tuần`, `hằng tháng`/`mỗi tháng`. Short words (`nay`, `mai`, `mốt`, `cn`) only match at end of string (ignoring trailing `!tags`) or immediately after `lúc`, `vào`, `ngày`, or a matched time token.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm.cmd test -- src/lib/__tests__/vnParser.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/vnParser.ts src/lib/__tests__/vnParser.test.ts
git commit -m "feat(parser): bộ tách từ khóa tiếng Việt an toàn có chip hủy được"
```

---

### Task 4: Dexie Database (`RemindersEisenhowerDB`), Seed Data & CRUD Operations

**Files:**
- Create: `src/db/db.ts`
- Test: `src/db/__tests__/db.test.ts`

**Interfaces:**
- Consumes: `TaskList`, `Reminder`, `Quadrant`, `AlertOffset`, `RRuleFreq` from `src/types/models.ts`, domain helpers from `src/lib/domain.ts`.
- Produces (`src/db/db.ts`):
  - `db`: Dexie instance named `RemindersEisenhowerDB` with tables `lists`, `reminders`, `settings`.
  - `ensureSeedData(now?: Date): Promise<void>`
  - `createReminder(input: Partial<Reminder> & { title: string; listId?: string }, now?: Date): Promise<Reminder>`
  - `updateReminder(id: string, patch: Partial<Reminder>, now?: Date): Promise<Reminder>`
  - `toggleCompleteReminder(id: string, now?: Date): Promise<{ updated: Reminder; spawned?: Reminder }>`
  - `moveReminderQuadrant(id: string, target: Quadrant, now?: Date): Promise<Reminder>`
  - `softDeleteReminder(id: string, now?: Date): Promise<void>`
  - `createList(input: { title: string; colorHex: string; iconName: string }): Promise<TaskList>`
  - `softDeleteList(listId: string, now?: Date): Promise<number>` (throws if default list `"Cá nhân"`; soft-deletes list and all its reminders, returns count of deleted reminders)
  - `getSetting(key: string): Promise<string | undefined>` / `setSetting(key: string, value: string): Promise<void>`

- [ ] **Step 1: Write failing tests in `src/db/__tests__/db.test.ts`**

```ts
import { describe, it, expect, beforeEach } from 'vitest';
import {
  db,
  ensureSeedData,
  createReminder,
  toggleCompleteReminder,
  moveReminderQuadrant,
  createList,
  softDeleteList,
} from '../db';
import { getQuadrant } from '../../lib/domain';

beforeEach(async () => {
  await db.delete();
  await db.open();
});

describe('RemindersEisenhowerDB', () => {
  it('seeds default list "Cá nhân" and 4 reminders across Q1..Q4 once', async () => {
    await ensureSeedData();
    await ensureSeedData();
    const lists = await db.lists.filter((l) => !l.deletedAt).toArray();
    const reminders = await db.reminders.filter((r) => !r.deletedAt).toArray();
    expect(lists).toHaveLength(1);
    expect(lists[0].title).toBe('Cá nhân');
    expect(reminders).toHaveLength(4);
    expect(new Set(reminders.map(getQuadrant))).toEqual(new Set(['Q1', 'Q2', 'Q3', 'Q4']));
  });

  it('spawns next future reminder when completing a repeating task and deletes spawned child on uncheck', async () => {
    await ensureSeedData();
    const now = new Date('2026-11-29T10:00:00+07:00');
    const r = await createReminder({
      title: 'Uống thuốc',
      dueDate: '2026-11-27T08:00:00+07:00',
      hasTime: true,
      rrule: 'FREQ=DAILY',
      alertOffsets: [30, 0],
    }, now);

    const { spawned } = await toggleCompleteReminder(r.id, now);
    expect(spawned).toBeDefined();
    expect(spawned!.spawnedFromId).toBe(r.id);
    expect(spawned!.alertOffsets).toEqual([30, 0]);
    expect(new Date(spawned!.dueDate!).getTime()).toBeGreaterThan(now.getTime());

    await toggleCompleteReminder(r.id, now);
    const childAfter = await db.reminders.get(spawned!.id);
    expect(childAfter?.deletedAt).toBeTruthy();
  });

  it('blocks deleting default list and soft-deletes custom list + its reminders', async () => {
    await ensureSeedData();
    const def = (await db.lists.toArray())[0];
    await expect(softDeleteList(def.id)).rejects.toThrow();

    const work = await createList({ title: 'Công việc', colorHex: '#2563eb', iconName: 'Briefcase' });
    const task = await createReminder({ title: 'Viết báo cáo', listId: work.id });
    const count = await softDeleteList(work.id);
    expect(count).toBe(1);
    expect((await db.reminders.get(task.id))?.deletedAt).toBeTruthy();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm.cmd test -- src/db/__tests__/db.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/db/db.ts`**

Use `crypto.randomUUID()` for all primary keys. Default `alertOffsets` to `[0]`. When `moveReminderQuadrant` runs, update `isImportant`, `isUrgent`, set `quadrantSortOrder` to `max + 1` in target quadrant, and update `updatedAt`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm.cmd test -- src/db/__tests__/db.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/db/db.ts src/db/__tests__/db.test.ts
git commit -m "feat(db): Dexie RemindersEisenhowerDB, seed dữ liệu mẫu và CRUD lặp lại"
```

---

### Task 5: Sync Engine & Zalo Status Client (PWA → Worker)

**Files:**
- Create: `src/lib/sync.ts`
- Test: `src/lib/__tests__/sync.test.ts`

**Interfaces:**
- Consumes: `db`, `getSetting`, `setSetting` from `src/db/db.ts`; `computeDueAtIso`, `getQuadrant` from `src/lib/domain.ts`.
- Produces (`src/lib/sync.ts`):
  ```ts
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
  export interface WorkerStatus {
    ok: boolean;
    reachable: boolean;
    authOk: boolean;
    bot?: { ok: boolean; accountName?: string; error?: string };
    webhook?: { ok: boolean; url?: string; matchesWorker?: boolean };
    linked?: { ok: boolean; chatId?: string; displayName?: string; linkedAt?: string };
    pending?: number;
    failedCount?: number;
    failedAlerts?: Array<{ id: string; title: string; lastError: string; notifyAt: string }>;
    next?: { title: string; notifyAt: string; offsetMin: number } | null;
    lastSend?: { at?: string; ok?: boolean; error?: string };
    lastCronAt?: string;
    morningSummary?: boolean;
  }
  export function collectUnsyncedPayloads(reminders: Reminder[]): SyncPayloadItem[];
  export function syncPendingReminders(fetchImpl?: typeof fetch): Promise<{ synced: number; skipped: boolean }>;
  export function fetchWorkerStatus(fetchImpl?: typeof fetch): Promise<WorkerStatus>;
  ```

- [ ] **Step 1: Write failing tests in `src/lib/__tests__/sync.test.ts`**

```ts
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { db, createReminder, setSetting } from '../../db/db';
import { collectUnsyncedPayloads, syncPendingReminders } from '../sync';

beforeEach(async () => {
  await db.delete();
  await db.open();
});

describe('sync engine', () => {
  it('only selects reminders with dueDate or previously synced reminders that changed', async () => {
    const noDate = await createReminder({ title: 'Không có ngày' });
    const withDate = await createReminder({
      title: 'Có ngày',
      dueDate: '2026-11-30T08:00:00+07:00',
      hasTime: true,
    });
    const items = collectUnsyncedPayloads([noDate, withDate]);
    expect(items.map((i) => i.id)).toEqual([withDate.id]);
  });

  it('pushes PUT /api/reminders with Bearer APP_SECRET and marks syncedAt', async () => {
    await setSetting('apiBaseUrl', 'https://worker.example.com');
    await setSetting('appSecret', 'secret123');
    const r = await createReminder({
      title: 'Gửi Zalo',
      dueDate: '2026-11-30T09:00:00+07:00',
      hasTime: true,
      alertOffsets: [30, 0],
    });
    const fakeFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true, upserted: 1 }), { status: 200 })
    );
    const res = await syncPendingReminders(fakeFetch as unknown as typeof fetch);
    expect(res.synced).toBe(1);
    expect(fakeFetch).toHaveBeenCalledWith(
      'https://worker.example.com/api/reminders',
      expect.objectContaining({
        method: 'PUT',
        headers: expect.objectContaining({ Authorization: 'Bearer secret123' }),
      })
    );
    const after = await db.reminders.get(r.id);
    expect(after?.syncedAt).toBe(after?.updatedAt);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm.cmd test -- src/lib/__tests__/sync.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/lib/sync.ts`**

Also provide helper API callers for Settings screen: `callSetupWebhook`, `callSendTest`, `callTestScheduled`, `callUnlink`, `callUpdateRemoteSettings`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm.cmd test -- src/lib/__tests__/sync.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/sync.ts src/lib/__tests__/sync.test.ts
git commit -m "feat(sync): đồng bộ lịch nhắc lên Worker và truy vấn trạng thái Zalo Bot"
```

---

### Task 6: Cloudflare Worker — D1 Schema, Upsert & Multi-Offset Alert Generation

**Files:**
- Create: `worker/schema.sql`
- Create: `worker/wrangler.toml`
- Create: `worker/src/types.ts`
- Create: `worker/src/zalo.ts`
- Create: `worker/src/storage.ts`
- Test: `worker/src/__tests__/storage.test.ts`

**Interfaces:**
- Produces (`worker/src/zalo.ts`):
  - `formatAlertMessage(title: string, dueAtIso: string, quadrant: string, offsetMin: number): string`
  - `classifyZaloError(errorCode?: number, httpStatus?: number): 'permanent' | 'transient' | 'quota'`
  - `callZaloApi(token: string, method: string, body?: Record<string, unknown>, fetchImpl?: typeof fetch): Promise<ZaloApiResponse>`
- Produces (`worker/src/storage.ts`):
  - `upsertReminderBatch(store: WorkerStore, items: SyncPayloadItem[], nowIso: string): Promise<number>`

- [ ] **Step 1: Write failing tests in `worker/src/__tests__/storage.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { createInMemoryWorkerStore, upsertReminderBatch } from '../storage';
import { formatAlertMessage, classifyZaloError } from '../zalo';

describe('worker alert generation & upsert rules', () => {
  it('marks pre-alerts (60/30) already in the past at upsert time as skipped, keeping 0 pending', async () => {
    const store = createInMemoryWorkerStore();
    const nowIso = '2026-11-29T07:45:00.000Z';
    const dueAt = '2026-11-29T08:00:00.000Z'; // 15 mins from now
    await upsertReminderBatch(store, [{
      id: 'r1',
      title: 'Họp gấp',
      dueAt,
      alertOffsets: [60, 30, 0],
      quadrant: 'Q1',
      isCompleted: false,
      deletedAt: null,
      updatedAt: nowIso,
    }], nowIso);

    const alerts = await store.listAlertsForReminder('r1');
    expect(alerts.find((a) => a.offset_min === 60)?.status).toBe('skipped');
    expect(alerts.find((a) => a.offset_min === 30)?.status).toBe('skipped');
    expect(alerts.find((a) => a.offset_min === 0)?.status).toBe('pending');
  });

  it('ignores stale updates with older updatedAt and preserves sent status if notify_at is unchanged', async () => {
    const store = createInMemoryWorkerStore();
    await upsertReminderBatch(store, [{
      id: 'r1',
      title: 'Bản mới',
      dueAt: '2026-11-29T10:00:00.000Z',
      alertOffsets: [0],
      quadrant: 'Q2',
      isCompleted: false,
      deletedAt: null,
      updatedAt: '2026-11-29T08:00:00.000Z',
    }], '2026-11-29T08:00:00.000Z');
    await store.markAlertStatus('r1:0', 'sent', '2026-11-29T10:00:00.000Z');

    // Stale update ignored
    await upsertReminderBatch(store, [{
      id: 'r1',
      title: 'Bản cũ',
      dueAt: '2026-11-29T10:00:00.000Z',
      alertOffsets: [0],
      quadrant: 'Q2',
      isCompleted: false,
      deletedAt: null,
      updatedAt: '2026-11-29T07:00:00.000Z',
    }], '2026-11-29T08:05:00.000Z');
    expect((await store.getReminder('r1'))?.title).toBe('Bản mới');

    // Same dueAt update preserves 'sent'
    await upsertReminderBatch(store, [{
      id: 'r1',
      title: 'Đổi tên',
      dueAt: '2026-11-29T10:00:00.000Z',
      alertOffsets: [0, 30],
      quadrant: 'Q2',
      isCompleted: false,
      deletedAt: null,
      updatedAt: '2026-11-29T08:10:00.000Z',
    }], '2026-11-29T08:10:00.000Z');
    const alerts = await store.listAlertsForReminder('r1');
    expect(alerts.find((a) => a.offset_min === 0)?.status).toBe('sent');
  });

  it('formats 3-line Zalo message and classifies error codes per Zalo docs', () => {
    const msg = formatAlertMessage('Họp nhóm', '2026-11-29T08:00:00.000Z', 'Q1', 30);
    expect(msg).toContain('⏰ Còn 30 phút: Họp nhóm');
    expect(msg).toContain('15:00 29/11');
    expect(msg).toContain('🔴 Q1 Làm ngay');
    expect(classifyZaloError(429, 200)).toBe('quota');
    expect(classifyZaloError(401, 200)).toBe('permanent');
    expect(classifyZaloError(503, 200)).toBe('transient');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm.cmd test -- worker/src/__tests__/storage.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `worker/schema.sql`, `worker/wrangler.toml`, `worker/src/types.ts`, `worker/src/zalo.ts`, and `worker/src/storage.ts`**

`WorkerStore` provides both a `D1Database` adapter (`createD1WorkerStore(db)`) and an in-memory SQL-equivalent adapter (`createInMemoryWorkerStore()`) so tests exercise identical domain/cron/HTTP handler code without external processes.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm.cmd test -- worker/src/__tests__/storage.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add worker/schema.sql worker/wrangler.toml worker/src/types.ts worker/src/zalo.ts worker/src/storage.ts worker/src/__tests__/storage.test.ts
git commit -m "feat(worker): schema D1, tạo mốc nhắc 60/30/0 phút và phân loại mã lỗi Zalo"
```

---

### Task 7: Cloudflare Worker — Webhook, Authenticated API, Cron Dispatcher & Smoke Script

**Files:**
- Create: `worker/src/index.ts`
- Create: `worker/scripts/smoke.mjs`
- Test: `worker/src/__tests__/worker.test.ts`

**Interfaces:**
- Consumes: `WorkerStore`, `upsertReminderBatch`, `callZaloApi`, `formatAlertMessage`, `classifyZaloError` from Task 6.
- Produces (`worker/src/index.ts`):
  - `handleRequest(req: Request, env: WorkerEnv, store: WorkerStore, fetchImpl?: typeof fetch): Promise<Response>`
  - `runCronTick(env: WorkerEnv, store: WorkerStore, nowIso: string, fetchImpl?: typeof fetch): Promise<{ sent: number; failed: number; skipped: number }>`
  - Default Cloudflare Worker export `{ fetch, scheduled }`.

- [ ] **Step 1: Write failing tests in `worker/src/__tests__/worker.test.ts`**

```ts
import { describe, it, expect, vi } from 'vitest';
import { createInMemoryWorkerStore, upsertReminderBatch } from '../storage';
import { handleRequest, runCronTick } from '../index';

const ENV = {
  ZALO_BOT_TOKEN: '123:abc',
  APP_SECRET: 'app-secret',
  ZALO_WEBHOOK_SECRET: 'webhook-secret-123',
  ALLOWED_ORIGIN: '*',
};

describe('Worker webhook, API & cron dispatcher', () => {
  it('rejects webhook with wrong X-Bot-Api-Secret-Token (403) and auto-links first valid user', async () => {
    const store = createInMemoryWorkerStore();
    const fakeFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true, result: { message_id: 'm1' } }), { status: 200 })
    );

    const bad = await handleRequest(
      new Request('https://w.dev/zalo/webhook', { method: 'POST', body: '{}' }),
      ENV,
      store,
      fakeFetch as unknown as typeof fetch
    );
    expect(bad.status).toBe(403);

    const good = await handleRequest(
      new Request('https://w.dev/zalo/webhook', {
        method: 'POST',
        headers: { 'X-Bot-Api-Secret-Token': 'webhook-secret-123' },
        body: JSON.stringify({
          event_name: 'message.text.received',
          message: {
            from: { id: 'u1', display_name: 'Phạm Quốc Việt' },
            chat: { id: 'chat-1', chat_type: 'PRIVATE' },
            text: 'Xin chào',
          },
        }),
      }),
      ENV,
      store,
      fakeFetch as unknown as typeof fetch
    );
    expect(good.status).toBe(200);
    expect(await store.getSetting('chat_id')).toBe('chat-1');

    // Foreign user message is ignored once linked
    fakeFetch.mockClear();
    await handleRequest(
      new Request('https://w.dev/zalo/webhook', {
        method: 'POST',
        headers: { 'X-Bot-Api-Secret-Token': 'webhook-secret-123' },
        body: JSON.stringify({
          event_name: 'message.text.received',
          message: {
            from: { id: 'stranger', display_name: 'Lạ' },
            chat: { id: 'chat-stranger', chat_type: 'PRIVATE' },
            text: '/status',
          },
        }),
      }),
      ENV,
      store,
      fakeFetch as unknown as typeof fetch
    );
    expect(fakeFetch).not.toHaveBeenCalled();
  });

  it('cron claims pending alerts atomically, sends Zalo message, skips >24h old alerts, and removes test-* tasks', async () => {
    const store = createInMemoryWorkerStore();
    await store.setSetting('chat_id', 'chat-1');
    const nowIso = '2026-11-29T08:00:00.000Z';

    await upsertReminderBatch(store, [
      {
        id: 'due-now',
        title: 'Uống nước',
        dueAt: '2026-11-29T08:00:00.000Z',
        alertOffsets: [0],
        quadrant: 'Q1',
        isCompleted: false,
        deletedAt: null,
        updatedAt: nowIso,
      },
      {
        id: 'stale-25h',
        title: 'Việc cũ 25h',
        dueAt: '2026-11-28T06:00:00.000Z',
        alertOffsets: [0],
        quadrant: 'Q4',
        isCompleted: false,
        deletedAt: null,
        updatedAt: nowIso,
      },
    ], nowIso);

    const fakeFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true, result: { message_id: 'm2' } }), { status: 200 })
    );

    const res1 = await runCronTick(ENV, store, nowIso, fakeFetch as unknown as typeof fetch);
    expect(res1.sent).toBe(1);
    expect(res1.skipped).toBe(1);

    // Second concurrent/subsequent tick does not re-send
    const res2 = await runCronTick(ENV, store, nowIso, fakeFetch as unknown as typeof fetch);
    expect(res2.sent).toBe(0);
  });

  it('distinguishes transient vs permanent Zalo errors during cron', async () => {
    const store = createInMemoryWorkerStore();
    await store.setSetting('chat_id', 'chat-1');
    const nowIso = '2026-11-29T08:00:00.000Z';
    await upsertReminderBatch(store, [{
      id: 'r-err',
      title: 'Test lỗi',
      dueAt: nowIso,
      alertOffsets: [0],
      quadrant: 'Q1',
      isCompleted: false,
      deletedAt: null,
      updatedAt: nowIso,
    }], nowIso);

    const transientFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: false, error_code: 503, description: 'Bảo trì' }), { status: 503 })
    );
    await runCronTick(ENV, store, nowIso, transientFetch as unknown as typeof fetch);
    expect((await store.listAlertsForReminder('r-err'))[0].status).toBe('pending');

    const permFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: false, error_code: 422, description: 'Blocked' }), { status: 422 })
    );
    await runCronTick(ENV, store, nowIso, permFetch as unknown as typeof fetch);
    expect((await store.listAlertsForReminder('r-err'))[0].status).toBe('failed');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm.cmd test -- worker/src/__tests__/worker.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `worker/src/index.ts` and `worker/scripts/smoke.mjs`**

Implement all spec §7.4 & §7.8 endpoints (`PUT /api/reminders`, `POST /api/setup`, `POST /api/test`, `POST /api/test-scheduled`, `POST /api/unlink`, `GET /api/status`, `PUT /api/settings`, `POST /zalo/webhook`), CORS handling, 07:00 VN morning summary heartbeat, and `worker/scripts/smoke.mjs` for post-deploy verification.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm.cmd test -- worker/src/__tests__/worker.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add worker/src/index.ts worker/scripts/smoke.mjs worker/src/__tests__/worker.test.ts
git commit -m "feat(worker): API, webhook tự liên kết, cron chống gửi trùng và smoke script"
```

---

### Task 8: Mobile-First UI Shell, Screens (Hôm nay, Ma trận, Danh sách) & Modals (Quick Add, Edit, Zalo Settings)

**Files:**
- Create: `src/components/Header.tsx`
- Create: `src/components/BottomNav.tsx`
- Create: `src/components/ReminderItem.tsx`
- Create: `src/components/QuickAddSheet.tsx`
- Create: `src/components/ReminderDetailSheet.tsx`
- Create: `src/components/SettingsModal.tsx`
- Create: `src/screens/TodayScreen.tsx`
- Create: `src/screens/MatrixScreen.tsx`
- Create: `src/screens/ListsScreen.tsx`
- Modify: `src/App.tsx`
- Create: `README.md`

**Interfaces:**
- Consumes: `db` & CRUD functions from `src/db/db.ts`, domain functions from `src/lib/domain.ts`, `parseVietnameseQuickAdd` from `src/lib/vnParser.ts`, sync & Zalo status APIs from `src/lib/sync.ts`.

- [ ] **Step 1: Build Header with persistent Zalo status pill & BottomNav (Thumb-Zone UX)**

- `Header.tsx`: shows screen title, persistent Zalo connection status pill (`🟢 Zalo`, `🟡 Chưa liên kết`, `🔴 Lỗi Zalo`, `⚪ Offline`) that opens `SettingsModal` on tap, and a 44×44px Settings gear button.
- `BottomNav.tsx`: fixed bottom bar with 3 tabs (`Hôm nay`, `Ma trận`, `Danh sách`) and a prominent floating `+` Quick Add button in thumb reach.

- [ ] **Step 2: Build `ReminderItem.tsx`, `TodayScreen.tsx`, `MatrixScreen.tsx`, and `ListsScreen.tsx`**

- `ReminderItem.tsx`: 44×44px completion checkbox, title, due date/time badge (red if overdue), repeat icon, Zalo bell icon with count of `alertOffsets`, and 4 one-tap quadrant color dots (Q1 Red `#ef4444`, Q2 Blue `#2563eb`, Q3 Amber `#f59e0b`, Q4 Slate `#64748b`).
- `MatrixScreen.tsx`: top half 2×2 summary cards (Q1 Red, Q2 Blue, Q3 Amber, Q4 Gray) showing active task counts; tapping a quadrant smoothly slides (`transition-transform duration-300`) the task list below to that quadrant.
- `TodayScreen.tsx`: overdue + due today tasks, plus collapsible completed section.
- `ListsScreen.tsx`: Smart Lists (`Hôm nay`, `Lịch trình` grouped by date, `Tất cả` grouped by list) + user Lists with create/delete confirmation (protecting `"Cá nhân"`).

- [ ] **Step 3: Build `QuickAddSheet.tsx`, `ReminderDetailSheet.tsx`, and `SettingsModal.tsx`**

- `QuickAddSheet.tsx`: live `parseVietnameseQuickAdd` preview chips (tappable to cancel & restore token into title), one-tap pills `[Hôm nay]`, `[Ngày mai]`, `[Quan trọng]`, `[Khẩn cấp]`, and Zalo alert offset toggles `[Trước 1 giờ]`, `[Trước 30 phút]`, `[Đúng giờ]` (default `[0]`).
- `ReminderDetailSheet.tsx`: full edit sheet for title, notes, date, time toggle, auto-urgent hint when due within 24h, repeat (`Không`, `Hằng ngày`, `Hằng tuần`, `Hằng tháng`), quadrant, list, Zalo alert offsets (`[60, 30, 0]`), and delete button.
- `SettingsModal.tsx`: Worker URL & `APP_SECRET` inputs, "Lưu & kiểm tra", 6-step diagnostic checklist (`Worker reachable`, `APP_SECRET valid`, `Bot getMe valid + account_name`, `Webhook URL verified + Cài lại webhook button`, `Linked Zalo account + Hủy liên kết`, `Last cron / last send / pending / failed alerts`), 3-second auto-polling while waiting for the user to message the bot on Zalo, custom message input + **Gửi thử** button (showing raw Zalo response/error), **Thử nhắc hẹn giờ (2 phút)** button, and **Tóm tắt buổi sáng 07:00** toggle.

- [ ] **Step 4: Wire `src/App.tsx`, update `README.md` with step-by-step Cloudflare Pages + Worker + D1 + Zalo Bot setup, and verify tests + production build**

Run: `npm.cmd test && npm.cmd run build`
Expected: All test suites PASS and `vite build` succeeds with zero TypeScript or bundler errors.

- [ ] **Step 5: Commit**

```bash
git add src README.md
git commit -m "feat(ui): giao diện Mobile-First PWA, ma trận 2x2, Quick Add, cài đặt & kiểm thử Zalo Bot"
```
