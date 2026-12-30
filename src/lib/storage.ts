import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import {
  DEFAULT_SNIP_CATEGORIES,
  type InkSettings,
  type Notebook,
  type NotebookPage,
  type NotebookWithPages,
  type SavedSnip,
} from '../types/notebook';
import { createSeedNotebooks } from './seedData';

interface InkNoteDB extends DBSchema {
  notebooks: {
    key: string;
    value: Notebook;
  };
  pages: {
    key: string;
    value: NotebookPage;
    indexes: { 'by-notebook': string };
  };
  meta: {
    key: string;
    value: { key: string; value: unknown };
  };
  pdfFiles: {
    key: string;
    value: {
      id: string;
      name: string;
      data: ArrayBuffer;
      createdAt: number;
    };
  };
  snips: {
    key: string;
    value: SavedSnip;
    indexes: { 'by-created': number };
  };
}

const DB_NAME = 'inknote-offline-db';
const DB_VERSION = 3;

let dbPromise: Promise<IDBPDatabase<InkNoteDB>> | null = null;

function getDb(): Promise<IDBPDatabase<InkNoteDB>> {
  if (!dbPromise) {
    dbPromise = openDB<InkNoteDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('notebooks')) {
          db.createObjectStore('notebooks', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('pages')) {
          const pagesStore = db.createObjectStore('pages', { keyPath: 'id' });
          pagesStore.createIndex('by-notebook', 'notebookId');
        }
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta', { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains('pdfFiles')) {
          db.createObjectStore('pdfFiles', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('snips')) {
          const snipsStore = db.createObjectStore('snips', { keyPath: 'id' });
          snipsStore.createIndex('by-created', 'createdAt');
        }
      },
    });
  }
  return dbPromise;
}

export async function loadAllNotebooks(): Promise<NotebookWithPages[]> {
  const db = await getDb();
  const seededFlag = await db.get('meta', 'seeded_v1');
  const existingNotebooks = await db.getAll('notebooks');

  if (!seededFlag && existingNotebooks.length === 0) {
    const seeds = createSeedNotebooks();
    const tx = db.transaction(['notebooks', 'pages', 'meta'], 'readwrite');
    for (const nb of seeds) {
      const { pages, ...nbMeta } = nb;
      await tx.objectStore('notebooks').put(nbMeta);
      for (const p of pages) {
        await tx.objectStore('pages').put(p);
      }
    }
    await tx.objectStore('meta').put({ key: 'seeded_v1', value: true });
    await tx.done;
    return seeds;
  }

  const allPages = await db.getAll('pages');
  const pagesByNotebook = new Map<string, NotebookPage[]>();
  for (const p of allPages) {
    const list = pagesByNotebook.get(p.notebookId) ?? [];
    list.push(p);
    pagesByNotebook.set(p.notebookId, list);
  }

  return existingNotebooks
    .map((nb) => {
      const rawPages = pagesByNotebook.get(nb.id) ?? [];
      const pageMap = new Map(rawPages.map((p) => [p.id, p]));
      const ordered: NotebookPage[] = [];
      for (const pid of nb.pageOrder) {
        const found = pageMap.get(pid);
        if (found) {
          ordered.push(found);
          pageMap.delete(pid);
        }
      }
      for (const leftover of pageMap.values()) {
        ordered.push(leftover);
      }
      return { ...nb, pages: ordered };
    })
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function saveNotebookMeta(notebook: Notebook): Promise<void> {
  const db = await getDb();
  await db.put('notebooks', notebook);
}

export async function savePage(page: NotebookPage): Promise<void> {
  const db = await getDb();
  await db.put('pages', page);
}

export async function saveNotebookWithPages(nb: NotebookWithPages): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(['notebooks', 'pages'], 'readwrite');
  const { pages, ...meta } = nb;
  await tx.objectStore('notebooks').put(meta);
  for (const p of pages) {
    await tx.objectStore('pages').put(p);
  }
  await tx.done;
}

export async function savePdfBinary(
  id: string,
  name: string,
  data: ArrayBuffer
): Promise<void> {
  const db = await getDb();
  await db.put('pdfFiles', {
    id,
    name,
    data,
    createdAt: Date.now(),
  });
}

export async function getPdfBinary(id: string): Promise<ArrayBuffer | null> {
  const db = await getDb();
  const record = await db.get('pdfFiles', id);
  return record ? record.data : null;
}

export async function loadAllSnips(): Promise<SavedSnip[]> {
  const db = await getDb();
  const list = await db.getAll('snips');
  return list.sort((a, b) => b.createdAt - a.createdAt);
}

export async function saveSnipToDb(snip: SavedSnip): Promise<void> {
  const db = await getDb();
  await db.put('snips', snip);
}

export async function deleteSnipFromDb(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('snips', id);
}

export async function loadSnipCategories(): Promise<string[]> {
  const db = await getDb();
  const record = await db.get('meta', 'snip_categories_v1');
  if (record && Array.isArray(record.value)) {
    const cleaned = record.value
      .filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
      .map((c) => c.trim());
    if (cleaned.length > 0) {
      return cleaned.includes('General') ? cleaned : ['General', ...cleaned];
    }
  }
  return [...DEFAULT_SNIP_CATEGORIES];
}

export async function saveSnipCategories(categories: string[]): Promise<void> {
  const db = await getDb();
  await db.put('meta', { key: 'snip_categories_v1', value: categories });
}

