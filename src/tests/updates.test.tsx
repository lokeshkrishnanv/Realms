// @vitest-environment jsdom
/**
 * New-version detection: a tab left open across a deployment compares the
 * script it runs with the one the server names in version.json and offers a
 * reload; parts of the app that fail to load are recognised, and the player
 * is told to reload for a new version or to check the connection.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LoadFailureMessage } from '../app/LoadFailure';
import { UpdatePrompt } from '../app/UpdatePrompt';
import {
  BUILD_ID,
  LOAD_FAILURE_EVENT,
  MIN_CHECK_GAP_MS,
  REQUEST_TIMEOUT_MS,
  checkForUpdate,
  isLoadFailure,
  reloader,
  reportLoadFailure,
  resetUpdateState,
  useUpdateStore,
} from '../app/updates';

afterEach(() => {
  cleanup();
  resetUpdateState();
  vi.useRealTimers();
});

/** A fetch that answers with this body (or status). */
function server(body: unknown, { ok = true } = {}) {
  return vi.fn(async (..._args: Parameters<typeof fetch>) => ({ ok, json: async () => body }) as unknown as Response);
}

describe('checking for a new version', () => {
  it('outside a production build the running build is "dev"', () => {
    expect(BUILD_ID).toBe('dev');
  });

  it('stays quiet while the server names the running build', async () => {
    const f = server({ build: BUILD_ID });
    expect(await checkForUpdate({ fetchImpl: f, now: 1_000_000 })).toBe(false);
    expect(f).toHaveBeenCalledTimes(1);
    expect(String(f.mock.calls[0][0])).toMatch(/\/version\.json$/);
    // Never answered from the browser cache, and never left hanging.
    expect(f.mock.calls[0][1]).toEqual(expect.objectContaining({ cache: 'no-store', signal: expect.any(AbortSignal) }));
    expect(useUpdateStore.getState().available).toBe(false);
  });

  it('offers a reload when the server names another build, and stops asking', async () => {
    const f = server({ build: 'index-Bx9newer.js' });
    expect(await checkForUpdate({ fetchImpl: f, now: 1_000_000 })).toBe(true);
    expect(useUpdateStore.getState().available).toBe(true);
    expect(await checkForUpdate({ fetchImpl: f, now: 9_000_000, force: true })).toBe(true);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('ignores a missing, malformed or unreadable version file', async () => {
    let now = 1_000_000;
    const next = () => (now += MIN_CHECK_GAP_MS);
    expect(await checkForUpdate({ fetchImpl: server(null, { ok: false }), now: next() })).toBe(false);
    expect(await checkForUpdate({ fetchImpl: server({ build: 42 }), now: next() })).toBe(false);
    expect(await checkForUpdate({ fetchImpl: server({ build: '' }), now: next() })).toBe(false);
    expect(await checkForUpdate({ fetchImpl: server('<!doctype html>'), now: next() })).toBe(false);
    const broken = vi.fn(async () => ({ ok: true, json: async () => Promise.reject(new SyntaxError('Unexpected token <')) }) as unknown as Response);
    expect(await checkForUpdate({ fetchImpl: broken, now: next() })).toBe(false);
    expect(useUpdateStore.getState().available).toBe(false);
  });

  it('skips a check moments after an answered one unless forced', async () => {
    const f = server({ build: BUILD_ID });
    await checkForUpdate({ fetchImpl: f, now: 1_000_000 });
    await checkForUpdate({ fetchImpl: f, now: 1_000_000 + MIN_CHECK_GAP_MS - 1 });
    expect(f).toHaveBeenCalledTimes(1);
    await checkForUpdate({ fetchImpl: f, now: 1_000_000 + MIN_CHECK_GAP_MS - 1, force: true });
    expect(f).toHaveBeenCalledTimes(2);
    await checkForUpdate({ fetchImpl: f, now: 1_000_000 + 2 * MIN_CHECK_GAP_MS });
    expect(f).toHaveBeenCalledTimes(3);
  });

  it('a check that got no answer (offline) does not hold back the next one', async () => {
    const offline = vi.fn(async () => Promise.reject(new TypeError('Failed to fetch')));
    expect(await checkForUpdate({ fetchImpl: offline, now: 1_000_000 })).toBe(false);
    const back = server({ build: 'index-Bx9newer.js' });
    expect(await checkForUpdate({ fetchImpl: back, now: 1_000_001 })).toBe(true);
    expect(back).toHaveBeenCalledTimes(1);
  });

  it('gives up on a request that hangs, so later checks still run', async () => {
    vi.useFakeTimers();
    const hanging = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))),
    );
    const first = checkForUpdate({ fetchImpl: hanging, now: 1_000_000 });
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
    expect(await first).toBe(false);
    const later = server({ build: 'index-Bx9newer.js' });
    expect(await checkForUpdate({ fetchImpl: later, now: 1_000_001 })).toBe(true);
  });

  it('makes one request when checks overlap', async () => {
    let answer: (r: Response) => void = () => {};
    const f = vi.fn(() => new Promise<Response>((resolve) => (answer = resolve)));
    const a = checkForUpdate({ fetchImpl: f, now: 1_000_000 });
    const b = checkForUpdate({ fetchImpl: f, now: 1_000_001, force: true });
    answer({ ok: true, json: async () => ({ build: 'another-build' }) } as unknown as Response);
    expect(await Promise.all([a, b])).toEqual([true, true]);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('a part that fails to load is reported to the app', () => {
    const heard = vi.fn();
    window.addEventListener(LOAD_FAILURE_EVENT, heard);
    reportLoadFailure();
    window.removeEventListener(LOAD_FAILURE_EVENT, heard);
    expect(heard).toHaveBeenCalledTimes(1);
  });
});

