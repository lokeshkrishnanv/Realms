import { useMemo, useState, type ReactNode } from 'react';
import { dimOf, squareLabel } from '../../engine/board';
import { DRAW_OFFER_COOLDOWN } from '../../store/gameStore';
import { PIECE_NAMES, PLAYER_NAMES, type Player } from '../../types/game';
import { NodeMark } from '../Board/BoardShell';
import { PieceToken } from '../Piece/PieceToken';
import { Segmented } from '../ui';
import {
  buildCounterExample,
  buildRepetitionExample,
  buildWinScenarios,
  capitalise,
  inWords,
  joinWords,
  piecesOn,
  playableRulesetFacts,
  rulesetGroupName,
  type WinScenario,
  type WinScenarioId,
} from './diagrams';
import { rulesGroupLabel, useManualRules } from './manualRules';
import { Clauses, DiagramBoard, DiagramLegend, Note, Notation, Plate, RuleSection, SubSection, TOUCH_SEGMENTS, type LegendKey } from './RulesUI';
import { SECTIONS } from './rulesNav';

const ORDINALS = ['zeroth', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth'];
const ordinal = (n: number) => ORDINALS[n] ?? `${n}th`;

function explanation(s: WinScenario, label: string): ReactNode {
  const all = s.need >= s.total;
  switch (s.id) {
    case 'complete':
      return (
        <>
          {all ? (
            <>Blue’s pieces stand on all {inWords(s.total)} nodes at once, so the game ended the moment the last one arrived.</>
          ) : (
            <>
              Blue’s pieces stand on {inWords(s.need)} of the {inWords(s.total)} nodes at once, which is enough under the {label}:
              the game ended the moment the {ordinal(s.need)} one arrived, even though Purple holds the {ordinal(s.total)}.
            </>
          )}{' '}
          Purple never gets a reply{s.lateAttackers.length > 0 && <>, even though {joinWords(s.lateAttackers.map((a) => `its ${a}`))}</>}.
        </>
      );
    case 'surround':
      return (
        <>
          {capitalise(inWords(s.surroundCount))} Blue pieces stand next to the empty {s.surrounded !== null ? squareLabel(s.surrounded) : 'node'}, but
          none of them stands on it. Influence, proximity and protection never count; only occupation does.
        </>
      );
    case 'core':
      return (
        <>
          Blue has captured Purple’s Core, the most valuable piece. That is not a win: no single piece has to be kept safe.
          Purple plays on, and still blocks a node.
        </>
      );
    case 'short':
      return (
        <>
          {all
            ? `${capitalise(inWords(s.need - 1))} of the ${inWords(s.total)} nodes are worth nothing while Purple still occupies the last one.`
            : `${capitalise(inWords(s.need - 1))} nodes are not enough when ${inWords(s.need)} are needed, and Purple occupies the others.`}{' '}
          Holding them only matters if Blue can complete the set.
        </>
      );
    case 'elimination':
      return (
        <>
          Blue’s Lancer has just captured Purple’s last piece. Purple has nothing left to move, so Blue wins at once, without
          standing on a single node.
        </>
      );
  }
}

function OwnerTag({ owner }: { owner: Player | -1 }) {
  if (owner === -1) return <span className="text-fg-3">empty</span>;
  return <span className={owner === 0 ? 'text-team-blue' : 'text-team-purple'}>{PLAYER_NAMES[owner]}</span>;
}

/** The pieces a scenario's loser no longer has. */
function OffBoard({ s }: { s: WinScenario }) {
  if (s.offBoard.length === 0) return null;
  const everything = s.id === 'elimination';
  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-fg-3">
      {everything ? `Captured: all ${inWords(s.offBoard.length)} of Purple’s pieces` : 'Captured:'}
      {everything ? (
        <span className="flex flex-wrap" aria-hidden>
          {s.offBoard.map((p, i) => (
            <PieceToken key={i} type={p.type} owner={p.owner} size="1.5rem" dimmed className={i > 0 ? '-ml-1' : ''} />
          ))}
        </span>
      ) : (
        s.offBoard.map((p) => (
          <span key={`${p.owner}-${p.type}`} className="inline-flex items-center gap-1.5 text-fg-2">
            <span aria-hidden>
              <PieceToken type={p.type} owner={p.owner} size="1.5rem" dimmed />
            </span>
            {PLAYER_NAMES[p.owner]} {PIECE_NAMES[p.type]}
          </span>
        ))
      )}
    </div>
  );
}

