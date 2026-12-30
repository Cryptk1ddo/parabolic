/**
 * Matches the words a person said to a task title. Speech recognition gets endings and single letters wrong, so words are
 * compared by edit distance after Russian endings are dropped. A close call is returned as candidates, never guessed.
 */
export type Match<T> = { kind: 'one'; item: T } | { kind: 'some'; items: T[] } | { kind: 'none' };

const SURE = 0.85;
const LEAD = 0.15;
const POSSIBLE = 0.6;
const ARTICLES = new Set(['the', 'a', 'an', 'my']);
/** Longest first, so the longest matching ending is the one removed. */
const ENDINGS = ('иями ями ами ого его ому ему ыми ими иях ах ях ов ев ей ом ем ой ый ий ая яя ое ее ую юю ые ие ам ям ' +
  'ы и а я о е у ю ь').split(' ').sort((a, b) => b.length - a.length);

function stem(word: string): string {
  if (word.length <= 4 || !/^[а-я]+$/.test(word)) return word;
  const ending = ENDINGS.find(e => word.endsWith(e));
  return ending ? word.slice(0, -ending.length) : word;
}

/** A word is compared by its stem but weighted by the length it had when said. */
interface Word { stem: string; length: number }

const normalise = (s: string): Word[] =>
  s.normalize('NFC').toLowerCase().replace(/ё/g, 'е').split(/[^\p{L}\p{N}]+/u).filter(w => w && !ARTICLES.has(w))
    .map(w => ({ stem: stem(w), length: w.length }));
const stems = (words: Word[]) => words.map(w => w.stem).join(' ');

export function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      // Both rows have b.length + 1 cells up to the column being read.
      next.push(Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)));
    }
    row = next;
  }
  return row[b.length]!; // the last cell always exists
}

/** How much of `a` is found in `b`: each word's best similarity, weighted by its length. */
function cover(a: Word[], b: Word[]): number {
  let found = 0;
  let total = 0;
  for (const x of a) {
    found += x.length * Math.max(0, ...b.map(y => 1 - distance(x.stem, y.stem) / Math.max(x.stem.length, y.stem.length)));
    total += x.length;
  }
  return total ? found / total : 0;
}

const score = (spoken: Word[], title: Word[]) => 0.7 * cover(spoken, title) + 0.3 * cover(title, spoken);

export function titleScore(spoken: string, title: string): number {
  return score(normalise(spoken), normalise(title));
}

export function matchTitle<T extends { title: string }>(spoken: string, items: T[]): Match<T> {
  const said = normalise(spoken);
  if (!said.length) return { kind: 'none' };
  const scored = items.map(item => {
    const words = normalise(item.title);
    return { item, same: stems(words) === stems(said), score: score(said, words) };
  });
  const same = scored.filter(s => s.same);
  const [only] = same;
  if (only) return same.length === 1 ? { kind: 'one', item: only.item } : { kind: 'some', items: same.slice(0, 3).map(s => s.item) };

  const ranked = scored.filter(s => s.score >= POSSIBLE).sort((a, b) => b.score - a.score);
  const [best] = ranked;
  if (!best) return { kind: 'none' };
  // The runner-up may be under the candidate bar and still be too close.
  const second = Math.max(0, ...scored.filter(s => s !== best).map(s => s.score));
  if (best.score >= SURE && best.score - second >= LEAD) return { kind: 'one', item: best.item };
  return { kind: 'some', items: ranked.slice(0, 3).map(s => s.item) };
}
