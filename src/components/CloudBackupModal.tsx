import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Cloud,
  CloudUpload,
  CloudDownload,
  FileDown,
  Archive,
  Upload,
  LogOut,
  X,
  Smartphone,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ExternalLink,
  Trash2,
  HardDrive,
  Check,
  FileText,
  BookOpen,
} from 'lucide-react';
import type { NotebookWithPages } from '../types/notebook';
import {
  backupNotebooksToCloud,
  clearDriveAccessToken,
  getDriveAccessToken,
  reconnectGoogleDrive,
  restoreNotebooksFromCloud,
  signInWithGoogle,
  signOutUser,
} from '../lib/firebase';
import {
  deleteDrivePdfFile,
  DriveAuthError,
  findOrCreateInkNoteFolder,
  listDrivePdfBackups,
  uploadPdfMultipart,
  type DriveBackupFile,
} from '../lib/googleDrive';
import {
  exportAllNotebooksToPdf,
  generateNotebookPdfBlob,
} from '../lib/pdfExport';
import { exportInkNoteArchive, importInkNoteArchive } from '../lib/storage';
import { usePWAInstall } from '../hooks/usePWAInstall';

function formatFriendlyError(err: unknown, fallback: string): string {
  if (!(err instanceof Error)) return fallback;
  try {
    const parsed = JSON.parse(err.message) as { error?: string };
    if (parsed && typeof parsed.error === 'string') return parsed.error;
  } catch {
    // not JSON
  }
  return err.message || fallback;
}