function ScenarioPlate() {
  const { rules, label } = useManualRules();
  const scenarios = useMemo(() => buildWinScenarios(rules), [rules]);
  const [id, setId] = useState<WinScenarioId>(scenarios[0].id);
  const s = scenarios.find((x) => x.id === id) ?? scenarios[0];
  const objectives = s.position.rules.objectives;
  const won = s.result !== null && s.result.winner !== null;
  const tm = s.threatMove;
  const legend: LegendKey[] = ['node'];
  if (tm) legend.push('highlight', tm.capture ? 'capture' : 'move');
  if (s.lastMove) legend.push('highlight');

  return (
    <Plate
      n={1}
      title="Is it a win? Ask the engine."
      caption={`${capitalise(inWords(scenarios.length))} positions under the ${label}, each just after a Blue move. The verdict above the boards is the game engine’s own.`}
      legend={
        <DiagramLegend
          keys={legend}
          dimension={tm ? dimOf(tm.to) : s.lastMove ? dimOf(s.lastMove.to) : 0}
          labels={{
            highlight: s.lastMove ? 'Blue’s last move: the final capture' : 'Piece that can win next turn',
            move: 'Blue’s winning move next turn',
            capture: 'Blue’s winning capture next turn',
          }}
        />
      }
      controls={
        <Segmented<WinScenarioId>
          ariaLabel="Scenario"
          size="sm"
          className={`flex-wrap ${TOUCH_SEGMENTS}`}
          value={id}
          onChange={setId}
          options={scenarios.map((x) => ({ value: x.id, label: x.label }))}
        />
      }
    >
      <div className="mx-auto max-w-[760px]">
        <div aria-live="polite" className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 border-b border-line pb-4">
          <div className="min-w-0">
            <p className="eyebrow">Engine verdict</p>
            <p className={`display mt-1 text-[19px] font-medium leading-snug ${won ? 'text-accent-strong' : 'text-fg'}`}>{s.verdict}</p>
          </div>
          <div className="sm:text-right">
            <p className="eyebrow">Blue occupies</p>
            <p className="num mt-1 text-[19px] leading-snug text-team-blue">
              {s.blueNodes}
              <span className="text-fg-3">/{objectives.length}</span>
              {s.need < s.total && <span className="ml-2 text-[12px] text-fg-3">{s.need} needed</span>}
            </p>
          </div>
        </div>
        <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-fg-2" aria-label="Who occupies each node">
          {objectives.map((o, i) => (
            <li key={o} className="inline-flex items-center gap-1.5">
              <NodeMark />
              <span>{squareLabel(o)}</span>
              <span className="text-fg-3" aria-hidden>
                ·
              </span>
              <OwnerTag owner={s.owners[i]} />
            </li>
          ))}
        </ul>

        <div key={s.id} className="mt-5 grid animate-fade-in grid-cols-2 gap-3 sm:gap-6">
          {([0, 1] as const).map((dim) => (
            <DiagramBoard
              key={dim}
              position={s.position}
              dimension={dim}
              highlight={tm && dimOf(tm.from) === dim ? [tm.from] : s.lastMove && dimOf(s.lastMove.to) === dim ? [s.lastMove.from, s.lastMove.to] : []}
              dots={tm && !tm.capture ? [tm.to] : []}
              rings={tm && tm.capture ? [tm.to] : []}
              label={`Scenario "${s.label}", ${dim === 0 ? 'Surface' : 'Shadow'} board: ${piecesOn(s.position, dim)}.${
                tm && dimOf(tm.to) === dim ? ` Blue threatens ${s.threat}.` : ''
              }`}
            />
          ))}
        </div>

        <p className="mt-5 max-w-[68ch] text-[14px] leading-[1.6] text-fg-2">{explanation(s, label)}</p>
        <OffBoard s={s} />
        {s.threat && (
          <Note title="But watch the threat" className="mt-4">
            Blue threatens <Notation>{s.threat}</Notation> on the next turn, completing the set, so Purple must react right
            now.
            {s.parry && (
              <>
                {' '}
                The engine confirms one defence: <Notation>{s.parry}</Notation> makes the node holder uncapturable for a turn.
              </>
            )}
          </Note>
        )}
      </div>
    </Plate>
  );
}

