/**
 * Where reserve pieces can return to, when a recruit goes back to the board it
 * was captured on: small "Su" / "Sh" tags beside a reserve entry (in the
 * boards' colours, as in the move list) and the same in words for labels.
 */
import type { ReserveEntry } from '../../store/powers';

/** " from the Surface", " from the Shadow" or " (1 from the Surface, 2 from the Shadow)"; empty without the rule. */
export function boardsText(e: ReserveEntry): string {
  if (!e.sameBoard) return '';
  if (e.shadow === 0) return ' from the Surface';
  if (e.surface === 0) return ' from the Shadow';
  return ` (${e.surface} from the Surface, ${e.shadow} from the Shadow)`;
}

/** "2 in reserve", or with the rule "1 from the Shadow in reserve". */
export function reserveText(e: ReserveEntry): string {
  return `${e.count}${boardsText(e)} in reserve`;
}

/** The boards a reserve entry can be deployed on, as tags (nothing without the rule). */
export function BoardTags({ entry }: { entry: ReserveEntry }) {
  if (!entry.sameBoard) return null;
  return (
    <span aria-hidden className="ml-0.5 flex flex-col font-mono text-[8.5px] leading-[1.05]">
      {entry.surface > 0 && <span className="text-dim-surface">Su</span>}
      {entry.shadow > 0 && <span className="text-dim-shadow">Sh</span>}
    </span>
  );
}
