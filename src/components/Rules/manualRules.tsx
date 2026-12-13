/**
 * The ruleset the manual describes.
 *
 * The manual always follows the rules of the game in progress (the store's
 * current match), so no statement, node reference or diagram can contradict
 * what the player is actually playing. Chapters read it with useManualRules().
 */
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { dimOf } from '../../engine/board';
import { makeRules } from '../../engine/gameState';
import { defaultRulesetId, getVariant, identifyRuleset, type RuleVariant } from '../../engine/variants';
import { useGameStore } from '../../store/gameStore';
import { SHADOW, SURFACE, type PieceType, type RulesConfig, type Square } from '../../types/game';
import { armySize, needPhrase, pieceTypesIn, rulesGroupLabel, rulesLabel, sortSquares, winNeed } from './diagrams';

export interface ManualRules {
  /** Complete rules of the game the manual describes. */
  rules: RulesConfig;
  /** The named ruleset those rules match, or null for custom rules. */
  variant: RuleVariant | null;
  /** The ruleset's name as the app shows it: "Standard", "Original rules", "Custom rules". */
  name: string;
  /** The name as a phrase with "rules" in it: "Standard rules", "Standard rules (any three nodes)", "Original rules". */
  label: string;
  objectives: readonly Square[];
  /** Objective nodes by board, in board order (files A-H, then ranks 1-8). */
  surfaceNodes: readonly Square[];
  shadowNodes: readonly Square[];
  /** Nodes a player must occupy at the same time to win, out of `total`. */
  need: number;
  total: number;
  /** "all four" / "any three of the four". */
  needText: string;
  /** True when only a capture resets the no-progress counter. */
  captureOnlyCounter: boolean;
  /** Shifter gate: any piece next to its own Shifter may cross too. */
  gate: boolean;
  /** The armies include Rams. */
  rams: boolean;
  /** Ability recharge: each ability once every this many of a player's moves (0: no recharge, the shield once per match). */
  cooldown: number;
  /** Capturing every enemy piece wins. */
  elimination: boolean;
  /** Pieces each side starts with, and how they divide between the boards. */
  army: { total: number; surface: number; shadow: number };
  /** Piece types in the armies, in reference order. */
  pieceTypes: readonly PieceType[];
}

export { rulesGroupLabel, rulesLabel };

export function describeRules(rules: RulesConfig): ManualRules {
  const variant = identifyRuleset(rules);
  const name = variant?.name ?? 'Custom rules';
  const objectives = [...rules.objectives];
  const need = winNeed(rules);
  return {
    rules,
    variant,
    name,
    label: rulesLabel(name),
    objectives,
    surfaceNodes: sortSquares(objectives.filter((o) => dimOf(o) === SURFACE)),
    shadowNodes: sortSquares(objectives.filter((o) => dimOf(o) === SHADOW)),
    need: need.need,
    total: need.total,
    needText: needPhrase(need),
    captureOnlyCounter: rules.progressRule === 'capture',
    gate: rules.shiftGate === true,
    rams: rules.rams === true,
    cooldown: rules.abilityCooldown ?? 0,
    elimination: rules.elimination !== false,
    army: armySize(rules),
    pieceTypes: pieceTypesIn(rules),
  };
}

/** Used only outside a provider (e.g. in isolated tests): the rules new games start with. */
const FALLBACK = describeRules(makeRules(getVariant(defaultRulesetId()).rules));

const ManualRulesContext = createContext<ManualRules>(FALLBACK);

/** Provides the current game's rules to every chapter, and updates when a new game changes them. */
export function ManualRulesProvider({ children }: { children: ReactNode }) {
  const rules = useGameStore((s) => s.match.position.rules);
  const value = useMemo(() => describeRules(rules), [rules]);
  return <ManualRulesContext.Provider value={value}>{children}</ManualRulesContext.Provider>;
}

export function useManualRules(): ManualRules {
  return useContext(ManualRulesContext);
}
