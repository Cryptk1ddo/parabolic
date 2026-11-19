/**
 * Open heights for each modal route, matching the previous formSheet
 * `sheetAllowedDetents`. A closed detent (`0`) is always added in front by `Sheet`.
 */
const ROUTES: { test: (path: string) => boolean; open: [`${number}%`, `${number}%`] }[] = [
  { test: p => p.startsWith('/task-done'), open: ['50%', '100%'] },
  { test: p => p.startsWith('/task-edit'), open: ['90%', '100%'] },
  { test: p => p.startsWith('/task'), open: ['70%', '100%'] },
  { test: p => p.startsWith('/deadline-conflict'), open: ['75%', '100%'] },
  { test: p => p.startsWith('/weather-city'), open: ['75%', '100%'] },
  { test: p => p.startsWith('/calendar-event'), open: ['75%', '100%'] },
  { test: p => p.startsWith('/capture'), open: ['75%', '100%'] },
  { test: p => p.startsWith('/check-in'), open: ['85%', '100%'] },
  { test: p => p.startsWith('/delegate-brief'), open: ['85%', '100%'] },
  { test: p => p.startsWith('/holding/decision'), open: ['90%', '100%'] },
  { test: p => p.startsWith('/goal-new'), open: ['90%', '100%'] },
  { test: p => p.startsWith('/plan'), open: ['90%', '100%'] },
  { test: p => p.startsWith('/event'), open: ['90%', '100%'] },
];

/** The two open snap points for a modal route, e.g. `['70%', '100%']`. */
export function sheetOpenDetents(path: string): [`${number}%`, `${number}%`] {
  return ROUTES.find(r => r.test(path))?.open ?? ['90%', '100%'];
}
