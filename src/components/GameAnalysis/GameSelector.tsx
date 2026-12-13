import { memo, useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import type { CompletedGame } from '../../store/gameStore';
import { PLAYER_NAMES, RESULT_REASON_LABELS, type Difficulty, type GameResult, type Player } from '../../types/game';
import { TEAM_COLORS } from './chartTheme';
import { OUTCOME_WORD, aiLabel, formatClock, formatShortDate, outcomeOf, type Outcome } from './format';
import { useLiveNow } from './hooks';
import { OutcomeMark, Swatch } from './parts';
import { isPlayer, savedPlies, savedResult, savedRuleset } from './savedGames';

/** What the selector needs to know about the store's live match. */
export interface CurrentGameSummary {
  id: string;
  startedAt: number;
  plies: number;
  result: GameResult | null;
  humanColor: Player;
  difficulty: Difficulty;
  undoUsed: boolean;
  /** Name of the ruleset the game is played under (null for rules that match none). */
  ruleset: string | null;
}

interface Option {
  /** null = the current (live) game. */
  id: string | null;
  title: string;
  detail: ReactNode;
  date: number;
  outcome: Outcome;
  /** null when a saved game does not say which side the human played. */
  humanColor: Player | null;
  /** Opponent, shown on the meta line when the title does not already name it. */
  opponent: string | null;
  plies: number | null;
  undoUsed: boolean;
}

/** A saved game as a ledger row. Every field is checked: history is read from localStorage unvalidated. */
function savedOption(g: CompletedGame, currentId: string): Option {
  const result = savedResult(g);
  const human = isPlayer(g.humanColor) ? g.humanColor : null;
  const outcome: Outcome = result && human !== null ? outcomeOf(result, human) : 'unknown';
  const ai = aiLabel(g.difficulty);
  // History mixes rulesets (Standard, any three nodes, the brief's), so each entry names its own.
  const ruleset = savedRuleset(g)?.name ?? null;
  return {
    id: g.id,
    title: outcome === 'unknown' ? `Game vs ${ai}` : `${OUTCOME_WORD[outcome]} vs ${ai}`,
    detail: [result ? RESULT_REASON_LABELS[result.reason] : 'Result not recorded', ruleset, g.id === currentId ? 'the latest game' : null]
      .filter(Boolean)
      .join(' · '),
    date: g.startedAt,
    outcome,
    humanColor: human,
    opponent: null,
    plies: savedPlies(g),
    undoUsed: g.undoUsed === true,
  };
}

function Dot() {
  return (
    <span aria-hidden className="text-fg-3">
      &middot;
    </span>
  );
}

/** Time since the live game started, ticking every second (only this span re-renders). */
function LiveDuration({ since }: { since: number }) {
  const now = useLiveNow(true);
  return (
    <span className="num text-fg-2" title="Time since the game started">
      {formatClock(now - since)}
    </span>
  );
}

/**
 * Pick the game to analyse: the live current game or any finished human-vs-AI
 * game from history, as a ledger. A radio group with roving focus (arrow keys
 * move the selection).
 */
export const GameSelector = memo(function GameSelector({
  current,
  games,
  selectedId,
  onSelect,
}: {
  current: CurrentGameSummary;
  games: CompletedGame[];
  /** Id of the selected finished game, or null for the current game. */
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const headingId = useId();

  const currentOutcome = outcomeOf(current.result, current.humanColor);
  const options: Option[] = [
    {
      id: null,
      title: 'Current game',
      detail: current.result ? (
        `Finished: ${RESULT_REASON_LABELS[current.result.reason]}${current.ruleset ? ` · ${current.ruleset}` : ''}`
      ) : (
        <>
          {current.plies === 0 ? 'Waiting for the first move' : 'In progress'} <Dot /> <LiveDuration since={current.startedAt} />
          {current.plies > 0 && (
            <>
              {' '}
              <Dot /> updates live
            </>
          )}
        </>
      ),
      date: current.startedAt,
      outcome: currentOutcome,
      humanColor: current.humanColor,
      opponent: aiLabel(current.difficulty),
      plies: current.plies,
      undoUsed: current.undoUsed,
    },
    ...games.map((g) => savedOption(g, current.id)),
  ];
  const selectedIndex = Math.max(
    0,
    options.findIndex((o) => o.id === selectedId),
  );

  const focusOption = (i: number) => {
    listRef.current?.querySelector<HTMLButtonElement>(`[data-index="${i}"]`)?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    let i: number;
    switch (e.key) {
      case 'ArrowDown':
      case 'ArrowRight':
        i = Math.min(options.length - 1, selectedIndex + 1);
        break;
      case 'ArrowUp':
      case 'ArrowLeft':
        i = Math.max(0, selectedIndex - 1);
        break;
      case 'Home':
        i = 0;
        break;
      case 'End':
        i = options.length - 1;
        break;
      default:
        return;
    }
    e.preventDefault();
    if (i !== selectedIndex) onSelect(options[i].id);
    focusOption(i);
  };

  return (
    <section className="panel overflow-hidden" aria-labelledby={headingId}>
      <div className="flex items-baseline justify-between gap-3 px-4 pb-3 pt-4">
        <h2 id={headingId} className="display text-[19px] font-medium leading-tight text-fg">
          Games
        </h2>
        <span className="num text-[11px] text-fg-3">{games.length} finished</span>
      </div>
      <div
        ref={listRef}
        role="radiogroup"
        aria-label="Game to analyse"
        onKeyDown={onKeyDown}
        className="max-h-[21rem] overflow-y-auto border-y border-line xl:max-h-[min(60vh,620px)]"
      >
        {options.map((o, i) => {
          const active = i === selectedIndex;
          return (
            <button
              key={o.id ?? 'current'}
              type="button"
              role="radio"
              aria-checked={active}
              tabIndex={active ? 0 : -1}
              data-index={i}
              onClick={() => onSelect(o.id)}
              className={`flex w-full items-start gap-3 px-4 py-3 text-left transition-colors duration-150 focus-visible:-outline-offset-2 ${
                i > 0 ? 'border-t border-line' : ''
              } ${active ? 'bg-elev-2 shadow-[inset_2px_0_0_var(--accent)]' : 'hover:bg-fg/[0.035]'}`}
            >
              <OutcomeMark outcome={o.outcome} />
              <span className="block min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-sm font-medium text-fg">{o.title}</span>
                  <span className="num shrink-0 text-[11px] text-fg-3">{formatShortDate(o.date)}</span>
                </span>
                <span className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-fg-2">
                  {o.humanColor === null ? (
                    <span>Side not recorded</span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5">
                      <Swatch color={TEAM_COLORS[o.humanColor]} />
                      You: {PLAYER_NAMES[o.humanColor]}
                    </span>
                  )}
                  {o.opponent && (
                    <>
                      <Dot />
                      <span>{o.opponent}</span>
                    </>
                  )}
                  {o.plies !== null && (
                    <>
                      <Dot />
                      <span className="num" title="Half-moves played">
                        {o.plies} {o.plies === 1 ? 'ply' : 'plies'}
                      </span>
                    </>
                  )}
                  {o.undoUsed && (
                    <>
                      <Dot />
                      <span className="text-accent" title="Undo was used in this game">
                        undo used
                      </span>
                    </>
                  )}
                </span>
                <span className="mt-0.5 block truncate text-xs text-fg-3">{o.detail}</span>
              </span>
            </button>
          );
        })}
      </div>
      <p className="px-4 py-3 text-xs leading-relaxed text-fg-3">
        {games.length === 0
          ? 'Finished games against the AI are saved here automatically, up to 30. '
          : 'Human vs AI games only. '}
        Simulated AI-vs-AI matches live in the Test Lab.
      </p>
    </section>
  );
});
