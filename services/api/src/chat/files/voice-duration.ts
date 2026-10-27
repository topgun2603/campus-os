/**
 * How long a voice note really is, read from its bytes. S3-OPS-04 (D18).
 *
 * 0060 stored the length "as the recorder measured it" - a claim, bounded by
 * a CHECK. A phone that lies (or a bug in one) put a ten-second clip in the
 * feed as five minutes, or the reverse. So the server reads the container
 * itself and ignores the claim. No decoder is involved: every format states
 * its length in headers or in the position of its last frame, and what is read
 * here is exactly that.
 *
 * Returns whole milliseconds, or null when the bytes are not a readable
 * recording of the type they claim - which the caller refuses, rather than
 * guess.
 */

export function measureVoiceMs(bytes: Buffer, contentType: string): number | null {
  try {
    let ms: number | null;
    switch (contentType) {
      case 'audio/mp4':
        ms = mp4(bytes);
        break;
      case 'audio/ogg':
        ms = ogg(bytes);
        break;
      case 'audio/webm':
        ms = webm(bytes);
        break;
      case 'audio/mpeg':
        ms = mp3(bytes);
        break;
      case 'audio/aac':
        ms = adts(bytes);
        break;
      default:
        return null;
    }
    if (ms === null || !Number.isFinite(ms) || ms <= 0) return null;
    return Math.max(1, Math.round(ms));
  } catch {
    return null;
  }
}

// ----------------------------------------------------------------- MP4 / M4A

/** moov > mvhd: timescale and duration. */
function mp4(b: Buffer): number | null {
  const mvhd = findBox(b, 0, b.length, ['moov', 'mvhd']);
  if (mvhd === null) return null;
  if (b[mvhd] === 1) {
    const timescale = b.readUInt32BE(mvhd + 20);
    const duration = Number(b.readBigUInt64BE(mvhd + 24));
    return timescale > 0 ? (duration / timescale) * 1000 : null;
  }
  const timescale = b.readUInt32BE(mvhd + 12);
  const duration = b.readUInt32BE(mvhd + 16);
  return timescale > 0 ? (duration / timescale) * 1000 : null;
}

/** The start of the payload of the box at the end of `path`, or null. */
function findBox(b: Buffer, start: number, end: number, path: string[]): number | null {
  let pos = start;
  while (pos + 8 <= end) {
    let size = b.readUInt32BE(pos);
    const type = b.toString('latin1', pos + 4, pos + 8);
    let header = 8;
    if (size === 1) {
      size = Number(b.readBigUInt64BE(pos + 8));
      header = 16;
    } else if (size === 0) {
      size = end - pos;
    }
    if (size < header || pos + size > end) return null;
    if (type === path[0]) {
      return path.length === 1
        ? pos + header
        : findBox(b, pos + header, pos + size, path.slice(1));
    }
    pos += size;
  }
  return null;
}

// ------------------------------------------------------------------- Ogg

/** The last page's granule position over the sample rate the headers state. */
function ogg(b: Buffer): number | null {
  let pos = 0;
  let rate = 0;
  let preSkip = 0;
  let lastGranule = -1n;
  let first = true;
  while (pos + 27 <= b.length) {
    if (b.toString('latin1', pos, pos + 4) !== 'OggS') {
      // Resynchronise on the next capture pattern rather than give up.
      const next = b.indexOf('OggS', pos + 1, 'latin1');
      if (next < 0) break;
      pos = next;
      continue;
    }
    const segments = b[pos + 26] ?? 0;
    if (pos + 27 + segments > b.length) break;
    let body = 0;
    for (let i = 0; i < segments; i++) body += b[pos + 27 + i] ?? 0;
    const dataAt = pos + 27 + segments;
    const granule = b.readBigInt64LE(pos + 6);
    if (first) {
      first = false;
      if (b.toString('latin1', dataAt, dataAt + 8) === 'OpusHead') {
        rate = 48000;
        preSkip = b.readUInt16LE(dataAt + 10);
      } else if (b.toString('latin1', dataAt, dataAt + 7) === '\x01vorbis') {
        rate = b.readUInt32LE(dataAt + 12);
      } else {
        return null;
      }
    }
    if (granule >= 0n) lastGranule = granule;
    pos = dataAt + body;
  }
  if (!rate || lastGranule < 0n) return null;
  const samples = Number(lastGranule) - preSkip;
  return samples > 0 ? (samples / rate) * 1000 : null;
}

// ------------------------------------------------------------------ WebM

const EBML = {
  segment: 0x18538067,
  info: 0x1549a966,
  timecodeScale: 0x2ad7b1,
  duration: 0x4489,
  cluster: 0x1f43b675,
  clusterTimecode: 0xe7,
  simpleBlock: 0xa3,
  blockGroup: 0xa0,
  block: 0xa1,
};
const DESCEND = new Set([EBML.segment, EBML.info, EBML.cluster, EBML.blockGroup]);

/**
 * Info's Duration when it is there; otherwise - a recorder that streamed the
 * file cannot write it - the latest block's time, which is where the recording
 * ends to within a frame.
 */
