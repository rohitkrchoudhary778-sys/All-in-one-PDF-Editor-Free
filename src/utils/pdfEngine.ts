import * as pdfjsLib from 'pdfjs-dist';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import {
  DEFAULT_ADJUSTMENTS,
  type EditorPage,
  type PdfRawTextItem,
  type TextLayer,
} from '../types/editor';
import {
  createLayerId,
  mergeTextLineItems,
  rgbToHex,
  samplePatchColorFromPixels,
} from './documentMath';
import { exportPageToDataUrl } from './canvasRenderer';

// Configure local bundled worker for pdfjs-dist (zero external CDN dependency)
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url
).toString();

function hexToLum(hex: string): number {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) || 255;
  const g = parseInt(clean.slice(2, 4), 16) || 255;
  const b = parseInt(clean.slice(4, 6), 16) || 255;
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function pickContrastingInkColor(
  pixels: Uint8ClampedArray,
  imgWidth: number,
  rect: { x: number; y: number; width: number; height: number },
  bgHex: string
): string {
  const x0 = Math.max(0, Math.floor(rect.x));
  const y0 = Math.max(0, Math.floor(rect.y));
  const x1 = Math.min(imgWidth - 1, Math.ceil(rect.x + rect.width));
  const y1 = Math.min(Math.floor(pixels.length / (imgWidth * 4)) - 1, Math.ceil(rect.y + rect.height));

  const bgLum = hexToLum(bgHex);
  let maxContrast = -1;
  let best: [number, number, number] = bgLum < 120 ? [245, 245, 245] : [18, 24, 38];

  const stepX = Math.max(1, Math.floor((x1 - x0) / 18));
  const stepY = Math.max(1, Math.floor((y1 - y0) / 10));

  for (let y = y0; y <= y1; y += stepY) {
    for (let x = x0; x <= x1; x += stepX) {
      const idx = (y * imgWidth + x) * 4;
      if (pixels[idx + 3] < 40) continue;
      const lum = 0.299 * pixels[idx] + 0.587 * pixels[idx + 1] + 0.114 * pixels[idx + 2];
      const diff = Math.abs(lum - bgLum);
      if (diff > maxContrast) {
        maxContrast = diff;
        best = [pixels[idx], pixels[idx + 1], pixels[idx + 2]];
      }
    }
  }

  if (maxContrast < 28) {
    return bgLum < 120 ? '#f8fafc' : '#111827';
  }
  return rgbToHex(best[0], best[1], best[2]);
}

function mapPdfFontFamily(rawFont: string): string {
  const f = rawFont.toLowerCase();
  if (f.includes('courier') || f.includes('mono')) return 'JetBrains Mono, monospace';
  if (f.includes('times') || f.includes('serif') || f.includes('garamond') || f.includes('georgia')) {
    return 'Georgia, serif';
  }
  return 'Plus Jakarta Sans, DM Sans, sans-serif';
}

