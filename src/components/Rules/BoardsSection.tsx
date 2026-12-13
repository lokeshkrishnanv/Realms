import { useMemo, useState } from 'react';
import { coordName, dimOf, mirrorSquare } from '../../engine/board';
import { Position } from '../../engine/gameState';
import { BLUE, DIMENSION_NAMES, PIECE_NAMES, PLAYER_NAMES, PieceType, opponentOf, type Dimension, type Player } from '../../types/game';
import { PieceToken } from '../Piece/PieceToken';
import { Segmented } from '../ui';
import {
  armyComposition,
  coordinateExamples,
  homeBoards,
  inWords,
  joinWords,
  piecesOn,
  setupIsPointSymmetric,
  sq,
  squareContents,
  startingLayout,
  startingSquares,
  symmetryExamples,
} from './diagrams';
import { useManualRules, type ManualRules } from './manualRules';
import { ChapterLink } from './RulesHero';
import { BoardName, Clauses, DiagramBoard, DiagramLegend, Plate, RuleSection, SquareChip, TOUCH_SEGMENTS } from './RulesUI';
import { SECTIONS, sectionNumber } from './rulesNav';

function boardNodes(m: ManualRules, dim: Dimension) {
  return dim === 0 ? m.surfaceNodes : m.shadowNodes;
}

function nodesOn(m: ManualRules, dim: Dimension): string {
  return joinWords(boardNodes(m, dim).map(coordName));
}

function nodeCount(m: ManualRules, dim: Dimension): string {
  const n = boardNodes(m, dim).length;
  return `${inWords(n)} objective node${n === 1 ? '' : 's'}`;
}

/* ------------------------------------------------------------------ */
/* The two boards and coordinates                                      */
/* ------------------------------------------------------------------ */

function homeOf(m: ManualRules, dim: Dimension): string {
  const homes = homeBoards(m.rules);
  return joinWords((dim === 0 ? homes.surface : homes.shadow).map((t) => `${PIECE_NAMES[t]}s`));
}

function CoordinatePlate() {
  const m = useManualRules();
  const position = useMemo(() => Position.initial(m.rules), [m.rules]);
  const examples = useMemo(() => coordinateExamples(m.objectives), [m.objectives]);
  const [picked, setCoord] = useState<string>('F1');
  const coord = examples.includes(picked) ? picked : examples[0];
  const [view, setView] = useState<'blue' | 'purple'>('blue');
  const surfaceSq = sq(`Su:${coord}`);
  const shadowSq = mirrorSquare(surfaceSq);
  const highlight = useMemo(() => [surfaceSq, shadowSq], [surfaceSq, shadowSq]);
  const flipped = view === 'purple';

  const boardLabel = (dim: Dimension) =>
    `Starting position, ${DIMENSION_NAMES[dim]} board${flipped ? ", seen from Purple's side" : ''}: ${piecesOn(
      position,
      dim,
    )}. Objective nodes on this board: ${nodesOn(m, dim) || 'none'}. Highlighted square: ${coord}.`;

  return (
    <Plate
      n={1}
      title="Same name, different square."
      caption="The starting position on both boards. Pick a coordinate: it names one square on each board, and what happens on one never changes the other."
      legend={<DiagramLegend keys={['highlight', 'node']} labels={{ highlight: `Coordinate ${coord} on each board` }} />}
      controls={
        <>
          <Segmented<string>
            ariaLabel="Coordinate to mark on both boards"
            size="sm"
            className={`flex-wrap ${TOUCH_SEGMENTS}`}
            value={coord}
            onChange={setCoord}
            options={examples.map((c) => ({ value: c, label: <span className="num">{c}</span> }))}
          />
          <Segmented<'blue' | 'purple'>
            ariaLabel="View the boards from"
            size="sm"
            className={TOUCH_SEGMENTS}
            value={view}
            onChange={setView}
            options={[
              { value: 'blue', label: 'Blue’s side', title: "Blue's view: rank 1 at the bottom" },
              { value: 'purple', label: 'Purple’s side', title: "Purple's view: both boards rotated 180°" },
            ]}
          />
        </>
      }
    >
      <div className="mx-auto grid max-w-[760px] grid-cols-2 gap-3 sm:gap-6">
        {([0, 1] as const).map((dim) => (
          <DiagramBoard
            key={dim}
            position={position}
            dimension={dim}
            flipped={flipped}
            highlight={highlight}
            note={dim === 0 ? 'the light board' : 'the dark board'}
            label={boardLabel(dim)}
            caption={`${homeOf(m, dim)} start only here.`}
          />
        ))}
      </div>
      <dl className="mx-auto mt-5 grid max-w-[760px] gap-x-6 gap-y-2 border-t border-line pt-4 text-[14px] sm:grid-cols-2" aria-live="polite">
        {[surfaceSq, shadowSq].map((s) => (
          <div key={s} className="flex flex-wrap items-baseline gap-x-2.5">
            <dt>
              <SquareChip square={s} long />
            </dt>
            <dd className="text-fg-2">{squareContents(position, s)}</dd>
          </div>
        ))}
      </dl>
    </Plate>
  );
}

