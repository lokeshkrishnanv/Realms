/**
 * Detects whether this device can run the 3D board (WebGL). Checked once.
 */
let cached: boolean | null = null;

export function hasWebGL(): boolean {
  if (cached !== null) return cached;
  try {
    if (typeof window === 'undefined' || typeof document === 'undefined') return (cached = false);
    // jsdom (unit tests) has no WebGL; avoid its "not implemented" noise.
    if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) return (cached = false);
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    cached = !!gl;
    (gl as WebGLRenderingContext | null)?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    cached = false;
  }
  return cached;
}
