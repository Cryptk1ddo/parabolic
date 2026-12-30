/** The voice pack: what is downloaded, from where, and what the app says about it (SPIKE_AND_DECISIONS §5). */

import type { PackFile } from '../../modules/parabolic-asr/src';

export const PACK_ID = 'en-ru-uk';

const MODELS = 'https://github.com/dkaraush/tinyasr/raw/c2e03f26442ab2e4b9e14c3919a85eede2f86d84/models/';

// The native installer refuses other names, and enables nothing whose size or hash differs.
export const PACK_FILES: PackFile[] = [
  {
    name: 'en-ru-uk.tzf',
    url: `${MODELS}en-ru-uk.tzf.gz`,
    gzBytes: 33_400_935,
    gzSha256: '5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53',
    bytes: 38_257_705,
    sha256: '78ab8bfdf294829dcc804ec9403283bb9ce4e69483ea59812c49ea5934b7ee69',
  },
  {
    name: 'silero_vad.onnx',
    url: `${MODELS}silero_vad.onnx.gz`,
    gzBytes: 1_936_861,
    gzSha256: '4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13',
    bytes: 2_204_103,
    sha256: 'f6f4407b41e05e277e7f5cfd9b9ae957b1dfe763c6076a934734c0b448e09b31',
  },
];

export const PACK_DOWNLOAD_BYTES = 35_337_796;
export const PACK_INSTALLED_BYTES = 40_461_808;

export const megabytes = (bytes: number): string => `${Math.round(bytes / 1_000_000)} MB`;

/** What to say when installing, importing or deleting fails. null when the person cancelled: nothing went wrong. */
export const installProblem = (code: string): string | null => {
  switch (code) {
    case 'E_CANCELLED': return null;
    case 'E_NETWORK': return 'The download stopped. Check your connection and try again.';
    case 'E_METERED': return 'You’re not on Wi-Fi. Connect to Wi-Fi, or use mobile data for this download.';
    case 'E_CHECKSUM': return 'The files didn’t match the voice pack. Try again.';
    case 'E_SPACE': return 'Not enough space. Free up 80 MB and try again.';
    default: return 'Couldn’t change the voice pack. Try again.';
  }
};
