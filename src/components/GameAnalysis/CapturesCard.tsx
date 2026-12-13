import { useMemo } from 'react';
import type { MatchStats } from '../../engine/analysis';
import type { MoveRecord } from '../../engine/game';
import type { PieceSetup } from '../../engine/gameState';
import { BASE_PIECE_VALUES, MoveKind, PIECE_NAMES, PIECE_TYPES, PLAYER_NAMES, PieceType, type Player } from '../../types/game';
import { PieceToken } from '../Piece/PieceToken';
import { plural } from './format';
import { AnalysisSection, Swatch } from './parts';
import { TEAM_COLORS } from './chartTheme';

/** Numeric cell that recedes when the value is zero. */
function Count({ value, className = '' }: { value: number; className?: string }) {
  return <td className={`num py-2 text-right ${value ? 'text-fg' : 'text-fg-3/70'} ${className}`}>{value}</td>;
}

/**
 * Actions of one piece type as a butterfly: Blue's bar grows left from the
 * centre line, Purple's grows right (side is readable from position alone).
 */
function ActivityBars({ blue, purple, max }: { blue: number; purple: number; max: number }) {
  const pct = (v: number) => `${max > 0 ? (v / max) * 100 : 0}%`;
  return (
    <div className="flex h-2 items-center" aria-hidden>
      <div className="flex h-full flex-1 justify-end">
        {blue > 0 && <div className="h-full rounded-l-[3px] bg-team-blue" style={{ width: pct(blue) }} />}
      </div>
      <div className="mx-[2px] h-3.5 w-px bg-line-strong" />
      <div className="flex h-full flex-1">
        {purple > 0 && <div className="h-full rounded-r-[3px] bg-team-purple" style={{ width: pct(purple) }} />}
      </div>
    </div>
  );
}

/**
 * Captured pieces by owner (the piece images, in the order they fell) and how
 * often each piece type acted (stats.pieceMoves, split by player from the records).
 */
