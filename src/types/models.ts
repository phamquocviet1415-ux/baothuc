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

export type NoteDocKind = 'note' | 'excel';

export interface NoteDocument {
  id: string;
  kind: NoteDocKind;
  title: string;
  content: string;
  fileName?: string;
  headers: string[];
  rows: Array<Record<string, string>>;
  rowCount: number;
  source?: 'app' | 'zalo';
  syncedAt?: string;
  updatedAt: string;
  deletedAt?: string;
}
