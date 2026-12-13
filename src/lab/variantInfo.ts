/**
 * Display helpers for rule variants. Everything is read from the engine's
 * RULE_VARIANTS (names, descriptions, rule switches, changes from the brief);
 * no rules are interpreted here.
 */
import { makeRules } from '../engine/gameState';
import { RETIRED_RULESETS, RULE_VARIANTS, defaultRulesetId, getVariant, type RuleVariant } from '../engine/variants';

/**
 * How the lab presents a ruleset:
 *  - 'recommended'  the ruleset new games use by default (Standard);
 *  - 'original'     the design brief's rules, unchanged;
 *  - 'playable'     offered for play but neither of the above (Standard, any three nodes);
 *  - 'experimental' a balance experiment that only exists in the lab;
 *  - 'retired'      a ruleset no longer played, named only for runs saved under it.
 */
export type VariantKind = 'recommended' | 'original' | 'playable' | 'experimental' | 'retired';

export function variantKind(v: RuleVariant): VariantKind {
  if (RETIRED_RULESETS.includes(v)) return 'retired';
  if (v.official) return 'original';
  if (v.recommended || v.id === defaultRulesetId()) return 'recommended';
  if (v.playable) return 'playable';
  return 'experimental';
}

const KIND_ORDER: Record<VariantKind, number> = { recommended: 0, playable: 1, original: 2, experimental: 3, retired: 4 };

/** Short status word for a kind, as printed beside a ruleset's name. */
export const KIND_LABELS: Record<VariantKind, string> = {
  recommended: 'Recommended',
  original: 'The brief',
  playable: 'Playable',
  experimental: 'Experimental',
  retired: 'Retired',
};

/** Text colour of a kind's status word. Only experimental rules are flagged. */
export const KIND_TONES: Record<VariantKind, string> = {
  // The stronger brass reads at AA on the selected row's brass wash in both themes.
  recommended: 'text-accent-strong',
  original: 'text-fg-3',
  playable: 'text-fg-3',
  experimental: 'text-warn',
  retired: 'text-fg-3',
};

/**
 * Rulesets that new games used by default before the current one. They are
 * experiments now, but saved runs and old results were made with them, so the
 * lab says what they were.
 */
const FORMER_DEFAULTS: Readonly<Record<string, string>> = {
  balanced: 'The default ruleset before Standard, with three nodes.',
  'standard-first': 'The default Standard rules before the Standard formation: the brief’s squares, two Rams and one Warden a side.',
  'standard-norecruit': 'The default Standard rules before recruitment.',
};

/** A sentence on a ruleset's history (empty when there is none to tell). */
export function variantHistory(variantId: string): string {
  return variantId === defaultRulesetId() ? '' : (FORMER_DEFAULTS[variantId] ?? '');
}

/** RULE_VARIANTS grouped for the picker: playable rulesets first (the default, then the rest, then the brief), experiments after. */
export function variantGroups(): { main: RuleVariant[]; experimental: RuleVariant[] } {
  const sorted = [...RULE_VARIANTS].sort((a, b) => KIND_ORDER[variantKind(a)] - KIND_ORDER[variantKind(b)]);
  return {
    main: sorted.filter((v) => variantKind(v) !== 'experimental'),
    experimental: sorted.filter((v) => variantKind(v) === 'experimental'),
  };
}

/** Short tags for rule switches that differ from the brief's defaults (read from the variant's rules). */
export function ruleTags(variant: RuleVariant): string[] {
  const r = variant.rules;
  const tags: string[] = [];
  const nodes = makeRules(r);
  if (nodes.nodesToWin !== undefined) tags.push(`Any ${nodes.nodesToWin} of ${nodes.objectives.length} nodes win`);
  if (r.victory && r.victory !== 'immediate') tags.push(r.victory === 'hold' ? 'Hold to win' : r.victory);
  if (r.shiftGate) tags.push('Shifter gate');
  if (r.rams) tags.push('Rams');
  if (r.recruitment) tags.push('Recruitment');
  if (r.elimination === false) tags.push('No elimination win');
  if (r.progressRule && r.progressRule !== 'capture-or-objective') {
    tags.push(r.progressRule === 'capture' ? 'Progress = captures only' : r.progressRule);
  }
  if (r.guardCaptureAll) tags.push('Guards capture diagonally');
  if (r.wardenRange !== undefined && r.wardenRange !== 1) tags.push(`Warden range ${r.wardenRange}`);
  return tags;
}

/** The engine's list of differences from the brief for a variant id (empty if unknown or official). */
export function variantChanges(variantId: string): string[] {
  const v = getVariant(variantId);
  return v.id === variantId && !v.official ? [...(v.changes ?? [])] : [];
}

/** What a run report needs to know about the ruleset a run used. */
export interface VariantDisplay {
  id: string;
  name: string;
  kind: VariantKind;
  /** Differences from the brief (empty for the brief's own rules). */
  changes: string[];
  /** The ruleset's history, e.g. that it was the default before (empty when there is none). */
  history: string;
}

/**
 * Ruleset of a run. A saved run carries the name it was run under; if that
 * variant no longer exists (or was renamed), the saved name and official flag
 * are used instead of guessing.
 */
export function describeVariant(variantId: string, saved?: { name: string; official: boolean }): VariantDisplay {
  const v = getVariant(variantId);
  if (v.id === variantId && (!saved || saved.name === v.name)) {
    return { id: v.id, name: v.name, kind: variantKind(v), changes: variantChanges(v.id), history: variantHistory(v.id) };
  }
  if (saved) return { id: variantId, name: saved.name, kind: 'retired', changes: [], history: '' };
  return { id: v.id, name: v.name, kind: variantKind(v), changes: variantChanges(v.id), history: variantHistory(v.id) };
}

/**
 * A ruleset's name as a noun phrase: "Standard rules", "Original rules",
 * "Standard rules, any three nodes" (a qualifier after a comma stays last).
 */
export function rulesPhrase(name: string): string {
  if (/\brules\b/i.test(name)) return name;
  const comma = name.indexOf(',');
  return comma > 0 ? `${name.slice(0, comma)} rules${name.slice(comma)}` : `${name} rules`;
}

/** A ruleset as a short noun phrase: "Standard rules", "Original rules", "Experimental: Split centre". */
export function rulesName(d: Pick<VariantDisplay, 'name' | 'kind'>): string {
  if (d.kind === 'experimental') return `Experimental: ${d.name}`;
  if (d.kind === 'retired') return `${rulesPhrase(d.name)} (retired)`;
  return rulesPhrase(d.name);
}
