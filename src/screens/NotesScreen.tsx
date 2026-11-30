import { useMemo, useRef, useState } from 'react';
import {
  FileSpreadsheet,
  FileText,
  MessageCircle,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Send,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { parseExcelBuffer } from '../lib/excelParser';
import { callSendTest } from '../lib/sync';
import type { NoteDocument } from '../types/models';

export interface NotesScreenProps {
  notes: NoteDocument[];
  onCreateNote: (
    input: Partial<NoteDocument> & { title: string; kind: NoteDocument['kind'] }
  ) => Promise<void>;
  onUpdateNote: (id: string, patch: Partial<NoteDocument>) => Promise<void>;
  onDeleteNote: (id: string) => Promise<void>;
  onSyncNotes: () => Promise<void>;
}

export function NotesScreen({
  notes,
  onCreateNote,
  onUpdateNote,
  onDeleteNote,
  onSyncNotes,
}: NotesScreenProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [showNewNoteForm, setShowNewNoteForm] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newContent, setNewContent] = useState('');

  const [editingNote, setEditingNote] = useState<NoteDocument | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [sendingZaloKey, setSendingZaloKey] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeNotes = useMemo(
    () =>
      notes
        .filter((n) => !n.deletedAt)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [notes]
  );

  const queryTokens = useMemo(
    () =>
      searchQuery
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean),
    [searchQuery]
  );

  const filteredDocs = useMemo(() => {
    if (queryTokens.length === 0) {
      return activeNotes.map((doc) => ({
        doc,
        matchingRows: doc.rows ?? [],
      }));
    }

    const result: Array<{ doc: NoteDocument; matchingRows: Array<Record<string, string>> }> = [];

    for (const doc of activeNotes) {
      if (doc.kind === 'note') {
        const hay = `${doc.title}\n${doc.content}`.toLowerCase();
        if (queryTokens.every((t) => hay.includes(t))) {
          result.push({ doc, matchingRows: [] });
        }
        continue;
      }

      const titleLower = `${doc.title} ${doc.fileName ?? ''}`.toLowerCase();
      const matchedRows = (doc.rows ?? []).filter((row) => {
        const rowStr =
          `${titleLower} ` +
          Object.entries(row)
            .map(([k, v]) => `${k} ${v}`)
            .join(' ')
            .toLowerCase();
        return queryTokens.every((t) => rowStr.includes(t));
      });

      if (matchedRows.length > 0 || queryTokens.every((t) => titleLower.includes(t))) {
        result.push({
          doc,
          matchingRows: matchedRows.length > 0 ? matchedRows : (doc.rows ?? []).slice(0, 20),
        });
      }
    }

    return result;
  }, [activeNotes, queryTokens]);

  async function handleCreateTextNote(e: React.FormEvent) {
    e.preventDefault();
    const title = newTitle.trim();
    const content = newContent.trim();
    if (!title && !content) return;
    await onCreateNote({
      kind: 'note',
      title: title || content.split('\n')[0].slice(0, 50),
      content,
      headers: [],
      rows: [],
      rowCount: 0,
      source: 'app',
    });
    setNewTitle('');
    setNewContent('');
    setShowNewNoteForm(false);
  }

  function startEditNote(doc: NoteDocument) {
    setEditingNote(doc);
    setEditTitle(doc.title);
    setEditContent(doc.content);
    setShowNewNoteForm(false);
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingNote) return;
    await onUpdateNote(editingNote.id, {
      title: editTitle.trim() || editingNote.title,
      content: editContent,
    });
    setEditingNote(null);
  }

  async function handleExcelFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setUploadStatus('Đang đọc file Excel...');

    try {
      for (const file of Array.from(files)) {
        const buffer = await file.arrayBuffer();
        const parsed = parseExcelBuffer(buffer);
        const cleanTitle = file.name.replace(/\.(xlsx|xls|csv|ods)$/i, '');

        await onCreateNote({
          kind: 'excel',
          title: cleanTitle,
          content: `Bảng dữ liệu ${file.name} (${parsed.rowCount} dòng)`,
          fileName: file.name,
          headers: parsed.headers,
          rows: parsed.rows,
          rowCount: parsed.rowCount,
          source: 'app',
        });
      }
      setUploadStatus(`✅ Đã nạp thành công và đồng bộ lên Zalo Bot!`);
      window.setTimeout(() => setUploadStatus(null), 4000);
    } catch (err) {
      setUploadStatus(
        `❌ Lỗi đọc file: ${err instanceof Error ? err.message : 'Định dạng không hợp lệ'}`
      );
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  }

  async function handleManualSync() {
    setSyncing(true);
    try {
      await onSyncNotes();
      setUploadStatus('✅ Đã đồng bộ dữ liệu 2 chiều với Zalo Bot!');
      window.setTimeout(() => setUploadStatus(null), 3000);
    } finally {
      setSyncing(false);
    }
  }

  async function handleSendToZalo(key: string, text: string) {
    setSendingZaloKey(key);
    try {
      const res = await callSendTest(text.slice(0, 1950));
      if (res.ok) {
        setUploadStatus('✅ Đã gửi dữ liệu về Zalo của bạn!');
      } else {
        setUploadStatus(`❌ Lỗi gửi Zalo: ${res.error ?? 'Không xác định'}`);
      }
      window.setTimeout(() => setUploadStatus(null), 3500);
    } finally {
      setSendingZaloKey(null);
    }
  }

  return (
    <div className="flex-1 overflow-y-auto overflow-x-hidden px-4 py-4 space-y-4 max-w-lg mx-auto w-full">
      {/* Zalo Bot Guide Banner */}
      <div className="p-3.5 rounded-2xl bg-teal-500/10 border border-teal-500/30 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-teal-800 dark:text-teal-200">
            <MessageCircle className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />
            <span>Tương tác 2 chiều qua Zalo Bot</span>
          </div>
          <button
            type="button"
            onClick={handleManualSync}
            disabled={syncing}
            className="min-h-[34px] px-2.5 py-1 rounded-xl bg-white dark:bg-slate-900 border border-teal-500/30 text-[11px] font-semibold text-teal-700 dark:text-teal-300 inline-flex items-center gap-1"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            <span>Đồng bộ Zalo</span>
          </button>
        </div>
        <p className="text-[11px] text-teal-700 dark:text-teal-300 leading-relaxed">
          • <strong>Gõ từ khóa bất kỳ trên Zalo</strong> để Bot tự tìm trong toàn bộ file Excel &amp;
          ghi chú.
          <br />• <strong>Gửi trực tiếp file .xlsx / .csv vào chat Zalo</strong> cho Bot để tự động
          nạp dữ liệu.
          <br />• Gõ <code>/files</code> xem danh sách file hoặc <code>/note nội dung</code> để tạo
          ghi chú từ Zalo.
        </p>
      </div>

      {/* Action Buttons: Upload Excel + New Text Note */}
      <div className="grid grid-cols-2 gap-2.5">
        <input
          ref={fileInputRef}
          type="file"
          accept=".xlsx,.xls,.csv,.ods"
          multiple
          onChange={handleExcelFileChange}
          className="hidden"
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="min-h-[48px] px-3 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 active:scale-[0.98] text-white text-xs font-bold shadow-sm inline-flex items-center justify-center gap-2 transition"
        >
          <Upload className="w-4 h-4 shrink-0" />
          <span>Tải lên Excel / CSV</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setEditingNote(null);
            setShowNewNoteForm((v) => !v);
          }}
          className="min-h-[48px] px-3 py-2.5 rounded-2xl bg-teal-600 hover:bg-teal-500 active:scale-[0.98] text-white text-xs font-bold shadow-sm inline-flex items-center justify-center gap-2 transition"
        >
          <Plus className="w-4 h-4 shrink-0" />
          <span>Thêm ghi chú mới</span>
        </button>
      </div>

      {uploadStatus && (
        <div className="px-3.5 py-2.5 rounded-xl bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 text-xs font-semibold">
          {uploadStatus}
        </div>
      )}

      {/* Search bar across all Excel rows & Notes */}
      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Tìm kiếm trong mọi dòng Excel & ghi chú..."
          className="w-full min-h-[44px] pl-10 pr-9 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs focus:outline-none focus:ring-2 focus:ring-teal-500"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            aria-label="Xóa từ khóa tìm kiếm"
            className="h-9 w-9 absolute right-1 top-1/2 -translate-y-1/2 inline-flex items-center justify-center text-slate-400"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* New Note Form */}
      {showNewNoteForm && (
        <form
          onSubmit={handleCreateTextNote}
          className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5 shadow-sm"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold">Ghi chú văn bản mới</span>
            <button
              type="button"
              onClick={() => setShowNewNoteForm(false)}
              className="h-9 w-9 inline-flex items-center justify-center text-slate-400"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <input
            type="text"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Tiêu đề ghi chú..."
            className="w-full min-h-[44px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-teal-500"
            autoFocus
          />
          <textarea
            value={newContent}
            onChange={(e) => setNewContent(e.target.value)}
            placeholder="Nội dung ghi chú (số điện thoại, tài khoản, thông tin cần tra cứu qua Zalo)..."
            rows={4}
            className="w-full p-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs focus:outline-none focus:ring-2 focus:ring-teal-500"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowNewNoteForm(false)}
              className="min-h-[40px] px-3.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold"
            >
              Hủy
            </button>
            <button
              type="submit"
              className="min-h-[40px] px-4 rounded-xl bg-teal-600 text-white text-xs font-semibold"
            >
              Lưu &amp; Đồng bộ Zalo
            </button>
          </div>
        </form>
      )}

      {/* Edit Note Form */}
      {editingNote && (
        <form
          onSubmit={handleSaveEdit}
          className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-teal-500/40 space-y-2.5 shadow-sm"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold">Chỉnh sửa: {editingNote.title}</span>
            <button
              type="button"
              onClick={() => setEditingNote(null)}
              className="h-9 w-9 inline-flex items-center justify-center text-slate-400"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <input
            type="text"
            value={editTitle}
            onChange={(e) => setEditTitle(e.target.value)}
            placeholder="Tiêu đề"
            className="w-full min-h-[44px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold"
          />
          {editingNote.kind === 'note' && (
            <textarea
              value={editContent}
              onChange={(e) => setEditContent(e.target.value)}
              rows={4}
              className="w-full p-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs"
            />
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditingNote(null)}
              className="min-h-[40px] px-3.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold"
            >
              Hủy
            </button>
            <button
              type="submit"
              className="min-h-[40px] px-4 rounded-xl bg-teal-600 text-white text-xs font-semibold"
            >
              Cập nhật
            </button>
          </div>
        </form>
      )}

      {/* Documents List */}
      <div className="space-y-3 pb-6">
        {filteredDocs.length === 0 ? (
          <div className="p-8 rounded-2xl border border-dashed border-slate-300 dark:border-slate-800 text-center space-y-1.5">
            <FileSpreadsheet className="w-7 h-7 text-slate-400 mx-auto" />
            <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              {searchQuery
                ? `Không tìm thấy dữ liệu khớp với "${searchQuery}"`
                : 'Chưa có file Excel hoặc ghi chú nào'}
            </p>
            <p className="text-[11px] text-slate-400">
              Bấm &ldquo;Tải lên Excel / CSV&rdquo; ở trên hoặc gửi trực tiếp file Excel vào chat
              Zalo Bot.
            </p>
          </div>
        ) : (
          filteredDocs.map(({ doc, matchingRows }) => {
            const isExcel = doc.kind === 'excel';
            const isExpanded = expandedId === doc.id || queryTokens.length > 0;
            const displayRows = isExpanded ? matchingRows.slice(0, 50) : matchingRows.slice(0, 3);

            return (
              <div
                key={doc.id}
                className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-3.5 shadow-sm space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <div
                      className={`w-9 h-9 rounded-xl shrink-0 inline-flex items-center justify-center ${
                        isExcel
                          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                          : 'bg-teal-500/15 text-teal-600 dark:text-teal-400'
                      }`}
                    >
                      {isExcel ? (
                        <FileSpreadsheet className="w-5 h-5" />
                      ) : (
                        <FileText className="w-5 h-5" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <h3 className="text-sm font-bold break-words">{doc.title}</h3>
                        {doc.source === 'zalo' && (
                          <span className="px-1.5 py-0.5 rounded-md bg-blue-500/10 text-blue-600 dark:text-blue-400 text-[10px] font-bold">
                            Từ Zalo
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-400">
                        {isExcel
                          ? `${doc.fileName ?? 'Excel'} • ${doc.rowCount} dòng • ${doc.headers.length} cột`
                          : 'Ghi chú văn bản'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center shrink-0 -mr-1">
                    {!isExcel && (
                      <button
                        type="button"
                        onClick={() =>
                          handleSendToZalo(doc.id, `📝 ${doc.title}\n${doc.content}`)
                        }
                        disabled={sendingZaloKey === doc.id}
                        title="Gửi ghi chú này qua Zalo"
                        aria-label="Gửi ghi chú này qua Zalo"
                        className="h-9 w-9 inline-flex items-center justify-center rounded-lg text-teal-600 hover:bg-teal-500/10"
                      >
                        <Send className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => startEditNote(doc)}
                      aria-label={`Sửa ${doc.title}`}
                      className="h-9 w-9 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-teal-500"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteNote(doc.id)}
                      aria-label={`Xóa ${doc.title}`}
                      className="h-9 w-9 inline-flex items-center justify-center rounded-lg text-red-500 hover:bg-red-500/10"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Text Note Content */}
                {!isExcel && doc.content && (
                  <div className="text-xs text-slate-700 dark:text-slate-300 whitespace-pre-wrap bg-slate-50 dark:bg-slate-800/50 p-3 rounded-xl break-words">
                    {doc.content}
                  </div>
                )}

                {/* Excel Table Rows Preview & Zalo Send per Row */}
                {isExcel && (
                  <div className="space-y-2">
                    {displayRows.length === 0 ? (
                      <p className="text-xs text-slate-400 italic">Không có dòng dữ liệu.</p>
                    ) : (
                      <div className="space-y-1.5">
                        {displayRows.map((row, idx) => {
                          const rowKey = `${doc.id}-row-${idx}`;
                          const entries = Object.entries(row).filter(
                            ([, v]) => String(v).trim() !== ''
                          );
                          const rowSummary = entries.map(([k, v]) => `${k}: ${v}`).join('\n');

                          return (
                            <div
                              key={rowKey}
                              className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/60 dark:border-slate-800 flex items-start justify-between gap-2 text-xs"
                            >
                              <div className="space-y-0.5 min-w-0 flex-1">
                                {entries.map(([k, v]) => (
                                  <div key={k} className="break-words leading-snug">
                                    <span className="font-semibold text-slate-500 dark:text-slate-400">
                                      {k}:{' '}
                                    </span>
                                    <span className="text-slate-900 dark:text-slate-100 font-medium">
                                      {v}
                                    </span>
                                  </div>
                                ))}
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  handleSendToZalo(
                                    rowKey,
                                    `📊 ${doc.title}\n${rowSummary}`
                                  )
                                }
                                disabled={sendingZaloKey === rowKey}
                                title="Gửi dòng này về Zalo"
                                aria-label="Gửi dòng này về Zalo"
                                className="h-8 w-8 shrink-0 inline-flex items-center justify-center rounded-lg bg-teal-500/10 text-teal-700 dark:text-teal-300 hover:bg-teal-500/20"
                              >
                                <Send className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {matchingRows.length > 3 && queryTokens.length === 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedId((prev) => (prev === doc.id ? null : doc.id))
                        }
                        className="w-full min-h-[36px] rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-teal-700 dark:text-teal-300"
                      >
                        {expandedId === doc.id
                          ? 'Thu gọn bảng'
                          : `Xem thêm (${matchingRows.length - 3} dòng nữa)`}
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
