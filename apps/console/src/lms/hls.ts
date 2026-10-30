/**
 * HLS in a browser that cannot play it natively (S3-WEB-13).
 *
 * Mux serves HLS. Safari plays an .m3u8 in a <video> on its own; Chrome, Edge
 * and Firefox do not, and hls.js feeds the same stream to the element through
 * Media Source Extensions. So the element, its caption track, the keyboard
 * shortcuts and the progress saving are the same on both paths: only how the
 * stream reaches the element differs.
 *
 * hls.js is loaded when a lesson needs it, so a browser that plays HLS natively
 * - or a lesson that is not a Mux stream - never downloads it.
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
}

export interface HlsLib {
  new (config?: Record<string, unknown>): HlsInstance;
  isSupported(): boolean;
  Events: { ERROR: string };
  ErrorTypes: { MEDIA_ERROR: string };
}

export type HlsLoader = () => Promise<HlsLib>;

/**
 * hls.js ships a UMD build, so what `default` holds depends on the loader that
 * imported it (a bundler gives the class, Node gives the module object around
 * it). Either way the class is what is returned.
 */
export const loadHlsJs: HlsLoader = async () => {
  const mod: unknown = await import('hls.js');
  const first = (mod as { default: unknown }).default;
  const inner = (first as { default?: unknown } | null)?.default;
  return (typeof first === 'function' ? first : inner) as HlsLib;
};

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
