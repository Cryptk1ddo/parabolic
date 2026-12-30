/** The morph dial's geometry and timing. No react-native imports: tests run it in Node. */

export const ROW_H = 60;
export const ROW_GAP = 4;
export const LIST_GAP = 20; // between the lowest row and the pill

export const listHeight = (rows: number) => rows * ROW_H + Math.max(0, rows - 1) * ROW_GAP;

/**
 * How far below its place a row's disk starts, so that it sits on the button's centre. `order` counts from the thumb
 * (0 is the lowest row). Only downwards: the disks already share the button's column.
 */
export const diskDrop = (order: number, fab: number) => fab / 2 + LIST_GAP + ROW_H / 2 + order * (ROW_H + ROW_GAP);

/** The nearest row leaves the button first. */
export const openDelay = (order: number, stepMs: number) => order * stepMs;
