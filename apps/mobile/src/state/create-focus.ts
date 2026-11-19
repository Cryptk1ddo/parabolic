/**
 * The create-focus camera: while a draft is being named, the grid is scrolled (and zoomed if it must)
 * so the stack is keyboard, then the sheet flush on top of it, then the draft a little above the sheet.
 * Pure, and a worklet, so the Day page can follow the keyboard on the UI thread.
 */
export const FOCUS_GAP = 16;
export const ZOOM_MIN = 0.6;
export const ZOOM_MAX = 3.2;
/** Portrait expanded Quick Create sheet, until onLayout measures it. */
export const SHEET_PORTRAIT_EXPANDED = 220;
/** Landscape one-row composer. */
export const SHEET_LANDSCAPE = 56;

export interface CreateFocusInput {
  startMin: number;
  endMin: number;
  currentZoom: number;
  perMinute: number;
  gridTop: number;
  windowHeight: number;
  keyboardHeight: number;
  sheetHeight: number;
  dayMin: number;
  zoomMin: number;
  zoomMax: number;
  gap: number;
}

export interface CreateFocusCamera {
  zoom: number;
  scroll: number;
}

/**
 * Zoom and scroll that put the draft just above the sheet. Zooms out only when the block cannot
 * fit in the space left above the sheet; never zooms in. Scroll is never negative.
 */
export function createFocusCamera(input: CreateFocusInput): CreateFocusCamera {
  'worklet';
  const zoomMin = input.zoomMin;
  const zoomMax = input.zoomMax;
  const gap = input.gap;
  const viewportTop = input.gridTop;
  const viewportBottom = input.windowHeight - Math.max(0, input.keyboardHeight) - Math.max(0, input.sheetHeight);
  const visibleH = Math.max(1, viewportBottom - viewportTop);
  const dur = Math.max(1, input.endMin - input.startMin);
  let zoom = input.currentZoom;
  if (dur * input.perMinute * zoom + gap > visibleH) {
    zoom = Math.max(zoomMin, Math.min(zoomMax, (visibleH - gap) / (dur * input.perMinute)));
  }
  // Put the end of the block `gap` above the sheet.
  let scroll = input.endMin * input.perMinute * zoom + input.gridTop + gap - viewportBottom;
  const startY = input.startMin * input.perMinute * zoom - scroll + input.gridTop;
  if (startY < viewportTop) {
    scroll = input.startMin * input.perMinute * zoom;
  }
  return { zoom, scroll: Math.max(0, scroll) };
}

/**
 * Minute a FAB "Add an event" tap aims at: the next half hour on today, or 09:00 on another day,
 * kept inside the day so a one-hour draft still fits.
 */
export function fabTapMinute(nowMin: number, dayMin: number, isToday: boolean): number {
  const len = 60;
  if (!isToday) return Math.max(0, Math.min(dayMin - len, 9 * 60));
  const next = Math.ceil((nowMin + 1) / 30) * 30;
  return Math.max(0, Math.min(dayMin - len, next));
}

type QuickCreateKind = 'event' | 'task';
type QuickCreateListener = (kind: QuickCreateKind) => void;

let pendingQuickCreate: QuickCreateKind | null = null;
const quickCreateListeners = new Set<QuickCreateListener>();

/** Ask the Day page to open a draft; goes through even if the page is not mounted yet. */
export function requestQuickCreate(kind: QuickCreateKind = 'event'): void {
  pendingQuickCreate = kind;
  for (const listen of quickCreateListeners) listen(kind);
}

export function consumeQuickCreate(): void {
  pendingQuickCreate = null;
}

/** The Day page registers here to hear FAB (and any other) create requests. */
export function subscribeQuickCreate(listen: QuickCreateListener): () => void {
  quickCreateListeners.add(listen);
  if (pendingQuickCreate) listen(pendingQuickCreate);
  return () => { quickCreateListeners.delete(listen); };
}
