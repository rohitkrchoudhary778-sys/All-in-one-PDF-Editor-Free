import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyThresholdToImageData,
  buildCanvasFilterString,
  clampZoom,
  computeFitZoom,
  hitTestLayers,
  mergeTextLineItems,
  pointInRotatedRect,
  reorderLayer,
  samplePatchColorFromPixels,
  screenToCanvas,
} from './documentMath';
import { DEFAULT_ADJUSTMENTS, type EditorLayer } from '../types/editor';

test('clampZoom and computeFitZoom bound values cleanly', () => {
  assert.equal(clampZoom(0.01), 0.15);
  assert.equal(clampZoom(10), 4.0);
  assert.equal(clampZoom(1.25), 1.25);
  const fit = computeFitZoom(1000, 2000, 1000, 1096, 48);
  assert.equal(fit, 0.5);
});

test('screenToCanvas transforms pointer coordinates accurately', () => {
  const pt = screenToCanvas(350, 250, { left: 150, top: 50 }, 2);
  assert.deepEqual(pt, { x: 100, y: 100 });
});

test('pointInRotatedRect handles rotated bounding boxes', () => {
  const rect = { x: 100, y: 100, width: 100, height: 20 };
  assert.equal(pointInRotatedRect({ x: 150, y: 110 }, rect, 0), true);
  // Rotate 90 degrees around center (150, 110): box becomes vertical 20x100
  assert.equal(pointInRotatedRect({ x: 150, y: 145 }, rect, 90), true);
  assert.equal(pointInRotatedRect({ x: 190, y: 110 }, rect, 90), false);
});

test('hitTestLayers respects top-most z-order, visibility, and lock state', () => {
  const layers: EditorLayer[] = [
    {
      id: 'l1',
      name: 'Bottom',
      type: 'shape',
      shapeKind: 'rect',
      x: 10,
      y: 10,
      width: 100,
      height: 100,
      rotation: 0,
      opacity: 1,
      visible: true,
      locked: false,
      fillColor: '#fff',
      strokeColor: '#000',
      strokeWidth: 1,
      cornerRadius: 0,
    },
    {
      id: 'l2',
      name: 'Top Locked',
      type: 'shape',
      shapeKind: 'rect',
      x: 20,
      y: 20,
      width: 80,
      height: 80,
      rotation: 0,
      opacity: 1,
      visible: true,
      locked: true,
      fillColor: '#fff',
      strokeColor: '#000',
      strokeWidth: 1,
      cornerRadius: 0,
    },
  ];
  const hit = hitTestLayers(layers, { x: 50, y: 50 });
  assert.equal(hit?.id, 'l1');
});

test('mergeTextLineItems combines adjacent spans on same baseline and splits distant lines', () => {
  const merged = mergeTextLineItems([
    { text: 'Invoice', x: 50, y: 100, width: 55, height: 18, fontSize: 16, fontFamily: 'sans' },
    { text: '#4092', x: 112, y: 101, width: 45, height: 18, fontSize: 16, fontFamily: 'sans' },
    { text: 'Total:', x: 50, y: 150, width: 40, height: 16, fontSize: 14, fontFamily: 'sans' },
  ]);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].text, 'Invoice #4092');
  assert.equal(merged[1].text, 'Total:');
});

test('samplePatchColorFromPixels samples surrounding paper color', () => {
  const w = 20;
  const h = 20;
  const pixels = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    pixels[i * 4] = 245;
    pixels[i * 4 + 1] = 242;
    pixels[i * 4 + 2] = 235;
    pixels[i * 4 + 3] = 255;
  }
  const hex = samplePatchColorFromPixels(pixels, w, h, { x: 5, y: 5, width: 8, height: 8 });
  assert.equal(hex, '#f5f2eb');

  // Dark banner sampling should remain dark rather than biasing bright
  const darkPixels = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    darkPixels[i * 4] = 20;
    darkPixels[i * 4 + 1] = 25;
    darkPixels[i * 4 + 2] = 35;
    darkPixels[i * 4 + 3] = 255;
  }
  const darkHex = samplePatchColorFromPixels(darkPixels, w, h, { x: 5, y: 5, width: 8, height: 8 });
  assert.equal(darkHex, '#141923');
});

test('reorderLayer moves layers up, down, top, and bottom', () => {
  const mk = (id: string): EditorLayer => ({
    id,
    name: id,
    type: 'shape',
    shapeKind: 'rect',
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
    fillColor: '#000',
    strokeColor: '#000',
    strokeWidth: 1,
    cornerRadius: 0,
  });
  const list = [mk('a'), mk('b'), mk('c')];
  assert.deepEqual(
    reorderLayer(list, 'a', 'up').map((l) => l.id),
    ['b', 'a', 'c']
  );
  assert.deepEqual(
    reorderLayer(list, 'c', 'bottom').map((l) => l.id),
    ['c', 'a', 'b']
  );
});

test('buildCanvasFilterString and threshold filter produce expected outputs', () => {
  const str = buildCanvasFilterString({
    ...DEFAULT_ADJUSTMENTS,
    brightness: 110,
    grayscale: true,
  });
  assert.ok(str.includes('brightness(110%)'));
  assert.ok(str.includes('grayscale(100%)'));

  const data = new Uint8ClampedArray([200, 200, 200, 255, 30, 30, 30, 255]);
  applyThresholdToImageData(data, 128);
  assert.equal(data[0], 255);
  assert.equal(data[4], 18);
});
