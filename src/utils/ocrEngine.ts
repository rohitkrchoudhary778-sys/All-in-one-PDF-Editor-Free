import { createWorker } from 'tesseract.js';
import type { EditorPage, TextLayer } from '../types/editor';
import { createLayerId, rgbToHex, samplePatchColorFromPixels } from './documentMath';
import { preloadPageAssets, renderPageToCanvas } from './canvasRenderer';

export interface OcrResult {
  layers: TextLayer[];
  patchedBaseDataUrl: string;
  usedFallback: boolean;
}

function hexToLum(hex: string): number {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) || 255;
  const g = parseInt(clean.slice(2, 4), 16) || 255;
  const b = parseInt(clean.slice(4, 6), 16) || 255;
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function estimateContrastingInk(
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
  let maxDiff = -1;
  let best: [number, number, number] = bgLum < 120 ? [245, 245, 245] : [20, 20, 24];
  const stepX = Math.max(1, Math.floor((x1 - x0) / 18));
  const stepY = Math.max(1, Math.floor((y1 - y0) / 10));
  for (let y = y0; y <= y1; y += stepY) {
    for (let x = x0; x <= x1; x += stepX) {
      const idx = (y * imgWidth + x) * 4;
      const lum = 0.299 * pixels[idx] + 0.587 * pixels[idx + 1] + 0.114 * pixels[idx + 2];
      const diff = Math.abs(lum - bgLum);
      if (diff > maxDiff) {
        maxDiff = diff;
        best = [pixels[idx], pixels[idx + 1], pixels[idx + 2]];
      }
    }
  }
  if (maxDiff < 28) return bgLum < 120 ? '#f8fafc' : '#18181b';
  return rgbToHex(best[0], best[1], best[2]);
}

/**
 * Fallback heuristic line-region scanner if offline/CDN fails for Tesseract language data.
 */
function detectTextRegionsFallback(
  canvas: HTMLCanvasElement,
  pixels: Uint8ClampedArray
): Array<{ x: number; y: number; width: number; height: number; text: string }> {
  const w = canvas.width;
  const h = canvas.height;
  const rowDarkCounts = new Int32Array(h);

  for (let y = 0; y < h; y++) {
    let dark = 0;
    for (let x = 0; x < w; x += 2) {
      const idx = (y * w + x) * 4;
      const lum = 0.299 * pixels[idx] + 0.587 * pixels[idx + 1] + 0.114 * pixels[idx + 2];
      if (lum < 135) dark++;
    }
    rowDarkCounts[y] = dark;
  }

  const bands: Array<{ y0: number; y1: number }> = [];
  let inBand = false;
  let startY = 0;
  for (let y = 0; y < h; y++) {
    const active = rowDarkCounts[y] > 10 && rowDarkCounts[y] < w * 0.35;
    if (active && !inBand) {
      inBand = true;
      startY = y;
    } else if (!active && inBand) {
      inBand = false;
      if (y - startY >= 10 && y - startY <= 72) {
        bands.push({ y0: startY, y1: y });
      }
    }
  }

  const regions: Array<{ x: number; y: number; width: number; height: number; text: string }> = [];
  bands.slice(0, 12).forEach((b, idx) => {
    let minX = w;
    let maxX = 0;
    for (let y = b.y0; y <= b.y1; y++) {
      for (let x = 0; x < w; x += 2) {
        const i = (y * w + x) * 4;
        const lum = 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2];
        if (lum < 135) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
        }
      }
    }
    if (maxX - minX > 40 && maxX - minX < w * 0.85) {
      regions.push({
        x: Math.max(0, minX - 4),
        y: Math.max(0, b.y0 - 2),
        width: maxX - minX + 12,
        height: b.y1 - b.y0 + 6,
        text: `Scanned Line ${idx + 1} (Double-click to edit)`,
      });
    }
  });
  return regions;
}

