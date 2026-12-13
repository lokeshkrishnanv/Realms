import { useMemo } from 'react';
import { coordName, dimOf } from '../../engine/board';
import { BLUE, DIMENSION_NAMES, PURPLE, PieceType } from '../../types/game';
import { buildShieldAnatomy, buildShieldTimeline, buildShieldedPush, inWords, perSide, piecesOn, squareNames, type ShieldTimeline } from './diagrams';

/** "fifth": the move on which a recharged ability can be used again. */
function ordinalWord(n: number): string {
  return ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'][n - 1] ?? `${n}th`;
}
import { useManualRules } from './manualRules';
import { Clauses, DiagramBoard, DiagramLegend, Note, Notation, PlayerName, Plate, RuleSection } from './RulesUI';
import { SECTIONS } from './rulesNav';

function ZonePlate() {
  const { rules } = useManualRules();
  const a = useMemo(() => buildShieldAnatomy(rules), [rules]);
  const home = dimOf(a.center);
  const other = home === 0 ? 1 : 0;
  return (
    <Plate
      n={1}
      title="The shield zone."
      caption={
        <>
          Blue has just played <Notation>{a.shieldNotation}</Notation>. The zone covers the Warden’s square and its eight
          neighbours on the {DIMENSION_NAMES[home]} board, and nothing else.
        </>
      }
      legend={
        <DiagramLegend
          keys={['zone', 'blocked', 'capture', 'node']}
          dimension={home}
          labels={{ blocked: 'Capture prevented', capture: 'Still capturable' }}
        />
      }
    >
      <div className="mx-auto grid max-w-[760px] grid-cols-2 gap-3 sm:gap-6">
        <DiagramBoard
          position={a.position}
          dimension={home}
          zone={a.zone}
          zoneOwner={BLUE}
          rings={a.capturable}
          crosses={a.shieldedTargets}
          note="shield raised"
          label={`${DIMENSION_NAMES[home]} board with Blue's shield active around ${coordName(a.center)}. ${piecesOn(
            a.position,
            home,
          )}. Protected: ${a.protectedText}. Purple can still capture on ${squareNames(
            a.capturable.filter((s) => dimOf(s) === home),
            home,
          )}.`}
          caption={`The zone around ${coordName(a.center)}.`}
        />
        <DiagramBoard
          position={a.position}
          dimension={other}
          rings={a.capturable}
          note="not covered"
          label={`${DIMENSION_NAMES[other]} board: ${piecesOn(a.position, other)}. The shield does not reach this board; Purple can capture on ${squareNames(
            a.capturable.filter((s) => dimOf(s) === other),
            other,
          )}.`}
          caption="The other board is never covered, even on the same coordinates."
        />
      </div>
      <dl className="mx-auto mt-5 grid max-w-[760px] gap-x-8 gap-y-3 border-t border-line pt-4 text-[14px] sm:grid-cols-2">
        <div>
          <dt className="eyebrow text-good">Protected</dt>
          <dd className="mt-1 text-fg-2">{a.protectedText}.</dd>
        </div>
        <div>
          <dt className="eyebrow text-bad">Exposed</dt>
          <dd className="mt-1 text-fg-2">
            {a.exposed.length === 0
              ? 'Nothing.'
              : a.exposed.map((e, i) => (
                  <span key={e.square}>
                    {i > 0 && '; '}
                    {e.text}
                    {i === a.exposed.length - 1 && '.'}
                  </span>
                ))}
          </dd>
        </div>
      </dl>
    </Plate>
  );
}

function StepState({ step, recharge }: { step: ShieldTimeline['steps'][number]; recharge: boolean }) {
  const wait = (w: number) => (w === 0 ? 'ready' : `in ${w}`);
  return (
    <dl className="mt-3 flex flex-wrap justify-between gap-x-4 gap-y-1 text-[12px] text-fg-3">
      <div className="flex gap-1.5">
        <dt>Shield</dt>
        <dd className={step.shieldActive ? 'font-medium text-accent-strong' : 'text-fg-2'}>{step.shieldActive ? 'active' : 'off'}</dd>
      </div>
      {recharge ? (
        <div className="flex gap-1.5">
          <dt>Recharge</dt>
          <dd className="num">
            <span className="text-team-blue" title="Blue">
              {wait(step.waits[BLUE])}
            </span>
            <span aria-hidden> · </span>
            <span className="sr-only"> for Blue, </span>
            <span className="text-team-purple" title="Purple">
              {wait(step.waits[PURPLE])}
            </span>
            <span className="sr-only"> for Purple</span>
          </dd>
        </div>
      ) : (
      <div className="flex gap-1.5">
        <dt>Charges left</dt>
        <dd className="num">
          <span className="text-team-blue" title="Blue">
            {step.charges[BLUE] ? 1 : 0}
          </span>
          <span aria-hidden> · </span>
          <span className="sr-only"> for Blue, </span>
          <span className="text-team-purple" title="Purple">
            {step.charges[PURPLE] ? 1 : 0}
          </span>
          <span className="sr-only"> for Purple</span>
        </dd>
      </div>
      )}
    </dl>
  );
}

