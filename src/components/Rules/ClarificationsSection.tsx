import type { ReactNode } from 'react';
import { RULE_VARIANTS, defaultRulesetId, getVariant, type RuleVariant } from '../../engine/variants';
import { DRAW_OFFER_COOLDOWN } from '../../store/gameStore';
import { inWords, joinOr, joinWords, playableRulesetFacts } from './diagrams';
import { rulesGroupLabel, rulesLabel, useManualRules, type ManualRules } from './manualRules';
import { RuleSection } from './RulesUI';
import { SECTIONS, sectionNumber } from './rulesNav';

interface ClarificationGroup {
  title: string;
  items: { term: string; text: ReactNode }[];
}

/** True when an experimental variant changes a rule, not just where the nodes are. */
function changesRules(v: RuleVariant): boolean {
  const r = v.rules;
  return (
    (r.victory ?? 'immediate') !== 'immediate' ||
    r.progressRule !== undefined ||
    !!r.guardCaptureAll ||
    (r.wardenRange ?? 1) > 1 ||
    !!r.shiftGate ||
    !!r.rams ||
    r.nodesToWin !== undefined ||
    r.elimination === false
  );
}

function buildGroups(m: ManualRules): ClarificationGroup[] {
  const limit = m.rules.noProgressLimit;
  const facts = playableRulesetFacts();
  const resetsOnNodes = facts.filter((f) => !f.captureOnlyCounter).map((f) => f.variant);
  const captureOnly = facts.filter((f) => f.captureOnlyCounter).map((f) => f.variant);
  const experimental = RULE_VARIANTS.filter((v) => !v.playable);
  const layouts = experimental.filter((v) => !changesRules(v)).map((v) => v.name);
  const ruleChanges = experimental.filter(changesRules).map((v) => v.name);
  const defaultName = rulesLabel(getVariant(defaultRulesetId()).name);
  const alternatives = facts.filter((f) => f.variant.id !== defaultRulesetId()).map((f) => rulesLabel(f.variant.name));
  return [
    {
      title: 'Control and victory',
      items: [
        {
          term: 'Objective change',
          text: `Any change in who occupies a node: a piece arriving on it, leaving it, being captured on it${
            m.rams || facts.some((f) => f.ramsPerSide > 0) ? ' or being pushed off it' : ''
          }.${resetsOnNodes.length ? ` Under the ${rulesGroupLabel(resetsOnNodes)} every such change resets the no-progress counter` : ''}${
            captureOnly.length ? `${resetsOnNodes.length ? '; under the' : ' Under the'} ${rulesGroupLabel(captureOnly)} only a capture does` : ''
          }.`,
        },
        {
          term: 'Occupation only',
          text: 'A node belongs to whoever stands on it. Being adjacent to it, attacking it or defending it never counts as control.',
        },
        {
          term: 'Immediate victory',
          text: `Victory is judged after every action. The game ends the moment one player occupies ${
            m.need >= m.total ? 'every node' : `${inWords(m.need)} of the ${inWords(m.total)} nodes`
          }${m.elimination ? ' or has captured every enemy piece' : ''}; the opponent never gets a reply. If one action did both, it counts as a win on the nodes.`,
        },
        ...(m.elimination
          ? [
              {
                term: 'Elimination',
                text: 'The brief does not say what happens when a side has no pieces left. In Realms, under every ruleset, capturing your opponent’s last piece wins. A player who still has pieces but no legal action passes instead.',
              },
            ]
          : []),
        {
          term: 'No piece must survive',
          text: 'Capturing the Core ends nothing by itself. No piece has to be kept safe: you may leave your Core exposed, and the game goes on without it.',
        },
      ],
    },
    {
      title: 'Draws',
      items: [
        {
          term: 'Complete position',
          text: `For repetition, a position is identical only if all of these match: every piece on both boards, the player to move, ${
            m.cooldown ? 'how long each ability of each player still has to recharge' : 'both players’ remaining shield charges'
          }, and any active shield (its owner and centre)${m.rules.recruitment ? ', and what each player holds in reserve' : ''}.`,
        },
        {
          term: 'Half-move',
          text: `One player’s action. Under the ${m.label} the ${limit}-half-move rule therefore means ${limit / 2} actions by each player without ${
            m.captureOnlyCounter ? 'a capture' : 'a capture or an objective change'
          }.`,
        },
        {
          term: 'Forced pass',
          text: 'A player with no legal action must pass; the pass is recorded and play continues. If neither player can act, the game is drawn.',
        },
      ],
    },
    {
      title: 'Abilities',
      items: [
        {
          term: 'Shield centre',
          text: 'The zone is centred on the Warden’s square at the moment the shield is raised. Because only the opponent moves before it expires, this is the same as “the squares around the Warden”.',
        },
        {
          term: 'Shield scope',
          text: 'Only the shield owner’s pieces inside the zone are protected. Enemy pieces may still enter empty squares in the zone, and nothing on the other board is covered.',
        },
        {
          term: 'Changing dimension',
          text: m.gate
            ? 'A piece changes dimension only by shifting to the identical, empty coordinate on the other board: the Shifter at any time, any other piece only while it stands on one of the eight squares around its own Shifter, on the same board. A shift never captures.'
            : 'Only the Shifter ever changes dimension, and only by shifting to the identical, empty coordinate on the other board. A shift never captures.',
        },
        ...(m.rams
          ? [
              {
                term: 'Push',
                text: `A push moves the enemy piece, not the Ram: one square further in the same straight or diagonal line, on the same board. It is refused when that square is occupied or off the board, or when the piece is shield-protected. A push is not a capture${
                  m.captureOnlyCounter ? ', so it never resets the draw counter' : ''
                }.`,
              },
            ]
          : []),
        ...(m.cooldown
          ? [
              {
                term: 'Recharge',
                text: `Shift, the shield and Push each recharge on their own: an ability used on one of your moves can be used again on your ${m.cooldown}th move after it, and every action you take counts as a move (recruiting and passing too). All your shifts share one recharge, the Shifter’s own and those through its gate; both Rams share one; both Wardens share the shield. Recruiting does not recharge.`,
              },
            ]
          : []),
        ...(m.rules.recruitment
          ? [
              {
                term: 'Recruited pieces',
                text: 'A recruit keeps its type, movement and powers and changes nothing else: a recruited Warden shares its new owner’s shield, a recruited Shifter opens its new owner’s gate. Which of your reserve pieces of a type is deployed makes no difference.',
              },
              {
                term: 'Recruiting and passing',
                text: 'Recruiting is a legal action, so a player who can recruit is never forced to pass. With an empty reserve, or a full deployment zone, it is simply not available.',
              },
            ]
          : []),
      ],
    },
    {
      title: 'This app',
      items: [
        {
          term: alternatives.length > 0 ? 'Rulesets' : 'One ruleset',
          text:
            alternatives.length > 0
              ? `New games use the ${defaultName} unless you choose the ${joinOr(alternatives.map((a, i) => (i === 0 ? a : `the ${a}`)))} in the New game dialog, which remembers your choice.`
              : `Every game uses the ${defaultName}. Earlier rulesets are retired; games you played under them stay in your Analysis history, named after their rules.`,
        },
        {
          term: 'Test Lab',
          text: (
            <>
              For balance tests between AIs only, the Test Lab can also change who moves first
              {layouts.length > 0 && <>, try other node layouts ({joinWords(layouts)})</>}
              {ruleChanges.length > 0 && <> and test experimental rules ({joinWords(ruleChanges)})</>}
              {layouts.length + ruleChanges.length > 0
                ? '. None of these is offered for play against the AI.'
                : `. Every test uses the ${defaultName}.`}
            </>
          ),
        },
        {
          term: 'Undo and draw offers',
          text: `Undo is allowed against the AI and is noted in your game record. Draw offers are limited to one every ${DRAW_OFFER_COOLDOWN} half-moves.`,
        },
      ],
    },
  ];
}

