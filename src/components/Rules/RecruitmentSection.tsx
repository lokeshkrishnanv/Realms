import { useMemo } from 'react';
import { coordName, dimOf, squareLabel } from '../../engine/board';
import { resolveRecruitment, zoneRanksText } from '../../engine/recruitment';
import { DIMENSION_NAMES, PIECE_NAMES, type Player } from '../../types/game';
import { PieceToken } from '../Piece/PieceToken';
import { buildRecruitDemo, joinWords, piecesOn, type RecruitDemo } from './diagrams';
import { rulesLabel, useManualRules } from './manualRules';
import { ChapterLink } from './RulesHero';
import { Clauses, DiagramBoard, DiagramLegend, Note, Notation, Plate, RuleSection } from './RulesUI';
import { SECTIONS, sectionNumber } from './rulesNav';
import { playableRulesets } from '../../engine/variants';

/** One reserve, drawn as on the play screen: each type in the colours it was captured in, with its count. */
function Reserve({ holder, entries }: { holder: Player; entries: RecruitDemo['reserves'][number] }) {
  const from = (holder ^ 1) as Player;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5 align-middle">
      {entries.length === 0
        ? 'empty'
        : entries.map((e) => (
            <span key={e.type} className="inline-flex items-center gap-0.5">
              <span aria-hidden>
                <PieceToken type={e.type} owner={from} size="1.6rem" />
              </span>
              <span className="text-[13px] text-fg-2">
                {e.count > 1 ? `${e.count} ` : ''}
                {PIECE_NAMES[e.type]}
                {e.count > 1 ? 's' : ''}
              </span>
            </span>
          ))}
    </span>
  );
}

function RecruitPlate({ d }: { d: RecruitDemo }) {
  const dim = dimOf(d.to);
  const name = PIECE_NAMES[d.type];
  const here = d.targets.filter((s) => dimOf(s) === dim);
  const there = d.targets.length - here.length;
  const moved = useMemo(() => [d.to], [d]);
  return (
    <Plate
      n={1}
      title="Recruiting a captured piece."
      caption={
        <>
          Blue has captured Purple’s Surface Tower and Guard, so both wait in Blue’s reserve. Blue spends the turn deploying the
          Tower on {squareLabel(d.to)}: it now plays for Blue, as a Tower.
          {d.reaches !== null && ` From there it can reach the node on ${coordName(d.reaches)} next turn.`}{' '}
          {d.sameBoard
            ? `It was captured on the ${DIMENSION_NAMES[dim]}, so it could only go back to the ${DIMENSION_NAMES[dim]}: any of the ${here.length} marked squares.`
            : `The ${name} could have gone on any of the ${here.length} marked squares here, or on ${there} more in the ${DIMENSION_NAMES[(dim ^ 1) as 0 | 1]}.`}
        </>
      }
      legend={<DiagramLegend keys={['deploy', 'highlight', 'node']} dimension={dim} labels={{ highlight: 'The recruit' }} />}
    >
      <div className="mx-auto grid max-w-[760px] grid-cols-2 gap-3 sm:gap-6">
        <DiagramBoard
          position={d.before}
          dimension={dim}
          deploys={here}
          note="before"
          label={`Before: ${piecesOn(d.before, dim)}. A ${name} from Blue's reserve can be deployed on ${joinWords(here.map(coordName))}.`}
        />
        <DiagramBoard
          position={d.after}
          dimension={dim}
          highlight={moved}
          note="after"
          label={`After: ${piecesOn(d.after, dim)}. The recruited ${name} stands on ${coordName(d.to)} as a Blue piece.`}
        />
      </div>
      <dl className="mx-auto mt-5 grid max-w-[760px] gap-x-8 divide-y divide-line border-t border-line sm:grid-cols-2 sm:divide-y-0">
        <div className="min-w-0 py-3">
          <dt className="eyebrow">Recruitment</dt>
          <dd className="mt-1.5 text-[14px] leading-[1.55] text-fg-2">
            <Notation>{d.notation}</Notation> <span className="ml-1">{d.description}</span>
          </dd>
        </div>
        <div className="min-w-0 py-3">
          <dt className="eyebrow">Reserves before</dt>
          <dd className="mt-1.5 grid gap-1.5 text-[14px] leading-[1.55] text-fg-2">
            <span>
              <span className="text-team-blue">Blue</span>: <Reserve holder={0} entries={d.reserves[0]} />
            </span>
            <span>
              <span className="text-team-purple">Purple</span>: <Reserve holder={1} entries={d.reserves[1]} />
            </span>
          </dd>
        </div>
      </dl>
    </Plate>
  );
}