describe('recognising a part of the app that failed to load', () => {
  it('matches what Chrome, Firefox, Safari and Vite report', () => {
    expect(isLoadFailure(new TypeError('Failed to fetch dynamically imported module: https://x.app/assets/RulesPage-abc.js'))).toBe(true);
    expect(isLoadFailure(new TypeError('error loading dynamically imported module: https://x.app/assets/a.js'))).toBe(true);
    expect(isLoadFailure(new TypeError('Importing a module script failed.'))).toBe(true);
    expect(isLoadFailure(new Error('Unable to preload CSS for /assets/TestLabPage-x.css'))).toBe(true);
  });
  it('leaves other errors alone', () => {
    expect(isLoadFailure(new TypeError("Cannot read properties of undefined (reading 'x')"))).toBe(false);
    expect(isLoadFailure(new Error('Saved move 3 is illegal'))).toBe(false);
    expect(isLoadFailure(null)).toBe(false);
  });
});

describe('what the player is told when a part could not be loaded', () => {
  const setOnline = (online: boolean) => Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => online });
  afterEach(() => setOnline(true));

  it('says the game was updated only once a new version was found', () => {
    render(<LoadFailureMessage scope="page" titleClassName="" textClassName="" />);
    expect(screen.getByText('Check your internet connection, then reload.')).toBeTruthy();
    act(() => useUpdateStore.setState({ available: true }));
    expect(screen.getByText('Realms has been updated since this tab was opened. Reload to get the new version.')).toBeTruthy();
  });

  it('says so when the browser is offline', () => {
    setOnline(false);
    render(<LoadFailureMessage scope="app" titleClassName="" textClassName="" />);
    expect(screen.getByRole('heading', { name: 'Part of the game could not be loaded' })).toBeTruthy();
    expect(screen.getByText('You seem to be offline. Reconnect, then reload.')).toBeTruthy();
    act(() => {
      setOnline(true);
      window.dispatchEvent(new Event('online'));
    });
    expect(screen.getByText('Check your internet connection, then reload.')).toBeTruthy();
  });

  it('asks the app to check for a new version when it appears', () => {
    const heard = vi.fn();
    window.addEventListener(LOAD_FAILURE_EVENT, heard);
    render(<LoadFailureMessage scope="page" titleClassName="" textClassName="" />);
    window.removeEventListener(LOAD_FAILURE_EVENT, heard);
    expect(heard).toHaveBeenCalledTimes(1);
  });
});

describe('the reload prompt', () => {
  it('appears when a new version is found, reloads on request, and can be dismissed', () => {
    render(<UpdatePrompt />);
    expect(screen.queryByText('A new version of Realms is available.')).toBeNull();
    act(() => useUpdateStore.setState({ available: true }));
    expect(screen.getByRole('status').textContent).toContain('A new version of Realms is available.');
    const reload = vi.spyOn(reloader, 'reload').mockImplementation(() => {});
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    expect(reload).toHaveBeenCalledTimes(1);
    reload.mockRestore();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByText('A new version of Realms is available.')).toBeNull();
  });
});
