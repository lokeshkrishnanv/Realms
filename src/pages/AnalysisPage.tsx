/**
 * Game Analysis - human-vs-AI games only (simulations live in the Test Lab).
 *
 *   sidebar - the games ledger (current game + saved history) and the human's record
 *   main    - result headline, stat strip, game flow (node control),
 *             board positions with a ply stepper, the move list, objective
 *             control time and captures / piece activity.
 *
 * Every number comes from the engine (computeMatchStats, Position replay, and
 * for saved games readSavedGame, which replays and re-validates every move and
 * regenerates every record); nothing here applies game rules itself. Replaying
 * even a long saved game takes a few milliseconds, so nothing on this page
 * loads asynchronously and no loading placeholders are needed.
 */
import { Swords } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import {
  AnalysisErrorBoundary,
  AnalysisProblem,
  SavedGamesProblem,
  shortError,
} from '../components/GameAnalysis/AnalysisErrorBoundary';
import { AnalysisHeadline } from '../components/GameAnalysis/AnalysisHeadline';
import { CapturesCard } from '../components/GameAnalysis/CapturesCard';
import { GameFlowChart } from '../components/GameAnalysis/GameFlowChart';
import { GameSelector, type CurrentGameSummary } from '../components/GameAnalysis/GameSelector';
import { useAnalysedGame, useLiveNow, useSavedGames, type AnalysedGame } from '../components/GameAnalysis/hooks';
import { MoveListCard } from '../components/GameAnalysis/MoveListCard';
import { ObjectiveControlCard } from '../components/GameAnalysis/ObjectiveControlCard';
import { AnalysisSection } from '../components/GameAnalysis/parts';
import { PositionViewer } from '../components/GameAnalysis/PositionViewer';
import { RecordSummary } from '../components/GameAnalysis/RecordSummary';
import { StatGrid } from '../components/GameAnalysis/StatGrid';
import { Button } from '../components/ui';
import { computeMatchStats } from '../engine/analysis';
import type { MatchState } from '../engine/game';
import { identifyRuleset } from '../engine/variants';
import { winningPlyOf } from '../lab/records';
import { useGameStore } from '../store/gameStore';
import { PLAYER_NAMES, type Player, type RulesConfig } from '../types/game';

/** The side that made (or will make) the first move of a match. */
function firstMover(match: MatchState): Player {
  return match.position.initialSetup.turn ?? match.rules.firstPlayer;
}

