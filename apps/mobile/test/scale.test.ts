import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { scale } from '../src/design/paper-tokens';

function files(dir: string): string[] {
  return readdirSync(dir).flatMap(n => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(n) ? [p] : [];
  });
}

const src = files(join(__dirname, '../src'));
const find = (re: RegExp) => src.flatMap(f => [...readFileSync(f, 'utf8').matchAll(re)].map(m => `${f.split('/src/')[1]}: ${m[0]}`));

describe('colour direction', () => {
  it('uses no cyan-family colour', () => {
    expect(find(/#(35E6F5|00FBFF|00E5FF|D6F7FF|F4FCFF)[0-9A-Fa-f]{0,2}\b|rgba\(214,\s*247,\s*255/gi)).toEqual([]);
  });
  it('uses no mint, indigo or violet accent', () => {
    expect(find(/#(3DEBB0|7C9CFF|A58BFF)[0-9A-Fa-f]{0,2}\b/gi)).toEqual([]);
  });
  it('draws no icon lighter than the default weight', () => {
    expect(find(/<Icon\b[^>]*\bw=\{(?:[01](?:\.\d+)?|2(?:\.[0-4]\d*)?)\}/g)).toEqual([]);
  });
  it('puts no tile behind a leading icon', () => {
    expect(find(/tileMoved|tileAdded|IconTile/g)).toEqual([]);
  });
  it('uses amber only at full strength, because dark amber turns brown', () => {
    expect(find(/#FFB347[0-9A-Fa-f]{2}\b/gi)).toEqual([]);
  });
});

describe('type and corner scale', () => {
  it('uses only scale font sizes', () => {
    const off = find(/fontSize: ([0-9.]+)(?![0-9.*/])/g).filter(s => !(scale.fontSize as readonly number[]).includes(Number(s.split(': ').pop())));
    expect(off).toEqual([]);
  });
  it('uses only scale corner radii (marks under 7 pt are free)', () => {
    const off = find(/[bB]orderRadius: ([0-9.]+)(?![0-9.*/])/g)
      .filter(s => { const v = Number(s.split(': ').pop()); return v >= 7 && !(scale.radius as readonly number[]).includes(v); });
    expect(off).toEqual([]);
  });
});
