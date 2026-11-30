import { useCallback, useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  createList,
  createNoteDocument,
  createReminder,
  db,
  ensureSeedData,
  getSetting,
  moveReminderQuadrant,
  softDeleteList,
  softDeleteNoteDocument,
  softDeleteReminder,
  toggleCompleteReminder,
  updateList,
  updateNoteDocument,
  updateReminder,
} from './db/db';
import { filterToday } from './lib/domain';
import {
  callSetupWebhook,
  fetchWorkerStatus,
  pullRemoteReminders,
  syncNotesAndExcel,
  syncPendingReminders,
  type WorkerStatus,
} from './lib/sync';
import type { NoteDocument, Quadrant, Reminder } from './types/models';
import { Header } from './components/Header';
import { BottomNav, type TabKey } from './components/BottomNav';
import { QuickAddSheet } from './components/QuickAddSheet';
import { ReminderDetailSheet } from './components/ReminderDetailSheet';
import { SettingsModal } from './components/SettingsModal';
import { TodayScreen } from './screens/TodayScreen';
import { MatrixScreen } from './screens/MatrixScreen';
import { ListsScreen } from './screens/ListsScreen';
import { NotesScreen } from './screens/NotesScreen';

const TAB_TITLES: Record<TabKey, string> = {
  today: 'Hôm nay',
  matrix: 'Ma trận Eisenhower',
  lists: 'Danh sách',
  notes: 'Ghi chú & Dữ liệu Excel',
};

