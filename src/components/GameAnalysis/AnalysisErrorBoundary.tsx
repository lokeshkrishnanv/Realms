import { TriangleExclamationPoint } from 'lucide-react';
import { Component, useId, type ReactNode } from 'react';
import { Button } from '../ui';
import { ClearHistoryButton } from './ClearHistoryButton';
import { shortError } from './format';

export { shortError };

/** Calm notice shown in place of the analysis when a game cannot be analysed. */
export function AnalysisProblem({
  title,
  message,
  detail,
  actionLabel,
  onAction,
}: {
  title: string;
  message: string;
  /** Technical detail (an engine or JavaScript message), set in small print under the explanation. */
  detail?: string | null;
  actionLabel: string;
  onAction: () => void;
}) {
  return (
    <div className="border-y border-line py-14 sm:py-20" role="alert">
      <div className="mx-auto flex max-w-md flex-col items-center gap-3 px-2 text-center">
        <TriangleExclamationPoint className="h-5 w-5 text-warn" strokeWidth={1.75} aria-hidden />
        <h2 className="display text-[22px] font-medium leading-tight text-fg">{title}</h2>
        <p className="text-sm leading-relaxed text-fg-2">{message}</p>
        {detail && (
          <p className="max-w-full break-words font-mono text-[11px] leading-relaxed text-fg-3">
            <span className="sr-only">Details: </span>
            {detail}
          </p>
        )}
        <Button className="mt-2" onClick={onAction}>
          {actionLabel}
        </Button>
      </div>
    </div>
  );
}

/**
 * Sidebar fallback when the saved games themselves cannot be displayed. The
 * only real remedy for unreadable history is to delete it, so that is offered
 * (behind the usual confirmation).
 */
export function SavedGamesProblem({ title, error, count }: { title: string; error: Error; count: number }) {
  const headingId = useId();
  return (
    <section className="panel p-4" aria-labelledby={headingId}>
      <h2 id={headingId} className="display text-[19px] font-medium leading-tight text-fg">
        {title}
      </h2>
      <div role="alert" className="mt-3 flex flex-col items-start gap-3">
        <p className="flex items-start gap-2 text-[13px] leading-relaxed text-fg-2">
          <TriangleExclamationPoint className="mt-0.5 h-4 w-4 shrink-0 text-warn" strokeWidth={1.75} aria-hidden />
          <span>
            Your saved games could not be displayed. They may have been saved by an older version of the game. Clearing the
            history removes them; your current game is not affected.
            <span className="mt-1.5 block break-words font-mono text-[11px] text-fg-3">
              <span className="sr-only">Details: </span>
              {shortError(error)}
            </span>
          </span>
        </p>
        <ClearHistoryButton count={count} variant="danger" />
      </div>
    </section>
  );
}

/**
 * Keeps a malformed saved game (history comes from localStorage) from taking
 * down the whole page. Key it by game so it resets when the selection changes.
 */
export class AnalysisErrorBoundary extends Component<
  { children: ReactNode; fallback: (error: Error) => ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: unknown): { error: Error } {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  render(): ReactNode {
    return this.state.error ? this.props.fallback(this.state.error) : this.props.children;
  }
}
