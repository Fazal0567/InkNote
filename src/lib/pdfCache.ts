import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { getPdfBinary } from './storage';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

type PdfLoadingTask = ReturnType<typeof pdfjsLib.getDocument>;
type PdfDocumentProxy = Awaited<PdfLoadingTask['promise']>;

interface CachedDocEntry {
  task: PdfLoadingTask;
  promise: Promise<PdfDocumentProxy>;
}

const docCache = new Map<string, CachedDocEntry>();

// Bounded LRU canvas caches so even 500+ page PDFs stay fast and light on RAM
const MAX_FULL_CACHE = 14;
const MAX_THUMB_CACHE = 90;

const fullPageCache = new Map<string, HTMLCanvasElement>();
const thumbPageCache = new Map<string, HTMLCanvasElement>();
const inflightRenders = new Map<string, Promise<HTMLCanvasElement | null>>();
const renderListeners = new Map<string, Set<() => void>>();

function makeKey(assetId: string, pageNumber: number, tier: 'full' | 'thumb'): string {
  return `${assetId}:${pageNumber}:${tier}`;
}

function lruGet(
  cache: Map<string, HTMLCanvasElement>,
  key: string
): HTMLCanvasElement | null {
  const found = cache.get(key);
  if (!found) return null;
  // Refresh recency
  cache.delete(key);
  cache.set(key, found);
  return found;
}

function lruSet(
  cache: Map<string, HTMLCanvasElement>,
  key: string,
  value: HTMLCanvasElement,
  limit: number
): void {
  if (cache.has(key)) {
    cache.delete(key);
  }
  cache.set(key, value);
  while (cache.size > limit) {
    const oldestKey = cache.keys().next().value;
    if (!oldestKey) break;
    const oldCanvas = cache.get(oldestKey);
    if (oldCanvas) {
      oldCanvas.width = 0;
      oldCanvas.height = 0;
    }
    cache.delete(oldestKey);
  }
}

export async function getPdfDocument(assetId: string): Promise<PdfDocumentProxy | null> {
  const existing = docCache.get(assetId);
  if (existing) {
    return existing.promise;
  }

  const buffer = await getPdfBinary(assetId);
  if (!buffer) return null;

  // Slice buffer so pdf.js worker transfer never mutates stored IndexedDB memory
  const task = pdfjsLib.getDocument({ data: buffer.slice(0) });
  const promise = task.promise.catch((err) => {
    docCache.delete(assetId);
    throw err;
  });

  docCache.set(assetId, { task, promise });
  return promise;
}

export async function renderPdfPageToCanvas(
  assetId: string,
  pageNumber: number,
  tier: 'full' | 'thumb' = 'full'
): Promise<HTMLCanvasElement | null> {
  const cache = tier === 'thumb' ? thumbPageCache : fullPageCache;
  const maxCache = tier === 'thumb' ? MAX_THUMB_CACHE : MAX_FULL_CACHE;
  const key = makeKey(assetId, pageNumber, tier);

  const cached = lruGet(cache, key);
  if (cached) return cached;

  const inflight = inflightRenders.get(key);
  if (inflight) return inflight;

  const targetMaxDim = tier === 'thumb' ? 320 : 1600;

  const job = (async (): Promise<HTMLCanvasElement | null> => {
    try {
      const pdf = await getPdfDocument(assetId);
      if (!pdf || pageNumber < 1 || pageNumber > pdf.numPages) return null;

      const pdfPage = await pdf.getPage(pageNumber);
      const unscaled = pdfPage.getViewport({ scale: 1 });
      const maxUnscaled = Math.max(unscaled.width, unscaled.height, 1);
      const scale =
        tier === 'thumb'
          ? Math.max(0.2, targetMaxDim / maxUnscaled)
          : Math.min(2.25, Math.max(1.0, targetMaxDim / maxUnscaled));
      const viewport = pdfPage.getViewport({ scale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await pdfPage.render({
        canvas,
        canvasContext: ctx,
        viewport,
      }).promise;

      pdfPage.cleanup();
      lruSet(cache, key, canvas, maxCache);
      return canvas;
    } catch {
      return null;
    } finally {
      inflightRenders.delete(key);
      const listeners = renderListeners.get(key);
      renderListeners.delete(key);
      if (listeners) {
        listeners.forEach((cb) => cb());
      }
    }
  })();

  inflightRenders.set(key, job);
  return job;
}

export function getCachedPdfPageCanvas(
  assetId: string,
  pageNumber: number,
  onReady: () => void,
  tier: 'full' | 'thumb' = 'full'
): HTMLCanvasElement | null {
  const cache = tier === 'thumb' ? thumbPageCache : fullPageCache;
  const key = makeKey(assetId, pageNumber, tier);
  const cached = lruGet(cache, key);
  if (cached) return cached;

  let set = renderListeners.get(key);
  if (!set) {
    set = new Set();
    renderListeners.set(key, set);
  }
  set.add(onReady);

  if (!inflightRenders.has(key)) {
    void renderPdfPageToCanvas(assetId, pageNumber, tier);
  }
  return null;
}

export function prefetchPdfPages(assetId: string, pageNumbers: number[]): void {
  for (const pageNum of pageNumbers) {
    if (pageNum < 1) continue;
    const key = makeKey(assetId, pageNum, 'full');
    if (fullPageCache.has(key) || inflightRenders.has(key)) continue;
    void renderPdfPageToCanvas(assetId, pageNum, 'full');
  }
}

export async function evictPdfCache(assetId: string): Promise<void> {
  const prefix = `${assetId}:`;
  for (const cache of [fullPageCache, thumbPageCache]) {
    for (const [k, canvas] of Array.from(cache.entries())) {
      if (k.startsWith(prefix)) {
        canvas.width = 0;
        canvas.height = 0;
        cache.delete(k);
      }
    }
  }
  const docEntry = docCache.get(assetId);
  if (docEntry) {
    docCache.delete(assetId);
    await docEntry.task.destroy().catch(() => null);
  }
}
