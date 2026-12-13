import { Check, Download, Swords } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { resultSummary, type MatchState } from '../../engine/game';
import { identifyRuleset } from '../../engine/variants';
import { rulesPhrase } from '../../lab/variantInfo';
import { PLAYER_NAMES, type Difficulty, type Player } from '../../types/game';
import { Badge, Button, Tooltip } from '../ui';
import { TEAM_COLORS } from './chartTheme';
import { downloadMatchJSON } from './exportGame';
import { aiLabel, formatLongDate, outcomeOf, type Outcome } from './format';
import { LiveDot, Swatch } from './parts';

const OUTCOME_BADGE: Record<Exclude<Outcome, 'ongoing'>, { tone: 'green' | 'red' | 'neutral'; text: string }> = {
  win: { tone: 'green', text: 'Victory' },
  loss: { tone: 'red', text: 'Defeat' },
  draw: { tone: 'neutral', text: 'Draw' },
  unknown: { tone: 'neutral', text: 'Result unknown' },
};

function Side({ player }: { player: Player }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-fg">
      <Swatch color={TEAM_COLORS[player]} />
      {PLAYER_NAMES[player]}
    </span>
  );
}

/**
 * Result headline: what happened (the engine's result summary, set as the
 * page's second-level heading), what it meant for the human, the match-up and
 * the page actions. Length and duration live in the stat strip below.
 */
export function AnalysisHeadline({
  match,
  isCurrent,
  live,
  humanColor,
  difficulty,
  undoUsed,
  onPlay,
}: {
  match: MatchState;
  isCurrent: boolean;
  live: boolean;
  humanColor: Player;
  difficulty: Difficulty;
  undoUsed: boolean;
  onPlay: () => void;
}) {
  const [exported, setExported] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const aiColor = (humanColor ^ 1) as Player;
  const result = match.result;
  const outcome = outcomeOf(result, humanColor);
  const toMove = match.position.turn;
  const ai = aiLabel(difficulty);
  // Rulesets place the objective nodes differently, so name the one this game used (as the Play screen does).
  const ruleset = identifyRuleset(match.rules);
  const rules = ruleset ? rulesPhrase(ruleset.name) : 'Custom rules';

  const onExport = () => {
    const name = downloadMatchJSON(match, { humanColor, difficulty, undoUsed });
    setExported(name);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setExported(null), 2500);
  };

  const undoBadge = undoUsed && (
    <Tooltip content="You took back at least one move in this game.">
      <span className="inline-flex">
        <Badge tone="gold">Undo used</Badge>
      </span>
    </Tooltip>
  );

  return (
    <section aria-labelledby="analysis-result-heading" className="animate-rise-in">
      <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-4">
        <div className="min-w-0 flex-[1_1_26rem]">
          <p className="eyebrow flex flex-wrap items-center gap-x-2 gap-y-1">
            {live && <LiveDot />}
            <span>{isCurrent ? (live ? 'Current game, live' : 'Current game') : 'Finished game'}</span>
            {/* Each separator travels with the segment it introduces, so a wrapped line never ends on a slash. */}
            {[`Started ${formatLongDate(match.startedAt)}`, rules].map((text) => (
              <span key={text} className="inline-flex items-center gap-x-2 font-normal normal-case tracking-normal">
                <span aria-hidden className="text-fg-3/60">
                  /
                </span>
                {text}
              </span>
            ))}
          </p>
          <h2 id="analysis-result-heading" className="display mt-2 text-[27px] font-medium leading-[1.15] text-fg sm:text-[31px]">
            {resultSummary(result, match.rules)}
          </h2>
          {outcome === 'ongoing' ? (
            <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[15px] leading-relaxed text-fg-2">
              <span>
                <Side player={toMove} /> to move, {toMove === humanColor ? 'your turn' : 'the AI is thinking'}.
              </span>
              <span>
                You play <Side player={humanColor} /> against the {ai}; everything below updates as moves are played.
              </span>
              {undoBadge}
            </p>
          ) : (
            <p className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[15px] leading-relaxed text-fg-2">
              <Badge tone={OUTCOME_BADGE[outcome].tone} className="px-2! py-[3px]! text-xs! tracking-[0.02em]">
                {OUTCOME_BADGE[outcome].text}
                <span className="sr-only"> for you</span>
              </Badge>
              <span>
                You played <Side player={humanColor} /> against the {ai} (<Side player={aiColor} />).
              </span>
              {undoBadge}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Tooltip content="Download this game as a JSON file: the full move record, which the game can replay.">
            <Button icon={exported ? Check : Download} onClick={onExport}>
              {exported ? 'Exported' : 'Export JSON'}
            </Button>
          </Tooltip>
          {/* Primary only while the game is being played; with no moves yet the empty state carries the call to action. */}
          <Button variant={live && match.records.length > 0 ? 'primary' : 'secondary'} icon={Swords} onClick={onPlay}>
            Go to Play
          </Button>
          <span className="sr-only" role="status">
            {exported ? `Downloaded ${exported}` : ''}
          </span>
        </div>
      </div>
    </section>
  );
}
