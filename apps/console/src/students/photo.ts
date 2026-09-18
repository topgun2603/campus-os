/**
 * Shrinking a photograph before it is uploaded.
 *
 * A school photograph is printed at 35x45mm and shown on screen at 72x88
 * pixels. What arrives from a phone, a scanner or an image generator is four
 * thousand pixels wide and several megabytes, and uploading that is slow on a
 * school's connection, expensive in the bucket, and refused outright once it
 * crosses the server's limit - which is how "The record saved, but the
 * photograph did not upload" happened to a perfectly ordinary PNG.
 *
 * Raising the limit alone would not have fixed it. It would have moved the
 * failure to the next larger file and made every roster slower to paint, since
 * the console serves these images to draw a 40px avatar.
 */

/** The longest edge worth keeping. Twice what the largest view draws. */
export const MAX_EDGE = 1200;

/** Where the server stops accepting, mirrored so a refusal is rare and early. */
export const MAX_BYTES = 5 * 1024 * 1024;

/** Comfortably under the cap, with room for the multipart envelope. */
const TARGET_BYTES = 900 * 1024;

export interface Shrunk {
  file: File;
  /** What it was, so a screen can say "4.2 MB → 180 KB" rather than nothing. */
  from: number;
  to: number;
}

/**
 * Whether a file needs touching at all.
 *
 * A photograph already small enough is passed through untouched rather than
 * re-encoded: every re-encode of a JPEG loses a little, and doing it for no
 * reason is a quiet downgrade of the school's own image.
 */
export function needsShrinking(file: { size: number; type: string }, width = 0, height = 0): boolean {
  if (file.size > TARGET_BYTES) return true;
  return Math.max(width, height) > MAX_EDGE;
}

/** The size to draw at, keeping the aspect ratio and never enlarging. */
export function fit(width: number, height: number, maxEdge = MAX_EDGE): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= maxEdge) return { width, height };
  const scale = maxEdge / longest;
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

/**
 * Re-encodes an image to something worth uploading.
 *
 * JPEG rather than the original format, and on a white background, because a
 * PNG of a face is several times the size of the same face as a JPEG and the
 * transparency it might carry has nowhere to go on a printed register. Quality
 * steps down until the result is under target rather than being guessed once:
 * a busy photograph and a plain studio one compress nothing alike, and a fixed
 * quality either bloats the second or ruins the first.
 *
 * Returns the original untouched if anything here is unavailable - an older
 * browser, a blocked canvas, an image the decoder will not take. The upload
 * then either succeeds or is refused by the server with a sentence, which is
 * a better outcome than a photograph this function silently dropped.
 */
export async function shrinkPhoto(file: File): Promise<Shrunk> {
  const unchanged: Shrunk = { file, from: file.size, to: file.size };

  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return unchanged;

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return unchanged;
  }

  try {
    if (!needsShrinking(file, bitmap.width, bitmap.height)) return unchanged;

    const size = fit(bitmap.width, bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;

    const context = canvas.getContext('2d');
    if (!context) return unchanged;
    // White first: a transparent PNG drawn straight onto a fresh canvas and
    // encoded as JPEG comes out with a black background, which on a face is
    // unmistakable and horrible.
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, size.width, size.height);
    context.drawImage(bitmap, 0, 0, size.width, size.height);

    for (const quality of [0.85, 0.75, 0.65, 0.5]) {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', quality),
      );
      if (!blob) return unchanged;
      if (blob.size <= TARGET_BYTES || quality === 0.5) {
        // Named .jpg to match what it now is. A file called .png that holds
        // JPEG bytes is the sort of thing that confuses somebody a year later.
        const name = file.name.replace(/\.[^.]+$/, '') + '.jpg';
        return {
          file: new File([blob], name, { type: 'image/jpeg', lastModified: Date.now() }),
          from: file.size,
          to: blob.size,
        };
      }
    }
    return unchanged;
  } finally {
    bitmap.close();
  }
}

/** "4.2 MB", for telling somebody what happened to their file. */
export function readableSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