function webm(b: Buffer): number | null {
  let pos = 0;
  let scale = 1_000_000;
  let declared: number | null = null;
  let clusterAt = 0;
  let latest = -1;
  while (pos < b.length) {
    const id = readId(b, pos);
    if (!id) return null;
    const sz = readSize(b, pos + id.length);
    if (!sz) return null;
    const data = pos + id.length + sz.length;
    if (DESCEND.has(id.value)) {
      pos = data;
      continue;
    }
    if (sz.value === null) return null; // an unknown-size leaf cannot be skipped
    if (id.value === EBML.timecodeScale) scale = readUInt(b, data, sz.value);
    else if (id.value === EBML.duration) declared = readFloat(b, data, sz.value);
    else if (id.value === EBML.clusterTimecode) clusterAt = readUInt(b, data, sz.value);
    else if (id.value === EBML.simpleBlock || id.value === EBML.block) {
      const track = readSize(b, data);
      if (track && data + track.length + 2 <= b.length) {
        latest = Math.max(latest, clusterAt + b.readInt16BE(data + track.length));
      }
    }
    pos = data + sz.value;
  }
  if (declared !== null && declared > 0) return (declared * scale) / 1_000_000;
  return latest > 0 ? (latest * scale) / 1_000_000 : null;
}

function readId(b: Buffer, at: number): { value: number; length: number } | null {
  const first = b[at];
  if (first === undefined || first === 0) return null;
  const length = Math.clz32(first) - 23;
  if (length > 4 || at + length > b.length) return null;
  let value = 0;
  for (let i = 0; i < length; i++) value = value * 256 + (b[at + i] ?? 0);
  return { value, length };
}

/** A size VINT. `value` is null for "unknown size" (all ones). */
function readSize(b: Buffer, at: number): { value: number | null; length: number } | null {
  const first = b[at];
  if (first === undefined || first === 0) return null;
  const length = Math.clz32(first) - 23;
  if (at + length > b.length) return null;
  let value = first & (0xff >> length);
  let allOnes = value === 0xff >> length;
  for (let i = 1; i < length; i++) {
    const byte = b[at + i] ?? 0;
    value = value * 256 + byte;
    if (byte !== 0xff) allOnes = false;
  }
  return { value: allOnes ? null : value, length };
}

function readUInt(b: Buffer, at: number, length: number): number {
  let value = 0;
  for (let i = 0; i < length && at + i < b.length; i++) value = value * 256 + (b[at + i] ?? 0);
  return value;
}

function readFloat(b: Buffer, at: number, length: number): number | null {
  if (at + length > b.length) return null;
  if (length === 4) return b.readFloatBE(at);
  if (length === 8) return b.readDoubleBE(at);
  return null;
}

// ------------------------------------------------------------------- MP3

const MP3_BITRATES = {
  v1: [32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  v2: [8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
};
const MP3_RATES: Record<number, number[]> = {
  3: [44100, 48000, 32000], // MPEG 1
  2: [22050, 24000, 16000], // MPEG 2
  0: [11025, 12000, 8000], // MPEG 2.5
};

/** Layer III frames, walked one by one and summed. */
function mp3(b: Buffer): number | null {
  let pos = 0;
  if (b.toString('latin1', 0, 3) === 'ID3' && b.length >= 10) {
    pos =
      10 +
      (((b[6] ?? 0) & 0x7f) << 21) +
      (((b[7] ?? 0) & 0x7f) << 14) +
      (((b[8] ?? 0) & 0x7f) << 7) +
      ((b[9] ?? 0) & 0x7f);
  }
  let seconds = 0;
  let frames = 0;
  while (pos + 4 <= b.length) {
    const h = b.readUInt32BE(pos);
    const version = (h >>> 19) & 3; // 3 = MPEG1, 2 = MPEG2, 0 = MPEG2.5
    const layer = (h >>> 17) & 3; // 1 = Layer III
    const bitrateIndex = (h >>> 12) & 15;
    const rateIndex = (h >>> 10) & 3;
    const padding = (h >>> 9) & 1;
    if (
      h >>> 21 !== 0x7ff ||
      version === 1 ||
      layer !== 1 ||
      bitrateIndex === 0 ||
      bitrateIndex === 15 ||
      rateIndex === 3
    ) {
      pos++; // not a frame here: look for the next sync (tags, junk)
      continue;
    }
    const rate = MP3_RATES[version]?.[rateIndex];
    const kbps = (version === 3 ? MP3_BITRATES.v1 : MP3_BITRATES.v2)[bitrateIndex - 1];
    if (!rate || !kbps) {
      pos++;
      continue;
    }
    const samples = version === 3 ? 1152 : 576;
    const length = Math.floor(((samples / 8) * kbps * 1000) / rate) + padding;
    if (length < 4 || pos + length > b.length + 1) break;
    seconds += samples / rate;
    frames++;
    pos += length;
  }
  return frames >= 2 ? seconds * 1000 : null;
}

// ------------------------------------------------------------------ AAC (ADTS)

const ADTS_RATES = [
  96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350,
];

function adts(b: Buffer): number | null {
  let pos = 0;
  let seconds = 0;
  let frames = 0;
  while (pos + 7 <= b.length) {
    if (b[pos] !== 0xff || ((b[pos + 1] ?? 0) & 0xf6) !== 0xf0) {
      pos++;
      continue;
    }
    const rate = ADTS_RATES[((b[pos + 2] ?? 0) >> 2) & 15];
    const length =
      (((b[pos + 3] ?? 0) & 3) << 11) | ((b[pos + 4] ?? 0) << 3) | ((b[pos + 5] ?? 0) >> 5);
    const blocks = ((b[pos + 6] ?? 0) & 3) + 1;
    if (!rate || length < 7) {
      pos++;
      continue;
    }
    seconds += (1024 * blocks) / rate;
    frames++;
    pos += length;
  }
  return frames >= 2 ? seconds * 1000 : null;
}