export async function runOcrOnPage(
  page: EditorPage,
  onProgress?: (pct: number, status: string) => void
): Promise<OcrResult> {
  await preloadPageAssets(page);

  const canvas = document.createElement('canvas');
  // Render base page without existing overlay layers so we OCR the underlying scan/image
  renderPageToCanvas(
    canvas,
    { ...page, layers: [] },
    { showSelectionUI: false, showGrid: false }
  );

  const ctx = canvas.getContext('2d')!;
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);

  let detected: Array<{ x: number; y: number; width: number; height: number; text: string }> = [];
  let usedFallback = false;

  try {
    onProgress?.(10, 'Initializing OCR engine...');
    const worker = await createWorker('eng', 1, {
      logger: (m) => {
        if (m.status === 'recognizing text') {
          onProgress?.(20 + Math.round((m.progress || 0) * 70), 'Recognizing scanned text...');
        }
      },
    });

    const result = await worker.recognize(canvas, {}, { blocks: true });
    await worker.terminate();

    const blocks = result.data.blocks || [];
    for (const block of blocks) {
      for (const para of block.paragraphs || []) {
        for (const line of para.lines || []) {
          const text = (line.text || '').replace(/\s+/g, ' ').trim();
          const b = line.bbox;
          if (!text || !b) continue;
          const bw = b.x1 - b.x0;
          const bh = b.y1 - b.y0;
          if (bw < 10 || bh < 6 || bh > 180) continue;
          detected.push({
            x: b.x0,
            y: b.y0,
            width: bw,
            height: bh,
            text,
          });
        }
      }
    }
  } catch {
    usedFallback = true;
    onProgress?.(75, 'Using offline region scanner...');
    detected = detectTextRegionsFallback(canvas, imgData.data);
  }

  onProgress?.(94, 'Sampling paper background & creating layers...');

  const layers: TextLayer[] = [];
  const patches: Array<{ x: number; y: number; w: number; h: number; bg: string }> = [];

  for (const item of detected) {
    const pad = 4;
    const rx = Math.max(0, item.x - pad);
    const ry = Math.max(0, item.y - pad);
    const rw = Math.min(canvas.width - rx, item.width + pad * 2);
    const rh = Math.min(canvas.height - ry, item.height + pad * 2);

    const bgHex = samplePatchColorFromPixels(imgData.data, canvas.width, canvas.height, {
      x: rx,
      y: ry,
      width: rw,
      height: rh,
    });
    const inkHex = estimateContrastingInk(imgData.data, canvas.width, item, bgHex);

    patches.push({ x: rx, y: ry, w: rw, h: rh, bg: bgHex });

    layers.push({
      id: createLayerId('ocr'),
      name: item.text.slice(0, 26),
      type: 'text',
      x: rx,
      y: ry,
      width: Math.max(50, rw + 12),
      height: Math.max(22, rh + 4),
      rotation: 0,
      opacity: 1,
      visible: true,
      locked: false,
      text: item.text,
      fontFamily: 'Georgia, serif',
      fontSize: Math.max(10, Math.round(item.height * 0.78)),
      fontWeight: 'normal',
      fontStyle: 'normal',
      underline: false,
      color: inkHex,
      backgroundColor: 'transparent',
      padding: 2,
      textAlign: 'left',
      lineHeight: 1.2,
      letterSpacing: 0,
      isScannedReplacement: true,
    });
  }

  if (!usedFallback) {
    for (const p of patches) {
      ctx.fillStyle = p.bg;
      ctx.fillRect(p.x, p.y, p.w, p.h);
    }
  } else {
    // In fallback mode, keep backgroundColor filled on the text layer instead of altering base pixels
    layers.forEach((l, i) => {
      l.backgroundColor = patches[i]?.bg || '#f6f3ec';
    });
  }

  onProgress?.(100, 'Done');

  return {
    layers,
    patchedBaseDataUrl: canvas.toDataURL('image/png'),
    usedFallback,
  };
}
