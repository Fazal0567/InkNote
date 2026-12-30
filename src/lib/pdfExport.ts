import { jsPDF } from 'jspdf';
import type { NotebookPage, NotebookWithPages } from '../types/notebook';
import { getCombinedBounds } from './geometry';
import { renderPageToCanvas } from './renderer';

function safeFileName(title: string): string {
  return (
    title
      .trim()
      .replace(/[^a-zA-Z0-9_\-\s]/g, '')
      .replace(/\s+/g, '_')
      .slice(0, 60) || 'InkNote_Notebook'
  );
}

function getExportPageFrame(page: NotebookPage): NotebookPage {
  if (page.canvasMode === 'paged') return page;
  const bounds = getCombinedBounds(page.elements);
  if (!bounds) return page;
  const pad = 64;
  const minX = Math.min(0, bounds.minX - pad);
  const minY = Math.min(0, bounds.minY - pad);
  const maxX = Math.max(page.width, bounds.maxX + pad);
  const maxY = Math.max(page.height, bounds.maxY + pad);
  const width = Math.min(2600, maxX - minX);
  const height = Math.min(3400, maxY - minY);
  if (minX === 0 && minY === 0 && width === page.width && height === page.height) {
    return page;
  }
  // Shift elements cleanly into the cropped export frame
  const shifted = page.elements.map((el) => {
    if (el.type === 'stroke') {
      const pts = [...el.points];
      for (let i = 0; i < pts.length; i += 3) {
        pts[i] -= minX;
        pts[i + 1] -= minY;
      }
      return { ...el, points: pts };
    }
    if (el.type === 'shape') {
      return {
        ...el,
        x1: el.x1 - minX,
        y1: el.y1 - minY,
        x2: el.x2 - minX,
        y2: el.y2 - minY,
      };
    }
    return { ...el, x: el.x - minX, y: el.y - minY };
  });
  return { ...page, width, height, elements: shifted };
}

export async function generateNotebookPdfBlob(
  notebook: NotebookWithPages
): Promise<{ blob: Blob; fileName: string }> {
  if (notebook.pages.length === 0) {
    throw new Error('This notebook has no pages to export.');
  }

  const firstFrame = getExportPageFrame(notebook.pages[0]);
  const orientation = firstFrame.width > firstFrame.height ? 'landscape' : 'portrait';
  const pdf = new jsPDF({
    orientation,
    unit: 'pt',
    format: [firstFrame.width * 0.75, firstFrame.height * 0.75],
    compress: true,
  });

  for (let i = 0; i < notebook.pages.length; i++) {
    const frame = getExportPageFrame(notebook.pages[i]);
    const pageW = frame.width * 0.75;
    const pageH = frame.height * 0.75;
    if (i > 0) {
      pdf.addPage([pageW, pageH], frame.width > frame.height ? 'landscape' : 'portrait');
    }
    const canvas = await renderPageToCanvas(frame, 2);
    const imgData = canvas.toDataURL('image/jpeg', 0.92);
    pdf.addImage(imgData, 'JPEG', 0, 0, pageW, pageH, undefined, 'FAST');
  }

  const fileName = `${safeFileName(notebook.title)}.pdf`;
  const blob = pdf.output('blob');
  return { blob, fileName };
}

