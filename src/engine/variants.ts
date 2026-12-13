/**
 * The ruleset.
 *
 * Realms is played under one ruleset, Standard: four objective nodes (two per
 * board, all four needed), the Standard formation (two Wardens and two Rams a
 * side), the Shifter gate, recruitment (a recruit returns to the board it was
 * captured on), special abilities that recharge (each
 * once every five of a player's moves) and a win by capturing every enemy piece.
 *
 * Earlier rulesets are no longer played. They are kept in RETIRED_RULESETS only
 * to name games and Test Lab runs saved under them; they are never offered for
 * play or testing. Every change from the design brief is listed in `changes` and
 * justified by the simulation data in docs/design-report.md.
 */
import { SHADOW, SURFACE, type RulesConfig } from '../types/game';
import { makeSquare } from './board';
import { OFFICIAL_OBJECTIVES } from './gameState';
import { recruitmentKey } from './recruitment';

export interface RuleVariant {
  id: string;
  name: string;
  description: string;
  rules: Partial<RulesConfig>;
  /** True for the design brief's rules. */
  official: boolean;
  /** Offered for play (only the ruleset in RULE_VARIANTS is). */
  playable: boolean;
  /** The recommended ruleset for play. */
  recommended?: boolean;
  /** Plain-language list of differences from the brief. */
  changes: string[];
}

const S = (file: number, rank: number) => makeSquare(SURFACE, file, rank);
const H = (file: number, rank: number) => makeSquare(SHADOW, file, rank);

/** The four Standard nodes: Surface D5 and E4, Shadow D4 and E5. */
const NODES = () => [S(3, 4), S(4, 3), H(3, 3), H(4, 4)];
/** Every Standard rule but the two newest, which the retired versions lacked. */
const BASE = (): Partial<RulesConfig> => ({ objectives: NODES(), progressRule: 'capture', shiftGate: true, rams: true, formation: 'standard' });

/** How many of their own moves a player waits between two uses of the same ability. */
export const STANDARD_ABILITY_COOLDOWN = 5;

/** The ruleset of every game. */
export const RULE_VARIANTS: readonly RuleVariant[] = [
  {
    id: 'standard',
    name: 'Standard',
    description:
      'Four objective nodes, two on each board (Surface D5 and E4, Shadow D4 and E5); occupy all four at once to win. Each side has eleven pieces in a compact formation, including two Rams, which can push enemy pieces, and two Wardens, one on each square colour. Any piece standing next to its own Shifter can cross to the other board. Captured pieces can be recruited: spend a turn to deploy one on your own first two ranks of the board where it was captured. Shift, Raise shield and Push each recharge: once every five of your moves. Capturing every enemy piece also wins.',
    rules: { ...BASE(), recruitment: { sameBoard: true }, abilityCooldown: STANDARD_ABILITY_COOLDOWN },
    official: false,
    playable: true,
    recommended: true,
    changes: [
      'Four objective nodes, two on each board: Surface D5 and E4, Shadow D4 and E5. You win by occupying all four at once.',
      'Each side starts with eleven pieces, the brief’s eight plus a second Warden and two Rams, in a compact formation on its first two ranks. Purple’s formation is Blue’s turned a half-turn, like the nodes, so neither side starts nearer to anything.',
      'Two Wardens a side: one on a light square, the colour of the Surface nodes, and one on a dark square, the colour of the Shadow nodes. They share the shield.',
      'The Ram, one per board: it moves one square in any direction, or pushes an adjacent enemy piece one square straight back.',
      'Shifter gate: any piece standing next to its own Shifter may shift to the identical square on the other board, if it is empty.',
      'Recruitment: a captured enemy piece goes into the capturer’s reserve. Spending a turn, a player deploys one onto an empty square of their first two ranks (never on a node), and it joins their army.',
      'A recruit returns to the board it was captured on: a piece taken on the Shadow is deployed only on the Shadow, one taken on the Surface only on the Surface, so the Shifter stays the only way to move strength between the boards.',
      'Abilities recharge: a shift (by the Shifter or through its gate), raising the shield and a Ram’s push can each be used once every five of a player’s moves. The shield is no longer once per match.',
      'The 100 half-move draw counter resets only on a capture.',
    ],
  },
];

/**
 * Rulesets that were once played, kept only to name games and runs saved under
 * them (newest first). Never offered for play or testing.
 */
