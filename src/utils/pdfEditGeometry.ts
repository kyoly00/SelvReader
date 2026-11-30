import type { NormalizedRect } from './db';

export const DEFAULT_PDF_FONT_SIZE = 15;
export const MIN_PDF_FONT_SIZE = 4;
export const MAX_PDF_FONT_SIZE = 144;
export const PDF_TEXT_LINE_HEIGHT = 1.25;
export const FULL_IMAGE_CROP: NormalizedRect = { x: 0, y: 0, width: 1, height: 1 };

export function pdfFontSize(value: number | undefined, fallback = DEFAULT_PDF_FONT_SIZE) {
  return value !== undefined && Number.isFinite(value)
    ? Math.min(MAX_PDF_FONT_SIZE, Math.max(MIN_PDF_FONT_SIZE, Math.round(value * 10) / 10))
    : fallback;
}

export function textBoxHeight(bounds: { y: number; height: number }, size: number, pageHeight: number) {
  if (pageHeight <= 0) return bounds.height;
  return Math.min(1 - bounds.y, Math.max(bounds.height, Math.ceil(size * PDF_TEXT_LINE_HEIGHT) / pageHeight));
}

export function containImage(width: number, height: number, aspect: number) {
  const fittedWidth = Math.min(width, height * aspect);
  const fittedHeight = fittedWidth / aspect;
  return { x: (width - fittedWidth) / 2, y: (height - fittedHeight) / 2, width: fittedWidth, height: fittedHeight };
}