export default function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('today');
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [isConfigured, setIsConfigured] = useState<boolean>(false);
  const [workerStatus, setWorkerStatus] = useState<WorkerStatus | null>(null);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);

  const [quickAddState, setQuickAddState] = useState<{
    isOpen: boolean;
    defaultListId?: string;
    defaultQuadrant?: Quadrant;
    defaultToday?: boolean;
  }>({ isOpen: false });
  const [selectedReminder, setSelectedReminder] = useState<Reminder | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);

  const lists = useLiveQuery(
    () =>
      db.lists
        .filter((l) => !l.deletedAt)
        .sortBy('sortOrder'),
    [],
    []
  );

  const reminders = useLiveQuery(
    () => db.reminders.filter((r) => !r.deletedAt).toArray(),
    [],
    []
  );

  const notes = useLiveQuery(
    () => db.notes.filter((n) => !n.deletedAt).toArray(),
    [],
    []
  );

  const refreshConfigAndStatus = useCallback(async () => {
    const [url, secret] = await Promise.all([
      getSetting('apiBaseUrl'),
      getSetting('appSecret'),
    ]);
    const configured = Boolean(url?.trim() && secret?.trim());
    setIsConfigured(configured);
    if (!configured) {
      setWorkerStatus(null);
      return;
    }

    setIsSyncing(true);
    try {
      await Promise.all([syncPendingReminders(), pullRemoteReminders(), syncNotesAndExcel()]);
      let st = await fetchWorkerStatus();
      if (st.reachable && st.authOk && st.webhook?.matchesWorker === false) {
        await callSetupWebhook();
        st = await fetchWorkerStatus();
      }
      setWorkerStatus(st);
    } finally {
      setIsSyncing(false);
    }
  }, []);

  useEffect(() => {
    ensureSeedData().then(() => {
      refreshConfigAndStatus();
    });
  }, [refreshConfigAndStatus]);

  useEffect(() => {
    refreshConfigAndStatus();
  }, [activeTab, refreshConfigAndStatus]);

  useEffect(() => {
    function handleOnline() {
      setIsOnline(true);
      refreshConfigAndStatus();
    }
    function handleOffline() {
      setIsOnline(false);
    }
    function handleVisibility() {
      if (document.visibilityState === 'visible') {
        refreshConfigAndStatus();
      }
    }

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibility);

    const interval = window.setInterval(() => {
      if (navigator.onLine) {
        refreshConfigAndStatus();
      }
    }, 10_000);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.clearInterval(interval);
    };
  }, [refreshConfigAndStatus]);

  async function triggerBackgroundSync() {
    if (!navigator.onLine) return;
    await syncPendingReminders();
  }

  async function handleToggleComplete(id: string) {
    await toggleCompleteReminder(id);
    await triggerBackgroundSync();
  }

  async function handleMoveQuadrant(id: string, target: Quadrant) {
    await moveReminderQuadrant(id, target);
    await triggerBackgroundSync();
  }

  async function handleCreateReminder(
    input: Partial<Reminder> & { title: string; listId?: string }
  ) {
    await createReminder(input);
    await triggerBackgroundSync();
  }

  async function handleUpdateReminder(id: string, patch: Partial<Reminder>) {
    await updateReminder(id, patch);
    await triggerBackgroundSync();
  }

  async function handleDeleteReminder(id: string) {
    await softDeleteReminder(id);
    await triggerBackgroundSync();
  }

  async function handleCreateList(input: {
    title: string;
    colorHex: string;
    iconName: string;
  }) {
    await createList(input);
  }

  async function handleUpdateList(id: string, patch: Partial<{ title: string; colorHex: string }>) {
    await updateList(id, patch);
  }

  async function handleDeleteList(listId: string) {
    await softDeleteList(listId);
    await triggerBackgroundSync();
  }

  async function handleCreateNote(
    input: Partial<NoteDocument> & { title: string; kind: NoteDocument['kind'] }
  ) {
    await createNoteDocument(input);
    if (navigator.onLine) {
      await syncNotesAndExcel();
    }
  }

  async function handleUpdateNote(id: string, patch: Partial<NoteDocument>) {
    await updateNoteDocument(id, patch);
    if (navigator.onLine) {
      await syncNotesAndExcel();
    }
  }

  async function handleDeleteNote(id: string) {
    await softDeleteNoteDocument(id);
    if (navigator.onLine) {
      await syncNotesAndExcel();
    }
  }

  async function handleSyncNotes() {
    if (navigator.onLine) {
      await syncNotesAndExcel();
    }
  }

  const todayCount = filterToday(reminders).length;

  return (
    <div className="h-[100dvh] flex flex-col overflow-hidden bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 select-none">
      <Header
        title={TAB_TITLES[activeTab]}
        isOnline={isOnline}
        isConfigured={isConfigured}
        status={workerStatus}
        isSyncing={isSyncing}
        onSyncNow={refreshConfigAndStatus}
        onOpenSettings={() => setIsSettingsOpen(true)}
      />

      {activeTab === 'today' && (
        <TodayScreen
          reminders={reminders}
          lists={lists}
          isWorkerConfigured={isConfigured}
          onToggleComplete={handleToggleComplete}
          onMoveQuadrant={handleMoveQuadrant}
          onSelectReminder={(r) => setSelectedReminder(r)}
          onOpenSettings={() => setIsSettingsOpen(true)}
          onQuickAddToday={() =>
            setQuickAddState({ isOpen: true, defaultToday: true })
          }
        />
      )}

      {activeTab === 'matrix' && (
        <MatrixScreen
          reminders={reminders}
          lists={lists}
          onToggleComplete={handleToggleComplete}
          onMoveQuadrant={handleMoveQuadrant}
          onSelectReminder={(r) => setSelectedReminder(r)}
          onQuickAddInQuadrant={(q) =>
            setQuickAddState({ isOpen: true, defaultQuadrant: q })
          }
        />
      )}

      {activeTab === 'lists' && (
        <ListsScreen
          reminders={reminders}
          lists={lists}
          onToggleComplete={handleToggleComplete}
          onMoveQuadrant={handleMoveQuadrant}
          onSelectReminder={(r) => setSelectedReminder(r)}
          onCreateList={handleCreateList}
          onUpdateList={handleUpdateList}
          onDeleteList={handleDeleteList}
          onQuickAddInList={(listId) =>
            setQuickAddState({ isOpen: true, defaultListId: listId })
          }
        />
      )}

      {activeTab === 'notes' && (
        <NotesScreen
          notes={notes}
          onCreateNote={handleCreateNote}
          onUpdateNote={handleUpdateNote}
          onDeleteNote={handleDeleteNote}
          onSyncNotes={handleSyncNotes}
        />
      )}

      <BottomNav
        activeTab={activeTab}
        todayCount={todayCount}
        notesCount={notes.length}
        onSelectTab={setActiveTab}
        onQuickAdd={() => setQuickAddState({ isOpen: true })}
      />

      <QuickAddSheet
        isOpen={quickAddState.isOpen}
        lists={lists}
        defaultListId={quickAddState.defaultListId}
        defaultQuadrant={quickAddState.defaultQuadrant}
        defaultToday={quickAddState.defaultToday}
        onClose={() => setQuickAddState({ isOpen: false })}
        onCreate={handleCreateReminder}
      />

      <ReminderDetailSheet
        reminder={selectedReminder}
        lists={lists}
        onClose={() => setSelectedReminder(null)}
        onSave={handleUpdateReminder}
        onDelete={handleDeleteReminder}
      />

      <SettingsModal
        isOpen={isSettingsOpen}
        status={workerStatus}
        onStatusChange={setWorkerStatus}
        onConfigSaved={async () => {
          const [url, secret] = await Promise.all([
            getSetting('apiBaseUrl'),
            getSetting('appSecret'),
          ]);
          setIsConfigured(Boolean(url?.trim() && secret?.trim()));
        }}
        onClose={() => setIsSettingsOpen(false)}
      />
    </div>
  );
}
