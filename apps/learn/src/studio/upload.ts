/**
 * The browser's half of a lesson upload (S4-PUB-06): read the film's length,
 * then send the file straight to the video service with progress.
 *
 * The file never passes through this site or the API: the upload address is
 * Mux's own, single use, and made for this site's origin (S3-OPS-01). A
 * <video> element reads the length because the API wants it before the bytes
 * exist (the library row is made first, ADR-0013); XMLHttpRequest sends the
 * file because fetch still cannot report upload progress.
 */

export const MAX_VIDEO_BYTES = 4 * 1024 ** 3;
const VIDEO_TYPES = /^video\/(mp4|quicktime|webm|x-matroska|x-m4v|mpeg|3gpp)$/;
const VIDEO_NAMES = /\.(mp4|mov|webm|mkv|m4v|mpeg|mpg|3gp)$/i;

export type FileProblem = 'type' | 'size';

/** Whether this looks like a video we can send, before reading a byte of it. */
export function checkVideoFile(file: { name: string; type: string; size: number }): FileProblem | null {
  if (!VIDEO_TYPES.test(file.type) && !VIDEO_NAMES.test(file.name)) return 'type';
  if (file.size > MAX_VIDEO_BYTES || file.size === 0) return 'size';
  return null;
}

/** A lesson title from a file name: "02_what-is-a-quadratic.mp4" -> "What is a quadratic". */
export function titleFromFile(name: string): string {
  const base = name
    .replace(/\.[^.]+$/, '')
    .replace(/^[\d\s._-]+/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return base ? base.charAt(0).toUpperCase() + base.slice(1, 200) : '';
}

/** The film's length in seconds, read by the browser's own player. Null when it cannot tell. */
export function probeDuration(file: File, timeoutMs = 15000): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    let settled = false;
    const done = (value: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(url);
      resolve(value);
    };
    const timer = setTimeout(() => done(null), timeoutMs);
    video.preload = 'metadata';
    video.muted = true;
    video.onloadedmetadata = () => done(Number.isFinite(video.duration) && video.duration > 0 ? video.duration : null);
    video.onerror = () => done(null);
    video.src = url;
  });
}

export type UploadEnd = 'sent' | 'failed' | 'offline' | 'aborted';

/**
 * PUTs the file to the upload address, reporting progress as a whole
 * percentage. Resolves (never rejects) with how it ended; `abort` stops it.
 */
export function sendFile(url: string, file: File, onProgress: (pct: number) => void): { done: Promise<UploadEnd>; abort: () => void } {
  const xhr = new XMLHttpRequest();
  const done = new Promise<UploadEnd>((resolve) => {
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && e.total > 0) onProgress(Math.min(99, Math.floor((e.loaded / e.total) * 100)));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(100);
        resolve('sent');
      } else resolve('failed');
    };
    xhr.onerror = () => resolve(typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'failed');
    xhr.onabort = () => resolve('aborted');
    xhr.open('PUT', url);
    xhr.setRequestHeader('content-type', file.type || 'application/octet-stream');
    xhr.send(file);
  });
  return { done, abort: () => xhr.abort() };
}