export async function exportNotebookToPdf(notebook: NotebookWithPages): Promise<void> {
  if (notebook.pages.length === 0) return;
  const { blob, fileName } = await generateNotebookPdfBlob(notebook);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function drawNotebookCoverPage(
  nb: NotebookWithPages
): HTMLCanvasElement {
  const w = 794 * 2;
  const h = 1123 * 2;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  // Notebook cover fill
  ctx.fillStyle = nb.coverColor || '#1E3A8A';
  ctx.fillRect(0, 0, w, h);

  // Subtle cloth spine seam
  const spineGrad = ctx.createLinearGradient(0, 0, 120, 0);
  spineGrad.addColorStop(0, 'rgba(0,0,0,0.34)');
  spineGrad.addColorStop(0.55, 'rgba(0,0,0,0.12)');
  spineGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = spineGrad;
  ctx.fillRect(0, 0, 120, h);

  // Elastic accent strip
  ctx.save();
  ctx.globalAlpha = 0.24;
  ctx.fillStyle = nb.coverAccent || '#93C5FD';
  ctx.fillRect(w - 132, 0, 36, h);
  ctx.restore();

  // Accent bar
  ctx.fillStyle = nb.coverAccent || '#93C5FD';
  ctx.fillRect(210, 860, 140, 12);

  // Title
  ctx.fillStyle = '#FFFFFF';
  ctx.font = "700 104px 'Plus Jakarta Sans', system-ui, sans-serif";
  ctx.textBaseline = 'top';
  const words = (nb.title || 'Untitled Notebook').split(/\s+/);
  const maxW = w - 420;
  let line = '';
  let y = 920;
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxW && line) {
      ctx.fillText(line, 210, y);
      line = word;
      y += 122;
    } else {
      line = test;
    }
  }
  if (line) {
    ctx.fillText(line, 210, y);
    y += 122;
  }

  // Quiet metadata
  ctx.fillStyle = 'rgba(255,255,255,0.72)';
  ctx.font = "500 36px 'DM Sans', system-ui, sans-serif";
  const pageWord = nb.pages.length === 1 ? 'page' : 'pages';
  const styleLabel = nb.defaultPaperStyle.charAt(0).toUpperCase() + nb.defaultPaperStyle.slice(1);
  ctx.fillText(`${nb.pages.length} ${pageWord}  ·  ${styleLabel} paper`, 210, y + 32);

  return canvas;
}

export async function exportAllNotebooksToPdf(
  notebooks: NotebookWithPages[],
  onProgress?: (label: string) => void
): Promise<void> {
  if (notebooks.length === 0) return;

  const coverW = 794 * 0.75;
  const coverH = 1123 * 0.75;
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: [coverW, coverH],
    compress: true,
  });

  let isFirstPdfPage = true;

  for (let ni = 0; ni < notebooks.length; ni++) {
    const nb = notebooks[ni];
    onProgress?.(`Rendering "${nb.title}" (${ni + 1}/${notebooks.length})…`);

    if (!isFirstPdfPage) {
      pdf.addPage([coverW, coverH], 'portrait');
    }
    isFirstPdfPage = false;

    const coverCanvas = drawNotebookCoverPage(nb);
    pdf.addImage(coverCanvas.toDataURL('image/jpeg', 0.9), 'JPEG', 0, 0, coverW, coverH, undefined, 'FAST');

    for (let pi = 0; pi < nb.pages.length; pi++) {
      const frame = getExportPageFrame(nb.pages[pi]);
      const pageW = frame.width * 0.75;
      const pageH = frame.height * 0.75;
      pdf.addPage([pageW, pageH], frame.width > frame.height ? 'landscape' : 'portrait');
      const canvas = await renderPageToCanvas(frame, 2);
      pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, pageW, pageH, undefined, 'FAST');
    }
  }

  const date = new Date().toISOString().slice(0, 10);
  pdf.save(`InkNote_Notebooks_${date}.pdf`);
}

export async function exportPageToPng(
  notebookTitle: string,
  page: NotebookPage
): Promise<void> {
  const frame = getExportPageFrame(page);
  const canvas = await renderPageToCanvas(frame, 2);
  const url = canvas.toDataURL('image/png');
  const link = document.createElement('a');
  link.href = url;
  link.download = `${safeFileName(notebookTitle)}_${safeFileName(page.title)}.png`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export async function sharePageNote(
  notebookTitle: string,
  page: NotebookPage
): Promise<'shared' | 'copied' | 'downloaded'> {
  const frame = getExportPageFrame(page);
  const canvas = await renderPageToCanvas(frame, 2);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), 'image/png')
  );
  if (!blob) throw new Error('Unable to render image for sharing.');

  const fileName = `${safeFileName(notebookTitle)}_${safeFileName(page.title)}.png`;
  const file = new File([blob], fileName, { type: 'image/png' });

  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [file] })
  ) {
    await navigator.share({
      title: `${notebookTitle} — ${page.title}`,
      text: `Handwritten note from ${notebookTitle}`,
      files: [file],
    });
    return 'shared';
  }

  if (
    typeof navigator !== 'undefined' &&
    navigator.clipboard &&
    typeof ClipboardItem !== 'undefined'
  ) {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      return 'copied';
    } catch {
      // fall through to download
    }
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  return 'downloaded';
}
