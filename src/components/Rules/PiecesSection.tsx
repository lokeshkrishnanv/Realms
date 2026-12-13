import { useMemo, type MouseEvent, type ReactNode } from 'react';
import { coordName, dimOf, squareLabel } from '../../engine/board';
import { movementRule } from '../../engine/validation';
import { playableRulesets } from '../../engine/variants';
import { BASE_PIECE_VALUES, DIMENSION_NAMES, PIECE_LETTERS, PIECE_NAMES, PLAYER_NAMES, PieceType, type Square } from '../../types/game';
import { PieceToken } from '../Piece/PieceToken';
import {
  buildPieceDiagrams,
  buildPushDemo,
  inWords,
  joinWords,
  perSide,
  pieceLabel,
  piecesOn,
  quietMoves,
  startingSquares,
  wardenColourFacts,
  wardenFacts,
  type PieceDiagram,
  type PushDemo,
} from './diagrams';
import { rulesGroupLabel, useManualRules, type ManualRules } from './manualRules';
import { ChapterLink } from './RulesHero';
import { DiagramBoard, DiagramLegend, Note, Notation, PlayerName, RuleSection, SquareChip, type LegendKey } from './RulesUI';
import { SECTIONS, scrollToSection, sectionNumber } from './rulesNav';

function pieceText(type: PieceType, m: ManualRules): { capture: ReactNode; special: ReactNode } {
  switch (type) {
    case PieceType.Core:
      return {
        capture: 'Captures by stepping onto an adjacent enemy piece in any of the eight directions.',
        special:
          'None. It carries the highest material value, but losing it does not lose the game: no single piece has to be kept safe.',
      };
    case PieceType.Guard:
      return {
        capture: 'Captures an enemy one square up, down, left or right, never diagonally.',
        special: 'None. Cheap and sturdy: a natural piece to park on a node or to block a lane.',
      };
    case PieceType.Tower:
      return {
        capture: 'Captures the first enemy piece in a straight line, up to three squares away. Anything behind a blocker is out of reach.',
        special: 'None. The longest reach on the board, but every piece in its path, friend or foe, stops it.',
      };
    case PieceType.Lancer:
      return {
        capture: 'Captures only on the square where it lands; the pieces it leaps over are not affected.',
        special: 'Leaping. The only piece that ignores blockers, which makes it the natural raider of a defended node.',
      };
    case PieceType.Shifter:
      return {
        capture: 'Captures with its one-square moves, exactly like a Core. A dimension shift can never capture.',
        special: m.gate ? (
          <>
            Dimension shift: move to the identical coordinate on the other board, provided that square is empty. It is also
            a <strong>gate</strong>: any friendly piece standing next to it may shift the same way (
            <ChapterLink id={SECTIONS.shifting.id}>Chapter {sectionNumber(SECTIONS.shifting)}</ChapterLink>).
            {m.cooldown ? ` Shifts recharge: one every ${m.cooldown} of your moves, the gate included.` : ''}
          </>
        ) : (
          'Dimension shift: move to the identical coordinate on the other board, provided that square is empty. It is the only piece that can ever change boards.'
        ),
      };
    case PieceType.Warden:
      return {
        capture: 'Captures an enemy on a diagonally adjacent square.',
        special: `Shield, ${
          m.cooldown ? `once every ${m.cooldown} of your moves` : 'once per match'
        }: spend your turn to make the Warden and friendly pieces on its eight surrounding squares uncapturable during your opponent’s next move.`,
      };
    case PieceType.Ram:
      return {
        capture: 'Captures by stepping onto an adjacent enemy piece in any of the eight directions, exactly like a Core.',
        special: (
          <>
            <strong>Push.</strong> Instead of moving, drive an adjacent enemy piece one square straight back, in the same
            direction, into an empty square on the same board. The Ram stays where it is. A push never captures, and it cannot
            move a piece protected by a Warden shield.
            {m.cooldown ? ` Pushes recharge: one every ${m.cooldown} of your moves, for both Rams together.` : ''}
          </>
        ),
      };
  }
}