export async function parsePdfToPages(
  bytes: ArrayBuffer | Uint8Array,
  baseTitle = 'Document'
): Promise<EditorPage[]> {
  const copy = bytes instanceof Uint8Array ? new Uint8Array(bytes) : new Uint8Array(bytes.slice(0));
  const loadingTask = pdfjsLib.getDocument({ data: copy });
  const pdf = await loadingTask.promise;
  const pages: EditorPage[] = [];

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const unscaledViewport = page.getViewport({ scale: 1 });
    // Target ~1240px width for crisp editing without bogging down memory
    const targetScale = Math.min(2.2, Math.max(1.35, 1240 / Math.max(1, unscaledViewport.width)));
    const viewport = page.getViewport({ scale: targetScale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({ canvasContext: ctx, viewport, canvas }).promise;

    const textContent = await page.getTextContent();
    const styles = (textContent.styles || {}) as Record<string, { fontFamily?: string }>;
    const rawItems: PdfRawTextItem[] = [];

    for (const item of textContent.items) {
      if (!('str' in item) || !item.str || !item.str.trim()) continue;
      const tx = pdfjsLib.Util.transform(viewport.transform, item.transform);
      const fontHeight = Math.hypot(tx[2], tx[3]) || (item.height * targetScale) || 14;
      const width = Math.max(8, (item.width || item.str.length * 6) * targetScale);
      const x = tx[4];
      const y = tx[5] - fontHeight * 0.88;
      const styleInfo = styles[item.fontName] || {};

      rawItems.push({
        text: item.str,
        x,
        y,
        width,
        height: fontHeight * 1.22,
        fontSize: Math.max(8, Math.round(fontHeight * 0.92)),
        fontFamily: `${item.fontName || ''} ${styleInfo.fontFamily || ''}`,
      });
    }

    const mergedLines = mergeTextLineItems(rawItems);
    const isNativeTextPage = mergedLines.length >= 2 || rawItems.length >= 4;

    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const textLayers: TextLayer[] = [];

    if (isNativeTextPage) {
      // Sample patch & ink colors, then cleanly mask original text on the raster base
      // so moving or deleting editable text layers leaves clean paper underneath.
      const patches: Array<{ x: number; y: number; w: number; h: number; bg: string }> = [];

      for (const line of mergedLines) {
        const padX = 4;
        const padY = 2;
        const rx = Math.max(0, line.x - padX);
        const ry = Math.max(0, line.y - padY);
        const rw = Math.min(canvas.width - rx, line.width + padX * 2 + 6);
        const rh = Math.min(canvas.height - ry, line.height + padY * 2);

        const bgHex = samplePatchColorFromPixels(imgData.data, canvas.width, canvas.height, {
          x: rx,
          y: ry,
          width: rw,
          height: rh,
        });
        const inkHex = pickContrastingInkColor(
          imgData.data,
          canvas.width,
          {
            x: line.x,
            y: line.y,
            width: line.width,
            height: line.height,
          },
          bgHex
        );
        const isBold = /bold|black|heavy|semibold/i.test(line.fontFamily);
        const isItalic = /italic|oblique/i.test(line.fontFamily);

        patches.push({ x: rx, y: ry, w: rw, h: rh, bg: bgHex });

        textLayers.push({
          id: createLayerId('txt'),
          name: line.text.slice(0, 26),
          type: 'text',
          x: rx,
          y: ry,
          width: Math.max(40, rw + 8),
          height: Math.max(20, rh + 2),
          rotation: 0,
          opacity: 1,
          visible: true,
          locked: false,
          text: line.text,
          fontFamily: mapPdfFontFamily(line.fontFamily),
          fontSize: line.fontSize,
          fontWeight: isBold ? 'bold' : 'normal',
          fontStyle: isItalic ? 'italic' : 'normal',
          underline: false,
          color: inkHex,
          backgroundColor: 'transparent',
          padding: 2,
          textAlign: 'left',
          lineHeight: 1.2,
          letterSpacing: 0,
        });
      }

      for (const p of patches) {
        ctx.fillStyle = p.bg;
        ctx.fillRect(p.x, p.y, p.w, p.h);
      }
    }

    pages.push({
      id: `page_${Date.now().toString(36)}_${pageNum}_${Math.random().toString(36).slice(2, 5)}`,
      name: `${baseTitle} · P${pageNum}`,
      width: canvas.width,
      height: canvas.height,
      sourceType: isNativeTextPage ? 'pdf-text' : 'pdf-scanned',
      backgroundColor: '#ffffff',
      baseImageDataUrl: canvas.toDataURL('image/png'),
      adjustments: { ...DEFAULT_ADJUSTMENTS },
      layers: textLayers,
    });
  }

  return pages;
}

export async function exportPagesToPdf(pages: EditorPage[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (const page of pages) {
    const pngDataUrl = await exportPageToDataUrl(page, 'image/png', 0.96, 1);
    const base64 = pngDataUrl.split(',')[1];
    const binaryStr = atob(base64);
    const bytes = new Uint8Array(binaryStr.length);
    for (let i = 0; i < binaryStr.length; i++) {
      bytes[i] = binaryStr.charCodeAt(i);
    }
    const pngImage = await doc.embedPng(bytes);
    // Use 0.5 pt-per-px scaling (~144dpi) so page prints cleanly at standard physical size
    const ptW = Math.max(100, page.width * 0.5);
    const ptH = Math.max(100, page.height * 0.5);
    const pdfPage = doc.addPage([ptW, ptH]);
    pdfPage.drawImage(pngImage, {
      x: 0,
      y: 0,
      width: ptW,
      height: ptH,
    });
  }
  return doc.save();
}

function createScannedInspectionCanvasDataUrl(): string {
  const w = 1190;
  const h = 1684;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  // Warm slightly aged scanned paper tone
  ctx.fillStyle = '#f6f3ec';
  ctx.fillRect(0, 0, w, h);

  // Subtle scan noise & vignette border
  ctx.fillStyle = 'rgba(120, 105, 85, 0.03)';
  for (let i = 0; i < 1600; i++) {
    const x = (i * 7919) % w;
    const y = (i * 6271) % h;
    ctx.fillRect(x, y, 2, 2);
  }

  // Slight tilt like a flatbed scan
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.rotate(-0.008);
  ctx.translate(-w / 2, -h / 2);

  // Outer form frame
  ctx.strokeStyle = '#292524';
  ctx.lineWidth = 3;
  ctx.strokeRect(86, 92, w - 172, h - 184);

  // Header band
  ctx.fillStyle = '#1c1917';
  ctx.fillRect(86, 92, w - 172, 104);
  ctx.fillStyle = '#f5f5f4';
  ctx.font = 'bold 34px Georgia, serif';
  ctx.fillText('SCANNED FIELD INSPECTION CERTIFICATE', 120, 154);

  ctx.fillStyle = '#292524';
  ctx.font = 'bold 24px Georgia, serif';
  ctx.fillText('SITE: NORTH HARBOR PAVILION - PHASE II', 120, 262);

  ctx.font = '21px Georgia, serif';
  ctx.fillText('INSPECTOR: M. ALVAREZ (LICENSE #88412)', 120, 316);
  ctx.fillText('DATE OF SCAN: DECEMBER 14, 2026', 120, 360);
  ctx.fillText('STRUCTURAL CLEARANCE: PASSED WITH NOTES', 120, 404);

  // Horizontal divider
  ctx.beginPath();
  ctx.moveTo(120, 444);
  ctx.lineTo(w - 120, 444);
  ctx.lineWidth = 2;
  ctx.stroke();

  // Table rows
  const rows = [
    ['ITEM 01', 'EAST CANTILEVER BEAM WELD', 'VERIFIED'],
    ['ITEM 02', 'ACOUSTIC GLAZING SEALANT', 'VERIFIED'],
    ['ITEM 03', 'ROOF DRAINAGE SLOPE 2.5%', 'RE-CHECK'],
    ['ITEM 04', 'EMERGENCY EGRESS SIGNAGE', 'VERIFIED'],
  ];

  let ry = 510;
  for (const [code, desc, status] of rows) {
    ctx.strokeStyle = '#d6d3d1';
    ctx.strokeRect(120, ry - 36, w - 240, 66);
    ctx.fillStyle = '#1c1917';
    ctx.font = 'bold 20px monospace';
    ctx.fillText(code, 142, ry + 4);
    ctx.font = '20px Georgia, serif';
    ctx.fillText(desc, 290, ry + 4);
    ctx.font = 'bold 20px monospace';
    ctx.fillStyle = status === 'RE-CHECK' ? '#b45309' : '#15803d';
    ctx.fillText(status, 870, ry + 4);
    ry += 84;
  }

  // Architectural blueprint sketch box
  ctx.strokeStyle = '#44403c';
  ctx.lineWidth = 2;
  ctx.strokeRect(120, 900, 950, 420);
  ctx.fillStyle = '#eef2f6';
  ctx.fillRect(122, 902, 946, 416);

  ctx.strokeStyle = '#1e3a8a';
  ctx.lineWidth = 1.5;
  for (let gx = 160; gx < 1040; gx += 40) {
    ctx.beginPath();
    ctx.moveTo(gx, 920);
    ctx.lineTo(gx, 1300);
    ctx.strokeStyle = 'rgba(30, 58, 138, 0.12)';
    ctx.stroke();
  }
  for (let gy = 920; gy < 1300; gy += 40) {
    ctx.beginPath();
    ctx.moveTo(140, gy);
    ctx.lineTo(1050, gy);
    ctx.stroke();
  }

  // Elevation wireframe drawing
  ctx.strokeStyle = '#1e3a8a';
  ctx.lineWidth = 3;
  ctx.strokeRect(240, 1000, 460, 210);
  ctx.beginPath();
  ctx.moveTo(240, 1000);
  ctx.lineTo(470, 940);
  ctx.lineTo(700, 1000);
  ctx.stroke();
  ctx.strokeRect(750, 1040, 210, 170);

  ctx.fillStyle = '#1e3a8a';
  ctx.font = 'bold 18px monospace';
  ctx.fillText('SECTION A-A  SCALE 1:50', 240, 1260);
  ctx.fillText('ELEVATION B  +4.80M', 750, 1260);

  // Scanned red stamp
  ctx.save();
  ctx.translate(860, 1460);
  ctx.rotate(-0.18);
  ctx.strokeStyle = '#b91c1c';
  ctx.lineWidth = 4;
  ctx.strokeRect(-140, -40, 280, 80);
  ctx.fillStyle = '#b91c1c';
  ctx.font = 'bold 28px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('FIELD VERIFIED', 0, 10);
  ctx.restore();

  ctx.fillStyle = '#57534e';
  ctx.font = 'italic 19px Georgia, serif';
  ctx.fillText('Note: Run "Detect Scanned Text" or use Patch/Clone', 120, 1442);
  ctx.fillText('tools to edit scanned text and blueprint stamps.', 120, 1472);

  ctx.restore();
  return c.toDataURL('image/jpeg', 0.9);
}

export async function createBuiltInSamplePages(): Promise<EditorPage[]> {
  const doc = await PDFDocument.create();
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);
  const fontMono = await doc.embedFont(StandardFonts.Courier);

  // Page 1: Native vector PDF (Text-Converted PDF)
  const p1 = doc.addPage([595, 842]);
  p1.drawRectangle({ x: 0, y: 0, width: 595, height: 842, color: rgb(1, 1, 1) });
  p1.drawRectangle({ x: 0, y: 742, width: 595, height: 100, color: rgb(0.08, 0.1, 0.14) });

  p1.drawText('MERIDIAN ARCHITECTURE STUDIO', {
    x: 44,
    y: 794,
    size: 18,
    font: fontBold,
    color: rgb(0.98, 0.75, 0.2),
  });
  p1.drawText('PROJECT PROPOSAL & INVOICE SUMMARY', {
    x: 44,
    y: 768,
    size: 11,
    font: fontRegular,
    color: rgb(0.82, 0.85, 0.9),
  });

  p1.drawText('Invoice #MR-2026-0418', { x: 44, y: 696, size: 16, font: fontBold, color: rgb(0.08, 0.1, 0.14) });
  p1.drawText('Client: Harborfront Cultural Trust', { x: 44, y: 670, size: 11, font: fontRegular, color: rgb(0.25, 0.28, 0.34) });
  p1.drawText('Issued: December 18, 2026   |   Terms: Net 30 Days', { x: 44, y: 652, size: 10, font: fontRegular, color: rgb(0.4, 0.44, 0.5) });

  p1.drawLine({ start: { x: 44, y: 632 }, end: { x: 551, y: 632 }, thickness: 1, color: rgb(0.85, 0.87, 0.9) });

  // Table header
  p1.drawRectangle({ x: 44, y: 594, width: 507, height: 26, color: rgb(0.95, 0.96, 0.98) });
  p1.drawText('Deliverable Description', { x: 54, y: 603, size: 10, font: fontBold, color: rgb(0.15, 0.18, 0.24) });
  p1.drawText('Hours', { x: 370, y: 603, size: 10, font: fontBold, color: rgb(0.15, 0.18, 0.24) });
  p1.drawText('Amount', { x: 480, y: 603, size: 10, font: fontBold, color: rgb(0.15, 0.18, 0.24) });

  const items = [
    ['Schematic Timber Roof Modeling', '42.0', '$7,560.00'],
    ['Acoustic Glazing & Facade Specs', '28.5', '$5,130.00'],
    ['Permit Submission & Stamp Package', '16.0', '$2,880.00'],
  ];

  let iy = 566;
  for (const [desc, hrs, amt] of items) {
    p1.drawText(desc, { x: 54, y: iy, size: 10.5, font: fontRegular, color: rgb(0.12, 0.14, 0.18) });
    p1.drawText(hrs, { x: 374, y: iy, size: 10.5, font: fontMono, color: rgb(0.25, 0.28, 0.34) });
    p1.drawText(amt, { x: 474, y: iy, size: 10.5, font: fontMono, color: rgb(0.08, 0.1, 0.14) });
    p1.drawLine({ start: { x: 44, y: iy - 12 }, end: { x: 551, y: iy - 12 }, thickness: 0.5, color: rgb(0.9, 0.91, 0.94) });
    iy -= 36;
  }

  p1.drawText('Total Due: $15,570.00', { x: 392, y: 422, size: 14, font: fontBold, color: rgb(0.08, 0.1, 0.14) });
  p1.drawText('Click any text line above to edit, recolor, resize, or move it directly.', {
    x: 44,
    y: 350,
    size: 10.5,
    font: fontRegular,
    color: rgb(0.35, 0.4, 0.48),
  });

  // Page 2: Scanned-style image embedded into PDF
  const scanUrl = createScannedInspectionCanvasDataUrl();
  const scanB64 = scanUrl.split(',')[1];
  const scanRaw = atob(scanB64);
  const scanBytes = new Uint8Array(scanRaw.length);
  for (let i = 0; i < scanRaw.length; i++) scanBytes[i] = scanRaw.charCodeAt(i);
  const embeddedScan = await doc.embedJpg(scanBytes);

  const p2 = doc.addPage([595, 842]);
  p2.drawImage(embeddedScan, { x: 0, y: 0, width: 595, height: 842 });

  const pdfBytes = await doc.save();
  return parsePdfToPages(pdfBytes, 'Sample Portfolio');
}