export async function deleteNotebookFromDb(notebookId: string): Promise<string[]> {
  const db = await getDb();
  const tx = db.transaction(['notebooks', 'pages', 'pdfFiles'], 'readwrite');
  await tx.objectStore('notebooks').delete(notebookId);
  const notebookPages = await tx
    .objectStore('pages')
    .index('by-notebook')
    .getAll(notebookId);

  const candidateAssetIds = new Set<string>();
  for (const p of notebookPages) {
    if (p.pdfSource?.assetId) candidateAssetIds.add(p.pdfSource.assetId);
    await tx.objectStore('pages').delete(p.id);
  }

  const removedAssetIds: string[] = [];
  if (candidateAssetIds.size > 0) {
    const remainingPages = await tx.objectStore('pages').getAll();
    const stillUsed = new Set<string>();
    for (const p of remainingPages) {
      if (p.pdfSource?.assetId) stillUsed.add(p.pdfSource.assetId);
    }
    for (const assetId of candidateAssetIds) {
      if (!stillUsed.has(assetId)) {
        await tx.objectStore('pdfFiles').delete(assetId);
        removedAssetIds.push(assetId);
      }
    }
  }

  await tx.done;
  return removedAssetIds;
}

export async function deletePageFromDb(pageId: string): Promise<void> {
  const db = await getDb();
  await db.delete('pages', pageId);
}

export async function replaceAllNotebooksInDb(notebooks: NotebookWithPages[]): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(['notebooks', 'pages', 'meta'], 'readwrite');
  await tx.objectStore('notebooks').clear();
  await tx.objectStore('pages').clear();
  for (const nb of notebooks) {
    const { pages, ...meta } = nb;
    await tx.objectStore('notebooks').put(meta);
    for (const p of pages) {
      await tx.objectStore('pages').put(p);
    }
  }
  await tx.objectStore('meta').put({ key: 'seeded_v1', value: true });
  await tx.done;
}

export async function mergeNotebooksIntoDb(notebooks: NotebookWithPages[]): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(['notebooks', 'pages', 'meta'], 'readwrite');
  for (const nb of notebooks) {
    const { pages, ...meta } = nb;
    await tx.objectStore('notebooks').put(meta);
    for (const p of pages) {
      await tx.objectStore('pages').put(p);
    }
  }
  await tx.objectStore('meta').put({ key: 'seeded_v1', value: true });
  await tx.done;
}

const SETTINGS_KEY = 'inknote_settings_v1';

export function loadSettings(): InkSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<InkSettings>;
      return {
        theme: parsed.theme === 'dark' ? 'dark' : 'light',
        toolbarDock: parsed.toolbarDock === 'top' ? 'top' : 'bottom',
        stylusOnly: Boolean(parsed.stylusOnly),
        lastBackupAt: typeof parsed.lastBackupAt === 'number' ? parsed.lastBackupAt : null,
      };
    }
  } catch {
    // ignore storage errors
  }
  return {
    theme:
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light',
    toolbarDock: 'bottom',
    stylusOnly: false,
    lastBackupAt: null,
  };
}

export function saveSettings(settings: InkSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}

const ARCHIVE_MAGIC = new Uint8Array([0x49, 0x4e, 0x4b, 0x4e, 0x4f, 0x54, 0x45, 0x31]); // "INKNOTE1"

export async function exportInkNoteArchive(
  notebooks: NotebookWithPages[]
): Promise<Blob> {
  const payload = JSON.stringify({
    app: 'InkNote',
    version: 2,
    exportedAt: new Date().toISOString(),
    notebooks,
  });
  const encoded = new TextEncoder().encode(payload);

  if (typeof CompressionStream === 'function') {
    const cs = new CompressionStream('gzip');
    const writer = cs.writable.getWriter();
    await writer.write(encoded);
    await writer.close();
    const compressedBuf = await new Response(cs.readable).arrayBuffer();
    const out = new Uint8Array(ARCHIVE_MAGIC.length + compressedBuf.byteLength);
    out.set(ARCHIVE_MAGIC, 0);
    out.set(new Uint8Array(compressedBuf), ARCHIVE_MAGIC.length);
    return new Blob([out], { type: 'application/octet-stream' });
  }

  return new Blob([encoded], { type: 'application/octet-stream' });
}

function hasArchiveMagic(bytes: Uint8Array): boolean {
  if (bytes.length < ARCHIVE_MAGIC.length) return false;
  for (let i = 0; i < ARCHIVE_MAGIC.length; i++) {
    if (bytes[i] !== ARCHIVE_MAGIC[i]) return false;
  }
  return true;
}

export async function importInkNoteArchive(
  file: File
): Promise<NotebookWithPages[]> {
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let text = '';

  if (hasArchiveMagic(bytes) && typeof DecompressionStream === 'function') {
    const body = bytes.slice(ARCHIVE_MAGIC.length);
    const ds = new DecompressionStream('gzip');
    const writer = ds.writable.getWriter();
    await writer.write(body);
    await writer.close();
    const decompressed = await new Response(ds.readable).arrayBuffer();
    text = new TextDecoder().decode(decompressed);
  } else {
    text = new TextDecoder().decode(bytes);
  }

  const data = JSON.parse(text) as { notebooks?: unknown };
  if (!data || !Array.isArray(data.notebooks)) {
    throw new Error('This file is not a valid InkNote archive.');
  }
  return data.notebooks as NotebookWithPages[];
}
