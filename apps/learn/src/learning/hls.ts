/**
 * HLS in a browser that cannot play it natively, as the console's player
 * does it (apps/console/src/lms/hls.ts).
 *
 * Mux serves HLS. Safari plays an .m3u8 in a <video> on its own; Chrome, Edge
 * and Firefox do not, and hls.js feeds the same stream to the element through
 * Media Source Extensions, so the element, its captions, the keys and the
 * progress are the same on both paths. hls.js is loaded only when a lesson
 * needs it.
 */
export interface HlsErrorData {
  fatal: boolean;
  type: string;
}

export interface HlsInstance {
  loadSource(url: string): void;
  attachMedia(element: HTMLMediaElement): void;
  recoverMediaError(): void;
  destroy(): void;
  on(event: string, handler: (event: string, data: HlsErrorData) => void): void;
  subtitleTrack: number;
  subtitleDisplay: boolean;
  readonly subtitleTracks: readonly unknown[];
}

export interface HlsLib {
  new (config?: Record<string, unknown>): HlsInstance;
  isSupported(): boolean;
  Events: { ERROR: string; SUBTITLE_TRACKS_UPDATED: string };
  ErrorTypes: { MEDIA_ERROR: string };
}

/** hls.js ships a UMD build: a bundler gives the class as `default`, Node the module around it. */
export async function loadHls(): Promise<HlsLib> {
  const mod: unknown = await import('hls.js');
  const first = (mod as { default: unknown }).default;
  const inner = (first as { default?: unknown } | null)?.default;
  return (typeof first === 'function' ? first : inner) as HlsLib;
}

/** Whether this browser plays an HLS stream in a <video> without help. */
export function canPlayHls(): boolean {
  if (typeof document === 'undefined') return false;
  return document.createElement('video').canPlayType('application/vnd.apple.mpegurl') !== '';
}

/**
 * Whether this browser can feed a stream through Media Source Extensions,
 * which is what hls.js needs. Where it can, hls.js is used even if the
 * browser also claims native HLS: current Chrome answers canPlayType for HLS
 * yet fails some signed Mux streams on its own (S4-WEB-22). Older iOS Safari
 * has no MSE and plays HLS natively.
 */
export function hasMediaSource(): boolean {
  return typeof window !== 'undefined' && ('MediaSource' in window || 'ManagedMediaSource' in window);
}

/** Whether a Mux stream should go through hls.js rather than the element's own player. */
export function preferHlsJs(): boolean {
  return hasMediaSource() || !canPlayHls();
}