export function ClarificationsSection() {
  const m = useManualRules();
  const groups = buildGroups(m);
  const chapter = sectionNumber(SECTIONS.clarifications);
  const starts = groups.map((_, i) => 1 + groups.slice(0, i).reduce((n, g) => n + g.items.length, 0));
  return (
    <RuleSection
      section={SECTIONS.clarifications}
      lead="Where the rules could be read more than one way, this is how Realms interprets them, and how the engine enforces them."
    >
      <div className="grid gap-x-12 gap-y-10 lg:grid-cols-2">
        {groups.map((g, gi) => (
          <div key={g.title} className="min-w-0 max-w-[68ch]">
            <h3 className="display mb-1 text-[18px] font-medium text-fg">{g.title}</h3>
            <dl>
              {g.items.map((item, i) => (
                <div key={item.term} className="border-b border-line py-3.5 pl-12 last:border-0">
                  <dt className="relative text-[15px] font-medium text-fg">
                    <span className="num absolute -left-12 top-[3px] text-[12px] font-normal text-fg-3" aria-hidden>
                      {chapter}.{starts[gi] + i}
                    </span>
                    {item.term}
                  </dt>
                  <dd className="mt-1 text-[14px] leading-[1.6] text-fg-2">{item.text}</dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
    </RuleSection>
  );
}
