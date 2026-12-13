import { ArrowUp } from 'lucide-react';
import type { MouseEvent, ReactNode } from 'react';
import { BOARD_SIZE, squareLabel } from '../../engine/board';
import { useGameStore } from '../../store/gameStore';
import { PLAYER_NAMES } from '../../types/game';
import { Button } from '../ui';
import { inWords, joinWords } from './diagrams';
import { useManualRules } from './manualRules';
import { Kbd, NodeChip } from './RulesUI';
import { SECTIONS, scrollToSection, scrollToTop } from './rulesNav';

/**
 * Call to action: go to the play screen. Primary in the hero and the finale; the
 * always-visible copy in the contents column is secondary, so no view shows two
 * identical primary buttons.
 */
export function PlayCta({
  size = 'lg',
  variant = 'primary',
  className = '',
}: {
  size?: 'sm' | 'md' | 'lg';
  variant?: 'primary' | 'secondary';
  className?: string;
}) {
  const setPage = useGameStore((s) => s.setPage);
  const inProgress = useGameStore((s) => !s.match.result && s.match.records.length > 0);
  return (
    <Button variant={variant} size={size} className={className} onClick={() => setPage('play')}>
      {inProgress ? 'Resume your game' : 'Start playing'}
    </Button>
  );
}

/** An in-page link to a chapter: a real anchor, enhanced with smooth scrolling and focus. */
export function ChapterLink({ id, children }: { id: string; children: ReactNode }) {
  const go = (e: MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    scrollToSection(id);
  };
  return (
    <a
      href={`#${id}`}
      onClick={go}
      className="rounded-[2px] text-fg underline decoration-fg-3 underline-offset-[3px] transition-colors hover:decoration-accent"
    >
      {children}
    </a>
  );
}

function Fact({ label, value, children }: { label: string; value: ReactNode; children: ReactNode }) {
  return (
    <div className="min-w-0 sm:border-l sm:border-line sm:pl-5 sm:first:border-l-0 sm:first:pl-0">
      <dt className="eyebrow">{label}</dt>
      <dd className="display mt-1.5 text-[30px] font-normal leading-none text-fg">{value}</dd>
      <dd className="mt-2 text-[13px] leading-snug text-fg-2">{children}</dd>
    </div>
  );
}

/** The manual's title block. */
export function RulesHero() {
  const m = useManualRules();
  const all = m.need >= m.total;

  return (
    <header className="pb-10 pt-2 sm:pb-14 sm:pt-8">
      <p className="eyebrow">
        Player manual <span className="mx-1.5" aria-hidden>·</span> {m.label}
      </p>
      <h1 className="display mt-4 text-[32px] font-medium leading-[1.1] text-fg sm:text-[36px]">How to play Realms</h1>
      <p className="mt-4 max-w-[52ch] text-[17px] leading-[1.6] text-fg-2">
        Two boards, one action per turn. Occupy {m.needText} objective nodes at the same moment
        {m.elimination ? ', or capture every enemy piece,' : ''} and you win on the spot.
      </p>
      <div className="mt-7 flex flex-wrap gap-2.5">
        <PlayCta />
        <Button size="lg" variant="secondary" onClick={() => scrollToSection(SECTIONS.pieces.id)}>
          Meet the pieces
        </Button>
      </div>

      <dl className="mt-10 grid grid-cols-2 gap-x-5 gap-y-7 border-t border-line pt-6 sm:mt-12 sm:grid-cols-4">
        <Fact label="Boards" value="2">
          {BOARD_SIZE} × {BOARD_SIZE} squares each
        </Fact>
        <Fact label="Pieces a side" value={m.army.total}>
          {m.army.surface} on the Surface, {m.army.shadow} in the Shadow
        </Fact>
        <Fact label="Objective nodes" value={m.objectives.length}>
          <span className="flex flex-wrap gap-x-2.5 gap-y-0.5">
            {[...m.surfaceNodes, ...m.shadowNodes].map((o) => (
              <NodeChip key={o} square={o} short />
            ))}
          </span>
          <span className="mt-1 block text-fg-3">{all ? `All ${inWords(m.total)} to win` : `Any ${inWords(m.need)} to win`}</span>
        </Fact>
        <Fact label="Action per turn" value="1">
          {PLAYER_NAMES[m.rules.firstPlayer]} moves first
        </Fact>
      </dl>

      <p className="mt-8 max-w-[68ch] border-t border-line pt-4 text-[13px] leading-[1.6] text-fg-2">
        {m.variant ? (
          <>
            This manual describes the <span className="font-medium text-fg">{m.label}</span>, the rules of every game: every node,
            diagram and verdict below is computed by the game itself.
          </>
        ) : (
          <>Your current game uses custom rules: every node, diagram and verdict below is computed for them.</>
        )}
      </p>
    </header>
  );
}

/** Closing call to action at the end of the manual. */
export function RulesFinale() {
  const m = useManualRules();
  const setPage = useGameStore((s) => s.setPage);
  const openDialog = useGameStore((s) => s.openDialog);
  const surface = m.surfaceNodes.length;
  const advice: string[] = [];
  if (surface > 1 && m.shadowNodes.length > 1) {
    advice.push('Fight on both boards');
  } else {
    if (surface > 0) advice.push(surface === 1 ? 'Take the Surface node' : surface === 2 ? 'Take both Surface nodes' : 'Take the Surface nodes');
    if (m.shadowNodes.length > 0) advice.push(`fight for ${joinWords(m.shadowNodes.map(squareLabel))}`);
  }
  if (m.gate) advice.push('bring pieces across through your Shifter’s gate');
  advice.push('keep your Shifter alive');
  const sentence = joinWords(advice);
  return (
    <section aria-labelledby="rules-finale-title" className="border-t border-line pt-10 sm:pt-14">
      <h2 id="rules-finale-title" className="display text-[22px] font-medium leading-tight text-fg sm:text-[24px]">
        Ready for your first match?
      </h2>
      <p className="mt-3 max-w-[60ch] text-[15px] leading-[1.65] text-fg-2">
        {sentence.charAt(0).toUpperCase() + sentence.slice(1)}. You can reopen this manual at any time from the top bar, or
        by pressing <Kbd>?</Kbd>.
      </p>
      <div className="mt-6 flex flex-wrap gap-2.5">
        <PlayCta />
        <Button
          size="lg"
          variant="secondary"
          onClick={() => {
            setPage('play');
            openDialog('new-game');
          }}
        >
          New game…
        </Button>
        <Button size="lg" variant="ghost" icon={ArrowUp} onClick={scrollToTop}>
          Back to top
        </Button>
      </div>
    </section>
  );
}
