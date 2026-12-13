import { coordName, squareLabel } from '../../engine/board';
import { DIMENSION_NAMES, opponentOf, type Dimension } from '../../types/game';
import { capitalise, inWords, joinWords } from './diagrams';
import { useManualRules, type ManualRules } from './manualRules';
import { DiagramBoard, DiagramLegend, MEASURE, NodeChip, PlayerName, Plate, Prose, RuleSection, SubSection } from './RulesUI';
import { SECTIONS } from './rulesNav';

function principles(m: ManualRules): { title: string; text: string }[] {
  const nodes = [...m.surfaceNodes, ...m.shadowNodes].map(squareLabel);
  const all = m.need >= m.total;
  return [
    {
      title: 'Two dimensions',
      text: 'The Surface and the Shadow are two separate 8 × 8 boards with identical coordinates. A piece only ever meets pieces on its own board.',
    },
    {
      title: 'One action per turn',
      text: `Move a piece, shift a piece to the other board${m.rams ? ', push with a Ram' : ''}${
        m.rules.recruitment ? ', recruit a captured piece' : ''
      } or raise a Warden’s shield. Exactly one action, then your opponent takes theirs.${
        m.cooldown ? ` Shifting, pushing and the shield each recharge: once every ${m.cooldown} of your moves.` : ''
      }`,
    },
    {
      title: `${capitalise(inWords(nodes.length))} objective nodes`,
      text: `${joinWords(nodes)}. Occupy ${all ? 'all of them' : `any ${inWords(m.need)} of them`} at the same time and the game ends at once.`,
    },
  ];
}

function actions(m: ManualRules): { title: string; who: string; text: string }[] {
  const list = [
    {
      title: 'Move a piece',
      who: 'Any piece',
      text: 'Move one of your pieces on its own board, following its movement rule. Landing on an enemy piece captures it.',
    },
    {
      title: 'Shift dimension',
      who: `${m.gate ? 'The Shifter, or a piece next to it' : 'Shifter only'}${m.cooldown ? `, once every ${m.cooldown} moves` : ''}`,
      text: m.gate
        ? 'Move straight across to the identical coordinate on the other board, and only if that square is empty. The Shifter can always shift; any of your pieces standing next to your Shifter can too.'
        : 'Move straight across to the identical coordinate on the other board, and only if that square is empty.',
    },
  ];
  if (m.rams) {
    list.push({
      title: 'Push',
      who: m.cooldown ? `Ram, once every ${m.cooldown} moves` : 'Ram only',
      text: 'Instead of moving, drive an adjacent enemy piece one square straight back into an empty square. The Ram stays put, and nothing is captured.',
    });
  }
  if (m.rules.recruitment) {
    list.push({
      title: 'Recruit',
      who: 'A piece from your reserve',
      text: m.rules.recruitment.sameBoard
        ? 'Deploy an enemy piece you captured onto an empty square of your first two ranks, on the board where you captured it. It joins your army and acts from your next turn.'
        : 'Deploy an enemy piece you captured onto an empty square of your first two ranks, on either board. It joins your army and acts from your next turn.',
    });
  }
  list.push(
    {
      title: 'Raise the shield',
      who: m.cooldown ? `Warden, once every ${m.cooldown} moves` : 'Warden, once per match',
      text: 'Protect a Warden and its neighbours from capture during your opponent’s next move.',
    },
    {
      title: 'Pass',
      who: 'Only when forced',
      text: 'Allowed only when you have no legal action at all. You can never pass by choice.',
    },
  );
  return list;
}

