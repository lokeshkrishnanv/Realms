import { RotateCcw } from 'lucide-react';
import { Fragment, useMemo, useState, type ReactNode } from 'react';
import { coordName, dimOf, squareLabel } from '../../engine/board';
import { playableRulesets } from '../../engine/variants';
import { BLUE, DIMENSION_NAMES, PIECE_NAMES, PLAYER_NAMES, PieceType, type Dimension } from '../../types/game';
import { PieceToken } from '../Piece/PieceToken';
import { Button, Segmented } from '../ui';
import { buildGateDemo, buildShiftDemo, inWords, joinWords, pieceLabel, piecesOn, type GateCandidate } from './diagrams';
import { rulesGroupLabel, useManualRules } from './manualRules';
import { Clauses, DiagramBoard, DiagramLegend, Note, Notation, Plate, RuleSection, SubSection, TOUCH_SEGMENTS, type LegendKey } from './RulesUI';
import { SECTIONS } from './rulesNav';

type Destination = 'empty' | 'blocked';

/** Interactive, engine-validated shift: the button asks the validator and either plays the shift or shows its reason. */
function ShiftPlate() {
  const { rules, label } = useManualRules();
  const [destination, setDestination] = useState<Destination>('empty');
  const [shifted, setShifted] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const demo = useMemo(() => buildShiftDemo(destination === 'blocked', rules), [destination, rules]);

  const shown = shifted && demo.after ? demo.after : demo.before;
  const held = useMemo(() => demo.held.map(squareLabel), [demo]);
  const shifts = useMemo(() => (!shifted && demo.analysis.shift !== null ? [demo.analysis.shift] : []), [demo, shifted]);
  const crosses = useMemo(() => (!shifted ? demo.analysis.blocked.filter((s) => s === demo.to) : []), [demo, shifted]);
  const lastMove = useMemo(() => (shifted ? [demo.from, demo.to] : []), [demo, shifted]);
  const allNeeded = demo.need >= demo.total;

  const changeDestination = (v: Destination) => {
    setDestination(v);
    setShifted(false);
    setRefusal(null);
  };
  const tryShift = () => {
    if (demo.check.legal) {
      setShifted(true);
      setRefusal(null);
    } else {
      setRefusal(demo.check.reason);
    }
  };
  const reset = () => {
    setShifted(false);
    setRefusal(null);
  };

  const fromDim = dimOf(demo.from);
  const caption = (dim: Dimension) => {
    if (dim === fromDim) {
      return shifted
        ? `${DIMENSION_NAMES[dim]} ${coordName(demo.from)} is empty again: the Shifter has left this board.`
        : `The Blue Shifter on ${coordName(demo.from)}, directly “below” ${squareLabel(demo.to)}.`;
    }
    if (shifted) return `The Shifter arrives on ${squareLabel(demo.to)}.`;
    return demo.analysis.shift !== null
      ? `${squareLabel(demo.to)} is empty, so the shift is legal.`
      : `${squareLabel(demo.to)} holds a ${pieceLabel(demo.before, demo.to)}, so the shift is impossible.`;
  };

  const legend: LegendKey[] = [];
  if (shifts.length) legend.push('shift');
  if (crosses.length) legend.push('blocked');
  if (shifted) legend.push('highlight');
  legend.push('node');

  return (
    <Plate
      n={1}
      title={allNeeded ? 'Shifting onto the last node.' : 'Shifting onto the deciding node.'}
      caption={
        <>
          {label}. {PLAYER_NAMES[BLUE]} already holds {joinWords(held)}
          {allNeeded ? '' : `, one node fewer than the ${inWords(demo.need)} it needs`}. Its Shifter waits on {squareLabel(demo.from)},
          under {squareLabel(demo.to)}. Choose what stands on {squareLabel(demo.to)}, then try the shift: the game engine decides.
        </>
      }
      legend={
        <DiagramLegend
          keys={legend}
          dimension={fromDim}
          labels={{ blocked: 'Shift not allowed', highlight: 'The Shifter’s last move' }}
        />
      }
      controls={
        <Segmented<Destination>
          ariaLabel={`What stands on ${squareLabel(demo.to)}`}
          size="sm"
          className={TOUCH_SEGMENTS}
          value={destination}
          onChange={changeDestination}
          options={[
            { value: 'empty', label: `${squareLabel(demo.to)} empty` },
            { value: 'blocked', label: `Purple Guard on ${coordName(demo.to)}` },
          ]}
        />
      }
    >
      <div className="mx-auto grid max-w-[760px] grid-cols-2 gap-3 sm:gap-6">
        {[fromDim, dimOf(demo.to)].map((dim) => (
          <DiagramBoard
            key={dim}
            position={shown}
            dimension={dim}
            shifts={shifts}
            crosses={crosses}
            highlight={lastMove}
            note={dim === fromDim ? 'from' : 'to'}
            label={`${DIMENSION_NAMES[dim]} board${shifted ? ' after the shift' : ''}: ${piecesOn(shown, dim)}. ${caption(dim)}`}
            caption={caption(dim)}
          />
        ))}
      </div>

      <div className="mx-auto mt-5 max-w-[760px] border-t border-line pt-4">
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={tryShift} disabled={shifted}>
            Shift to {squareLabel(demo.to)}
          </Button>
          <Button variant="ghost" icon={RotateCcw} onClick={reset} disabled={!shifted && refusal === null}>
            Reset
          </Button>
        </div>
        <div aria-live="polite">
          {refusal && (
            <Note tone="warn" title="Illegal: the engine explains why" className="mt-4 animate-fade-in">
              {refusal}
            </Note>
          )}
          {shifted && demo.notation && (
            <Note tone={demo.result ? 'key' : 'neutral'} title={demo.resultText ?? 'Shift played'} className="mt-4 animate-fade-in">
              <Notation>{demo.notation}</Notation> {demo.description}{' '}
              {demo.result &&
                (allNeeded
                  ? `Every node is now occupied by ${PLAYER_NAMES[BLUE]}, so the game ends immediately.`
                  : `${PLAYER_NAMES[BLUE]} now occupies ${inWords(demo.need)} of the ${inWords(demo.total)} nodes, so the game ends immediately.`)}
            </Note>
          )}
        </div>
      </div>
    </Plate>
  );
}