const MAX_VALUE = Math.max(...BASE_PIECE_VALUES);
const pieceAnchor = (type: PieceType) => `rules-piece-${PIECE_NAMES[type].toLowerCase()}`;

/** Both colours of a piece, standing side by side. */
function Specimen({ type, size, overlap }: { type: PieceType; size: string; overlap: string }) {
  return (
    <div className="flex items-end justify-center" aria-hidden>
      <PieceToken type={type} owner={0} size={size} />
      <PieceToken type={type} owner={1} size={size} className={overlap} />
    </div>
  );
}

function StartsOn({ type }: { type: PieceType }) {
  const { rules } = useManualRules();
  const starts = startingSquares(type, rules);
  return (
    <span className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
      {([0, 1] as const).map((owner) => {
        const mine = starts.filter((s) => s.owner === owner);
        if (!mine.length) return null;
        return (
          <span key={owner} className="inline-flex flex-wrap items-center gap-1.5">
            <PlayerName player={owner} />
            {mine.map((s) => (
              <SquareChip key={s.square} square={s.square} />
            ))}
          </span>
        );
      })}
    </span>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-x-4 gap-y-0.5 border-t border-line py-3 @min-[20rem]:grid-cols-[5.5rem_minmax(0,1fr)]">
      <dt className="eyebrow pt-[3px]">{label}</dt>
      <dd className="text-[14px] leading-[1.6] text-fg-2 [&_strong]:font-medium [&_strong]:text-fg">{children}</dd>
    </div>
  );
}

interface PreparedDiagram extends PieceDiagram {
  /** Empty squares the piece can move to. */
  dots: Square[];
  legend: LegendKey[];
}

function prepare(d: PieceDiagram): PreparedDiagram {
  const legend: LegendKey[] = ['move'];
  if (d.analysis.captures.length) legend.push('capture');
  if (d.analysis.blocked.length) legend.push('blocked');
  if (d.analysis.shift !== null) legend.push('shift');
  if (d.analysis.pushes.length) legend.push('push');
  return { ...d, dots: quietMoves(d.analysis), legend };
}

/** What a Warden's square colour means for the nodes under these rules. */
function wardenColourText(m: ManualRules): string | null {
  const wardens = wardenFacts(m.rules);
  if (wardens.some((w) => w.dark) && wardens.some((w) => !w.dark)) {
    // Wardens on both colours (Standard): one sentence per board.
    const parts = [
      `Diagonal steps never change square colour, so a Warden keeps the colour it starts on for the whole game. Under the ${m.label} each side has ${inWords(
        wardens.length,
      )} Wardens, one on each colour.`,
    ];
    for (const w of wardens) {
      const board = DIMENSION_NAMES[w.board];
      const colour = w.dark ? 'dark' : 'light';
      const where = w.twin !== null ? `(Blue ${coordName(w.square)}, Purple ${coordName(w.twin)})` : `(Blue ${coordName(w.square)})`;
      const all = w.ownNodes.length === w.boardNodes.length;
      const reach =
        w.ownNodes.length === 0
          ? `so they can never occupy a ${board} node`
          : all && w.boardNodes.length === 1
            ? `the colour of the ${board} node, so they can occupy it`
            : all
              ? `the colour of ${w.boardNodes.length === 2 ? 'both' : 'all'} ${board} nodes, so they can occupy ${w.boardNodes.length === 2 ? 'either' : 'any of them'}`
              : `so they can occupy ${joinWords(w.ownNodes.map(squareLabel))}`;
      parts.push(`The ${board} Wardens start on ${colour} squares ${where}, ${reach}.`);
    }
    if (m.gate && wardens.every((w) => w.otherNodes.length === 0)) {
      parts.push('A shift keeps the coordinate, and with it the colour, so a Warden that crosses can never stand on a node of the other board.');
    }
    return parts.join(' ');
  }
  const colour = wardenColourFacts(m.rules);
  if (!colour.startsDark) return null;
  const parts = ['Diagonal steps never change square colour, so each Warden stays on the dark squares it starts on for the whole game.'];
  const names = joinWords(colour.nodes.map((o) => `Shadow ${coordName(o)}`));
  if (colour.nodes.length === 1) {
    parts.push(
      colour.nodeSameColour
        ? `Under the ${m.label}, ${names} is a dark square too, so a Warden can occupy the Shadow node.`
        : `Under the ${m.label}, ${names} is a light square: a Warden can never occupy the Shadow node, but it can shield the piece that does.`,
    );
  } else if (colour.nodes.length > 1) {
    parts.push(
      colour.nodeSameColour
        ? `Under the ${m.label}, ${names} are dark squares too, so a Warden can occupy either Shadow node.`
        : `Under the ${m.label}, not every Shadow node is a dark square, so a Warden can occupy only some of them.`,
    );
  }
  if (m.gate) {
    const unreachable = m.surfaceNodes.filter((o) => !colour.surfaceReachable.includes(o));
    if (unreachable.length > 0) {
      parts.push(
        `A shift keeps the coordinate, and with it the colour, so a Warden that crosses can never stand on ${
          unreachable.length === m.surfaceNodes.length ? 'a Surface node' : joinWords(unreachable.map(squareLabel))
        }.`,
      );
    }
  }
  return parts.join(' ');
}