function TimelinePlate() {
  const { rules, cooldown } = useManualRules();
  const t = useMemo(() => buildShieldTimeline(rules), [rules]);
  const [s1, s2, s3] = t.steps;
  const steps = [
    {
      step: s1,
      title: 'Blue raises the shield',
      body: (
        <>
          Purple’s Lancer on {coordName(t.attacker)} attacks {squareNames(t.threats, 1)}, including the Shifter on{' '}
          {t.holderOnNode ? `the Shadow node, ${coordName(t.holder)}` : coordName(t.holder)}. Blue spends the whole turn on{' '}
          <Notation>{t.shieldNotation}</Notation>.
        </>
      ),
    },
    {
      step: s2,
      title: 'Purple moves under the shield',
      body: (
        <>
          {t.protectedText} are protected: the Lancer cannot take on {squareNames(t.cancelled, 1)}.{' '}
          {t.stillCapturable.length > 0 && <>{squareNames(t.stillCapturable, 1)} lies outside the zone and could still be taken. </>}
          Purple plays <Notation>{t.purpleNotation}</Notation>.
        </>
      ),
    },
    {
      step: s3,
      title: 'The shield expires',
      body: (
        <>
          Purple has completed a move, so the shield is gone.{' '}
          {cooldown
            ? `Blue’s shield recharges: Blue can raise it again after ${s3.waits[BLUE]} more move${s3.waits[BLUE] === 1 ? '' : 's'}.`
            : 'Blue’s single charge is spent for the rest of the match.'}
          {t.exposedAgain.length > 0 && <> {squareNames(t.exposedAgain, 1)} can be captured again.</>}
        </>
      ),
    },
  ];

  return (
    <Plate
      n={2}
      title="One shield, three moments."
      caption="The same Shadow position across three half-moves, with Purple’s Lancer as the attacker. The engine computes every zone, protected piece and Lancer option shown."
      legend={
        <DiagramLegend
          keys={['zone', 'move', 'capture', 'blocked']}
          dimension={1}
          labels={{ move: 'Lancer can move here', capture: 'Lancer can capture', blocked: 'Capture prevented by the shield' }}
        />
      }
    >
      <ol className="grid gap-x-6 gap-y-8 md:grid-cols-3">
        {steps.map(({ step, title, body }, i) => (
          <li key={title} className="min-w-0">
            <div className="mb-3 flex items-baseline gap-3 border-b border-line pb-2.5">
              <span className="display text-[22px] leading-none text-fg-3" aria-hidden>
                {i + 1}
              </span>
              <div className="min-w-0">
                <h3 className="text-[14px] font-medium leading-snug text-fg">
                  <span className="sr-only">Step {i + 1}: </span>
                  {title}
                </h3>
                <p className="text-[12px] text-fg-3">
                  <PlayerName player={step.toMove} /> to move
                </p>
              </div>
            </div>
            <DiagramBoard
              bare
              position={step.position}
              dimension={1}
              zone={step.zone}
              zoneOwner={BLUE}
              dots={step.dots}
              crosses={step.crosses}
              rings={step.rings}
              label={step.ariaLabel}
            />
            <StepState step={step} recharge={cooldown > 0} />
            <p className="mt-2 text-[13.5px] leading-[1.6] text-fg-2">{body}</p>
          </li>
        ))}
      </ol>
    </Plate>
  );
}

export function ShieldSection() {
  const m = useManualRules();
  const refusedPush = useMemo(() => (m.rams ? buildShieldedPush(m.rules) : null), [m.rams, m.rules]);
  // Under Standard each side has two Wardens sharing one charge.
  const two = perSide(PieceType.Warden, m.rules) > 1;
  return (
    <RuleSection
      section={SECTIONS.shield}
      lead={
        m.cooldown
          ? `Each player has one shield${two ? ', which either of their two Wardens can raise' : ''}, and it recharges: once every ${inWords(
              m.cooldown,
            )} of their moves. Raised at the right moment, it saves a node holder from capture for one enemy move.`
          : `Each player has a single shield charge${
              two ? ', and either of their two Wardens can raise it' : ', carried by their Warden'
            }. Raised at the right moment, it saves a node holder from capture for one enemy move.`
      }
    >
      <Clauses>
        {m.cooldown ? (
          <>
            <strong>Once every {inWords(m.cooldown)} of your moves.</strong> After you raise it, the shield recharges: you can raise
            it again on your {ordinalWord(m.cooldown)} move after that{two ? ', with either Warden: two Wardens do not give two shields' : ''}.
          </>
        ) : (
          <>
            <strong>Once per player per match.</strong> After it is used it is gone for good,{' '}
            {two ? 'even if both Wardens survive: two Wardens do not give two shields.' : 'even if the Warden survives.'}
          </>
        )}
        <>
          Raising the shield <strong>consumes your turn</strong>. The Warden itself does not move.
        </>
        <>
          It protects the Warden and every friendly piece on its <strong>eight surrounding squares</strong>, on the Warden’s
          own board only. The other board is never covered.
        </>
        <>
          Protected pieces <strong>cannot be captured</strong>
          {m.rams ? <>, and a Ram <strong>cannot push them</strong></> : null}. Enemies may still move onto empty squares inside
          the zone and capture anything outside it.
        </>
        <>
          It <strong>expires</strong> as soon as your opponent completes their next move.
        </>
        <>
          You may raise it whenever it is your turn, {m.cooldown ? 'it has recharged' : 'your charge is unused'} and{' '}
          {two ? 'at least one of your Wardens' : 'your Warden'} is on the board. No threat is required.
          {two ? ' You choose which Warden raises it, and the zone is centred on that one.' : ''}
        </>
        <>
          If {two ? 'both your Wardens are' : 'your Warden is'} captured first, the shield can no longer be raised.
        </>
      </Clauses>
      {refusedPush && (
        <Note title="A push is refused too">
          {refusedPush.attempt}, inside Blue’s active shield. The engine’s answer: “{refusedPush.reason}”
        </Note>
      )}
      <ZonePlate />
      <TimelinePlate />
    </RuleSection>
  );
}