export function RecruitmentSection() {
  const m = useManualRules();
  const { rules } = m;
  const r = resolveRecruitment(rules.recruitment);
  const demo = useMemo(() => buildRecruitDemo(rules), [rules]);

  if (!r) {
    const withIt = playableRulesets().filter((v) => v.rules.recruitment);
    return (
      <RuleSection section={SECTIONS.recruitment} lead={`The ${m.label} have no recruitment: a captured piece is gone for good.`}>
        {withIt.length > 0 && (
          <Note title="Under other rules">
            Under the {joinWords(withIt.map((v) => rulesLabel(v.name)))}, a captured piece goes into the capturer’s reserve, and
            spending a turn brings it back onto the board on the capturer’s side.
          </Note>
        )}
      </RuleSection>
    );
  }

  const blueZone = zoneRanksText(0, r.zoneRanks);
  const purpleZone = zoneRanksText(1, r.zoneRanks);
  const allTypes = r.types.length === 7;
  return (
    <RuleSection
      section={SECTIONS.recruitment}
      lead="Captured pieces change sides. Spend a turn to bring one back onto the board, in your colours."
    >
      <Clauses>
        <>
          Every enemy piece you capture goes into <strong>your reserve</strong>. Each player has their own; the play screen shows it
          in your bar, by type and count.
        </>
        <>
          <strong>Recruiting is your whole turn.</strong> Instead of moving, take one piece from your reserve and deploy it on an
          empty square of your deployment zone.
        </>
        <>
          <strong>Deployment zone:</strong> {blueZone} for Blue and {purpleZone} for Purple,{' '}
          {r.sameBoard ? (
            <>
              on <strong>the board where the piece was captured</strong>
            </>
          ) : (
            <>
              on <strong>either board</strong>
            </>
          )}
          . Never an occupied square{r.onNodes ? '' : ', and never an objective node'}.
        </>
        {r.sameBoard && (
          <>
            <strong>A recruit returns to its own board.</strong> A piece you took on the Shadow can only be deployed on the Shadow,
            one you took on the Surface only on the Surface. What counts is where the piece stood when it was captured, not where
            it started the game. Moving strength from one board to the other stays the Shifter’s job.
          </>
        )}
        <>
          The recruit <strong>joins your army</strong> with its own type and movement. It can move, capture or use its power from
          your next turn.
        </>
        <>
          It counts as yours everywhere: on the nodes, for elimination, for the shield.{' '}
          {r.once ? (
            <>
              <strong>A piece changes sides only once:</strong> captured again, a recruit leaves the game for good.
            </>
          ) : (
            'Captured again, it goes into your opponent’s reserve and can change sides once more.'
          )}
        </>
        {!allTypes && <>Only these pieces can be recruited: {joinWords(r.types.map((t) => `${PIECE_NAMES[t]}s`))}.</>}
        <>
          With an empty reserve, or every square of your zone taken, you cannot recruit. A player who can recruit never has to
          pass.
        </>
        {m.elimination && (
          <>
            Reserves do not count for elimination: capturing every enemy piece <strong>on the boards</strong> wins, whatever your
            opponent holds in reserve (<ChapterLink id={SECTIONS.winning.id}>Chapter {sectionNumber(SECTIONS.winning)}</ChapterLink>).
          </>
        )}
        <>
          {m.captureOnlyCounter
            ? `Recruiting is not a capture, so it does not reset the ${rules.noProgressLimit}-half-move draw counter.`
            : `Recruiting resets the ${rules.noProgressLimit}-half-move draw counter only when the recruit lands on a node.`}
        </>
      </Clauses>
      {demo && <RecruitPlate d={demo} />}
    </RuleSection>
  );
}
