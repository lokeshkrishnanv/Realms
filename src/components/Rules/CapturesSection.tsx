import { useMemo, type ReactNode } from 'react';
import { coordName, dimOf } from '../../engine/board';
import { PIECE_NAMES, PLAYER_NAMES } from '../../types/game';
import { PieceToken } from '../Piece/PieceToken';
import { buildCaptureDemo, piecesOn, quietMoves, squareNames } from './diagrams';
import { useManualRules } from './manualRules';
import { Clauses, DiagramBoard, DiagramLegend, Notation, Plate, RuleSection } from './RulesUI';
import { ChapterLink } from './RulesHero';
import { SECTIONS, sectionNumber } from './rulesNav';

function Entry({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="min-w-0 py-3">
      <dt className="eyebrow">{label}</dt>
      <dd className="mt-1.5 text-[14px] leading-[1.55] text-fg-2">{children}</dd>
    </div>
  );
}

function CapturePlate() {
  const { rules } = useManualRules();
  const d = useMemo(() => buildCaptureDemo(rules), [rules]);
  const dim = dimOf(d.from);
  const moved = useMemo(() => [d.from, d.to], [d]);
  const mover = PIECE_NAMES[d.analysis.type];
  const victim = `${PLAYER_NAMES[d.captured.owner]} ${PIECE_NAMES[d.captured.type]}`;
  return (
    <Plate
      n={1}
      title="Capturing on a node."
      caption={`The ${mover} on ${coordName(d.from)} has a clear path to ${coordName(d.to)}, where a ${victim} stands. One move takes the piece and the node.`}
      legend={<DiagramLegend keys={['move', 'capture', 'highlight', 'node']} dimension={dim} labels={{ highlight: 'The move played' }} />}
    >
      <div className="mx-auto grid max-w-[760px] grid-cols-2 gap-3 sm:gap-6">
        <DiagramBoard
          position={d.before}
          dimension={dim}
          dots={quietMoves(d.analysis)}
          rings={d.analysis.captures}
          crosses={d.analysis.blocked}
          note="before"
          label={`Before: ${piecesOn(d.before, dim)}. The ${mover} on ${coordName(d.from)} can move to ${squareNames(
            d.analysis.moves,
            dim,
          )} and capture on ${squareNames(d.analysis.captures, dim)}.`}
        />
        <DiagramBoard
          position={d.after}
          dimension={dim}
          highlight={moved}
          note="after"
          label={`After: ${piecesOn(d.after, dim)}. The ${victim} has been removed.`}
        />
      </div>

      <dl className="mx-auto mt-5 grid max-w-[760px] gap-x-8 divide-y divide-line border-t border-line sm:grid-cols-2 sm:divide-y-0">
        <Entry label="Move">
          <Notation>{d.notation}</Notation> <span className="ml-1">{d.description}</span>
        </Entry>
        <Entry label={rules.recruitment ? `Into ${PLAYER_NAMES[d.captured.owner ^ 1]}’s reserve` : 'Removed for good'}>
          <span className="flex items-center gap-2">
            <span aria-hidden>
              <PieceToken type={d.captured.type} owner={d.captured.owner} size="1.9rem" />
            </span>
            {victim}
          </span>
        </Entry>
        {d.nodeChanges.length > 0 && <Entry label={<span className="text-accent-strong">Node control</span>}>{d.nodeChanges.join(' · ')}</Entry>}
        <Entry label="No-progress counter">
          <span className="num text-fg">
            {d.clockBefore} <span aria-hidden>→</span>
            <span className="sr-only">becomes</span> {d.clockAfter}
          </span>
          <span className="ml-2 text-[13px] text-fg-3">a capture resets it</span>
        </Entry>
      </dl>
    </Plate>
  );
}

export function CapturesSection() {
  const m = useManualRules();
  const { rules } = m;
  return (
    <RuleSection
      section={SECTIONS.captures}
      lead={
        rules.recruitment
          ? 'Combat is simple: finish a legal move on an enemy piece and it leaves the board, into your reserve.'
          : 'Combat is simple and permanent: finish a legal move on an enemy piece and it leaves the game.'
      }
    >
      <Clauses>
        <>
          <strong>Land on an enemy piece</strong> with a legal move to capture it. Every piece captures the same way it moves.
        </>
        {rules.recruitment ? (
          <>
            A captured piece goes into the <strong>capturer’s reserve</strong>. It can come back only on the capturer’s side, when
            they spend a turn recruiting it (<ChapterLink id={SECTIONS.recruitment.id}>Chapter {sectionNumber(SECTIONS.recruitment)}</ChapterLink>).
          </>
        ) : (
          <>
            Captured pieces are <strong>removed permanently</strong>. They never come back.
          </>
        )}
        <>
          You can <strong>never land on your own piece</strong>.
        </>
        <>
          A <strong>dimension shift never captures</strong>: its destination must be empty.
        </>
        {m.rams && (
          <>
            A <strong>Ram’s push never captures</strong>: the pushed piece stays in play on its new square. To take a piece, the
            Ram steps onto it like a Core.
          </>
        )}
        <>
          Pieces protected by an active Warden shield <strong>cannot be captured</strong>
          {m.rams ? ' or pushed' : ''} until it expires.
        </>
        <>Capturing is always optional. You are never forced to take.</>
        <>Any piece can be captured, the Core included, and losing the Core does not end the game.</>
        {m.elimination && (
          <>
            <strong>Capturing your opponent’s last piece wins the game</strong>, whatever the nodes (
            <ChapterLink id={SECTIONS.winning.id}>Chapter {sectionNumber(SECTIONS.winning)}</ChapterLink>).
          </>
        )}
        <>Every capture resets the {rules.noProgressLimit}-half-move draw counter, under every ruleset.</>
      </Clauses>
      <CapturePlate />
    </RuleSection>
  );
}
