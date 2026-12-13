import { RefreshCw, X } from 'lucide-react';
import { Button } from '../components/ui';
import { reloader, useUpdateStore } from './updates';

/**
 * Offers a reload when a newer version of Realms has been deployed while
 * this tab was open (see updates.ts). The current game is saved after every
 * move, so reloading continues it on the new version (unless the new version
 * brings new rules: see RULES_RELEASE in the game store).
 */
export function UpdatePrompt() {
  const show = useUpdateStore((s) => s.available && !s.dismissed);
  const dismiss = useUpdateStore((s) => s.dismiss);
  return (
    <>
      {/* Phones: room at the end of the page, so the prompt never hides the last controls. */}
      {show && <div aria-hidden className="h-20 sm:hidden" />}
      {/* The live region stays mounted so the prompt is announced when it appears. */}
      <div className="pointer-events-none fixed inset-x-3 bottom-3 z-40 flex justify-center sm:inset-x-auto sm:right-4 sm:bottom-4" aria-live="polite">
        {show && (
          <div
            role="status"
            className="pointer-events-auto flex max-w-[460px] animate-rise-in items-center gap-3 rounded-[5px] border border-l-[3px] border-line-strong border-l-accent bg-elev-2 py-2 pr-1.5 pl-3.5 text-sm text-fg shadow-[var(--shadow-2)]"
          >
            <p className="leading-snug">A new version of Realms is available.</p>
            <Button variant="primary" size="sm" icon={RefreshCw} onClick={() => reloader.reload()}>
              Reload
            </Button>
            <button
              type="button"
              aria-label="Dismiss"
              onClick={dismiss}
              className="shrink-0 rounded-[3px] p-2 text-fg-3 transition-colors hover:bg-fg/[0.06] hover:text-fg"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          </div>
        )}
      </div>
    </>
  );
}
