import { Analytics } from '@vercel/analytics/react';
import { Component, lazy, Suspense, useEffect, type ReactNode } from 'react';
import { LoadFailureMessage } from './app/LoadFailure';
import { markReady, trackFonts } from './app/readiness';
import { UpdatePrompt } from './app/UpdatePrompt';
import { isLoadFailure, watchForUpdates } from './app/updates';
import { Dialogs } from './components/dialogs/Dialogs';
import { TopBar } from './components/GameControls/TopBar';
import { Button, Skeleton } from './components/ui';
import { useAIController } from './hooks/useAIController';
import GamePage from './pages/GamePage';
import { useGameStore, type Page } from './store/gameStore';

/**
 * The in-app pages as Vercel Web Analytics reports them. The site has a single
 * address, so without these every visit would count as one view of "/".
 */
const ANALYTICS_PATHS: Record<Page, string> = { play: '/', rules: '/rules', analysis: '/analysis', lab: '/test-lab' };

// The play screen is on the critical path; the other pages load on demand.
const RulesPage = lazy(() => import('./pages/RulesPage'));
const AnalysisPage = lazy(() => import('./pages/AnalysisPage'));
const TestLabPage = lazy(() => import('./pages/TestLabPage'));

/** Placeholder with the rough footprint of a content page while it loads. */
function PageSkeleton() {
  return (
    <div className="mx-auto max-w-[1200px] space-y-5 pt-2" aria-hidden>
      <Skeleton className="h-9 w-72" />
      <Skeleton className="h-4 w-[min(520px,90%)]" />
      <div className="grid gap-4 md:grid-cols-3">
        <Skeleton className="h-40" />
        <Skeleton className="h-40" />
        <Skeleton className="h-40" />
      </div>
      <Skeleton className="h-64" />
    </div>
  );
}

/** Keeps a failing page from taking the whole app down. */
class PageBoundary extends Component<{ children: ReactNode; onHome: () => void }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="mx-auto max-w-[560px] py-16 text-center">
        {/* A page that could not be fetched: after a new version is published, or with no connection. */}
        {isLoadFailure(this.state.error) ? (
          <LoadFailureMessage scope="page" titleClassName="display text-2xl text-fg" textClassName="mt-2 text-sm text-fg-2" />
        ) : (
          <>
            <h1 className="display text-2xl text-fg">This page could not be shown</h1>
            <p className="mt-2 text-sm text-fg-3">{this.state.error.message}</p>
          </>
        )}
        <div className="mt-5 flex justify-center gap-2">
          <Button variant="primary" onClick={() => location.reload()}>
            Reload
          </Button>
          <Button
            onClick={() => {
              this.setState({ error: null });
              this.props.onHome();
            }}
          >
            Back to the game
          </Button>
        </div>
      </div>
    );
  }
}

function useKeyboardShortcuts(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA')) return;
      const s = useGameStore.getState();
      if (s.dialog !== 'none') return;
      // The game review: the arrow keys, Home and End step through the game; Esc closes it.
      if (s.page === 'play' && s.reviewPly !== null && s.match.result) {
        const steps: Record<string, number> = {
          ArrowLeft: s.reviewPly - 1,
          ArrowRight: s.reviewPly + 1,
          Home: 0,
          End: s.match.records.length,
        };
        if (e.key in steps) {
          e.preventDefault();
          s.setReviewPly(steps[e.key]);
          return;
        }
        if (e.key === 'Escape') {
          s.endReview();
          return;
        }
        // Moving, undoing and the special powers do nothing while reviewing.
        if ('uUsSwWpPrR123'.includes(e.key)) return;
      }
      switch (e.key) {
        case 'Escape':
          s.clearSelection();
          break;
        case '1':
          if (s.page === 'play') s.setBoardView('surface');
          break;
        case '2':
          if (s.page === 'play') s.setBoardView('shadow');
          break;
        case '3':
          if (s.page === 'play') s.setBoardView('both');
          break;
        case 'u':
        case 'U':
          // Nothing to take back once the game is over (the match panel offers Analyse instead).
          if (s.page === 'play' && !s.match.result) s.undo();
          break;
        // Special powers (the large buttons under the boards).
        case 's':
        case 'S':
          // The selected piece through the Shifter gate when it can cross now, otherwise the Shifter.
          if (s.page === 'play' && !s.match.result) s.shiftPiece();
          break;
        case 'w':
        case 'W':
          if (s.page === 'play' && !s.match.result) s.activateShield();
          break;
        case 'p':
        case 'P':
          // Select a Ram that can push (again: the next one), so its push destinations are marked.
          if (s.page === 'play' && !s.match.result) s.selectPushRam();
          break;
        case 'r':
        case 'R':
          // Recruit mode with a piece from the reserve (again: the next type), so its deployment squares are marked.
          if (s.page === 'play' && !s.match.result && s.match.position.recruitment) s.startRecruit();
          break;
        case 'n':
        case 'N':
          s.openDialog('new-game');
          break;
        case '?':
          s.setPage('rules');
          break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

/** Apply the colour theme (dark, light, or follow the system) to the document. */
function useTheme(): void {
  const theme = useGameStore((s) => s.settings.theme);
  useEffect(() => {
    const root = document.documentElement;
    const media = window.matchMedia?.('(prefers-color-scheme: light)');
    const apply = () => {
      const light = theme === 'light' || (theme === 'system' && !!media?.matches);
      root.classList.toggle('theme-light', light);
      root.classList.toggle('theme-dark', !light);
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', light ? '#f1ece3' : '#171615');
    };
    apply();
    if (theme !== 'system' || !media) return;
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [theme]);
}

export default function App() {
  useAIController();
  useKeyboardShortcuts();
  useTheme();
  const page = useGameStore((s) => s.page);
  const setPage = useGameStore((s) => s.setPage);
  const animations = useGameStore((s) => s.settings.animations);

  useEffect(() => {
    markReady('app');
    trackFonts();
  }, []);
  // A tab left open across a new deployment offers a reload.
  useEffect(() => watchForUpdates(), []);

  return (
    <div className={`min-h-full ${animations ? '' : 'no-animations'}`}>
      <TopBar />
      {/* The play screen fits the viewport exactly: its height budget (GamePage) assumes 1rem above and below. */}
      <main className={`mx-auto max-w-[1760px] px-4 pt-4 sm:px-6 ${page === 'play' ? 'pb-4' : 'pb-8'}`}>
        {/* Keyed so each page change gets a short, non-blocking fade. */}
        <div key={page} className="animate-fade-in">
          {page === 'play' ? (
            <GamePage />
          ) : (
            <PageBoundary onHome={() => setPage('play')}>
              <Suspense fallback={<PageSkeleton />}>
                {page === 'rules' && <RulesPage />}
                {page === 'analysis' && <AnalysisPage />}
                {page === 'lab' && <TestLabPage />}
              </Suspense>
            </PageBoundary>
          )}
        </div>
      </main>
      <Dialogs />
      <UpdatePrompt />
      {/* Visit counts on the deployed site only (no cookies; served from the site itself, so the CSP allows it). */}
      {import.meta.env.PROD && <Analytics route={ANALYTICS_PATHS[page]} path={ANALYTICS_PATHS[page]} />}
    </div>
  );
}
