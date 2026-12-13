import { useEffect, useState } from 'react';
import { reportLoadFailure, useUpdateStore } from './updates';

type Cause = 'updated' | 'offline' | 'unknown';

/**
 * Why a part of the game could not be loaded: a new version was published
 * (the check found one), the browser is offline, or neither is known.
 */
function useLoadFailureCause(): Cause {
  const updated = useUpdateStore((s) => s.available);
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine !== false);
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    // Make sure a check for a new version runs now (the answer updates this message).
    reportLoadFailure();
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);
  if (updated) return 'updated';
  return online ? 'unknown' : 'offline';
}

const COPY = {
  page: {
    updated: {
      title: 'This page could not be loaded',
      text: 'Realms has been updated since this tab was opened. Reload to get the new version.',
    },
    offline: { title: 'This page could not be loaded', text: 'You seem to be offline. Reconnect, then reload.' },
    unknown: { title: 'This page could not be loaded', text: 'Check your internet connection, then reload.' },
  },
  app: {
    updated: {
      title: 'Realms has been updated',
      text: 'Part of the game could not be loaded because a new version was published while this tab was open. Reload to get the new version.',
    },
    offline: { title: 'Part of the game could not be loaded', text: 'You seem to be offline. Reconnect, then reload.' },
    unknown: { title: 'Part of the game could not be loaded', text: 'Check your internet connection, then reload.' },
  },
} as const;

/** Heading and advice for a part of the game that failed to load (a page, or the whole screen). */
export function LoadFailureMessage({ scope, titleClassName, textClassName }: { scope: 'page' | 'app'; titleClassName: string; textClassName: string }) {
  const copy = COPY[scope][useLoadFailureCause()];
  return (
    <>
      <h1 className={titleClassName}>{copy.title}</h1>
      <p className={textClassName}>{copy.text}</p>
    </>
  );
}
