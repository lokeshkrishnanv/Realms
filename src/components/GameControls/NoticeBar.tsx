import { X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { RELEASE_NOTE, RELEASE_NOTE_CLOSED_GAME, releaseChanges, useGameStore } from '../../store/gameStore';
import { Button } from '../ui';

const STYLE = {
  error: { accent: 'border-l-bad', label: 'Not allowed', ms: 9000 },
  warning: { accent: 'border-l-warn', label: '', ms: 7000 },
  info: { accent: 'border-l-line-strong', label: '', ms: 5000 },
  success: { accent: 'border-l-good', label: '', ms: 5000 },
} as const;

/** True once the branded loader (index.html) has gone, so what appears next is seen and announced. */
function useLoaderGone(): boolean {
  const [gone, setGone] = useState(() => typeof document === 'undefined' || !document.getElementById('boot'));
  useEffect(() => {
    if (gone) return;
    const timer = window.setInterval(() => {
      if (!document.getElementById('boot')) setGone(true);
    }, 150);
    return () => window.clearInterval(timer);
  }, [gone]);
  return gone;
}

/**
 * What changed in a new rules release, for a returning player. It stays until
 * they close it: playing does not clear it, unlike the short notices below.
 */
function ReleaseNote() {
  const note = useGameStore((s) => s.releaseNote);
  const dismiss = useGameStore((s) => s.dismissReleaseNote);
  const setPage = useGameStore((s) => s.setPage);
  const shown = useLoaderGone();
  if (!note || !shown) return null;
  return (
    <section
      aria-labelledby="release-note-title"
      className="pointer-events-auto w-full max-w-[560px] animate-rise-in rounded-[5px] border border-l-[3px] border-line-strong border-l-accent bg-elev-2 px-4 py-3 text-sm text-fg shadow-[var(--shadow-2)]"
    >
      <h2 id="release-note-title" className="display text-base font-medium text-fg">
        {RELEASE_NOTE.title}
      </h2>
      <ul className="mt-1.5 list-disc space-y-1 pl-4 leading-snug text-fg-2 marker:text-fg-3">
        {releaseChanges(note.since).map((change) => (
          <li key={change}>{change}</li>
        ))}
      </ul>
      {note.closedOldGame && <p className="mt-2 leading-snug text-fg-2">{RELEASE_NOTE_CLOSED_GAME}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="primary" size="sm" onClick={dismiss}>
          Got it
        </Button>
        <Button
          size="sm"
          onClick={() => {
            dismiss();
            setPage('rules');
          }}
        >
          Read the rules
        </Button>
      </div>
    </section>
  );
}

/**
 * Notifications (illegal-move explanations, AI announcements) and the note
 * about new rules. Floats over the top of the board area so it never pushes
 * the layout.
 */
export function NoticeBar() {
  const notice = useGameStore((s) => s.notice);
  const dismiss = useGameStore((s) => s.dismissNotice);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => {
      if (useGameStore.getState().notice?.id === notice.id) dismiss();
    }, STYLE[notice.kind].ms);
    return () => clearTimeout(t);
  }, [notice, dismiss]);

  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 z-30 flex flex-col items-center gap-2 px-3" aria-live="polite">
      <ReleaseNote />
      {notice && (
        <div
          key={notice.id}
          role={notice.kind === 'error' ? 'alert' : 'status'}
          className={`pointer-events-auto flex max-w-[640px] animate-rise-in items-start gap-3 rounded-[5px] border border-l-[3px] border-line-strong bg-elev-2 px-3.5 py-2.5 text-sm text-fg shadow-[var(--shadow-2)] ${STYLE[notice.kind].accent}`}
        >
          <p className="leading-snug">
            {notice.kind === 'error' && <span className="font-medium text-bad">Illegal move. </span>}
            {notice.text}
          </p>
          <button
            type="button"
            aria-label="Dismiss"
            onClick={dismiss}
            className="-my-1 -mr-2 shrink-0 rounded-[3px] p-1.5 text-fg-3 transition-colors hover:bg-fg/[0.06] hover:text-fg"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </div>
      )}
    </div>
  );
}