export function BoardsSection() {
  const m = useManualRules();
  return (
    <RuleSection
      section={SECTIONS.boards}
      lead="Realms is played on two complete 8 × 8 boards side by side. They share one coordinate system, but they are two different places."
    >
      <Clauses>
        <>
          Both boards use the same grid: files <strong>A to H</strong> from left to right and ranks <strong>1 to 8</strong>{' '}
          from Blue’s side to Purple’s. Rank 1 is Blue’s home edge, rank 8 is Purple’s.
        </>
        <>
          The same coordinate on the other board is a <strong>different square</strong>: Surface D4 and Shadow D4 are two
          separate squares. Compact notation writes them <SquareChip square={sq('Su:D4')} /> and{' '}
          <SquareChip square={sq('Sh:D4')} />.
        </>
        <>
          The <BoardName dimension={0} /> is the light board. Under the {m.label} it holds {nodeCount(m, 0)}
          {boardNodes(m, 0).length > 0 && <>: {nodesOn(m, 0)}</>}.
        </>
        <>
          The <BoardName dimension={1} /> is the dark board. Under the {m.label} it holds {nodeCount(m, 1)}
          {boardNodes(m, 1).length > 0 && <>: {nodesOn(m, 1)}</>}.
        </>
        {m.gate ? (
          <>
            Pieces only interact with pieces on their own board: they never block, attack, capture or push across dimensions.
            A piece changes board only by <strong>shifting</strong> to the matching square on the other board, which must be
            empty: the Shifter can always shift, and any piece standing next to its own Shifter can too (
            <ChapterLink id={SECTIONS.shifting.id}>Chapter {sectionNumber(SECTIONS.shifting)}</ChapterLink>).
          </>
        ) : (
          <>
            Pieces only interact with pieces on their own board: they never block, attack or capture across dimensions. The
            one link between the boards is the Shifter, whose shift needs the matching square on the other board to be empty.
          </>
        )}
      </Clauses>
      <CoordinatePlate />
    </RuleSection>
  );
}

/* ------------------------------------------------------------------ */
/* Starting positions                                                  */
/* ------------------------------------------------------------------ */