function PieceEntry({ d, index, extra }: { d: PreparedDiagram; index: number; extra?: ReactNode }) {
  const m = useManualRules();
  const { type, analysis, position, board } = d;
  const chapter = sectionNumber(SECTIONS.pieces);
  const twin = analysis.shift !== null;
  const other = (board === 0 ? 1 : 0) as 0 | 1;
  const colourText = type === PieceType.Warden ? wardenColourText(m) : null;
  const titleId = `${pieceAnchor(type)}-title`;
  const text = pieceText(type, m);

  const mainBoard = (
    <DiagramBoard
      position={position}
      dimension={board}
      objectives={[]}
      dots={d.dots}
      rings={analysis.captures}
      crosses={analysis.blocked}
      pushes={analysis.pushes.map((p) => ({ from: p.target, to: p.to }))}
      note={twin ? 'start' : undefined}
      label={d.ariaLabel}
    />
  );

  return (
    <article
      id={pieceAnchor(type)}
      aria-labelledby={titleId}
      className="grid scroll-mt-[calc(var(--topbar-h)+4.5rem)] grid-cols-[6.5rem_minmax(0,1fr)] gap-x-5 gap-y-5 border-t border-line pt-8 lg:scroll-mt-[calc(var(--topbar-h)+1.5rem)] @min-[38rem]:grid-cols-[10.5rem_minmax(0,1fr)] @min-[38rem]:gap-x-8 @min-[52rem]:grid-cols-[10.5rem_minmax(0,1fr)_16.5rem]"
    >
      <div className="col-start-1 row-start-1 self-end @min-[38rem]:row-span-3 @min-[38rem]:self-start @min-[52rem]:row-span-2">
        <div className="@min-[38rem]:hidden">
          <Specimen type={type} size="3.75rem" overlap="-ml-4" />
        </div>
        <div className="hidden @min-[38rem]:block">
          <Specimen type={type} size="6rem" overlap="-ml-6" />
          <div className="mt-1 border-t border-line-strong" />
        </div>
      </div>

      <header className="col-start-2 row-start-1 self-end @min-[38rem]:self-start">
        <p className="num text-[12px] text-fg-3" aria-hidden>
          {chapter}.{index + 1}
        </p>
        <h3 id={titleId} tabIndex={-1} className="display mt-1 text-[24px] font-medium leading-none text-fg outline-none">
          {PIECE_NAMES[type]}
        </h3>
        <p className="mt-2.5 text-[12.5px] text-fg-3">
          Notation <span className="num text-fg-2">{PIECE_LETTERS[type]}</span>
          <span className="mx-2" aria-hidden>
            ·
          </span>
          Value <span className="num text-fg-2">{BASE_PIECE_VALUES[type]}</span>
          <span className="mx-2" aria-hidden>
            ·
          </span>
          <span className="num text-fg-2">{perSide(type, m.rules)}</span> per side
        </p>
      </header>

      <dl className="@container col-span-2 row-start-2 border-b border-line @min-[38rem]:col-span-1 @min-[38rem]:col-start-2">
        <Fact label="Moves">{movementRule(type, m.rules).replace(/ - /g, ', ')}</Fact>
        <Fact label="Captures">{text.capture}</Fact>
        <Fact label="Special">{text.special}</Fact>
        {colourText && <Fact label="Colour">{colourText}</Fact>}
        <Fact label="Starts on">
          <StartsOn type={type} />
        </Fact>
      </dl>

      <figure
        className={`col-span-2 row-start-3 min-w-0 @min-[38rem]:col-span-1 @min-[38rem]:col-start-2 ${
          twin
            ? '@min-[52rem]:col-span-2 @min-[52rem]:col-start-2 @min-[52rem]:row-start-3'
            : 'max-w-[22rem] @min-[52rem]:col-start-3 @min-[52rem]:row-span-2 @min-[52rem]:row-start-1 @min-[52rem]:max-w-none'
        }`}
      >
        {twin ? (
          <div className="grid max-w-[40rem] grid-cols-2 gap-3 sm:gap-6">
            {mainBoard}
            <DiagramBoard
              position={position}
              dimension={other}
              objectives={[]}
              shifts={[analysis.shift!]}
              note="after a shift"
              label={`Shift destination: ${squareLabel(analysis.shift!)} on the ${DIMENSION_NAMES[other]} board is empty, so the ${
                PIECE_NAMES[type]
              } on ${squareLabel(analysis.focus)} may shift there.`}
            />
          </div>
        ) : (
          mainBoard
        )}
        <figcaption className="mt-3 text-[13px] leading-[1.55] text-fg-2">
          <span className="num mr-2 text-[11px] uppercase tracking-[0.1em] text-fg-3">
            Fig. {chapter}.{index + 1}
          </span>
          {d.caption}
          {analysis.refusedPushes.map((r) => (
            <span key={r.target} className="mt-1.5 block">
              The {PIECE_NAMES[position.pType[position.board[r.target]]]} on {coordName(r.target)} cannot be pushed: “{r.reason}”
            </span>
          ))}
          <DiagramLegend keys={d.legend} dimension={board} className="mt-2.5" />
        </figcaption>
      </figure>

      {extra && (
        <div className="col-span-2 row-start-4 min-w-0 @min-[38rem]:col-span-1 @min-[38rem]:col-start-2 @min-[52rem]:col-span-2 @min-[52rem]:col-start-2">
          {extra}
        </div>
      )}
    </article>
  );
}

