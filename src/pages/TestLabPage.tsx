/**
 * TEST LAB - AI-versus-AI balance testing, kept apart from human games.
 *
 * Layout (xl): the configuration is a sheet in the left column that stays in
 * view and scrolls on its own, so it sits beside the report however long the
 * report grows; the workspace - run console and report, or the spectator - and
 * the run history below it fill the right column. Below xl everything stacks
 * in reading order: configuration, workspace, history.
 */
import { useEffect } from 'react';
import { ConfigPanel } from '../components/TestLab/ConfigPanel';
import { ResultsView } from '../components/TestLab/ResultsView';
import { RunHistory } from '../components/TestLab/RunHistory';
import { RunPanel } from '../components/TestLab/RunPanel';
import { Spectator } from '../components/TestLab/Spectator';
import { LEGIBLE_SEGMENTS } from '../components/TestLab/fields';
import { WORKSPACE_ID } from '../components/TestLab/workspace';
import { Segmented } from '../components/ui';
import { LIMITS } from '../lab/config';
import { int } from '../lab/format';
import { useLabStore, type LabView } from '../lab/labStore';
import { LAB_RUNS_KEY } from '../lab/storage';
import { useSpectatorStore } from '../lab/spectatorStore';

const MODES: { value: LabView; label: string; title: string }[] = [
  { value: 'results', label: 'Balance run', title: 'Batch simulation and its report' },
  { value: 'watch', label: 'Watch a match', title: 'One AI-versus-AI match, move by move' },
];

/** Work going on in the mode that is not shown: a quiet link back to it. */
function BackgroundWork({ view }: { view: LabView }) {
  const setView = useLabStore((s) => s.setView);
  // Primitive selectors: a fresh object per call would re-render forever.
  const done = useLabStore((s) => (s.run?.status === 'running' ? s.run.results.length + s.run.failures.length : -1));
  const total = useLabStore((s) => s.run?.total ?? 0);
  const spectating = useSpectatorStore((s) => s.status === 'running');
  const item =
    view === 'watch' && done >= 0
      ? { to: 'results' as const, text: <>Balance run in progress · <span className="num">{int(done)} / {int(total)}</span></> }
      : view === 'results' && spectating
        ? { to: 'watch' as const, text: <>Spectator match in progress</> }
        : null;
  if (!item) return null;
  return (
    <button
      type="button"
      onClick={() => setView(item.to)}
      className="inline-flex h-8 items-center gap-2 rounded-[5px] px-2 text-[13px] text-fg-2 transition-colors duration-150 hover:bg-fg/[0.06] hover:text-fg max-sm:h-9"
    >
      <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
      {item.text}
    </button>
  );
}

export default function TestLabPage() {
  const view = useLabStore((s) => s.view);
  const setView = useLabStore((s) => s.setView);

  // Pages share the document scroll: open the lab at its top.
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, []);

  return (
    <div className="pb-8">
      <header className="animate-fade-in border-b border-line pb-6 pt-3 sm:pt-6">
        <h1 className="display text-[30px] font-medium leading-[1.1] text-fg sm:text-[34px]">Test Lab</h1>
        <p className="mt-2 max-w-[68ch] text-[15px] leading-relaxed text-fg-2">
          Two AIs play Realms against each other, up to {int(LIMITS.matches.max)} matches per run, to show whether the game is
          fair: win rates by colour and by first move, match length, objective control, captures and ability use.
        </p>
        <p className="mt-2 max-w-[68ch] text-xs leading-5 text-fg-3">
          Simulated matches only. They are stored under their own key (<span className="num text-fg-2">{LAB_RUNS_KEY}</span>),
          apart from your games, and never appear in Analysis.
        </p>
      </header>

      <div className="mt-8 grid items-start gap-x-10 gap-y-8 xl:grid-cols-[minmax(320px,380px)_minmax(0,1fr)]">
        {/*
          Sticky below the top bar (+1rem). Its height leaves room for the 4rem of page padding under the grid
          (this page's pb-8 and the app's): taller, it would be pushed up under the top bar at the end of the page.
        */}
        <ConfigPanel className="min-w-0 xl:sticky xl:top-[calc(var(--topbar-h)+1rem)] xl:max-h-[calc(100dvh-var(--topbar-h)-5rem)]" />

        <div className="min-w-0 space-y-8">
          <div id={WORKSPACE_ID} className="min-w-0 scroll-mt-20 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <Segmented<LabView>
                ariaLabel="Test Lab mode"
                value={view}
                onChange={setView}
                options={MODES}
                className={`max-sm:[&>button]:h-9 ${LEGIBLE_SEGMENTS}`}
              />
              <BackgroundWork view={view} />
            </div>
            {view === 'results' ? (
              <>
                <RunPanel />
                <ResultsView />
              </>
            ) : (
              <Spectator />
            )}
          </div>

          <RunHistory />
        </div>
      </div>
    </div>
  );
}
