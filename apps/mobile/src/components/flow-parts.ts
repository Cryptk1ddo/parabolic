/** Runs of digits and literal text, so a formatted clock or date can roll only its numbers. */
export type FlowPart =
  | { kind: 'num'; value: number; digits: number }
  | { kind: 'text'; value: string };

/** Split "Today · 14:30–15:00" or "18–20" into numbers (with their written width) and the punctuation between them. */
export function flowParts(text: string): FlowPart[] {
  const out: FlowPart[] = [];
  const re = /(\d+)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push({ kind: 'text', value: text.slice(last, m.index) });
    const raw = m[1]!;
    out.push({ kind: 'num', value: Number(raw), digits: raw.length });
    last = m.index + raw.length;
  }
  if (last < text.length) out.push({ kind: 'text', value: text.slice(last) });
  if (!out.length) out.push({ kind: 'text', value: text });
  return out;
}
