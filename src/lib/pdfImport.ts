import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { NotebookPage, NotebookWithPages } from '../types/notebook';
import { createId } from './id';
import { savePdfBinary } from './storage';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface PdfImportResult {
  notebook: NotebookWithPages;
  importedPages: number;
  totalPages: number;
}

export async function importExternalPdfAsNotebook(
  file: File,
  onProgress?: (label: string, current: number, total: number) => void
): Promise<PdfImportResult> {
  onProgress?.('Reading PDF file…', 0, 1);
  const buffer = await file.arrayBuffer();
  const assetId = createId('pdf');

  // Store the original PDF once so pages render on demand with no page-count limit
  await savePdfBinary(assetId, file.name, buffer);

  // Slice so pdf.js worker transfer never detaches the stored buffer
  const loadingTask = pdfjsLib.getDocument({ data: buffer.slice(0) });
  const pdf = await loadingTask.promise;

  const totalPages = pdf.numPages;
  const baseTitle =
    file.name
      .replace(/\.pdf$/i, '')
      .replace(/[_]+/g, ' ')
      .trim()
      .slice(0, 100) || 'Imported PDF';

  const now = Date.now();
  const nbId = createId('nb');
  const pages: NotebookPage[] = [];

  try {
    for (let i = 1; i <= totalPages; i++) {
      if (i === 1 || i === totalPages || i % 10 === 0) {
        onProgress?.(`Indexing page ${i} of ${totalPages}…`, i, totalPages);
      }

      const pdfPage = await pdf.getPage(i);
      const unscaledViewport = pdfPage.getViewport({ scale: 1 });
      const logicalWidth = Math.max(320, Math.round(unscaledViewport.width * (96 / 72)));
      const logicalHeight = Math.max(320, Math.round(unscaledViewport.height * (96 / 72)));
      pdfPage.cleanup();

      pages.push({
        id: createId('pg'),
        notebookId: nbId,
        title: `Page ${i}`,
        paperStyle: 'blank',
        paperColor: '#FFFFFF',
        canvasMode: 'paged',
        width: logicalWidth,
        height: logicalHeight,
        pdfSource: {
          assetId,
          pageNumber: i,
        },
        elements: [],
        createdAt: now,
        updatedAt: now,
      });

      if (i % 40 === 0) {
        await new Promise((resolve) => window.setTimeout(resolve, 0));
      }
    }
  } finally {
    await loadingTask.destroy().catch(() => null);
  }

  const notebook: NotebookWithPages = {
    id: nbId,
    title: baseTitle,
    coverColor: '#334155',
    coverAccent: '#CBD5E1',
    defaultPaperStyle: 'blank',
    defaultPaperColor: '#FFFFFF',
    defaultCanvasMode: 'paged',
    isFavorite: false,
    pageOrder: pages.map((p) => p.id),
    createdAt: now,
    updatedAt: now,
    pages,
  };

  return {
    notebook,
    importedPages: totalPages,
    totalPages,
  };
}