function Entry({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="min-w-0 py-3">
      <dt className="eyebrow">{label}</dt>
      <dd className="mt-1.5 text-[14px] leading-[1.55] text-fg-2">{children}</dd>
    </div>
  );
}

/** The Ram's push played by the engine: the position before, the position after, and what changed. */
function PushExample({ demo, figure }: { demo: PushDemo; figure: number }) {
  const m = useManualRules();
  const chapter = sectionNumber(SECTIONS.pieces);
  const dim = dimOf(demo.ram);
  const victim = `${PLAYER_NAMES[demo.pushed.owner]} ${PIECE_NAMES[demo.pushed.type]}`;
  const moved = [demo.target, demo.to];
  const nodeText = demo.before.objMask[demo.target] === 1 ? 'off the node' : 'one square back';
  return (
    <figure className="border-t border-line pt-5">
      <p className="text-[14px] font-medium text-fg">A push, before and after</p>
      <div className="mt-3 grid max-w-[40rem] grid-cols-2 gap-3 sm:gap-6">
        <DiagramBoard
          position={demo.before}
          dimension={dim}
          pushes={[{ from: demo.target, to: demo.to }]}
          note="before"
          label={`Before: ${piecesOn(demo.before, dim)}. The Ram on ${coordName(demo.ram)} can push the ${pieceLabel(
            demo.before,
            demo.target,
          )} from ${coordName(demo.target)} to ${coordName(demo.to)}.`}
        />
        <DiagramBoard
          position={demo.after}
          dimension={dim}
          highlight={moved}
          note="after"
          label={`After: ${piecesOn(demo.after, dim)}. The ${victim} now stands on ${coordName(demo.to)}; ${squareLabel(demo.target)} is empty.`}
        />
      </div>
      <figcaption className="mt-3 text-[13px] leading-[1.55] text-fg-2">
        <span className="num mr-2 text-[11px] uppercase tracking-[0.1em] text-fg-3">
          Fig. {chapter}.{figure}
        </span>
        The Ram drives the {victim} {nodeText}: it stays on {coordName(demo.ram)}, and the {PIECE_NAMES[demo.pushed.type]} is still in
        play on {coordName(demo.to)}.
        {demo.couldCapture && ' The Ram could have captured it instead; pushing keeps the Ram where it is.'}
        <DiagramLegend
          keys={['push', 'highlight', 'node']}
          dimension={dim}
          labels={{ highlight: 'The pushed piece’s squares' }}
          className="mt-2.5"
        />
      </figcaption>
      <dl className="mt-3 grid max-w-[40rem] gap-x-8 divide-y divide-line border-t border-line sm:grid-cols-2 sm:divide-y-0">
        <Entry label="Move">
          <Notation>{demo.notation}</Notation> <span className="ml-1">{demo.description}</span>
        </Entry>
        {demo.nodeChanges.length > 0 && (
          <Entry label={<span className="text-accent-strong">Node control</span>}>{demo.nodeChanges.join(' · ')}</Entry>
        )}
        <Entry label="Captured">Nothing: a push never captures.</Entry>
        <Entry label="No-progress counter">
          <span className="num text-fg">
            {demo.clockBefore} <span aria-hidden>→</span>
            <span className="sr-only">becomes</span> {demo.clockAfter}
          </span>
          <span className="ml-2 text-[13px] text-fg-3">
            {demo.clockAfter === 0
              ? `under the ${m.label} a change at a node resets it`
              : `under the ${m.label} only a capture resets it`}
          </span>
        </Entry>
      </dl>
    </figure>
  );
}

