import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PACK_DOWNLOAD_BYTES, PACK_FILES, PACK_ID, PACK_INSTALLED_BYTES, installProblem, megabytes } from '../src/voice/pack';

const spec = readFileSync(join(__dirname, '../../../docs/asr/SPIKE_AND_DECISIONS.md'), 'utf8');
const MODELS = 'https://github.com/dkaraush/tinyasr/raw/c2e03f26442ab2e4b9e14c3919a85eede2f86d84/models/';

/** The §5 table row of one download: compressed bytes and SHA-256, then unpacked bytes and SHA-256. */
function pinned(download: string) {
  const row = spec.split('\n').find(line => line.startsWith(`| \`${download}\` |`)) ?? '';
  const cells = row.split('|').map(cell => cell.trim().replace(/`/g, ''));
  const count = (cell: string | undefined) => Number(cell?.replace(/,/g, ''));
  return { url: cells[2], gzBytes: count(cells[3]), gzSha256: cells[4], bytes: count(cells[5]), sha256: cells[6] };
}

describe('voice pack list', () => {
  it('pins the model and the voice detector exactly as the spec does', () => {
    expect(PACK_ID).toBe('en-ru-uk');
    expect(PACK_FILES.map(file => file.name)).toEqual(['en-ru-uk.tzf', 'silero_vad.onnx']);
    for (const { name, ...file } of PACK_FILES) expect(file).toEqual(pinned(`${name}.gz`));
  });

  it('downloads only from the pinned upstream commit', () => {
    for (const file of PACK_FILES) expect(file.url).toBe(`${MODELS}${file.name}.gz`);
  });

  it('adds up to the sizes it states', () => {
    expect(PACK_DOWNLOAD_BYTES).toBe(35_337_796);
    expect(PACK_INSTALLED_BYTES).toBe(40_461_808);
    expect(PACK_FILES.reduce((sum, file) => sum + file.gzBytes, 0)).toBe(PACK_DOWNLOAD_BYTES);
    expect(PACK_FILES.reduce((sum, file) => sum + file.bytes, 0)).toBe(PACK_INSTALLED_BYTES);
  });
});

describe('voice pack copy', () => {
  it('states sizes in whole megabytes', () => {
    expect(megabytes(PACK_DOWNLOAD_BYTES)).toBe('35 MB');
    expect(megabytes(PACK_INSTALLED_BYTES)).toBe('40 MB');
  });

  it('gives each problem its own words', () => {
    const copy = ['E_NETWORK', 'E_METERED', 'E_CHECKSUM', 'E_SPACE', 'E_ENGINE'].map(installProblem);
    for (const line of copy) expect(line).toBeTruthy();
    expect(new Set(copy).size).toBe(copy.length);
  });

  it('says nothing when the person cancelled', () => {
    expect(installProblem('E_CANCELLED')).toBeNull();
  });
});