function formatFileSize(sizeStr?: string): string {
  const bytes = Number(sizeStr || 0);
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

interface PendingOverwrite {
  folderId: string;
  items: {
    notebook: NotebookWithPages;
    fileName: string;
    blob: Blob;
    existingFileId?: string;
  }[];
}

type SyncActionTarget = 'drive-pdf' | 'cloud-sync' | 'local-pdf' | 'archive';

function isPdfNotebook(nb: NotebookWithPages): boolean {
  return nb.pages.some((p) => Boolean(p.pdfSource || p.backgroundImage));
}

interface CloudBackupModalProps {
  open: boolean;
  user: User | null;
  notebooks: NotebookWithPages[];
  lastBackupAt: number | null;
  onClose: () => void;
  onRestoreNotebooks: (notebooks: NotebookWithPages[]) => Promise<void>;
  onBackupCompleted: (timestamp: number) => void;
  onToast: (msg: string) => void;
}

const GoogleLogo: React.FC = () => (
  <svg viewBox="0 0 48 48" className="h-4 w-4 shrink-0" aria-hidden="true">
    <path
      fill="#EA4335"
      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
    />
    <path
      fill="#4285F4"
      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
    />
    <path
      fill="#FBBC05"
      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
    />
    <path
      fill="#34A853"
      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
    />
  </svg>
);

export const CloudBackupModal: React.FC<CloudBackupModalProps> = ({
  open,
  user,
  notebooks,
  lastBackupAt,
  onClose,
  onRestoreNotebooks,
  onBackupCompleted,
  onToast,
}) => {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [driveFiles, setDriveFiles] = useState<DriveBackupFile[]>([]);
  const [driveLoading, setDriveLoading] = useState(false);
  const [driveConnected, setDriveConnected] = useState(Boolean(getDriveAccessToken()));
  const [pendingOverwrite, setPendingOverwrite] = useState<PendingOverwrite | null>(null);
  const [pendingDelete, setPendingDelete] = useState<DriveBackupFile | null>(null);
  const [selectionTarget, setSelectionTarget] = useState<SyncActionTarget | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const fileRef = useRef<HTMLInputElement | null>(null);
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  const refreshDriveList = useCallback(async () => {
    const token = getDriveAccessToken();
    if (!token) {
      setDriveConnected(false);
      setDriveFiles([]);
      return;
    }
    setDriveConnected(true);
    setDriveLoading(true);
    try {
      const { files } = await listDrivePdfBackups(token);
      setDriveFiles(files);
    } catch (err) {
      if (err instanceof DriveAuthError) {
        clearDriveAccessToken();
        setDriveConnected(false);
        setDriveFiles([]);
      }
    } finally {
      setDriveLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) {
      setPendingOverwrite(null);
      setPendingDelete(null);
      setSelectionTarget(null);
      setSelectedIds([]);
      return;
    }
    void refreshDriveList();
  }, [open, user, refreshDriveList]);

  if (!open) return null;

  const totalPages = notebooks.reduce((sum, nb) => sum + nb.pages.length, 0);

  const handleSignIn = async () => {
    setError(null);
    setSuccess(null);
    setBusy(true);
    try {
      await signInWithGoogle();
      setDriveConnected(Boolean(getDriveAccessToken()));
      await refreshDriveList();
      setSuccess('Signed in with Google and connected Google Drive.');
    } catch (err) {
      setError(formatFriendlyError(err, 'Sign-in was cancelled or blocked.'));
    } finally {
      setBusy(false);
    }
  };

  const handleReconnectDrive = async (): Promise<string | null> => {
    setError(null);
    setSuccess(null);
    setBusy(true);
    try {
      const token = await reconnectGoogleDrive(user?.email);
      if (token) {
        setDriveConnected(true);
        await refreshDriveList();
      }
      return token;
    } catch (err) {
      setError(formatFriendlyError(err, 'Google Drive reconnection was cancelled.'));
      return null;
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    setBusy(true);
    setError(null);
    try {
      await signOutUser();
      setDriveConnected(false);
      setDriveFiles([]);
      setPendingOverwrite(null);
      setPendingDelete(null);
      setSelectionTarget(null);
      setSelectedIds([]);
      setSuccess(null);
    } finally {
      setBusy(false);
    }
  };

  const executeDriveUploads = async (payload: PendingOverwrite) => {
    const token = getDriveAccessToken();
    if (!token) {
      setDriveConnected(false);
      setError('Please reconnect Google Drive to upload PDFs.');
      return;
    }

    setBusy(true);
    setError(null);
    setSuccess(null);
    setPendingOverwrite(null);
    try {
      for (let i = 0; i < payload.items.length; i++) {
        const item = payload.items[i];
        setProgress(
          `Uploading "${item.fileName}" (${i + 1}/${payload.items.length})…`
        );
        await uploadPdfMultipart(
          token,
          item.fileName,
          item.blob,
          payload.folderId,
          item.existingFileId
        );
      }
      onBackupCompleted(Date.now());
      await refreshDriveList();
      setSuccess(
        `Saved ${payload.items.length} PDF backup${
          payload.items.length === 1 ? '' : 's'
        } in Google Drive → InkNote Backups.`
      );
      onToast('PDFs backed up to Google Drive');
    } catch (err) {
      if (err instanceof DriveAuthError) {
        clearDriveAccessToken();
        setDriveConnected(false);
      }
      setError(formatFriendlyError(err, 'Failed to upload PDFs to Google Drive.'));
    } finally {
      setBusy(false);
      setProgress('');
    }
  };

  const openPicker = (target: SyncActionTarget) => {
    if (notebooks.length === 0) return;
    setError(null);
    setSuccess(null);
    setPendingOverwrite(null);
    setPendingDelete(null);
    // Do not preselect all notebooks — ask user to choose specifically which to sync
    setSelectedIds([]);
    setSelectionTarget(target);
  };

  const toggleSelected = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleBackupPdfsToDrive = async (chosen: NotebookWithPages[]) => {
    let token = getDriveAccessToken();
    if (!token) {
      token = await handleReconnectDrive();
      if (!token) return;
    }
    if (chosen.length === 0) return;

    setBusy(true);
    setError(null);
    setSuccess(null);
    setPendingOverwrite(null);
    setProgress('Connecting to Google Drive…');
    try {
      const folderId = await findOrCreateInkNoteFolder(token);
      const { files: existingFiles } = await listDrivePdfBackups(token);
      const existingByName = new Map(existingFiles.map((f) => [f.name, f.id]));

      const items: PendingOverwrite['items'] = [];
      for (let i = 0; i < chosen.length; i++) {
        const nb = chosen[i];
        if (nb.pages.length === 0) continue;
        setProgress(`Creating PDF for "${nb.title}" (${i + 1}/${chosen.length})…`);
        const { blob, fileName } = await generateNotebookPdfBlob(nb);
        items.push({
          notebook: nb,
          fileName,
          blob,
          existingFileId: existingByName.get(fileName),
        });
      }

      if (items.length === 0) {
        setError('Selected items have no pages to back up.');
        return;
      }

      const willOverwrite = items.some((it) => Boolean(it.existingFileId));
      if (willOverwrite) {
        setPendingOverwrite({ folderId, items });
        setBusy(false);
        setProgress('');
        return;
      }

      await executeDriveUploads({ folderId, items });
    } catch (err) {
      if (err instanceof DriveAuthError) {
        clearDriveAccessToken();
        setDriveConnected(false);
      }
      setError(formatFriendlyError(err, 'Could not prepare Google Drive PDF backup.'));
    } finally {
      setBusy(false);
      setProgress('');
    }
  };

  const handleConfirmDeleteDriveFile = async () => {
    if (!pendingDelete) return;
    const token = getDriveAccessToken();
    if (!token) {
      setPendingDelete(null);
      setDriveConnected(false);
      setError('Please reconnect Google Drive to delete files.');
      return;
    }
    const target = pendingDelete;
    setPendingDelete(null);
    setBusy(true);
    setError(null);
    try {
      await deleteDrivePdfFile(token, target.id);
      await refreshDriveList();
      setSuccess(`Deleted "${target.name}" from Google Drive.`);
      onToast('Drive PDF deleted');
    } catch (err) {
      if (err instanceof DriveAuthError) {
        clearDriveAccessToken();
        setDriveConnected(false);
      }
      setError(formatFriendlyError(err, 'Could not delete Drive PDF.'));
    } finally {
      setBusy(false);
    }
  };

  const handleCloudBackup = async (chosen: NotebookWithPages[]) => {
    if (chosen.length === 0) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    setProgress('Syncing selected notebooks…');
    try {
      const result = await backupNotebooksToCloud(chosen, setProgress);
      onBackupCompleted(Date.now());
      setSuccess(
        `Synced ${result.notebookCount} editable notebook${
          result.notebookCount === 1 ? '' : 's'
        } (${result.pageCount} pages).`
      );
      onToast('Selected notes synced');
    } catch (err) {
      setError(formatFriendlyError(err, 'Cloud sync failed. Try again.'));
    } finally {
      setBusy(false);
      setProgress('');
    }
  };

  const handleCloudRestore = async () => {
    setBusy(true);
    setError(null);
    setSuccess(null);
    setProgress('Checking cloud backups…');
    try {
      const restored = await restoreNotebooksFromCloud(setProgress);
      if (restored.length === 0) {
        setError('No cloud backup notebooks found for this account yet.');
      } else {
        await onRestoreNotebooks(restored);
        setSuccess(
          `Restored ${restored.length} notebook${
            restored.length === 1 ? '' : 's'
          } from cloud.`
        );
        onToast('Cloud notebooks restored');
      }
    } catch (err) {
      setError(formatFriendlyError(err, 'Unable to restore from cloud.'));
    } finally {
      setBusy(false);
      setProgress('');
    }
  };

  const handleExportPdfBackup = async (chosen: NotebookWithPages[]) => {
    if (chosen.length === 0) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    setProgress('Building PDF backup…');
    try {
      await exportAllNotebooksToPdf(chosen, setProgress);
      setSuccess(
        `Saved ${chosen.length} selected ${
          chosen.length === 1 ? 'item' : 'items'
        } as a readable PDF.`
      );
      onToast('PDF backup downloaded');
    } catch (err) {
      setError(formatFriendlyError(err, 'Could not generate PDF backup.'));
    } finally {
      setBusy(false);
      setProgress('');
    }
  };

  const handleExportArchive = async (chosen: NotebookWithPages[]) => {
    if (chosen.length === 0) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    setProgress('Packing .inknote archive…');
    try {
      const blob = await exportInkNoteArchive(chosen);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `InkNote_Archive_${new Date().toISOString().slice(0, 10)}.inknote`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setSuccess(
        `Saved ${chosen.length} selected ${
          chosen.length === 1 ? 'item' : 'items'
        } to .inknote archive.`
      );
      onToast('Notebook archive downloaded');
    } catch (err) {
      setError(formatFriendlyError(err, 'Could not save notebook archive.'));
    } finally {
      setBusy(false);
      setProgress('');
    }
  };

  const handleConfirmSelection = async () => {
    if (!selectionTarget) return;
    const chosen = notebooks.filter((nb) => selectedIds.includes(nb.id));
    if (chosen.length === 0) return;
    const target = selectionTarget;
    setSelectionTarget(null);
    setSelectedIds([]);

    if (target === 'drive-pdf') {
      await handleBackupPdfsToDrive(chosen);
    } else if (target === 'cloud-sync') {
      await handleCloudBackup(chosen);
    } else if (target === 'local-pdf') {
      await handleExportPdfBackup(chosen);
    } else {
      await handleExportArchive(chosen);
    }
  };

  const pickerTitle =
    selectionTarget === 'drive-pdf'
      ? 'Choose PDFs & notes for Google Drive'
      : selectionTarget === 'cloud-sync'
      ? 'Choose notes to sync to Cloud'
      : selectionTarget === 'local-pdf'
      ? 'Choose notes to save as PDF'
      : 'Choose notes for .inknote archive';

  const pickerActionLabel =
    selectionTarget === 'drive-pdf'
      ? `Upload ${selectedIds.length} to Drive`
      : selectionTarget === 'cloud-sync'
      ? `Sync ${selectedIds.length} Selected`
      : selectionTarget === 'local-pdf'
      ? `Save ${selectedIds.length} as PDF`
      : `Export ${selectedIds.length} Selected`;

  const handleImportArchive = async (file: File) => {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const imported = await importInkNoteArchive(file);
      await onRestoreNotebooks(imported);
      setSuccess(
        `Imported ${imported.length} notebook${
          imported.length === 1 ? '' : 's'
        } into local storage.`
      );
      onToast('Notebooks imported successfully');
    } catch (err) {
      setError(formatFriendlyError(err, 'Could not read archive file.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-black/40 backdrop-blur-[2px]"
        onClick={onClose}
      />
      <div className="animate-modal-in relative z-10 max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xl dark:border-zinc-700 dark:bg-zinc-900">
        <div className="flex items-center justify-between pb-3">
          <div className="flex items-center gap-2.5">
            <Cloud className="h-5 w-5 text-blue-700 dark:text-blue-400" />
            <h2 className="font-display text-lg font-semibold text-zinc-900 dark:text-zinc-100">
              Backup & Sync
            </h2>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="flex h-9 w-9 items-center justify-center rounded-xl text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
          {notebooks.length} {notebooks.length === 1 ? 'notebook' : 'notebooks'} ({totalPages} {totalPages === 1 ? 'page' : 'pages'}) saved offline on this device. Back up PDFs directly to Google Drive or sync editable notes.
        </p>

        {/* Google Account & Drive PDF Backup */}
        <div className="mt-4 rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 dark:border-zinc-800 dark:bg-zinc-800/40">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
              <HardDrive className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" />
              Google Drive PDF Backup
            </span>
            {lastBackupAt && (
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Last: {new Date(lastBackupAt).toLocaleDateString()}
              </span>
            )}
          </div>

          {!user ? (
            <button
              onClick={() => void handleSignIn()}
              disabled={busy}
              className="mt-3 flex min-h-[42px] w-full items-center justify-center gap-2.5 rounded-xl border border-zinc-300 bg-white px-4 text-sm font-medium text-zinc-800 shadow-xs transition hover:bg-zinc-50 disabled:opacity-60 dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin text-blue-700" />
              ) : (
                <GoogleLogo />
              )}
              Sign in with Google
            </button>
          ) : (
            <div className="mt-3 space-y-3">
              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <p className="truncate font-medium text-zinc-900 dark:text-zinc-100">
                    {user.displayName || 'Google Account'}
                  </p>
                  <p className="truncate text-zinc-500 dark:text-zinc-400">
                    {user.email}
                  </p>
                </div>
                <button
                  onClick={() => void handleSignOut()}
                  disabled={busy}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-zinc-500 hover:bg-zinc-200/70 hover:text-zinc-800 dark:hover:bg-zinc-700 dark:hover:text-zinc-200"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign out
                </button>
              </div>

              <button
                onClick={() => openPicker('drive-pdf')}
                disabled={busy || notebooks.length === 0}
                className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-blue-800 px-3 text-xs font-medium text-white transition hover:bg-blue-700 disabled:opacity-60 dark:bg-blue-600 dark:hover:bg-blue-500"
              >
                <CloudUpload className="h-4 w-4" />
                Back Up Selected to Google Drive
              </button>

              {/* Saved PDF list in Drive */}
              <div className="pt-1">
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                    Saved in Google Drive · InkNote Backups
                  </p>
                  {!driveConnected && (
                    <button
                      onClick={() => void handleReconnectDrive()}
                      disabled={busy}
                      className="text-[11px] font-medium text-blue-700 hover:underline disabled:opacity-50 dark:text-blue-400"
                    >
                      View saved files
                    </button>
                  )}
                </div>
                {!driveConnected ? (
                  <p className="py-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                    Tap <strong>Back Up Selected</strong> or <strong>View saved files</strong> to resume your Google Drive session.
                  </p>
                ) : driveLoading ? (
                  <div className="flex items-center gap-2 py-2 text-xs text-zinc-500">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Loading Drive backups…
                  </div>
                ) : driveFiles.length === 0 ? (
                  <p className="py-1.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                    No PDF backups uploaded yet.
                  </p>
                ) : (
                  <div className="max-h-36 space-y-1.5 overflow-y-auto pr-0.5">
                    {driveFiles.map((file) => (
                      <div
                        key={file.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-zinc-200/80 bg-white px-2.5 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium text-zinc-800 dark:text-zinc-100">
                            {file.name}
                          </p>
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                            {new Date(file.modifiedTime).toLocaleDateString()}
                            {file.size ? ` · ${formatFileSize(file.size)}` : ''}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-0.5">
                          {file.webViewLink && (
                            <a
                              href={file.webViewLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Open in Google Drive"
                              aria-label={`Open ${file.name} in Google Drive`}
                              className="flex h-7 w-7 items-center justify-center rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-blue-700 dark:hover:bg-zinc-800 dark:hover:text-blue-400"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          )}
                          <button
                            onClick={() => setPendingDelete(file)}
                            disabled={busy}
                            title="Delete from Google Drive"
                            aria-label={`Delete ${file.name} from Google Drive`}
                            className="flex h-7 w-7 items-center justify-center rounded-md text-zinc-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Editable Cloud Sync */}
              <div className="border-t border-zinc-200/80 pt-3 dark:border-zinc-700/80">
                <p className="mb-2 text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  Editable Cloud Sync (Cross-Device)
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => openPicker('cloud-sync')}
                    disabled={busy || notebooks.length === 0}
                    className="flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-zinc-300 bg-white px-3 text-xs font-medium text-zinc-800 transition hover:bg-zinc-100 disabled:opacity-60 dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                  >
                    <CloudUpload className="h-3.5 w-3.5" />
                    Sync Up
                  </button>
                  <button
                    onClick={() => void handleCloudRestore()}
                    disabled={busy}
                    className="flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-zinc-300 bg-white px-3 text-xs font-medium text-zinc-800 transition hover:bg-zinc-100 disabled:opacity-60 dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                  >
                    <CloudDownload className="h-3.5 w-3.5" />
                    Restore
                  </button>
                </div>
              </div>
            </div>
          )}

          {busy && progress && (
            <div className="mt-3 flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-300">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-700 dark:text-blue-400" />
              <span>{progress}</span>
            </div>
          )}
        </div>

        {/* Selective Notebook / PDF Picker Step */}
        {selectionTarget && (
          <div className="mt-3 rounded-xl border border-blue-200 bg-blue-50/50 p-3.5 dark:border-blue-800/70 dark:bg-blue-950/25">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                {pickerTitle}
              </p>
              <div className="flex items-center gap-2 text-[11px] font-medium">
                <button
                  onClick={() => setSelectedIds(notebooks.map((n) => n.id))}
                  className="text-blue-700 hover:underline dark:text-blue-400"
                >
                  All
                </button>
                <span className="text-zinc-300 dark:text-zinc-600">·</span>
                <button
                  onClick={() => setSelectedIds([])}
                  className="text-zinc-500 hover:underline dark:text-zinc-400"
                >
                  Clear
                </button>
              </div>
            </div>

            <div className="mt-2.5 max-h-52 space-y-1.5 overflow-y-auto pr-0.5">
              {notebooks.map((nb) => {
                const checked = selectedIds.includes(nb.id);
                const pdf = isPdfNotebook(nb);
                return (
                  <button
                    key={nb.id}
                    type="button"
                    onClick={() => toggleSelected(nb.id)}
                    className={`flex w-full items-center gap-2.5 rounded-lg border px-2.5 py-2 text-left text-xs transition ${
                      checked
                        ? 'border-blue-600 bg-white shadow-xs dark:border-blue-500 dark:bg-zinc-900'
                        : 'border-zinc-200/80 bg-white/75 hover:bg-white dark:border-zinc-700/80 dark:bg-zinc-900/60 dark:hover:bg-zinc-900'
                    }`}
                  >
                    <span
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition ${
                        checked
                          ? 'border-blue-700 bg-blue-700 text-white dark:border-blue-500 dark:bg-blue-500'
                          : 'border-zinc-300 bg-white dark:border-zinc-600 dark:bg-zinc-800'
                      }`}
                    >
                      {checked && <Check className="h-3 w-3 stroke-[3]" />}
                    </span>
                    <span
                      className="h-5 w-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: nb.coverColor }}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-zinc-900 dark:text-zinc-100">
                        {nb.title}
                      </p>
                      <p className="flex items-center gap-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                        {pdf ? (
                          <FileText className="h-3 w-3" />
                        ) : (
                          <BookOpen className="h-3 w-3" />
                        )}
                        <span>{pdf ? 'PDF' : 'Notebook'}</span>
                        <span>·</span>
                        <span>
                          {nb.pages.length} {nb.pages.length === 1 ? 'page' : 'pages'}
                        </span>
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="mt-3 flex items-center justify-end gap-2">
              <button
                onClick={() => {
                  setSelectionTarget(null);
                  setSelectedIds([]);
                }}
                className="rounded-lg px-3 py-1.5 text-xs font-medium text-zinc-600 hover:bg-zinc-200/70 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                Cancel
              </button>
              <button
                onClick={() => void handleConfirmSelection()}
                disabled={selectedIds.length === 0 || busy}
                className="rounded-lg bg-blue-800 px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-blue-700 disabled:opacity-45 dark:bg-blue-600 dark:hover:bg-blue-500"
              >
                {pickerActionLabel}
              </button>
            </div>
          </div>
        )}

        {/* Confirm Overwrite Existing Google Drive PDFs */}
        {pendingOverwrite && (
          <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-900 dark:border-amber-700/70 dark:bg-amber-950/40 dark:text-amber-200">
            <p className="font-semibold">
              Update existing PDFs in Google Drive?
            </p>
            <p className="mt-1 text-[11px] leading-relaxed opacity-90">
              The following backup files already exist in InkNote Backups and will be replaced with your latest versions:{' '}
              {pendingOverwrite.items
                .filter((i) => i.existingFileId)
                .map((i) => i.fileName)
                .join(', ')}
            </p>
            <div className="mt-3 flex items-center justify-end gap-2">
              <button
                onClick={() => setPendingOverwrite(null)}
                className="rounded-lg px-3 py-1.5 font-medium text-amber-900 hover:bg-amber-100 dark:text-amber-200 dark:hover:bg-amber-900/40"
              >
                Cancel
              </button>
              <button
                onClick={() => void executeDriveUploads(pendingOverwrite)}
                className="rounded-lg bg-amber-700 px-3 py-1.5 font-medium text-white hover:bg-amber-800"
              >
                Update PDFs
              </button>
            </div>
          </div>
        )}

        {/* Confirm Delete Google Drive PDF */}
        {pendingDelete && (
          <div className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-900 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
            <p className="font-semibold">
              Delete "{pendingDelete.name}" from Google Drive?
            </p>
            <p className="mt-1 text-[11px] opacity-90">
              Your local notebook on this device will not be affected.
            </p>
            <div className="mt-3 flex items-center justify-end gap-2">
              <button
                onClick={() => setPendingDelete(null)}
                className="rounded-lg px-3 py-1.5 font-medium hover:bg-red-100 dark:hover:bg-red-900/40"
              >
                Cancel
              </button>
              <button
                onClick={() => void handleConfirmDeleteDriveFile()}
                className="rounded-lg bg-red-600 px-3 py-1.5 font-medium text-white hover:bg-red-700"
              >
                Delete
              </button>
            </div>
          </div>
        )}

        {/* Readable Local PDF Backup & Compressed Archive */}
        <div className="mt-3 space-y-2">
          <button
            onClick={() => openPicker('local-pdf')}
            disabled={busy || notebooks.length === 0}
            className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-xs font-medium text-zinc-800 transition hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-800/70 dark:text-zinc-100 dark:hover:bg-zinc-800"
          >
            <FileDown className="h-4 w-4 text-blue-700 dark:text-blue-400" />
            Save Selected as PDF
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => openPicker('archive')}
              disabled={busy || notebooks.length === 0}
              className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-zinc-200 px-3 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <Archive className="h-3.5 w-3.5" />
              Save .inknote
            </button>
            <button
              onClick={() => fileRef.current?.click()}
              disabled={busy}
              className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-zinc-200 px-3 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <Upload className="h-3.5 w-3.5" />
              Import .inknote
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".inknote,application/octet-stream,.json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleImportArchive(file);
                e.target.value = '';
              }}
            />
          </div>
        </div>

        {/* Install App (PWA) */}
        {!isInstalled && (isInstallable || isIOS) && (
          <div className="mt-3 border-t border-zinc-100 pt-3 dark:border-zinc-800">
            {isInstallable ? (
              <button
                onClick={() => void install()}
                className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl bg-zinc-900 px-3 text-xs font-medium text-white transition hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
              >
                <Smartphone className="h-3.5 w-3.5" />
                Install InkNote for Offline Access
              </button>
            ) : (
              <div>
                <button
                  onClick={() => setShowIOSGuide((v) => !v)}
                  className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-zinc-200 px-3 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200"
                >
                  <Smartphone className="h-3.5 w-3.5" />
                  Add InkNote to Home Screen
                </button>
                {showIOSGuide && (
                  <p className="mt-2 rounded-lg bg-zinc-100 p-2.5 text-[11px] text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                    Tap the <strong>Share</strong> button in Safari, then choose{' '}
                    <strong>Add to Home Screen</strong> to use InkNote offline.
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {error && (
          <div className="mt-3 flex items-start gap-2 rounded-xl bg-red-50 p-3 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {success && (
          <div className="mt-3 flex items-start gap-2 rounded-xl bg-emerald-50 p-3 text-xs text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{success}</span>
          </div>
        )}
      </div>
    </div>
  );
};
