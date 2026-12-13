import type { MatchStats } from '../../engine/analysis';
import { squareLabel } from '../../engine/board';
import { PLAYER_NAMES, type Player } from '../../types/game';
import { NodeMark } from '../Board/BoardShell';
import { EMPTY_COLOR, TEAM_COLORS } from './chartTheme';
import { formatClock, formatPercent } from './format';
import { AnalysisSection, LegendItem, Swatch } from './parts';
import { SegmentedBar } from './SegmentedBar';

/**
 * One metric for one node as a tug-of-war bar: Blue grows from the left,
 * Purple from the right, the unoccupied share sits between them. Side is
 * readable from position alone; the printed values sit under their ends.
 */
function ShareRow({
  label,
  node,
  values,
  whole,
  format,
}: {
  label: string;
  node: string;
  /** Blue, Purple, unoccupied. */
  values: readonly [number, number, number];
  whole: number;
  format: (v: number) => string;
}) {
  const [blue, purple, empty] = values;
  const text = (name: string, v: number) => `${name} ${format(v)} (${formatPercent(v, whole)})`;
  return (
    <div className="grid grid-cols-[5.25rem_minmax(0,1fr)] items-center gap-x-3 gap-y-1.5">
      <span className="text-xs text-fg-3">{label}</span>
      <SegmentedBar
        height={8}
        ariaLabel={`${node}, ${label.toLowerCase()}: ${text(PLAYER_NAMES[0], blue)}, ${text(PLAYER_NAMES[1], purple)}, ${text('unoccupied', empty)}`}
        segments={[
          { key: 'blue', value: blue, color: TEAM_COLORS[0], label: text(PLAYER_NAMES[0], blue) },
          { key: 'empty', value: empty, color: EMPTY_COLOR, label: text('Unoccupied', empty) },
          { key: 'purple', value: purple, color: TEAM_COLORS[1], label: text(PLAYER_NAMES[1], purple) },
        ]}
      />
      <div className="num col-start-2 grid grid-cols-3 gap-2 text-[11px] text-fg-2" aria-hidden>
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <Swatch color={TEAM_COLORS[0]} shape="square" />
          {format(blue)} <span className="text-fg-3">{formatPercent(blue, whole)}</span>
        </span>
        <span className="whitespace-nowrap text-center text-fg-3">{empty > 0 ? `${format(empty)} empty` : ''}</span>
        <span className="inline-flex items-center justify-end gap-1.5 whitespace-nowrap">
          {format(purple)} <span className="text-fg-3">{formatPercent(purple, whole)}</span>
          <Swatch color={TEAM_COLORS[1]} shape="square" />
        </span>
      </div>
    </div>
  );
}

/**
 * How long each player controlled each objective node: wall-clock time
 * (controlMs) and share of half-moves (controlPlies / totalPlies).
 */
const COUNT_WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
const countWord = (n: number) => COUNT_WORDS[n] ?? String(n);

export function ObjectiveControlCard({
  stats,
  nodesToWin,
  humanColor,
  live,
}: {
  stats: MatchStats;
  /** Nodes a side must occupy at once to win under this game's rules. */
  nodesToWin: number;
  humanColor: Player;
  live: boolean;
}) {
  const k = stats.objectives.length;
  const winText = nodesToWin < k ? `any ${countWord(nodesToWin)} of the ${countWord(k)} nodes` : `all ${countWord(k)} nodes`;
  const dur = stats.durationMs;
  const plies = stats.totalPlies;

  // Share of all "node-time" (every node, the whole game) each side held.
  const nodeTime: [number, number] = [0, 0];
  for (let i = 0; i < k; i++) {
    nodeTime[0] += stats.controlMs[i][0];
    nodeTime[1] += stats.controlMs[i][1];
  }

  return (
    <AnalysisSection
      title="Objective control"
      caption={
        <>
          A side wins by holding {winText} at once. Node-time held:{' '}
          <span className="num text-fg-2">{formatPercent(nodeTime[0], dur * k)}</span> Blue,{' '}
          <span className="num text-fg-2">{formatPercent(nodeTime[1], dur * k)}</span> Purple
          {live && ' so far'}.
        </>
      }
    >
      <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-fg-2">
        <LegendItem color={TEAM_COLORS[0]}>
          {PLAYER_NAMES[0]} <span className="text-fg-3">{humanColor === 0 ? 'you' : 'AI'}, from the left</span>
        </LegendItem>
        <LegendItem color={EMPTY_COLOR}>Unoccupied</LegendItem>
        <LegendItem color={TEAM_COLORS[1]}>
          {PLAYER_NAMES[1]} <span className="text-fg-3">{humanColor === 1 ? 'you' : 'AI'}, from the right</span>
        </LegendItem>
      </div>

      <div className="space-y-6">
        {stats.objectives.map((sq, i) => {
          const label = squareLabel(sq);
          const ms = stats.controlMs[i];
          const cp = stats.controlPlies[i];
          const taken = stats.nodeCaptures[i];
          const msValues: [number, number, number] = [ms[0], ms[1], Math.max(0, dur - ms[0] - ms[1])];
          const plyValues: [number, number, number] = [cp[0], cp[1], Math.max(0, plies - cp[0] - cp[1])];
          return (
            <div key={sq}>
              <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <h4 className="inline-flex items-center gap-2 text-sm font-medium text-fg">
                  <NodeMark />
                  {label}
                </h4>
                <span className="text-xs text-fg-3">
                  Taken by Blue <span className="num text-fg-2">{taken[0]}&times;</span>, Purple{' '}
                  <span className="num text-fg-2">{taken[1]}&times;</span>
                </span>
              </div>
              <div className="space-y-3">
                <ShareRow label="Clock time" node={label} values={msValues} whole={dur} format={formatClock} />
                <ShareRow label="Half-moves" node={label} values={plyValues} whole={plies} format={String} />
              </div>
            </div>
          );
        })}
      </div>
      <p className="mt-6 text-[11px] leading-relaxed text-fg-3">
        Clock time runs from the start of the game; half-moves count the positions after each move in which the node was
        occupied.
      </p>
    </AnalysisSection>
  );
}
