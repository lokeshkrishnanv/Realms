import type { MatchStats } from '../../engine/analysis';
import type { MoveRecord } from '../../engine/game';
import { PIECE_NAMES, PLAYER_NAMES, type Player, type RulesConfig } from '../../types/game';
import { Stat } from '../ui';
import { formatClock, formatThink, plural } from './format';
import { LiveDot, TeamValues } from './parts';

function Unit({ children }: { children: string }) {
  return <span className="ml-1 font-sans text-xs font-normal text-fg-3">{children}</span>;
}

/** The match's headline numbers from `computeMatchStats`, as one quiet strip of figures. */
export function StatGrid({
  stats,
  records,
  rules,
  humanColor,
  live,
}: {
  stats: MatchStats;
  records: MoveRecord[];
  /** The game's own rules (the hints follow its node count and abilities). */
  rules: RulesConfig;
  humanColor: Player;
  live: boolean;
}) {
  const aiColor = (humanColor ^ 1) as Player;
  const k = stats.objectives.length;
  // The engine records nodesToWin only when fewer than all nodes are needed.
  const need = Math.min(k, rules.nodesToWin ?? k);
  const fullMoves = Math.ceil(stats.totalPlies / 2);

  // Average thinking time per action for each side.
  const thinkSum = [0, 0];
  const thinkCount = [0, 0];
  for (const r of records) {
    thinkSum[r.player] += Math.max(0, r.thinkMs);
    thinkCount[r.player]++;
  }
  // A side that has not moved yet has no average (not "0.0s").
  const avgThink = (p: Player) => (thinkCount[p] ? formatThink(thinkSum[p] / thinkCount[p]) : '-');

  const firstCapture = stats.firstCapturePly !== null ? records[stats.firstCapturePly - 1] : undefined;
  const nodesTaken: [number, number] = [0, 0];
  for (const node of stats.nodeCaptures) {
    nodesTaken[0] += node[0];
    nodesTaken[1] += node[1];
  }
  const split = (v: readonly number[]) => `${PLAYER_NAMES[0]} ${v[0]}, ${PLAYER_NAMES[1]} ${v[1]}`;

  return (
    <section
      aria-label="Match statistics"
      className="mt-7 grid animate-rise-in grid-cols-2 gap-x-2 gap-y-5 border-t border-line pt-5 sm:grid-cols-4 2xl:grid-cols-8"
    >
      <Stat
        label="Total moves"
        value={
          <>
            {stats.totalPlies}
            <Unit>half-moves</Unit>
          </>
        }
        hint={`${plural(fullMoves, 'full move')}: ${split(stats.moveCount)}`}
      />
      <Stat
        label="Duration"
        value={
          <span className="inline-flex items-center gap-2">
            {formatClock(stats.durationMs)}
            {live && <LiveDot />}
          </span>
        }
        hint={
          thinkCount[humanColor] + thinkCount[aiColor] > 0
            ? `Per move: you ${avgThink(humanColor)}, AI ${avgThink(aiColor)}`
            : 'The clock starts with the game'
        }
      />
      <Stat label="Pieces captured" value={stats.captures.total} hint={`Taken by ${split(stats.captures.byPlayer)}`} />
      <Stat label="Control changes" value={stats.objectiveChanges} hint={`Nodes taken: ${split(nodesTaken)}`} />
      <Stat
        label="Board shifts"
        value={<TeamValues values={stats.shifts} />}
        hint={rules.shiftGate ? 'Crossings by the Shifter or beside it' : 'Shifter jumps between dimensions'}
      />
      <Stat label="Shields raised" value={<TeamValues values={stats.shieldActivations} />} hint="Warden shield, once a match" />
      {rules.recruitment && (
        <Stat
          label="Recruitments"
          value={<TeamValues values={stats.recruits ?? [0, 0]} />}
          hint="Captured pieces deployed again"
        />
      )}
      <Stat
        label="Most nodes held"
        value={<TeamValues values={stats.maxNodesHeld} suffix={`/${k}`} />}
        hint={need < k ? `Of the ${k} nodes at once; ${need} win` : `Of the ${k} nodes, at once`}
      />
      <Stat
        label="First capture"
        value={
          stats.firstCapturePly === null ? (
            <span className="text-fg-3">None</span>
          ) : (
            <>
              <span className="mr-1 font-sans text-xs font-normal text-fg-3">ply</span>
              {stats.firstCapturePly}
            </>
          )
        }
        hint={
          firstCapture?.captured && firstCapture.pieceType >= 0
            ? `${PLAYER_NAMES[firstCapture.player]} ${PIECE_NAMES[firstCapture.pieceType]} took a ${PIECE_NAMES[firstCapture.captured.type]}`
            : 'No piece captured yet'
        }
      />
    </section>
  );
}
