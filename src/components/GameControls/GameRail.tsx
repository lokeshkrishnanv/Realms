import { ChartLine, Flag, Handshake, SkipForward, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { resultSummary } from '../../engine/game';
import { identifyRuleset } from '../../engine/variants';
import { DIFFICULTY_LABELS } from '../../types/game';
import { formatDuration, useGameView, useNow } from '../../hooks/useGame';
import { DRAW_OFFER_COOLDOWN, useGameStore } from '../../store/gameStore';
import { ObjectivePanel } from '../ObjectivePanel/ObjectivePanel';
import { Button, Segmented, Tooltip } from '../ui';
import { AIStatusPanel } from './AIStatusPanel';

type RailTab = 'nodes' | 'ai';

/**
 * The right-hand rail of the play screen: match status, the player's match
 * actions, and tabs for the objective nodes and the AI. (The move list has its
 * own column to the left of the boards.) Between the large and extra-large
 * breakpoints the rail sits below the boards, as two columns.
 */
export function GameRail() {
  const match = useGameStore((s) => s.match);
  const difficulty = useGameStore((s) => s.difficulty);
  const thinking = useGameStore((s) => s.ai.thinking);
  const drawOffer = useGameStore((s) => s.drawOffer);
  const aiDrawOffer = useGameStore((s) => s.aiDrawOffer);
  const undo = useGameStore((s) => s.undo);
  const startReview = useGameStore((s) => s.startReview);
  const offerDraw = useGameStore((s) => s.offerDraw);
  const openDialog = useGameStore((s) => s.openDialog);
  const passTurn = useGameStore((s) => s.passTurn);
  const acceptAIDrawOffer = useGameStore((s) => s.acceptAIDrawOffer);
  const declineAIDrawOffer = useGameStore((s) => s.declineAIDrawOffer);
  const view = useGameView();
  const now = useNow(1000, !match.result);
  const [tab, setTab] = useState<RailTab>('nodes');
  const pos = match.position;

  const duration = (match.endedAt ?? now) - match.startedAt;
  const ruleset = identifyRuleset(match.rules);
  const humanMoves = match.records.some((r) => r.player === view.humanColor);
  const drawCooldown = drawOffer.lastOfferPly !== null && match.records.length - drawOffer.lastOfferPly < DRAW_OFFER_COOLDOWN;
  const repetition = pos.repetitionCount();
  const fullMove = Math.floor(match.records.length / 2) + 1;

  let headline: string;
  let tone = 'text-fg';
  if (match.result) {
    headline = resultSummary(match.result, match.rules);
    tone = match.result.winner === null ? 'text-fg' : match.result.winner === view.humanColor ? 'text-good' : 'text-bad';
  } else if (view.isHumanTurn) {
    headline = view.mustPass ? 'No legal action: you must pass' : 'Your move';
  } else {
    headline = thinking ? 'The AI is thinking' : 'The AI is to move';
    tone = 'text-fg-2';
  }

  return (
    <div className="flex h-full min-h-0 flex-col lg:grid lg:grid-cols-2 lg:gap-x-8 xl:flex xl:flex-col">
      <div className="space-y-3 pb-4">
        <div>
          <h2 className={`display text-[22px] font-medium leading-tight ${tone}`} aria-live="polite">
            {headline}
          </h2>
          <p className="num mt-1 text-xs text-fg-3">
            Move {fullMove}  ·  {formatDuration(duration)}  ·  {DIFFICULTY_LABELS[difficulty]} AI
          </p>
          <p className="mt-0.5 text-xs text-fg-3">{ruleset ? ruleset.name : 'Custom rules'}</p>
        </div>

        <dl className="grid grid-cols-2 gap-x-4 border-y border-line py-2.5 text-xs">
          <div>
            <dt className="text-fg-3">
              <Tooltip
                content={
                  pos.rules.progressRule === 'capture'
                    ? '100 half-moves in a row without a capture is a draw'
                    : '100 half-moves in a row without a capture or node change is a draw'
                }
              >
                <span tabIndex={0} className="underline decoration-line-strong decoration-dotted underline-offset-2">
                  Quiet moves
                </span>
              </Tooltip>
            </dt>
            <dd className="num mt-0.5 text-fg-2">
              {pos.halfmoveClock}
              <span className="text-fg-3"> / {pos.rules.noProgressLimit}</span>
            </dd>
            <div className="mt-1.5 h-[2px] overflow-hidden bg-line" aria-hidden>
              <div
                className={`h-full ${pos.halfmoveClock > 80 ? 'bg-warn' : 'bg-fg-3'}`}
                style={{ width: `${Math.min(100, (pos.halfmoveClock / pos.rules.noProgressLimit) * 100)}%` }}
              />
            </div>
          </div>
          <div>
            <dt className="text-fg-3">
              <Tooltip content="Times this exact position has occurred. The third time is a draw.">
                <span tabIndex={0} className="underline decoration-line-strong decoration-dotted underline-offset-2">
                  Repetition
                </span>
              </Tooltip>
            </dt>
            <dd className="num mt-0.5 text-fg-2">
              {repetition}
              <span className="text-fg-3"> / {pos.rules.repetitionLimit}</span>
            </dd>
          </div>
        </dl>

        {aiDrawOffer && !match.result && (
          <div className="rounded-[5px] border border-accent/40 bg-accent-soft px-3 py-2.5" role="alert">
            <p className="text-sm font-medium text-fg">The AI offers a draw</p>
            <p className="mt-0.5 text-xs text-fg-2">{aiDrawOffer.reason}</p>
            <div className="mt-2 flex gap-2">
              <Button size="sm" variant="primary" onClick={acceptAIDrawOffer}>
                Accept
              </Button>
              <Button size="sm" variant="ghost" onClick={declineAIDrawOffer}>
                Decline
              </Button>
            </div>
          </div>
        )}
        {drawOffer.status !== 'idle' && drawOffer.message && !match.result && (
          <p className="border-l-2 border-line-strong pl-2.5 text-xs text-fg-2">
            {drawOffer.status === 'pending' ? 'Draw offered. The AI is considering it.' : `Draw declined: ${drawOffer.message}`}
          </p>
        )}

        <div className="flex flex-wrap gap-2">
          {view.mustPass && (
            <Button variant="primary" icon={SkipForward} onClick={passTurn} className="w-full">
              Pass turn
            </Button>
          )}
          {/* Once the game is over there is nothing to take back: the game review takes Undo's place. */}
          {match.result ? (
            <Button variant="primary" icon={ChartLine} onClick={startReview} title="Step through the game, move by move" className="flex-1">
              Analyse
            </Button>
          ) : (
            <Button icon={Undo2} onClick={undo} disabled={!humanMoves} title="Take back your last move (U)" className="flex-1">
              Undo
            </Button>
          )}
          <Button
            icon={Handshake}
            onClick={offerDraw}
            loading={drawOffer.status === 'pending'}
            disabled={!!match.result || !view.isHumanTurn || drawCooldown}
            title={drawCooldown ? `You can offer again after ${DRAW_OFFER_COOLDOWN} half-moves` : 'Offer the AI a draw'}
            className="flex-1"
          >
            Draw
          </Button>
          <Button variant="danger" icon={Flag} onClick={() => openDialog('confirm-resign')} disabled={!!match.result} className="flex-1">
            Resign
          </Button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col border-t border-line pt-3 lg:border-t-0 lg:pt-0 xl:border-t xl:pt-3">
        <Segmented<RailTab>
          ariaLabel="Match details"
          value={tab}
          onChange={setTab}
          size="sm"
          // 36px touch targets on phones; the compact tabs from 640px, where the rail's height is budgeted.
          className="mb-3 self-start max-sm:[&>button]:h-9 max-sm:[&>button]:min-w-12 max-sm:[&>button]:justify-center"
          options={[
            { value: 'nodes', label: 'Nodes' },
            { value: 'ai', label: 'AI' },
          ]}
        />
        <div className="min-h-0 flex-1 overflow-y-auto">
          {tab === 'nodes' && <ObjectivePanel />}
          {tab === 'ai' && <AIStatusPanel />}
        </div>
      </div>
    </div>
  );
}
