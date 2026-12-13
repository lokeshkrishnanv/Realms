import type { ReactNode } from 'react';
import { DIFFICULTY_PRESETS } from '../../engine/ai';
import { useGameStore } from '../../store/gameStore';
import { DIFFICULTIES, DIFFICULTY_LABELS, type Difficulty } from '../../types/game';
import { Badge, Button } from '../ui';
import { RuleSection, SubSection } from './RulesUI';
import { SECTIONS } from './rulesNav';

const LEVELS: Record<Difficulty, { tagline: string; points: string[] }> = {
  easy: {
    tagline: 'A friendly sparring partner',
    points: [
      'Looks 1–2 half-moves ahead.',
      'Plays objective-first: it heads for the nodes with a simple evaluation.',
      'Now and then picks a weaker move on purpose, but never one it can see losing on the spot.',
    ],
  },
  medium: {
    tagline: 'Solid and tactical',
    points: [
      'Looks 3–4 half-moves ahead and plays out capture sequences before judging a position.',
      'Weighs captures, defences and threats against the objective nodes.',
      'Its evaluation rewards defended node holders and penalises pieces left hanging.',
    ],
  },
  hard: {
    tagline: 'Full strength',
    points: [
      'Iterative-deepening minimax with alpha-beta pruning, a transposition table and quiescence search.',
      'Searches as deep as its thinking time allows; you set the time in Settings.',
      'Judges positions with an evaluation tuned through self-play.',
    ],
  },
};

const GUARANTEES: { lead: string; text: ReactNode }[] = [
  {
    lead: 'Never makes an illegal move.',
    text: 'Its moves come from the same move generator you play with and are validated again before they are applied.',
  },
  {
    lead: 'Always blocks an immediate win on the nodes',
    text: 'when a block exists: when you are one action from completing the nodes, it examines every possible reply.',
  },
  { lead: 'Takes an immediate win', text: 'whenever one is available; it looks for one before searching.' },
  {
    lead: 'Knows the draw rules:',
    text: 'repetitions and the no-progress limit are scored as draws inside its search.',
  },
  {
    lead: 'Answers draw offers on the merits:',
    text: 'it accepts when it is worse, can no longer win, or the position is level well into the game.',
  },
  { lead: 'Thinks in a background worker,', text: 'so the interface stays responsive while it calculates.' },
];

const seconds = (ms: number) => `${(ms / 1000).toLocaleString(undefined, { maximumFractionDigits: 1 })} s`;

export function AISection() {
  const current = useGameStore((s) => s.difficulty);
  const hardThinkMs = useGameStore((s) => s.settings.hardThinkMs);
  const setPage = useGameStore((s) => s.setPage);
  const openDialog = useGameStore((s) => s.openDialog);

  return (
    <RuleSection
      section={SECTIONS.ai}
      lead="You play against a computer opponent at one of three levels. All three follow exactly the same rules you do."
    >
      <div className="grid border-y border-line md:grid-cols-3">
        {DIFFICULTIES.map((d, i) => {
          const level = LEVELS[d];
          const preset = DIFFICULTY_PRESETS[d];
          const isCurrent = d === current;
          const specs: [string, string][] = [
            ['Search depth', d === 'hard' ? 'Time-bound' : `${preset.maxDepth} half-moves`],
            ['Thinking time', `up to ${seconds(d === 'hard' ? hardThinkMs : preset.timeLimitMs)}`],
            ['Quiescence', preset.quiescence ? 'On' : 'Off'],
            ['Deliberate slips', preset.blunderChance > 0 ? `${Math.round(preset.blunderChance * 100)}%` : 'None'],
          ];
          return (
            <article
              key={d}
              aria-labelledby={`rules-ai-${d}`}
              className={`flex flex-col py-6 md:px-5 md:first:pl-0 md:last:pr-0 lg:px-7 ${i > 0 ? 'border-t border-line md:border-l md:border-t-0' : ''}`}
            >
              <header className="flex h-6 items-center justify-between gap-3">
                <h3 id={`rules-ai-${d}`} className="display text-[20px] font-medium leading-none text-fg">
                  {DIFFICULTY_LABELS[d]}
                </h3>
                {isCurrent && <Badge tone="gold">Your opponent</Badge>}
              </header>
              <p className="mt-1.5 text-[13px] text-fg-3">{level.tagline}</p>
              <ul className="mt-4 space-y-2 text-[14px] leading-[1.55] text-fg-2">
                {level.points.map((p) => (
                  <li key={p} className="grid grid-cols-[0.9rem_minmax(0,1fr)]">
                    <span className="text-fg-3" aria-hidden>
                      –
                    </span>
                    {p}
                  </li>
                ))}
              </ul>
              <dl className="mt-auto pt-5">
                {specs.map(([k, v]) => (
                  <div key={k} className="flex items-baseline justify-between gap-3 border-t border-line py-2 text-[13px]">
                    <dt className="text-fg-3">{k}</dt>
                    <dd className="num text-fg">{v}</dd>
                  </div>
                ))}
              </dl>
            </article>
          );
        })}
      </div>

      <SubSection title="Guarantees at every level">
        <ul className="grid gap-x-10 gap-y-3 md:grid-cols-2">
          {GUARANTEES.map((g) => (
            <li key={g.lead} className="border-t border-line pt-3 text-[14px] leading-[1.6] text-fg-2">
              <span className="font-medium text-fg">{g.lead}</span> {g.text}
            </li>
          ))}
        </ul>
        <div className="mt-7 flex flex-wrap items-center gap-x-4 gap-y-3">
          <Button
            title="Opens the New game dialog; the level you pick applies to the new game"
            onClick={() => {
              setPage('play');
              openDialog('new-game');
            }}
          >
            Choose a level for a new game…
          </Button>
          <Button variant="ghost" onClick={() => openDialog('settings')}>
            Hard AI thinking time
          </Button>
          <p className="basis-full text-[13px] leading-[1.6] text-fg-3">
            The level is chosen when you start a new game; the current game keeps its opponent.
          </p>
        </div>
      </SubSection>
    </RuleSection>
  );
}