function SetupTable({ player }: { player: Player }) {
  const { rules } = useManualRules();
  const rows = startingLayout(player, rules);
  const first = player === rules.firstPlayer;
  const captionId = `rules-setup-${player}`;
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-3 border-b border-line-strong pb-2.5">
        <h3 id={captionId} className="display flex items-center gap-2 text-[18px] font-medium text-fg">
          <span className={`h-2 w-2 rounded-full ${player === 0 ? 'bg-team-blue' : 'bg-team-purple'}`} aria-hidden />
          {PLAYER_NAMES[player]}
        </h3>
        <span className="text-[12px] text-fg-3">{first ? 'Moves first' : 'Moves second'}</span>
      </div>
      <table className="w-full text-[14px]" aria-labelledby={captionId}>
        <thead>
          <tr className="border-b border-line text-left">
            <th scope="col" className="eyebrow py-2.5 pr-3 font-semibold">
              Piece
            </th>
            <th scope="col" className="eyebrow w-[28%] py-2.5 pr-3 font-semibold">
              Surface
            </th>
            <th scope="col" className="eyebrow w-[28%] py-2.5 font-semibold">
              Shadow
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.type} className="border-b border-line last:border-0">
              <th scope="row" className="py-1.5 pr-3 text-left font-normal text-fg">
                <span className="flex items-center gap-2.5">
                  <span aria-hidden>
                    <PieceToken type={r.type} owner={player} size="1.9rem" />
                  </span>
                  {PIECE_NAMES[r.type]}
                </span>
              </th>
              {r.squares.map((list, dim) => (
                <td key={dim} className="num py-1.5 pr-3 text-[13px] text-fg">
                  {list.length ? (
                    list.map(coordName).join(', ')
                  ) : (
                    <>
                      <span className="text-fg-3" aria-hidden>
                        –
                      </span>
                      <span className="sr-only">none</span>
                    </>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Both boards as a game starts; when the armies include Rams, their squares are marked. */
function StartingPlate() {
  const m = useManualRules();
  const position = useMemo(() => Position.initial(m.rules), [m.rules]);
  const rams = useMemo(() => startingSquares(PieceType.Ram, m.rules).map((p) => p.square), [m.rules]);
  const where = (dim: Dimension) =>
    joinWords(
      startingSquares(PieceType.Ram, m.rules)
        .filter((p) => dimOf(p.square) === dim)
        .map((p) => `${PLAYER_NAMES[p.owner]} ${coordName(p.square)}`),
    );
  return (
    <Plate
      n={1}
      title="The starting position."
      caption={
        <>
          {m.label}: {inWords(m.army.total)} pieces a side, {inWords(m.army.surface)} on the Surface and{' '}
          {inWords(m.army.shadow)} in the Shadow.
          {rams.length > 0 && <> The marked squares are where the Rams start, one per board for each side.</>}
        </>
      }
      legend={rams.length > 0 ? <DiagramLegend keys={['highlight', 'node']} labels={{ highlight: 'A Ram’s starting square' }} /> : <DiagramLegend keys={['node']} />}
    >
      <div className="mx-auto grid max-w-[760px] grid-cols-2 gap-3 sm:gap-6">
        {([0, 1] as const).map((dim) => (
          <DiagramBoard
            key={dim}
            position={position}
            dimension={dim}
            highlight={rams}
            note={rams.length > 0 ? `Rams: ${where(dim)}` : undefined}
            label={`Starting position, ${DIMENSION_NAMES[dim]} board: ${piecesOn(position, dim)}.`}
          />
        ))}
      </div>
    </Plate>
  );
}

export function SetupSection() {
  const m = useManualRules();
  const { rules } = m;
  const homes = homeBoards(rules);
  const names = (types: readonly number[]) => joinWords(types.map((t) => `${PIECE_NAMES[t]}s`));
  const first = rules.firstPlayer;
  return (
    <RuleSection
      section={SECTIONS.setup}
      lead={`Every game starts from the same position. Under the ${m.label} each side has ${inWords(m.army.total)} pieces: ${inWords(
        m.army.surface,
      )} on the Surface and ${inWords(m.army.shadow)} in the Shadow.`}
    >
      <div className="grid gap-x-12 gap-y-10 md:grid-cols-2">
        <SetupTable player={first} />
        <SetupTable player={opponentOf(first)} />
      </div>
      <Clauses>
        <>Each side has {armyComposition(BLUE, rules)}.</>
        <>
          {names(homes.surface)} start on the Surface, {names(homes.shadow)} in the Shadow, and {names(homes.both)} start one
          on each board.{' '}
          {m.gate ? (
            <>
              A piece changes board only by <strong>shifting</strong>: the Shifter itself, or a piece standing next to it.
            </>
          ) : (
            <>
              Apart from the Shifter, <strong>a piece stays on its starting board for the whole game</strong>.
            </>
          )}
        </>
        {setupIsPointSymmetric(rules) && (
          <>
            Purple’s layout is Blue’s rotated 180° on each board: every Purple piece mirrors its Blue twin through the centre
            ({joinWords(symmetryExamples(rules))}, and so on).
          </>
        )}
        <>{PLAYER_NAMES[first]} makes the first move of every game.</>
      </Clauses>
      <StartingPlate />
    </RuleSection>
  );
}
