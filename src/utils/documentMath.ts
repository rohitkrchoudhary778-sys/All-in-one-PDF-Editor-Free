import type {
  EditorLayer,
  EditorPage,
  ImageAdjustments,
  PdfRawTextItem,
  Point2D,
  Rect2D,
  ResizeHandle,
} from '../types/editor';

export const MIN_ZOOM = 0.15;
export const MAX_ZOOM = 4.0;

export function clampZoom(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number(zoom.toFixed(3))));
}

export function computeFitZoom(
  pageWidth: number,
  pageHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  padding = 48
): number {
  const availW = Math.max(100, viewportWidth - padding * 2);
  const availH = Math.max(100, viewportHeight - padding * 2);
  const scale = Math.min(availW / Math.max(1, pageWidth), availH / Math.max(1, pageHeight));
  return clampZoom(scale);
}

export function screenToCanvas(
  clientX: number,
  clientY: number,
  canvasRect: { left: number; top: number },
  zoom: number
): Point2D {
  return {
    x: (clientX - canvasRect.left) / zoom,
    y: (clientY - canvasRect.top) / zoom,
  };
}

export function canvasToScreen(
  canvasX: number,
  canvasY: number,
  canvasRect: { left: number; top: number },
  zoom: number
): Point2D {
  return {
    x: canvasRect.left + canvasX * zoom,
    y: canvasRect.top + canvasY * zoom,
  };
}

export function pointInRotatedRect(point: Point2D, rect: Rect2D, rotationDeg: number): boolean {
  const cx = rect.x + rect.width / 2;
  const cy = rect.y + rect.height / 2;
  const rad = (-rotationDeg * Math.PI) / 180;
  const dx = point.x - cx;
  const dy = point.y - cy;
  const rx = dx * Math.cos(rad) - dy * Math.sin(rad) + cx;
  const ry = dx * Math.sin(rad) + dy * Math.cos(rad) + cy;

  const minX = Math.min(rect.x, rect.x + rect.width);
  const maxX = Math.max(rect.x, rect.x + rect.width);
  const minY = Math.min(rect.y, rect.y + rect.height);
  const maxY = Math.max(rect.y, rect.y + rect.height);

  return rx >= minX && rx <= maxX && ry >= minY && ry <= maxY;
}

export function getLayerBounds(layer: EditorLayer): Rect2D {
  return {
    x: layer.x,
    y: layer.y,
    width: layer.width,
    height: layer.height,
  };
}

export function hitTestLayers(layers: EditorLayer[], point: Point2D): EditorLayer | null {
  for (let i = layers.length - 1; i >= 0; i--) {
    const layer = layers[i];
    if (!layer.visible || layer.locked) continue;
    const bounds = getLayerBounds(layer);
    const pad = layer.type === 'path' ? Math.max(6, layer.strokeWidth / 2) : 4;
    const padded: Rect2D = {
      x: bounds.x - pad,
      y: bounds.y - pad,
      width: bounds.width + pad * 2,
      height: bounds.height + pad * 2,
    };
    if (pointInRotatedRect(point, padded, layer.rotation)) {
      return layer;
    }
  }
  return null;
}

export function getHandlePositions(rect: Rect2D, rotationDeg: number, rotateOffset = 26): Record<ResizeHandle, Point2D> {
  const cx = rect.x + rect.width / 2;
  const cy = rect.y + rect.height / 2;
  const rad = (rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const rotatePt = (px: number, py: number): Point2D => {
    const dx = px - cx;
    const dy = py - cy;
    return {
      x: cx + dx * cos - dy * sin,
      y: cy + dx * sin + dy * cos,
    };
  };

  const x1 = rect.x;
  const x2 = rect.x + rect.width;
  const xm = rect.x + rect.width / 2;
  const y1 = rect.y;
  const y2 = rect.y + rect.height;
  const ym = rect.y + rect.height / 2;

  return {
    nw: rotatePt(x1, y1),
    n: rotatePt(xm, y1),
    ne: rotatePt(x2, y1),
    e: rotatePt(x2, ym),
    se: rotatePt(x2, y2),
    s: rotatePt(xm, y2),
    sw: rotatePt(x1, y2),
    w: rotatePt(x1, ym),
    rotate: rotatePt(xm, y1 - rotateOffset),
  };
}

export function getResizeHandleAtPoint(
  point: Point2D,
  rect: Rect2D,
  rotationDeg: number,
  zoom: number
): ResizeHandle | null {
  const threshold = 9 / Math.max(0.25, zoom);
  const rotateOffset = 26 / Math.max(0.25, zoom);
  const handles = getHandlePositions(rect, rotationDeg, rotateOffset);
  const order: ResizeHandle[] = ['rotate', 'nw', 'ne', 'se', 'sw', 'n', 'e', 's', 'w'];
  for (const key of order) {
    const hp = handles[key];
    const dist = Math.hypot(point.x - hp.x, point.y - hp.y);
    if (dist <= threshold) {
      return key;
    }
  }
  return null;
}

export function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
  );
}

/**
 * Samples the dominant light/background color just outside a text bounding box
 * so replacing native or scanned text blends cleanly into paper/backgrounds.
 */
