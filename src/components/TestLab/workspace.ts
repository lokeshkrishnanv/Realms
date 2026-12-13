/**
 * The Test Lab "workspace" is the column holding the run controls + results or
 * the spectator. Actions taken far down the page (Watch in the matches table,
 * View in run history) swap its content, so they bring its top into view.
 */
export const WORKSPACE_ID = 'lab-workspace';

export function revealWorkspace(): void {
  if (typeof window === 'undefined') return;
  // Wait for the new content to render before measuring.
  window.requestAnimationFrame(() => {
    const el = document.getElementById(WORKSPACE_ID);
    if (!el) return;
    const top = el.getBoundingClientRect().top;
    // Already comfortably visible (below the sticky top bar, in the upper half of the screen)?
    if (top >= 80 && top < window.innerHeight * 0.5) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  });
}

/**
 * A control that is about to disappear was used (Stop, Close, Watch...): once
 * the next view has rendered, give keyboard focus to the first of `ids` that
 * exists, instead of letting it fall back to the page.
 */
export function focusSoon(...ids: string[]): void {
  if (typeof window === 'undefined') return;
  window.requestAnimationFrame(() => {
    for (const id of ids) {
      const el = document.getElementById(id);
      if (el) {
        el.focus({ preventScroll: true });
        return;
      }
    }
  });
}

/** Ids of the elements focusSoon() hands focus to. */
export const FOCUS_IDS = {
  runButton: 'lab-run-button',
  reportTitle: 'lab-report-title',
  reportEmpty: 'lab-report-empty',
  spectatorPlay: 'lab-spectator-play',
  spectatorStart: 'lab-spectator-start',
  spectatorNew: 'lab-spectator-new-match',
} as const;
