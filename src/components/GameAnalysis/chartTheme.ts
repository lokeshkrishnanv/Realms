/**
 * Colours for chart MARKS on the Analysis page (bars, lanes, lines, dots),
 * expressed as the design system's CSS custom properties so every chart
 * follows the dark / light theme.
 *
 * Text never wears these colours: labels use the text tokens and identity
 * comes from a mark beside them. Cobalt and amethyst are hard to tell apart
 * under protanopia / deuteranopia (the palette validator puts them at
 * OKLab dE < 1 for those readers), so colour is never the only channel:
 * Blue is always drawn ABOVE or to the LEFT, Purple BELOW or to the RIGHT,
 * and both are named in legends, labels and tooltips.
 */
import type { Player } from '../../types/game';

/** Blue (cobalt) / Purple (amethyst). */
export const TEAM_COLORS: readonly [string, string] = ['var(--team-blue)', 'var(--team-purple)'];
/** Area washes are the series colour at this opacity (a wash, never a block). */
export const WASH_OPACITY = 0.1;
/** Unoccupied / neutral share. */
export const EMPTY_COLOR = 'var(--line-strong)';
/** Recessive hairline grid. */
export const GRID_COLOR = 'var(--line)';
/** Zero line, lane baselines and axis ticks. */
export const AXIS_COLOR = 'var(--line-strong)';
/** Axis and caption text. */
export const LABEL_TEXT = 'var(--text-3)';
/** Stronger chart text (row labels). */
export const STRONG_TEXT = 'var(--text-2)';
/** Brass: objective nodes, forced wins and the pinned half-move. */
export const ACCENT = 'var(--accent)';
/** Page surface behind the charts - the 2px ring around markers. */
export const SURFACE = 'var(--bg)';

/** Win / draw / loss (status colours, always shipped with a W / D / L label). */
export const OUTCOME_COLORS = { win: 'var(--good)', draw: 'var(--text-3)', loss: 'var(--bad)' } as const;

export function ownerColor(owner: Player | -1 | number): string {
  if (owner === 0) return TEAM_COLORS[0];
  if (owner === 1) return TEAM_COLORS[1];
  return EMPTY_COLOR;
}