/** Where the nodes are: both boards, empty, with the current ruleset's objective nodes marked. */
function NodeMapPlate() {
  const m = useManualRules();
  const onBoard = (dim: Dimension) => (dim === 0 ? m.surfaceNodes : m.shadowNodes);
  const where = (dim: Dimension) => joinWords(onBoard(dim).map(coordName)) || 'none';
  return (
    <Plate
      n={1}
      title="Where the nodes are."
      caption={
        <>
          {m.label}: {inWords(m.surfaceNodes.length)} on the Surface ({where(0)}) and {inWords(m.shadowNodes.length)} in the
          Shadow ({where(1)}).{' '}
          {m.need >= m.total
            ? 'A win on the nodes needs a piece on each of them at once.'
            : `A win on the nodes needs pieces on any ${inWords(m.need)} of them at once.`}
        </>
      }
      legend={<DiagramLegend keys={['node']} />}
    >
      <div className="mx-auto grid max-w-[640px] grid-cols-2 gap-3 sm:gap-6">
        {([0, 1] as const).map((dim) => (
          <DiagramBoard
            key={dim}
            pieces={[]}
            objectives={[...m.objectives]}
            dimension={dim}
            note={where(dim)}
            label={`${DIMENSION_NAMES[dim]} board under the ${m.label}, with its objective nodes: ${where(dim)}.`}
          />
        ))}
      </div>
    </Plate>
  );
}

export function OverviewSection() {
  const m = useManualRules();
  const FIRST = m.rules.firstPlayer;
  const second = opponentOf(FIRST);
  const nodes = [...m.surfaceNodes, ...m.shadowNodes];
  const all = m.need >= m.total;
  const steps = actions(m);
  return (
    <RuleSection
      section={SECTIONS.overview}
      lead={`Realms is a two-player strategy game played on two boards at once. Blue and Purple each command ${inWords(
        m.army.total,
      )} pieces split across both boards. You win by occupying the objective nodes${
        m.elimination ? ', or by capturing every enemy piece' : ''
      }.`}
    >
      <dl className="grid gap-x-8 gap-y-6 md:grid-cols-3">
        {principles(m).map((p) => (
          <div key={p.title} className="border-t border-line-strong pt-4">
            <dt className="display text-[17px] font-medium text-fg">{p.title}</dt>
            <dd className="mt-1.5 text-[14px] leading-[1.6] text-fg-2">{p.text}</dd>
          </div>
        ))}
      </dl>

      <div className={`${MEASURE} border-l-2 border-accent pl-5`}>
        <p className="eyebrow text-accent-strong">How you win</p>
        <p className="display mt-2 text-[20px] font-normal leading-[1.4] text-fg">
          {all
            ? 'Have one of your pieces standing on every objective node at the same moment.'
            : `Have your pieces standing on any ${inWords(m.need)} of the ${inWords(m.total)} objective nodes at the same moment.`}
        </p>
        <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[14px]" aria-label="The objective nodes">
          {nodes.map((o) => (
            <NodeChip key={o} square={o} />
          ))}
        </p>
        <p className="mt-3 text-[15px] leading-[1.65] text-fg-2">
          The instant your action completes {all ? 'the set' : `${inWords(m.need)} nodes`}, you win and your opponent gets no
          reply.
          {m.elimination && (
            <>
              {' '}
              You also win the moment you <strong className="font-medium text-fg">capture your opponent’s last piece</strong>.
            </>
          )}{' '}
          Material, the Core and board control do not decide the game by themselves.
        </p>
      </div>

      <NodeMapPlate />

      <SubSection title="Your turn: exactly one action">
        <ol className="divide-y divide-line border-y border-line">
          {steps.map((a, i) => (
            <li key={a.title} className="grid gap-x-6 gap-y-1 py-4 sm:grid-cols-[1.5rem_13rem_minmax(0,1fr)]">
              <span className="num hidden text-[12px] text-fg-3 sm:block sm:pt-0.5" aria-hidden>
                {String.fromCharCode(65 + i)}
              </span>
              <div>
                <p className="text-[15px] font-medium text-fg">{a.title}</p>
                <p className="text-[12px] text-fg-3">{a.who}</p>
              </div>
              <p className="max-w-[60ch] text-[14px] leading-[1.6] text-fg-2">{a.text}</p>
            </li>
          ))}
        </ol>
      </SubSection>

      <Prose>
        <p>
          <PlayerName player={FIRST} /> moves first. Turns then alternate (<PlayerName player={FIRST} />,{' '}
          <PlayerName player={second} />, <PlayerName player={FIRST} />, and so on) until someone holds{' '}
          {all ? `all ${inWords(nodes.length)} nodes` : `${inWords(m.need)} of the ${inWords(nodes.length)} nodes`}
          {m.elimination ? ', someone captures every enemy piece' : ''}, a player resigns, or the game is drawn.
        </p>
      </Prose>
    </RuleSection>
  );
}