export function samplePatchColorFromPixels(
  pixels: Uint8ClampedArray,
  imgWidth: number,
  imgHeight: number,
  rect: Rect2D
): string {
  const samples: Array<[number, number, number]> = [];
  const x0 = Math.max(0, Math.floor(rect.x) - 3);
  const y0 = Math.max(0, Math.floor(rect.y) - 3);
  const x1 = Math.min(imgWidth - 1, Math.ceil(rect.x + rect.width) + 3);
  const y1 = Math.min(imgHeight - 1, Math.ceil(rect.y + rect.height) + 3);

  const pushSample = (px: number, py: number) => {
    const idx = (py * imgWidth + px) * 4;
    if (idx >= 0 && idx + 3 < pixels.length && pixels[idx + 3] > 20) {
      samples.push([pixels[idx], pixels[idx + 1], pixels[idx + 2]]);
    }
  };

  const stepX = Math.max(1, Math.floor((x1 - x0) / 10));
  for (let x = x0; x <= x1; x += stepX) {
    pushSample(x, y0);
    pushSample(x, y1);
  }
  const stepY = Math.max(1, Math.floor((y1 - y0) / 6));
  for (let y = y0; y <= y1; y += stepY) {
    pushSample(x0, y);
    pushSample(x1, y);
  }

  if (samples.length === 0) return '#ffffff';

  // Pick median luminance sample from perimeter so both dark headers and light paper sample accurately
  samples.sort((a, b) => a[0] + a[1] + a[2] - (b[0] + b[1] + b[2]));
  const pickIdx = Math.floor(samples.length * 0.5);
  const [r, g, b] = samples[pickIdx];
  return rgbToHex(r, g, b);
}

/**
 * Merges fragmented PDF text spans lying on the same horizontal baseline into coherent lines.
 */
export function mergeTextLineItems(items: PdfRawTextItem[]): PdfRawTextItem[] {
  const cleaned = items.filter((it) => it.text.trim().length > 0 && it.width > 0 && it.height > 0);
  if (cleaned.length === 0) return [];

  const sorted = [...cleaned].sort((a, b) => {
    const yDiff = a.y - b.y;
    if (Math.abs(yDiff) > Math.min(a.height, b.height) * 0.45) {
      return yDiff;
    }
    return a.x - b.x;
  });

  const merged: PdfRawTextItem[] = [];

  for (const item of sorted) {
    const prev = merged[merged.length - 1];
    if (!prev) {
      merged.push({ ...item });
      continue;
    }

    const baselineClose = Math.abs(prev.y - item.y) <= Math.max(4, prev.fontSize * 0.42);
    const fontClose = Math.abs(prev.fontSize - item.fontSize) <= Math.max(2, prev.fontSize * 0.25);
    const gap = item.x - (prev.x + prev.width);
    const horizontalClose = gap >= -prev.fontSize * 0.5 && gap <= prev.fontSize * 2.2;

    if (baselineClose && fontClose && horizontalClose) {
      const needsSpace = gap > prev.fontSize * 0.16 && !prev.text.endsWith(' ') && !item.text.startsWith(' ');
      prev.text = prev.text + (needsSpace ? ' ' : '') + item.text;
      const newRight = Math.max(prev.x + prev.width, item.x + item.width);
      prev.y = Math.min(prev.y, item.y);
      prev.height = Math.max(prev.height, item.height);
      prev.width = newRight - prev.x;
    } else {
      merged.push({ ...item });
    }
  }

  return merged;
}

export function reorderLayer(
  layers: EditorLayer[],
  layerId: string,
  direction: 'up' | 'down' | 'top' | 'bottom'
): EditorLayer[] {
  const index = layers.findIndex((l) => l.id === layerId);
  if (index === -1) return layers;
  const next = [...layers];
  const [item] = next.splice(index, 1);
  if (direction === 'up') {
    next.splice(Math.min(next.length, index + 1), 0, item);
  } else if (direction === 'down') {
    next.splice(Math.max(0, index - 1), 0, item);
  } else if (direction === 'top') {
    next.push(item);
  } else {
    next.unshift(item);
  }
  return next;
}

export function reorderPages(
  pages: EditorPage[],
  fromIndex: number,
  toIndex: number
): EditorPage[] {
  if (
    fromIndex < 0 ||
    fromIndex >= pages.length ||
    toIndex < 0 ||
    toIndex >= pages.length ||
    fromIndex === toIndex
  ) {
    return pages;
  }
  const next = [...pages];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export function buildCanvasFilterString(adj: ImageAdjustments): string {
  const effectiveBrightness = Math.max(0, adj.brightness + adj.exposure * 0.65);
  const parts: string[] = [
    `brightness(${effectiveBrightness.toFixed(0)}%)`,
    `contrast(${adj.contrast.toFixed(0)}%)`,
    `saturate(${adj.saturation.toFixed(0)}%)`,
  ];
  if (adj.hue !== 0) parts.push(`hue-rotate(${adj.hue}deg)`);
  if (adj.blur > 0) parts.push(`blur(${adj.blur}px)`);
  if (adj.grayscale) parts.push('grayscale(100%)');
  if (adj.sepia) parts.push('sepia(100%)');
  if (adj.invert) parts.push('invert(100%)');
  return parts.join(' ');
}

export function applyThresholdToImageData(data: Uint8ClampedArray, threshold: number): void {
  for (let i = 0; i < data.length; i += 4) {
    const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    const v = lum >= threshold ? 255 : 18;
    data[i] = v;
    data[i + 1] = v;
    data[i + 2] = v;
  }
}

export function createLayerId(prefix = 'layer'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}