export function CapturesCard({
  stats,
  records,
  setup,
  humanColor,
}: {
  stats: MatchStats;
  records: MoveRecord[];
  setup: PieceSetup[];
  humanColor: Player;
}) {
  const lost = stats.captures.lostByPlayer;

  // Actions per piece type for each player (sums to stats.pieceMoves).
  const actions = useMemo(() => {
    const a: [number[], number[]] = [
      PIECE_TYPES.map(() => 0),
      PIECE_TYPES.map(() => 0),
    ];
    for (const r of records) if (r.pieceType >= 0) a[r.player][r.pieceType]++;
    return a;
  }, [records]);
  const maxSide = Math.max(1, ...actions[0], ...actions[1]);
  const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);

  const startCount: [number, number] = [0, 0];
  for (const p of setup) startCount[p.owner]++;
  // The piece types this game fielded (the Ram only under rulesets that have it), plus any that somehow acted or fell.
  const types = PIECE_TYPES.filter(
    (t) => setup.some((p) => p.type === t) || actions[0][t] + actions[1][t] > 0 || lost[0].includes(t) || lost[1].includes(t),
  );
  const pushes = useMemo(() => {
    const c: [number, number] = [0, 0];
    for (const r of records) if (r.kind === MoveKind.Push) c[r.player]++;
    return c;
  }, [records]);
  const hasRams = types.includes(PieceType.Ram);

  return (
    <AnalysisSection title="Captures and piece activity" caption="The pieces each side lost, in the order they fell, and how often each piece type moved.">
      <div className="space-y-4">
        {([0, 1] as const).map((p) => {
          const list = lost[p];
          const material = list.reduce<number>((sum, t) => sum + BASE_PIECE_VALUES[t], 0);
          return (
            <div key={p}>
              <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <h4 className="inline-flex items-center gap-2 text-sm font-medium text-fg">
                  <Swatch color={TEAM_COLORS[p]} className="self-center" />
                  {PLAYER_NAMES[p]} lost {plural(list.length, 'piece')}
                  <span className="font-normal text-fg-3">{p === humanColor ? 'you' : 'AI'}</span>
                </h4>
                <span className="num text-[11px] text-fg-3">
                  {material > 0 && <>material &minus;{material} &middot; </>}
                  {stats.piecesRemaining[p]} of {startCount[p]} left
                </span>
              </div>
              <div className="surface-sunken flex min-h-[3.5rem] items-center px-2 py-1">
                {list.length === 0 ? (
                  <p className="px-1 text-xs text-fg-3">No losses.</p>
                ) : (
                  <ul className="flex flex-wrap" aria-label={`${PLAYER_NAMES[p]} pieces captured, in order`}>
                    {list.map((t, i) => (
                      <li key={i} title={`${PLAYER_NAMES[p]} ${PIECE_NAMES[t]}`}>
                        {/* The token names itself ("Blue Tower"); hidden so the list reads each piece once. */}
                        <span aria-hidden className="block">
                          <PieceToken type={t} owner={p} size="2.75rem" />
                        </span>
                        <span className="sr-only">{PIECE_NAMES[t]}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-6 overflow-x-auto">
        <table className="w-full min-w-[21rem] border-collapse text-xs">
          <caption className="sr-only">Pieces lost and actions taken by piece type, for Blue and Purple</caption>
          <thead>
            <tr className="eyebrow text-[10px]">
              <th scope="col" rowSpan={2} className="border-b border-line pb-2 text-left align-bottom font-semibold">
                Piece
              </th>
              <th scope="colgroup" colSpan={2} className="pb-1.5 pl-3 font-semibold">
                <span className="block border-b border-line pb-1 text-center">Lost</span>
              </th>
              <th scope="colgroup" colSpan={3} className="pb-1.5 pl-5 font-semibold">
                <span className="block border-b border-line pb-1 text-center">Actions</span>
              </th>
            </tr>
            <tr className="border-b border-line text-[11px] text-fg-3">
              <th scope="col" className="w-12 pb-2 text-right font-normal">
                Blue
              </th>
              <th scope="col" className="w-14 pb-2 text-right font-normal">
                Purple
              </th>
              <th scope="col" className="w-10 pb-2 pl-5 text-right font-normal">
                Blue
              </th>
              <th scope="col" className="pb-2 font-normal">
                <span className="sr-only">Blue and Purple compared</span>
              </th>
              <th scope="col" className="w-12 pb-2 text-left font-normal">
                Purple
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {types.map((t) => {
              const lostB = lost[0].filter((x) => x === t).length;
              const lostP = lost[1].filter((x) => x === t).length;
              return (
                <tr key={t}>
                  <th scope="row" className="py-1 pr-2 text-left font-normal">
                    <span className="inline-flex items-center gap-2 text-fg-2">
                      <span aria-hidden className="inline-flex">
                        <PieceToken type={t} owner={humanColor} size="1.75rem" shadow={false} />
                      </span>
                      {PIECE_NAMES[t]}
                    </span>
                  </th>
                  <Count value={lostB} />
                  <Count value={lostP} />
                  <Count value={actions[0][t]} className="pl-5" />
                  <td
                    className="px-2.5 py-2"
                    title={`${PIECE_NAMES[t]}: Blue ${plural(actions[0][t], 'action')}, Purple ${plural(actions[1][t], 'action')} (${stats.pieceMoves[t] ?? 0} in all)${
                      t === PieceType.Ram ? `, of which pushes: Blue ${pushes[0]}, Purple ${pushes[1]}` : ''
                    }`}
                  >
                    <ActivityBars blue={actions[0][t]} purple={actions[1][t]} max={maxSide} />
                  </td>
                  <Count value={actions[1][t]} className="text-left!" />
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t border-line-strong text-fg-2">
              <th scope="row" className="py-2 text-left font-medium">
                Total
              </th>
              <td className="num py-2 text-right">{lost[0].length}</td>
              <td className="num py-2 text-right">{lost[1].length}</td>
              <td className="num py-2 pl-5 text-right">{sum(actions[0])}</td>
              <td className="num px-2.5 py-2 text-center text-fg-3">
                {sum(stats.pieceMoves)} <span className="font-sans">in all</span>
              </td>
              <td className="num py-2 text-left">{sum(actions[1])}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      {hasRams && (
        <p className="mt-3 text-[11px] leading-relaxed text-fg-3">
          Ram actions include its pushes: <span className="num text-fg-2">{pushes[0]}</span> by Blue,{' '}
          <span className="num text-fg-2">{pushes[1]}</span> by Purple. A push drives an adjacent enemy one square back instead of
          moving the Ram.
        </p>
      )}
    </AnalysisSection>
  );
}
