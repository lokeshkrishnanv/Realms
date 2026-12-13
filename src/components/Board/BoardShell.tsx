import type { ReactNode } from 'react';
import { coordName, dimOf, squareLabel } from '../../engine/board';
import { useGameView } from '../../hooks/useGame';
import { useGameStore } from '../../store/gameStore';
import { DIMENSION_NAMES, PLAYER_NAMES, type Dimension } from '../../types/game';

/** Small brass diamond used to mark objective nodes in text. */
export function NodeMark({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 10 10" className={`inline-block h-[0.7em] w-[0.7em] ${className}`} aria-hidden>
      <path d="M5 0.6 L9.4 5 L5 9.4 L0.6 5 Z" fill="var(--accent)" />
      <path d="M5 2.6 L7.4 5 L5 7.4 L2.6 5 Z" fill="var(--bg)" opacity="0.35" />
    </svg>
  );
}

/**
 * Frame around one board: its name, the objective nodes it holds (and who
 * occupies them) and how many pieces each side has on it.
 */
export function BoardShell({ dimension, children }: { dimension: Dimension; children: ReactNode }) {
  const pos = useGameStore((s) => s.match.position);
  const view = useGameView();
  const nodes = Array.from(pos.objectives)
    .map((sq, i) => ({ sq, owner: view.owners[i] }))
    .filter((n) => dimOf(n.sq) === dimension);
  const counts = [0, 0];
  for (const p of pos.livePieces()) if (dimOf(p.square) === dimension) counts[p.owner]++;
  const { total, need } = view.nodes;
  const goal = need === total ? `all ${total} nodes win` : `any ${need} of the ${total} nodes win`;

  return (
    <section className="flex min-w-0 flex-col" aria-label={`${DIMENSION_NAMES[dimension]} board`}>
      <header className="mb-2 flex items-baseline justify-between gap-3 px-0.5">
        <div className="flex items-baseline gap-2">
          <h2 className="display text-[17px] font-medium leading-none text-fg">{DIMENSION_NAMES[dimension]}</h2>
          <span className={`text-[11px] ${dimension === 0 ? 'text-dim-surface' : 'text-dim-shadow'}`}>
            {dimension === 0 ? 'the near dimension' : 'the far dimension'}
          </span>
        </div>
        <div className="flex items-center gap-3 text-xs text-fg-2">
          {nodes.map((n) => (
            <span
              key={n.sq}
              className="num inline-flex items-center gap-1"
              title={`Objective node ${squareLabel(n.sq)}: ${n.owner === -1 ? 'unoccupied' : `held by ${PLAYER_NAMES[n.owner]}`} (${goal}, occupied at once)`}
            >
              <NodeMark />
              {coordName(n.sq)}
              <span
                className={`ml-0.5 inline-block h-1.5 w-1.5 rounded-full ${
                  n.owner === 0 ? 'bg-team-blue' : n.owner === 1 ? 'bg-team-purple' : 'bg-line-strong'
                }`}
              />
            </span>
          ))}
          <span className="num" title="Pieces on this board: Blue / Purple">
            <span className="text-team-blue">{counts[0]}</span>
            <span className="text-fg-3"> / </span>
            <span className="text-team-purple">{counts[1]}</span>
          </span>
        </div>
      </header>
      {children}
    </section>
  );
}