/** One piece's crossing, as the engine judges it. */
function Verdict({ c }: { c: GateCandidate }) {
  const name = PIECE_NAMES[c.type];
  const ok = c.check.legal;
  return (
    <li className="grid grid-cols-[2.25rem_minmax(0,1fr)] items-start gap-x-3 border-b border-line py-2.5 last:border-0">
      <span aria-hidden>
        <PieceToken type={c.type} owner={c.owner} size="2.25rem" />
      </span>
      <span className="min-w-0">
        <span className="block text-[13.5px] text-fg">
          {PLAYER_NAMES[c.owner]} {name}, {squareLabel(c.square)} <span aria-hidden>→</span>
          <span className="sr-only">to</span> {squareLabel(c.to)}
          {c.owner !== BLUE && <span className="text-fg-3"> (on {PLAYER_NAMES[c.owner]}’s turn)</span>}
        </span>
        <span className={`mt-0.5 block text-[13px] leading-[1.5] ${ok ? 'font-medium text-good' : 'text-fg-2'}`}>
          {ok ? (c.type === PieceType.Shifter ? 'Can shift: the Shifter’s own shift.' : 'Can cross: it stands next to its Shifter and the square is empty.') : `“${c.check.reason}”`}
        </span>
      </span>
    </li>
  );
}

/** The Shifter gate: who may cross, computed piece by piece by the engine. */
function GatePlate() {
  const { rules, label } = useManualRules();
  const g = useMemo(() => buildGateDemo(rules), [rules]);
  const home = dimOf(g.shifter);
  const other = (home === 0 ? 1 : 0) as Dimension;
  return (
    <Plate
      n={2}
      title="The Shifter gate."
      caption={
        <>
          {label}. Blue’s Shifter stands on {squareLabel(g.shifter)}, and the dashed square marks the eight squares next to it.
          For every piece on that board the engine decides whether it may cross; its verdicts are listed below the boards.
        </>
      }
      legend={
        <DiagramLegend
          keys={['gate', 'shift', 'blocked']}
          dimension={home}
          labels={{ gate: 'Next to Blue’s Shifter', shift: 'Can land here', blocked: 'Destination taken' }}
        />
      }
    >
      <div className="mx-auto grid max-w-[760px] grid-cols-2 gap-3 sm:gap-6">
        <DiagramBoard
          position={g.position}
          dimension={home}
          objectives={[]}
          gate={g.gate}
          note="the gate"
          label={`${DIMENSION_NAMES[home]} board: ${piecesOn(g.position, home)}. The squares next to Blue's Shifter on ${coordName(
            g.shifter,
          )} form its gate.`}
        />
        <DiagramBoard
          position={g.position}
          dimension={other}
          objectives={[]}
          shifts={g.crossings}
          crosses={g.refused}
          note="where they land"
          label={`${DIMENSION_NAMES[other]} board: ${piecesOn(g.position, other)}. Blue pieces can arrive on ${joinWords(
            g.crossings.map(coordName),
          )}${g.refused.length ? `; ${joinWords(g.refused.map(coordName))} is taken` : ''}.`}
        />
      </div>
      <ul className="mx-auto mt-5 grid max-w-[760px] gap-x-8 border-t border-line pt-2 md:grid-cols-2" aria-label="The engine’s verdict for each piece">
        {g.candidates.map((c) => (
          <Verdict key={c.square} c={c} />
        ))}
      </ul>
    </Plate>
  );
}