function RepetitionPlate() {
  const { rules } = useManualRules();
  const r = useMemo(() => buildRepetitionExample(rules), [rules]);
  const pairs: [string, string | undefined][] = [];
  for (let i = 0; i < r.notations.length; i += 2) pairs.push([r.notations[i], r.notations[i + 1]]);
  return (
    <Plate
      n={2}
      title="Repetition, played out by the engine."
      caption={
        <>
          Both Surface Guards step out and back twice. After half-move {r.notations.length} the starting position (same
          pieces, same player to move, same shield charges) has occurred {r.count} times, so the game is drawn.
        </>
      }
    >
      <div className="mx-auto grid max-w-[760px] items-center gap-x-12 gap-y-6 sm:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <table className="num w-full text-[13px]">
          <caption className="sr-only">Moves played</caption>
          <thead>
            <tr className="border-b border-line text-left">
              <th scope="col" className="w-8 pb-2 font-normal">
                <span className="sr-only">Move</span>
              </th>
              <th scope="col" className="eyebrow pb-2 font-semibold text-team-blue">
                Blue
              </th>
              <th scope="col" className="eyebrow pb-2 font-semibold text-team-purple">
                Purple
              </th>
            </tr>
          </thead>
          <tbody>
            {pairs.map(([blue, purple], i) => (
              <tr key={i} className="border-b border-line last:border-0">
                <th scope="row" className="py-1.5 text-left font-normal text-fg-3">
                  {i + 1}.
                </th>
                <td className="py-1.5 text-fg">{blue}</td>
                <td className="py-1.5 text-fg">{purple}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="sm:border-l sm:border-line sm:pl-8">
          <p className="eyebrow">Result</p>
          <p className="display mt-1.5 text-[19px] font-medium leading-snug text-fg">{r.resultText}</p>
          <p className="mt-1.5 text-[13px] text-fg-3">The starting position, reached for the {ordinal(r.count)} time.</p>
        </div>
      </div>
    </Plate>
  );
}

/** The no-progress counter under every playable ruleset: the same moves, the engine's own counts. */
function CounterPlate() {
  const m = useManualRules();
  const ex = useMemo(() => buildCounterExample(), []);
  if (!ex) return null;
  const node = squareLabel(ex.node);
  const howEach = ex.columns
    .map(
      (c) =>
        `under the ${rulesGroupLabel(c.rulesets.map((f) => f.variant))} ${
          c.captureOnly ? 'only the capture resets the counter' : 'stepping on or off the node resets it too'
        }`,
    )
    .join('; ');
  return (
    <Plate
      n={3}
      title={ex.columns.length > 1 ? 'The draw counter, ruleset by ruleset.' : 'What resets the draw counter.'}
      caption={
        <>
          The same {ex.rows.length} half-moves, starting with the counter at {ex.start}: a Guard steps onto {node} and off
          again, then a Tower captures. {capitalise(howEach)}.
        </>
      }
    >
      <table className="mx-auto w-full max-w-[36rem] text-[14px]">
        <caption className="sr-only">No-progress counter after each half-move, for each ruleset</caption>
        <thead>
          <tr className="border-b border-line-strong text-left align-top">
            <th scope="col" className="eyebrow w-7 pb-2.5 pr-2 font-semibold sm:w-9">
              <span aria-hidden>#</span>
              <span className="sr-only">Half-move</span>
            </th>
            <th scope="col" className="eyebrow pb-2.5 pr-3 font-semibold">
              Move
            </th>
            {ex.columns.map((c, i) => {
              // "Standard (both versions)": the name as the column's label, the versions note below it.
              const [name, note] = rulesetGroupName(c.rulesets.map((f) => f.variant)).split(' (');
              return (
                <th key={i} scope="col" className="w-[4.9rem] pb-2.5 pl-2 text-right font-normal sm:w-36">
                  <span className="eyebrow block">{name}</span>
                  {note && <span className="mt-0.5 block text-[11px] text-fg-3">{note.replace(/\)$/, '')}</span>}
                  {c.rulesets.some((f) => f.variant.id === m.variant?.id) && (
                    <span className="mt-0.5 block text-[11px] text-fg-2">your game</span>
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          <tr className="border-b border-line">
            <th scope="row" className="py-2 pr-2 text-left font-normal text-fg-3">
              –
            </th>
            <td className="py-2 pr-3 text-[13px] text-fg-3">Before the first move</td>
            {ex.columns.map((_, i) => (
              <td key={i} className="num py-2 pl-2 text-right text-fg-2">
                {ex.start}
              </td>
            ))}
          </tr>
          {ex.rows.map((r, i) => (
            <tr key={i} className="border-b border-line last:border-0">
              <th scope="row" className="num py-2 pr-2 text-left align-top font-normal text-fg-3">
                {i + 1}
              </th>
              <td className="py-2 pr-3 align-top">
                <span className="num block whitespace-nowrap text-[13px] text-fg">
                  <span className={`mr-2 inline-block h-1.5 w-1.5 rounded-full align-middle ${r.player === 0 ? 'bg-team-blue' : 'bg-team-purple'}`} aria-hidden />
                  <span className="sr-only">{PLAYER_NAMES[r.player]}: </span>
                  {r.notation}
                </span>
                {r.event && <span className="block pl-3.5 text-[12px] text-fg-3">{r.event}</span>}
              </td>
              {r.clocks.map((c, k) => (
                <td key={k} className={`num py-2 pl-2 text-right align-top ${c === 0 ? 'font-medium text-accent-strong' : 'text-fg-2'}`}>
                  {c}
                  {c === 0 && <span className="sr-only"> (reset)</span>}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </Plate>
  );
}

function DrawEntry({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="border-t border-line pt-3.5">
      <dt className="text-[15px] font-medium text-fg">{title}</dt>
      <dd className="mt-1 text-[14px] leading-[1.6] text-fg-2">{children}</dd>
    </div>
  );
}

export function WinningSection() {
  const m = useManualRules();
  const limit = m.rules.noProgressLimit;
  const reps = m.rules.repetitionLimit;
  const all = m.need >= m.total;
  // How the other playable rulesets count, when they count differently (versions of one ruleset share a sentence).
  const others = playableRulesetFacts().filter((f) => f.variant.id !== m.variant?.id && f.captureOnlyCounter !== m.captureOnlyCounter);
  const otherCounters = [true, false]
    .map((captureOnly) => others.filter((f) => f.captureOnlyCounter === captureOnly))
    .filter((group) => group.length > 0);
  const ways = [`a player occupies ${m.needText} nodes at once`];
  if (m.elimination) ways.push('a player captures every enemy piece');
  ways.push('a player resigns', 'or the game is drawn');
  return (
    <RuleSection
      section={SECTIONS.winning}
      lead={`A game ends in one of ${inWords(ways.length)} ways: ${ways.join(', ')}.`}
    >
      <Clauses>
        <>
          <strong>Control means occupation.</strong> A node is yours only while one of your pieces stands on it. Influence,
          proximity, attacking or protecting a node never counts.
        </>
        {all ? (
          <>
            <strong>All {inWords(m.total)} at the same moment.</strong> The instant one player occupies every node, that player
            wins and the game ends immediately. The opponent gets no reply.
          </>
        ) : (
          <>
            <strong>
              Any {inWords(m.need)} of the {inWords(m.total)} at the same moment.
            </strong>{' '}
            The instant one player occupies {inWords(m.need)} nodes, whichever they are, that player wins and the game ends
            immediately. The opponent gets no reply.
            {m.surfaceNodes.length === 2 && m.shadowNodes.length === 2 && m.need === 3 && (
              <> With two nodes on each board, that means both nodes of one board and one of the other.</>
            )}
          </>
        )}
        {m.elimination && (
          <>
            <strong>Capturing every enemy piece wins.</strong> When a capture removes your opponent’s last piece, from both
            boards, you win at once, whoever holds the nodes.
            {m.rules.recruitment ? ' Pieces waiting in a reserve do not count: only the boards do.' : ''}
          </>
        )}
        <>
          <strong>Capturing the Core is not a win.</strong> No single piece has to be kept safe; any piece may be captured and
          the game simply continues.
        </>
        <>A player may resign at any time; the opponent wins.</>
      </Clauses>
      <Note tone="warn" title="Common misconceptions">
        Surrounding a node, holding {inWords(m.need - 1)} nodes for a long time, having more material or capturing the enemy
        Core do <em>not</em> win the game. Only {m.elimination ? 'two things do' : 'one thing does'}: occupying {m.needText}{' '}
        nodes at the same time{m.elimination ? ', or capturing every last enemy piece' : ''}.
      </Note>
      <ScenarioPlate />

      <SubSection title="Draws">
        <dl className="grid gap-x-10 gap-y-6 md:grid-cols-2">
          <DrawEntry title="Mutual agreement">
            Both players agree to a draw. In this app you offer it and the AI decides from its evaluation (at most once every{' '}
            {DRAW_OFFER_COOLDOWN} half-moves); the AI may also propose one, which you can accept or decline.
          </DrawEntry>
          <DrawEntry title="Repeated position">
            The identical complete position occurs for the {ordinal(reps)} time: the same pieces on the same squares, the same
            player to move, the same shield charges and the same active shield.
          </DrawEntry>
          <DrawEntry title={`${limit} half-moves without progress`}>
            {m.captureOnlyCounter ? (
              <>
                Under the {m.label}: {limit} consecutive half-moves ({limit / 2} per player) without a capture. Only a capture
                resets the count; stepping on or off a node, or pushing a piece, does not.
              </>
            ) : (
              <>
                Under the {m.label}: {limit} consecutive half-moves ({limit / 2} per player) without a capture and without any
                change in who occupies a node. Either one resets the count.
              </>
            )}
            {otherCounters.map((group) => (
              <span key={group[0].variant.id}>
                {' '}
                Under the {rulesGroupLabel(group.map((f) => f.variant))},{' '}
                {group[0].captureOnlyCounter ? 'only a capture resets it.' : 'a change in who occupies a node resets it as well.'}
              </span>
            ))}
          </DrawEntry>
          <DrawEntry title="No legal action">
            A player with no legal action must pass, and that alone is not a draw. Only if neither player can act is the game
            drawn (practically unreachable).
          </DrawEntry>
        </dl>
      </SubSection>
      <RepetitionPlate />
      <CounterPlate />
    </RuleSection>
  );
}