export const RETIRED_RULESETS: readonly RuleVariant[] = [
  {
    id: 'standard-any-board',
    name: 'Standard, recruits on either board',
    description: 'Standard as played before a recruit had to return to the board it was captured on.',
    rules: { ...BASE(), recruitment: {}, abilityCooldown: STANDARD_ABILITY_COOLDOWN },
    official: false,
    playable: false,
    changes: [],
  },
  {
    id: 'standard-no-recharge',
    name: 'Standard, before abilities recharged',
    description: 'Standard with recruitment, the shield once per match and no recharge on shifts and pushes.',
    rules: { ...BASE(), recruitment: {} },
    official: false,
    playable: false,
    changes: [],
  },
  {
    id: 'standard-three',
    name: 'Standard, any three nodes',
    description: 'Standard, but any three of the four nodes won.',
    rules: { ...BASE(), recruitment: {}, nodesToWin: 3 },
    official: false,
    playable: false,
    changes: [],
  },
  {
    id: 'standard-norecruit',
    name: 'Standard, before recruitment',
    description: 'Standard as played before captured pieces could be recruited.',
    rules: BASE(),
    official: false,
    playable: false,
    changes: [],
  },
  {
    id: 'standard-first',
    name: 'Standard, first layout',
    description: 'The Standard rules as first released: the brief’s starting squares plus two Rams, and one Warden each.',
    rules: { objectives: NODES(), progressRule: 'capture', shiftGate: true, rams: true },
    official: false,
    playable: false,
    changes: [],
  },
  {
    id: 'balanced',
    name: 'Balanced',
    description: 'The default before Standard: nodes Surface D4, Surface D5 and Shadow D5, and the capture-only counter.',
    rules: { objectives: [S(3, 3), S(3, 4), H(3, 4)], progressRule: 'capture' },
    official: false,
    playable: false,
    changes: [],
  },
  {
    id: 'official',
    name: 'Original rules',
    description: "The design brief's rules: three nodes (Surface D4, Surface E4, Shadow D4), eight pieces each, only the Shifter crosses boards.",
    rules: { objectives: [...OFFICIAL_OBJECTIVES] },
    official: true,
    playable: false,
    changes: [],
  },
];

/** The ruleset with this id (a retired one names an old game), or Standard. */
export function getVariant(id: string): RuleVariant {
  return RULE_VARIANTS.find((v) => v.id === id) ?? RETIRED_RULESETS.find((v) => v.id === id) ?? RULE_VARIANTS[0];
}

/** Rulesets offered for play: Standard. */
export function playableRulesets(): RuleVariant[] {
  return RULE_VARIANTS.filter((v) => v.playable);
}

/** The ruleset of new games. */
export function defaultRulesetId(): string {
  return (RULE_VARIANTS.find((v) => v.recommended && v.playable) ?? RULE_VARIANTS[0]).id;
}

/**
 * Best-effort identification of a match's ruleset from its rules, among the
 * current and the retired rulesets. A game from before a formation change, or
 * before recruitment or recharge, matches by its other rules, unless `exact`
 * asks for a ruleset played exactly the same way.
 */
export function identifyRuleset(rules: Partial<RulesConfig>, opts: { exact?: boolean } = {}): RuleVariant | null {
  const key = (r: Partial<RulesConfig>) =>
    JSON.stringify([
      [...(r.objectives ?? OFFICIAL_OBJECTIVES)].sort((a, b) => a - b),
      r.victory ?? 'immediate',
      r.progressRule ?? 'capture-or-objective',
      r.shiftGate === true,
      r.rams === true || r.formation === 'standard',
      r.nodesToWin ?? (r.objectives ?? OFFICIAL_OBJECTIVES).length,
      withFormation ? (r.formation ?? 'brief') : '',
      withFormation ? recruitmentKey(r.recruitment) : '',
      withFormation ? (r.abilityCooldown ?? 0) : '',
    ]);
  const all = [...RULE_VARIANTS, ...RETIRED_RULESETS];
  let withFormation = true;
  const k = key(rules);
  const exact = all.find((v) => key(v.rules) === k);
  if (exact || opts.exact) return exact ?? null;
  withFormation = false;
  const loose = key(rules);
  return all.find((v) => key(v.rules) === loose) ?? null;
}
