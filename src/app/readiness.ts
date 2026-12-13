/**
 * Readiness signals for the branded loader in index.html.
 *
 * The loader waits for real milestones - the app has mounted, the typefaces
 * are loaded and the first board has rendered - and reveals the interface as
 * soon as they are reached. There is no artificial delay.
 */
export type ReadyStep = 'app' | 'fonts' | 'board';

const sent = new Set<ReadyStep>();

export function markReady(step: ReadyStep): void {
  if (sent.has(step) || typeof window === 'undefined') return;
  sent.add(step);
  window.dispatchEvent(new CustomEvent('realms:ready', { detail: step }));
}

/** Report fonts as soon as the browser has them (or immediately if unsupported). */
export function trackFonts(): void {
  if (typeof document === 'undefined') return;
  const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
  if (!fonts) {
    markReady('fonts');
    return;
  }
  fonts.ready.then(
    () => markReady('fonts'),
    () => markReady('fonts'),
  );
}
