/**
 * Last line of defence: if anything in the app fails to render, show a calm
 * recovery screen instead of a blank page. Players can reload, copy the error
 * details to send with a bug report, or (if their saved data is the cause)
 * clear this game's saved data in their browser and start again.
 */
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { markReady } from './readiness';
import { LoadFailureMessage } from './LoadFailure';
import { isLoadFailure } from './updates';

interface State {
  error: Error | null;
  stack: string;
  copied: boolean;
}

function describe(error: Error, stack: string): string {
  return [
    `Realms error report`,
    `Time: ${new Date().toISOString()}`,
    `Page: ${location.href}`,
    `Browser: ${navigator.userAgent}`,
    `Error: ${error.name}: ${error.message}`,
    error.stack ? `Stack:\n${error.stack}` : '',
    stack ? `Component stack:${stack}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export class AppErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null, stack: '', copied: false };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    this.setState({ stack: info.componentStack ?? '' });
    // The loader waits for the app; release it so this screen is visible.
    markReady('app');
    markReady('fonts');
    markReady('board');
    console.error('Realms crashed:', error);
  }

  private copy = async () => {
    const { error, stack } = this.state;
    if (!error) return;
    try {
      await navigator.clipboard.writeText(describe(error, stack));
      this.setState({ copied: true });
    } catch {
      this.setState({ copied: false });
    }
  };

  private reset = () => {
    if (!confirm('Delete your saved games and settings in this browser, then reload?')) return;
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (key?.startsWith('realms.')) localStorage.removeItem(key);
      }
    } catch {
      /* storage unavailable: nothing to clear */
    }
    location.reload();
  };

  render() {
    const { error, copied } = this.state;
    if (!error) return this.props.children;
    // One set of colours per button, so no two utilities compete for the same property.
    const base = 'inline-flex h-9 items-center rounded-[5px] border px-3.5 text-sm font-medium transition-colors';
    const primary = `${base} border-accent bg-accent text-accent-fg hover:bg-accent-strong`;
    const secondary = `${base} border-line-strong bg-elev-2 text-fg hover:bg-elev`;
    const danger = `${base} border-line-strong bg-elev-2 text-bad hover:bg-elev`;
    return (
      <main className="mx-auto flex min-h-screen max-w-[560px] flex-col justify-center px-6 py-16" role="alert">
        <p className="eyebrow">Realms</p>
        {/* A part of the app that could not be fetched: after a new version is published, or with no connection. */}
        {isLoadFailure(error) ? (
          <LoadFailureMessage
            scope="app"
            titleClassName="display mt-2 text-[28px] font-medium leading-tight text-fg"
            textClassName="mt-3 text-[15px] leading-relaxed text-fg-2"
          />
        ) : (
          <>
            <h1 className="display mt-2 text-[28px] font-medium leading-tight text-fg">Something went wrong</h1>
            <p className="mt-3 text-[15px] leading-relaxed text-fg-2">
              The game hit an unexpected error. Reloading usually fixes it. If it keeps happening, please copy the error details and send them
              with a short note about what you were doing.
            </p>
          </>
        )}
        <p className="num mt-4 break-words rounded-[5px] border border-line bg-sunken px-3 py-2 text-xs text-fg-2">
          {error.name}: {error.message}
        </p>
        <div className="mt-6 flex flex-wrap gap-2">
          <button type="button" className={primary} onClick={() => location.reload()}>
            Reload
          </button>
          <button type="button" className={secondary} onClick={this.copy}>
            {copied ? 'Copied' : 'Copy error details'}
          </button>
          <button type="button" className={danger} onClick={this.reset}>
            Reset saved data
          </button>
        </div>
      </main>
    );
  }
}
