/**
 * Download a match as JSON. The payload is the engine's SerializedMatch
 * (so it can be fed straight back into `deserializeMatch`) plus a `meta`
 * block describing the human-vs-AI context.
 */
import { resultSummary, serializeMatch, type MatchState } from '../../engine/game';
import { identifyRuleset } from '../../engine/variants';
import { PLAYER_NAMES, type Difficulty, type Player } from '../../types/game';
import { outcomeOf, validDate } from './format';

export interface ExportMeta {
  humanColor: Player;
  difficulty: Difficulty;
  undoUsed: boolean;
}

/** Local "YYYY-MM-DD_HHMM" for the file name (falls back to the export time for a corrupt start time). */
function stamp(ts: number): string {
  const d = validDate(ts) ?? new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`;
}

export function exportFileName(match: MatchState, humanColor: Player): string {
  const outcome = outcomeOf(match.result, humanColor);
  return `realms-${stamp(match.startedAt)}-${outcome === 'ongoing' ? 'in-progress' : outcome}.json`;
}

/** Trigger a browser download of the match. Returns the file name used. */
export function downloadMatchJSON(match: MatchState, meta: ExportMeta): string {
  const aiColor = (meta.humanColor ^ 1) as Player;
  const payload = {
    ...serializeMatch(match),
    meta: {
      app: 'REALMS',
      kind: 'human-vs-ai',
      exportedAt: new Date().toISOString(),
      human: PLAYER_NAMES[meta.humanColor],
      ai: PLAYER_NAMES[aiColor],
      difficulty: meta.difficulty,
      undoUsed: meta.undoUsed,
      plies: match.records.length,
      // The rules themselves are in setup.rules; this names the ruleset they match.
      ruleset: identifyRuleset(match.rules)?.id ?? 'custom',
      result: resultSummary(match.result, match.rules),
    },
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const fileName = exportFileName(match, meta.humanColor);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  return fileName;
}
