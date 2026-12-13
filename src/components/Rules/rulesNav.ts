/**
 * Section metadata and in-page navigation for the Rules page.
 *
 * To add a chapter: add an entry to SECTIONS, put it in SECTION_ORDER and give
 * it a component in RulesPage. Numbering (chapter, clause and figure numbers)
 * follows SECTION_ORDER automatically.
 */
import { useGameStore } from '../../store/gameStore';

export interface RuleSectionMeta {
  /** DOM id (also the anchor target). */
  id: string;
  title: string;
  /** Shorter label for the table of contents. */
  short: string;
}

export const SECTIONS = {
  overview: { id: 'rules-overview', title: 'Overview and goal', short: 'Overview and goal' },
  boards: { id: 'rules-boards', title: 'Boards and coordinates', short: 'Boards and coordinates' },
  setup: { id: 'rules-setup', title: 'Starting positions', short: 'Starting positions' },
  pieces: { id: 'rules-pieces', title: 'The pieces', short: 'The pieces' },
  shifting: { id: 'rules-shifting', title: 'Dimension shifting', short: 'Dimension shifting' },
  shield: { id: 'rules-shield', title: 'The Warden’s shield', short: 'The Warden’s shield' },
  captures: { id: 'rules-captures', title: 'Captures', short: 'Captures' },
  recruitment: { id: 'rules-recruitment', title: 'Recruitment', short: 'Recruitment' },
  winning: { id: 'rules-winning', title: 'Winning and draws', short: 'Winning and draws' },
  app: { id: 'rules-app', title: 'Playing in this app', short: 'Playing in this app' },
  ai: { id: 'rules-ai', title: 'The AI opponent', short: 'The AI opponent' },
  strategy: { id: 'rules-strategy', title: 'Strategy primer', short: 'Strategy primer' },
  clarifications: { id: 'rules-clarifications', title: 'Rule clarifications', short: 'Clarifications' },
} as const satisfies Record<string, RuleSectionMeta>;

export const SECTION_ORDER: readonly RuleSectionMeta[] = [
  SECTIONS.overview,
  SECTIONS.boards,
  SECTIONS.setup,
  SECTIONS.pieces,
  SECTIONS.shifting,
  SECTIONS.shield,
  SECTIONS.captures,
  SECTIONS.recruitment,
  SECTIONS.winning,
  SECTIONS.app,
  SECTIONS.ai,
  SECTIONS.strategy,
  SECTIONS.clarifications,
];

export const SECTION_IDS: readonly string[] = SECTION_ORDER.map((s) => s.id);

/** 1-based chapter number of a section (0 if it is not in the table of contents). */
export function sectionNumber(section: RuleSectionMeta): number {
  return SECTION_ORDER.indexOf(section) + 1;
}

function scrollBehavior(): ScrollBehavior {
  const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  return reduced || !useGameStore.getState().settings.animations ? 'auto' : 'smooth';
}

/** Scroll an element into view (respecting reduced motion) and move keyboard focus to its heading. */
export function scrollToSection(id: string): void {
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView({ behavior: scrollBehavior(), block: 'start' });
  const heading = document.getElementById(`${id}-title`);
  heading?.focus({ preventScroll: true });
}

export function scrollToTop(): void {
  window.scrollTo({ top: 0, behavior: scrollBehavior() });
}
