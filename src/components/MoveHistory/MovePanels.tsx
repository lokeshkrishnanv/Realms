/**
 * Where the move list lives on the play screen:
 *   MovesColumn - a full column to the left of the boards (large screens).
 *   MoveStrip   - one scrolling line just above the board (small screens, where
 *                 there is no room beside it).
 */
import { useEffect, useRef } from 'react';
import type { MoveRecord } from '../../engine/game';
import { useGameStore } from '../../store/gameStore';
import { isDecisive } from '../../store/powers';
import { MoveCell, MoveHistory } from './MoveHistory';

export function MovesColumn() {
  const count = useGameStore((s) => s.match.records.length);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="mb-2 flex items-baseline justify-between">
        <h2 className="panel-title">Moves</h2>
        <span className="num text-[11px] text-fg-3">{count === 0 ? '' : `${count} half-move${count === 1 ? '' : 's'}`}</span>
      </div>
      <div className="min-h-0 flex-1">
        <MoveHistory />
      </div>
    </div>
  );
}

export function MoveStrip() {
  const records = useGameStore((s) => s.match.records);
  const result = useGameStore((s) => s.match.result);
  const scroller = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [records.length]);

  if (records.length === 0) {
    return <p className="px-1 text-xs text-fg-3">No moves yet. Blue moves first.</p>;
  }
  const rows: [MoveRecord, MoveRecord | undefined][] = [];
  for (let i = 0; i < records.length; i += 2) rows.push([records[i], records[i + 1]]);
  const last = records[records.length - 1];
  return (
    <ol ref={scroller} aria-label="Moves" className="flex items-center gap-3 overflow-x-auto whitespace-nowrap border-y border-line px-1 py-1">
      {rows.map(([a, b], i) => (
        <li key={i} className="flex shrink-0 items-center gap-0.5">
          <span className="num text-[12px] text-fg-3">{i + 1}.</span>
          <MoveCell rec={a} latest={a === last} decisive={isDecisive(a, records, result)} />
          {b && <MoveCell rec={b} latest={b === last} decisive={isDecisive(b, records, result)} />}
        </li>
      ))}
    </ol>
  );
}