/** What the move list's Abilities filter covers under a game's rules. */
function abilitiesOf(rules: RulesConfig): string {
  const shifts = rules.shiftGate ? 'Board shifts (the Shifter and pieces beside it)' : 'Dimension shifts';
  const items = [shifts, 'Warden shields', ...(rules.rams ? ['Ram pushes'] : []), ...(rules.recruitment ? ['recruitments'] : [])];
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

function NoMovesNotice({ match, humanColor, onPlay }: { match: MatchState; humanColor: Player; onPlay: () => void }) {
  const finished = match.result !== null;
  const first = firstMover(match);
  const humanFirst = first === humanColor;
  return (
    <AnalysisSection title={finished ? 'No moves were played' : 'No moves yet'}>
      <p className="max-w-[52ch] text-[15px] leading-relaxed text-fg-2">
        {finished
          ? 'This game ended before the first move, so there is nothing to chart.'
          : `The statistics, the game flow chart and the move list appear after the first move. ${PLAYER_NAMES[first]} moves first${
              humanFirst ? ', and that is you.' : ': the AI is about to open.'
            }`}
      </p>
      <Button variant="primary" icon={Swords} onClick={onPlay} className="mt-5">
        {!finished && humanFirst ? 'Make your first move' : 'Go to Play'}
      </Button>
    </AnalysisSection>
  );
}

/** Analysis of one resolved game. Keyed by game, so the pinned ply resets when the game changes. */
function GameAnalysis({ game, match }: { game: AnalysedGame; match: MatchState }) {
  const setPage = useGameStore((s) => s.setPage);
  const orientToPlayer = useGameStore((s) => s.settings.orientToPlayer);
  const live = game.isCurrent && !match.result;
  const now = useLiveNow(live);
  const stats = useMemo(
    () => computeMatchStats(match, live ? Math.max(now, match.lastMoveAt) : (match.endedAt ?? match.lastMoveAt)),
    [match, live, now],
  );
  /** Pinned half-move for boards / chart / move list (null = follow the latest position). */
  const [selectedPly, setSelectedPly] = useState<number | null>(null);
  const onPlay = useCallback(() => setPage('play'), [setPage]);

  const n = match.records.length;
  const pinned = selectedPly === null ? null : Math.min(selectedPly, n);
  const shownPly = pinned ?? n;
  const objectives = match.rules.objectives;
  const firstPlayer = firstMover(match);
  const flipped = orientToPlayer && game.humanColor === 1;
  // Each game is shown under its own rules: node count, nodes needed to win, abilities.
  const winningPly = useMemo(() => winningPlyOf(match.records, match.result), [match.records, match.result]);

  const boards = (
    <PositionViewer
      match={match}
      ply={shownPly}
      following={selectedPly === null}
      onSelectPly={setSelectedPly}
      humanColor={game.humanColor}
      firstPlayer={firstPlayer}
      flipped={flipped}
    />
  );

  return (
    <div>
      <AnalysisHeadline
        match={match}
        isCurrent={game.isCurrent}
        live={live}
        humanColor={game.humanColor}
        difficulty={game.difficulty}
        undoUsed={game.undoUsed}
        onPlay={onPlay}
      />

      {n === 0 ? (
        <div className="mt-9 grid gap-x-10 gap-y-10 lg:grid-cols-2">
          <NoMovesNotice match={match} humanColor={game.humanColor} onPlay={onPlay} />
          {boards}
        </div>
      ) : (
        <>
          <StatGrid stats={stats} records={match.records} rules={match.rules} humanColor={game.humanColor} live={live} />

          <AnalysisSection
            title="Game flow"
            caption="Who held each objective node, half-move by half-move. Hover or use the arrow keys to read any half-move; click to show it on the boards."
            className="mt-10"
          >
            <GameFlowChart
              records={match.records}
              objectives={objectives}
              humanColor={game.humanColor}
              selectedPly={pinned}
              onSelectPly={setSelectedPly}
            />
          </AnalysisSection>

          <div className="mt-12 grid gap-x-10 gap-y-12 lg:grid-cols-[minmax(0,1.12fr)_minmax(0,1fr)]">
            {boards}
            <MoveListCard
              records={match.records}
              objectives={objectives}
              winningPly={winningPly}
              abilitiesTitle={abilitiesOf(match.rules)}
              humanColor={game.humanColor}
              firstPlayer={firstPlayer}
              selectedPly={pinned}
              onSelectPly={setSelectedPly}
            />
          </div>

          <div className="mt-12 grid gap-x-10 gap-y-12 md:grid-cols-2">
            <ObjectiveControlCard stats={stats} nodesToWin={match.position.nodesToWin} humanColor={game.humanColor} live={live} />
            <CapturesCard
              stats={stats}
              records={match.records}
              setup={match.position.initialSetup.pieces}
              humanColor={game.humanColor}
            />
          </div>
        </>
      )}
    </div>
  );
}

function AnalysisBody({ game }: { game: AnalysedGame }) {
  const setAnalysisGame = useGameStore((s) => s.setAnalysisGame);
  if (!game.match) {
    return (
      <AnalysisProblem
        title="This saved game can't be replayed"
        message={`${game.problem?.reason ?? 'Its saved data is damaged.'} It may have been saved by an older version of the game.`}
        detail={game.problem?.detail}
        actionLabel="Analyse the current game instead"
        onAction={() => setAnalysisGame(null)}
      />
    );
  }
  return <GameAnalysis key={game.key} game={game} match={game.match} />;
}

export default function AnalysisPage() {
  const game = useAnalysedGame();
  const completedGames = useSavedGames();
  const current = useGameStore((s) => s.match);
  const humanColor = useGameStore((s) => s.humanColor);
  const difficulty = useGameStore((s) => s.difficulty);
  const undoUsed = useGameStore((s) => s.undoUsed);
  const setAnalysisGame = useGameStore((s) => s.setAnalysisGame);
  const setPage = useGameStore((s) => s.setPage);

  const currentSummary = useMemo<CurrentGameSummary>(
    () => ({
      id: current.id,
      startedAt: current.startedAt,
      plies: current.records.length,
      result: current.result,
      humanColor,
      difficulty,
      undoUsed,
      ruleset: identifyRuleset(current.rules)?.name ?? null,
    }),
    [current.id, current.startedAt, current.records.length, current.result, current.rules, humanColor, difficulty, undoUsed],
  );
  // Sidebar error boundaries reset whenever the saved history changes (a game is added, or history is cleared).
  const historyKey = `${completedGames.length}:${completedGames[0]?.id ?? ''}`;

  return (
    <div className="pb-8">
      <header className="animate-fade-in border-b border-line pb-6 pt-3 sm:pt-6">
        <h1 className="display text-[30px] font-medium leading-[1.1] text-fg sm:text-[34px]">Game analysis</h1>
        <p className="mt-2 max-w-[66ch] text-[15px] leading-relaxed text-fg-2">
          Replay your games against the AI: who held the objective nodes, what was captured, and every move in order.
        </p>
      </header>

      <div className="mt-8 grid gap-x-12 gap-y-10 xl:grid-cols-[320px_minmax(0,1fr)] xl:grid-rows-[auto_1fr]">
        <div className="min-w-0 xl:col-start-1 xl:row-start-1">
          <AnalysisErrorBoundary
            key={`games:${historyKey}`}
            fallback={(error) => <SavedGamesProblem title="Games" error={error} count={completedGames.length} />}
          >
            <GameSelector
              current={currentSummary}
              games={completedGames}
              selectedId={game.completed?.id ?? null}
              onSelect={setAnalysisGame}
            />
          </AnalysisErrorBoundary>
        </div>
        <div className="min-w-0 xl:col-start-2 xl:row-span-2 xl:row-start-1">
          <AnalysisErrorBoundary
            key={game.key}
            fallback={(error) =>
              game.isCurrent ? (
                <AnalysisProblem
                  title="The current game could not be analysed"
                  message="Something went wrong while building the analysis. Your game itself is unaffected."
                  detail={shortError(error)}
                  actionLabel="Go to Play"
                  onAction={() => setPage('play')}
                />
              ) : (
                <AnalysisProblem
                  title="This saved game could not be analysed"
                  message="Something went wrong while building its analysis."
                  detail={shortError(error)}
                  actionLabel="Analyse the current game instead"
                  onAction={() => setAnalysisGame(null)}
                />
              )
            }
          >
            <AnalysisBody game={game} />
          </AnalysisErrorBoundary>
        </div>
        <div className="min-w-0 xl:col-start-1 xl:row-start-2 xl:self-start">
          <AnalysisErrorBoundary
            key={`record:${historyKey}`}
            fallback={(error) => <SavedGamesProblem title="Your record" error={error} count={completedGames.length} />}
          >
            <RecordSummary games={completedGames} />
          </AnalysisErrorBoundary>
        </div>
      </div>
    </div>
  );
}