export function ShiftingSection() {
  const m = useManualRules();
  const example = useMemo(() => buildShiftDemo(false, m.rules), [m.rules]);
  const without = playableRulesets().filter((v) => !v.rules.shiftGate);
  const withGate = playableRulesets().filter((v) => v.rules.shiftGate);
  const shiftClauses: ReactNode[] = [
    <>
      A shift moves a piece to the <strong>identical coordinate</strong> on the opposite board, for example{' '}
      {squareLabel(example.from)} to {squareLabel(example.to)}. File and rank never change.
    </>,
    <>
      The destination must be <strong>empty</strong>. Any piece on the matching square, friend or foe, blocks the shift.
    </>,
    <>
      A shift <strong>never captures</strong>. To take a piece, the Shifter uses its normal one-square moves on its current
      board.
    </>,
    <>Shifting is your whole action for the turn. You may shift back on any later turn, as long as the square is empty.</>,
    <>
      Arriving on a node by shifting counts like any other arrival: <strong>a shift can win on the spot</strong> when it
      completes the nodes you need.
    </>,
  ];
  return (
    <RuleSection
      section={SECTIONS.shifting}
      lead={
        m.gate
          ? `The Shifter is the bridge between the two boards. It shifts straight across to the other dimension, and under the ${m.label} any of your pieces standing next to it can cross the same way.`
          : 'The Shifter is the only bridge between the two boards. Its shift is a full action that moves it straight across to the other dimension.'
      }
    >
      <Clauses>
        {m.gate ? (
          <>
            <strong>The Shifter can shift{m.cooldown ? ' whenever its shift has recharged' : ' at any time'}.</strong> Other pieces
            cross only through its <strong>gate</strong> (below). No piece ever changes board by moving or capturing.
          </>
        ) : (
          <>
            <strong>Only the Shifter</strong> can change dimension. No other piece can ever leave its board: not by moving, not
            by capturing, not by any ability.
          </>
        )}
        {shiftClauses.map((c, i) => (
          <Fragment key={i}>{c}</Fragment>
        ))}
        {m.cooldown > 0 && (
          <>
            <strong>Shifting recharges.</strong> After any shift of yours, by the Shifter or through its gate, you can shift again
            on your {['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'][m.cooldown - 1] ?? `${m.cooldown}th`}{' '}
            move after it: once every {m.cooldown} of your moves.
          </>
        )}
      </Clauses>
      <ShiftPlate />

      {m.gate ? (
        <SubSection title="The Shifter gate">
          <Clauses start={2 + shiftClauses.length + (m.cooldown > 0 ? 1 : 0)}>
            <>
              <strong>Any piece next to its own Shifter may cross.</strong> Standing on one of the eight squares around your
              Shifter, on the same board, a piece may shift to the identical square on the other board.
            </>
            <>
              The same conditions apply as to the Shifter’s own shift: the destination must be <strong>empty</strong>, the
              shift <strong>never captures</strong>, and it is your whole action for the turn. The Shifter itself stays where
              it is.
            </>
            <>
              <strong>Only your own Shifter</strong> opens a gate for you. An enemy piece standing next to your Shifter gains
              nothing from it.
            </>
            <>If your Shifter is captured, your gate closes: from then on your other pieces stay on the boards they stand on.</>
            {without.length > 0 && (
              <>
                The gate is part of the {rulesGroupLabel(withGate)}. Under the {rulesGroupLabel(without)} there is no gate:
                only the Shifter crosses.
              </>
            )}
          </Clauses>
          <div className="mt-8">
            <GatePlate />
          </div>
        </SubSection>
      ) : (
        withGate.length > 0 && (
          <Note title={`Not in the ${m.label}: the Shifter gate`}>
            Under the {rulesGroupLabel(withGate)} the Shifter is also a gate: any piece standing next
            to its own Shifter may shift to the identical, empty square on the other board. Under the {m.label}, only the
            Shifter crosses.
          </Note>
        )
      )}
    </RuleSection>
  );
}