/** The pieces at a glance: count, value and notation letter, linking to each entry. */
function PieceIndex() {
  const m = useManualRules();
  const go = (type: PieceType) => (e: MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    scrollToSection(pieceAnchor(type));
  };
  return (
    <div>
      <table className="w-full max-w-[44rem] text-[14px]">
        <caption className="sr-only">
          The {inWords(m.pieceTypes.length)} pieces: number per side, material value and notation letter
        </caption>
        <thead>
          <tr className="border-b border-line-strong text-left">
            <th scope="col" className="eyebrow py-2.5 pr-3 font-semibold">
              Piece
            </th>
            <th scope="col" className="eyebrow py-2.5 pr-3 text-right font-semibold">
              Per side
            </th>
            <th scope="col" className="eyebrow py-2.5 pl-3 pr-3 font-semibold sm:pl-6">
              Value
            </th>
            <th scope="col" className="eyebrow py-2.5 text-right font-semibold">
              Letter
            </th>
          </tr>
        </thead>
        <tbody>
          {m.pieceTypes.map((t) => (
            <tr key={t} className="border-b border-line">
              <th scope="row" className="py-1 pr-3 text-left font-normal">
                <a
                  href={`#${pieceAnchor(t)}`}
                  onClick={go(t)}
                  className="group inline-flex min-h-10 items-center gap-2.5 rounded-[4px] text-fg transition-colors hover:text-accent-strong"
                >
                  <span className="flex" aria-hidden>
                    <PieceToken type={t} owner={0} size="2rem" />
                    <PieceToken type={t} owner={1} size="2rem" className="-ml-2.5" />
                  </span>
                  <span className="underline decoration-line-strong underline-offset-4 group-hover:decoration-accent">
                    {PIECE_NAMES[t]}
                  </span>
                </a>
              </th>
              <td className="num py-1 pr-3 text-right text-fg-2">{perSide(t, m.rules)}</td>
              <td className="py-1 pl-3 pr-3 sm:pl-6">
                <span className="flex items-center gap-3">
                  <span className="hidden h-[5px] w-28 shrink-0 bg-line sm:block" aria-hidden>
                    <span className="block h-full bg-fg-3" style={{ width: `${(BASE_PIECE_VALUES[t] / MAX_VALUE) * 100}%` }} />
                  </span>
                  <span className="num text-fg">{BASE_PIECE_VALUES[t]}</span>
                </span>
              </td>
              <td className="num py-1 text-right text-fg-2">{PIECE_LETTERS[t]}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 max-w-[60ch] text-[13px] leading-[1.6] text-fg-3">
        Values guide trades, and the AI’s judgement. They are not points: the game is decided on the objective nodes
        {m.elimination ? ', or by capturing every enemy piece' : ''}.
      </p>
    </div>
  );
}

/** For rulesets without Rams: a short description of the piece the rulesets with Rams add. */
function MissingRamNote() {
  const m = useManualRules();
  const withRams = playableRulesets().filter((v) => v.rules.rams);
  const rams = perSide(PieceType.Ram, withRams[0]?.rules ?? { rams: true });
  return (
    <Note title={`Not in the ${m.label}: the Ram`}>
      {withRams.length > 0 ? `The ${rulesGroupLabel(withRams)}` : 'Other rulesets'} add a new
      piece, {inWords(rams)} per side: the <strong>Ram</strong>. It moves one square in any direction, or, instead of moving,
      pushes an adjacent enemy piece one square straight back into an empty square. A push never captures.
    </Note>
  );
}

export function PiecesSection() {
  const m = useManualRules();
  const { rules } = m;
  const diagrams = useMemo(() => buildPieceDiagrams(rules).map(prepare), [rules]);
  const push = useMemo(() => (m.rams ? buildPushDemo(rules) : null), [m.rams, rules]);
  const count = inWords(m.pieceTypes.length);

  return (
    <RuleSection
      section={SECTIONS.pieces}
      title={`The ${count} pieces`}
      lead={
        <>
          Each side has {count} kinds of piece. A piece moves on the board it stands on (
          {m.gate
            ? 'it crosses to the other board only by shifting: the Shifter itself, or a piece standing next to it'
            : 'only the Shifter can cross to the other one'}
          ), captures by landing on an enemy piece, and can never land on a friendly one.
        </>
      }
    >
      <PieceIndex />
      <Note title="Reading the diagrams">
        Every dot, ring, cross and arrow below is generated by the game engine from the position shown, using the same move
        generator the game plays with. Diagrams show only the pieces involved, and objective nodes are left out so the markers
        stay readable.
      </Note>
      <div className="@container space-y-12">
        {diagrams.map((d, i) => (
          <PieceEntry
            key={d.type}
            d={d}
            index={i}
            extra={d.type === PieceType.Ram && push ? <PushExample demo={push} figure={diagrams.length + 1} /> : undefined}
          />
        ))}
      </div>
      {!m.rams && <MissingRamNote />}
    </RuleSection>
  );
}
