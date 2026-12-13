/**
 * Notices when a newer version of Realms has been deployed while this tab
 * was open, and offers a reload.
 *
 * A tab left open across a deployment keeps running the old code, and the
 * parts it loads on demand (the Rules, Analysis and Test Lab pages, the 3D
 * board, the AI and simulation workers) are no longer on the server. A build
 * is identified by the file name of its main script: the name is a hash of
 * the content, so it changes exactly when the app's files do (and a redeploy
 * of unchanged code keeps every name). The build publishes that name in
 * version.json (vite.config.ts); the app compares it with the script it is
 * running once at start (a page brought back with Back or restored with the
 * last session can run old code from the browser's cache), whenever the tab is
 * shown again, every ten minutes while it stays in view, when the connection
 * comes back, and at once when a part fails to load.
 */
import { create } from 'zustand';

/** The file name of the script this page is running ('dev' when there is none, as in development and tests). */
function runningBuild(): string {
  if (typeof document === 'undefined') return 'dev';
  const src = document.querySelector('script[type="module"][src*="assets/"]')?.getAttribute('src');
  return src?.split('/').pop() || 'dev';
}

/** This build's id: the file name of its main script ('dev' outside production builds). */
export const BUILD_ID: string = runningBuild();

/** Dispatched on window when a part of the app (a worker, a page) fails to load: the app checks for a new version at once. */
export const LOAD_FAILURE_EVENT = 'realms:load-failure';

/** Tells the app that a part of it failed to load (see LOAD_FAILURE_EVENT). */
export function reportLoadFailure(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(LOAD_FAILURE_EVENT));
}

interface UpdateState {
  /** A newer version has been deployed. */
  available: boolean;
  /** The player closed the reload prompt (it stays closed until the next page load). */
  dismissed: boolean;
  dismiss(): void;
}

export const useUpdateStore = create<UpdateState>()((set) => ({
  available: false,
  dismissed: false,
  dismiss: () => set({ dismissed: true }),
}));

/** How often an open tab that is in view looks for a new version. */
export const CHECK_INTERVAL_MS = 10 * 60_000;
/** Checks closer together than this are skipped (focus and visibility events come in bursts). */
export const MIN_CHECK_GAP_MS = 30_000;
/** A check that gets no answer in this time is given up, so it cannot hold up the next ones. */
export const REQUEST_TIMEOUT_MS = 10_000;

let lastCheckAt = Number.NEGATIVE_INFINITY;
let pending: Promise<{ answered: boolean; build: string | null }> | null = null;

/**
 * What the server publishes now. `answered` is false when there was no answer
 * at all (offline, timed out): such a check does not count toward the gap
 * between checks. `build` is null when the answer was unusable.
 */
async function deployedBuild(fetchImpl: typeof fetch): Promise<{ answered: boolean; build: string | null }> {
  const controller = typeof AbortController === 'undefined' ? null : new AbortController();
  const timer = controller ? setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS) : undefined;
  try {
    const res = await fetchImpl(new URL('version.json', document.baseURI).href, {
      cache: 'no-store',
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (!res.ok) return { answered: true, build: null };
    const data: unknown = await res.json().catch(() => null);
    const build = (data as { build?: unknown } | null)?.build;
    return { answered: true, build: typeof build === 'string' && build !== '' ? build : null };
  } catch {
    return { answered: false, build: null };
  } finally {
    clearTimeout(timer);
  }
}

export interface CheckOptions {
  /** Check even if the last check was moments ago. */
  force?: boolean;
  now?: number;
  fetchImpl?: typeof fetch;
}

/** Reads version.json; returns true (and shows the reload prompt) when it names a different build. */
export async function checkForUpdate({
  force = false,
  now = Date.now(),
  fetchImpl = (input, init) => fetch(input, init),
}: CheckOptions = {}): Promise<boolean> {
  if (useUpdateStore.getState().available) return true;
  if (!pending) {
    if (!force && now - lastCheckAt < MIN_CHECK_GAP_MS) return false;
    const previous = lastCheckAt;
    lastCheckAt = now;
    pending = deployedBuild(fetchImpl)
      .then((result) => {
        // No answer: the next check (for example when the connection comes back) is not held back.
        if (!result.answered) lastCheckAt = previous;
        return result;
      })
      .finally(() => {
        pending = null;
      });
  }
  const { build } = await pending;
  if (build === null || build === BUILD_ID) return false;
  useUpdateStore.setState({ available: true });
  return true;
}

/** Starts looking for new versions (production builds only). Returns a function that stops it. */
export function watchForUpdates(): () => void {
  if (!import.meta.env.PROD || BUILD_ID === 'dev' || typeof window === 'undefined') return () => {};
  const check = () => {
    if (document.visibilityState === 'visible') void checkForUpdate();
  };
  // A page brought back from the browser's memory (back/forward, or a phone switching apps) runs its old code.
  const onPageShow = (e: PageTransitionEvent) => {
    if (e.persisted) check();
  };
  // A part of the app that fails to load, or a connection that comes back, is worth a check at once.
  const checkNow = () => void checkForUpdate({ force: true });
  document.addEventListener('visibilitychange', check);
  window.addEventListener('focus', check);
  window.addEventListener('online', checkNow);
  window.addEventListener('pageshow', onPageShow);
  window.addEventListener('vite:preloadError', checkNow);
  window.addEventListener(LOAD_FAILURE_EVENT, checkNow);
  const timer = window.setInterval(check, CHECK_INTERVAL_MS);
  // Once at start: a page opened with Back after its cache entry expired, or restored with the last
  // session, runs the old build from the browser's cache without fetching index.html again.
  check();
  return () => {
    document.removeEventListener('visibilitychange', check);
    window.removeEventListener('focus', check);
    window.removeEventListener('online', checkNow);
    window.removeEventListener('pageshow', onPageShow);
    window.removeEventListener('vite:preloadError', checkNow);
    window.removeEventListener(LOAD_FAILURE_EVENT, checkNow);
    window.clearInterval(timer);
  };
}

/**
 * Whether an error is a part of the app failing to load (Chrome, Firefox,
 * Safari and Vite word it differently). After a new deployment the files an
 * old tab asks for are gone; it also happens when the connection drops.
 */
export function isLoadFailure(error: unknown): boolean {
  const text = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  return /dynamically imported module|Importing a module script failed|Unable to preload CSS|ChunkLoadError|Loading chunk \S+ failed/i.test(text);
}

/** Reloads the page to get the new version (an object, so tests can stand in for it). */
export const reloader = { reload: (): void => location.reload() };

/** For tests: forget earlier checks and close the prompt. */
export function resetUpdateState(): void {
  lastCheckAt = Number.NEGATIVE_INFINITY;
  pending = null;
  useUpdateStore.setState({ available: false, dismissed: false });
}
