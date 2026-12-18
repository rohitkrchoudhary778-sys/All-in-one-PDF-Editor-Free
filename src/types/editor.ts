export type EditorTool =
  | 'select'
  | 'pan'
  | 'text'
  | 'brush'
  | 'highlighter'
  | 'patch'
  | 'clone'
  | 'shape'
  | 'redact'
  | 'signature'
  | 'crop';

export type ShapeKind = 'rect' | 'rounded' | 'ellipse' | 'line' | 'arrow';

export type PageSourceType = 'pdf-text' | 'pdf-scanned' | 'image' | 'blank';

export type WorkspaceMode = '2d' | '3d';

export interface ImageAdjustments {
  brightness: number; // 0..200, default 100
  contrast: number; // 0..200, default 100
  saturation: number; // 0..200, default 100
  exposure: number; // -100..100, default 0
  hue: number; // -180..180, default 0
  blur: number; // 0..20, default 0
  grayscale: boolean;
  sepia: boolean;
  invert: boolean;
  thresholdEnabled: boolean;
  thresholdValue: number; // 0..255, default 145
}

export const DEFAULT_ADJUSTMENTS: ImageAdjustments = {
  brightness: 100,
  contrast: 100,
  saturation: 100,
  exposure: 0,
  hue: 0,
  blur: 0,
  grayscale: false,
  sepia: false,
  invert: false,
  thresholdEnabled: false,
  thresholdValue: 145,
};

export interface BaseLayer {
  id: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number; // degrees
  opacity: number; // 0..1
  visible: boolean;
  locked: boolean;
}

export interface TextLayer extends BaseLayer {
  type: 'text';
  text: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: 'normal' | 'bold';
  fontStyle: 'normal' | 'italic';
  underline: boolean;
  color: string;
  backgroundColor: string; // 'transparent' or hex color patch
  padding: number;
  textAlign: 'left' | 'center' | 'right';
  lineHeight: number;
  letterSpacing: number;
  isScannedReplacement?: boolean;
}

export interface ShapeLayer extends BaseLayer {
  type: 'shape';
  shapeKind: ShapeKind | 'redact';
  fillColor: string;
  strokeColor: string;
  strokeWidth: number;
  cornerRadius: number;
}

export interface PathPoint {
  x: number;
  y: number;
}

export interface PathLayer extends BaseLayer {
  type: 'path';
  toolKind: 'brush' | 'highlighter' | 'patch';
  points: PathPoint[];
  strokeColor: string;
  strokeWidth: number;
}

export interface ImageLayer extends BaseLayer {
  type: 'image';
  src: string;
  blendMode: GlobalCompositeOperation;
}

export type EditorLayer = TextLayer | ShapeLayer | PathLayer | ImageLayer;

export interface EditorPage {
  id: string;
  name: string;
  width: number;
  height: number;
  sourceType: PageSourceType;
  backgroundColor: string;
  baseImageDataUrl: string | null;
  adjustments: ImageAdjustments;
  layers: EditorLayer[];
}

export interface Point2D {
  x: number;
  y: number;
}

export interface Rect2D {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type ResizeHandle =
  | 'nw'
  | 'n'
  | 'ne'
  | 'e'
  | 'se'
  | 's'
  | 'sw'
  | 'w'
  | 'rotate';

export interface PdfRawTextItem {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
  fontFamily: string;
}

export interface ThreeStageSettings {
  layout: 'stack' | 'spread' | 'carousel' | 'flat';
  lighting: 'daylight' | 'editorial' | 'darkroom';
  finish: 'matte' | 'satin' | 'aluminum';
  explodedGap: number; // 0..1
}
