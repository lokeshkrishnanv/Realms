import { useMemo } from 'react';
import { isLegalMove } from '../../engine/moveGeneration';
import { moveNotation } from '../../engine/notation';
import { DIFFICULTY_LABELS, PLAYER_NAMES, type Player } from '../../types/game';
import { useNow } from '../../hooks/useGame';
import { useGameStore } from '../../store/gameStore';
import { Spinner } from '../ui';

const REASONS: Record<string, string> = {
  search: 'Full search',
  'immediate-win': 'Spotted an immediate win',
  'only-move': 'Only legal action',
  blunder: 'Deliberately imperfect (Easy)',
  variety: 'Varied among equal moves',
};

/**
 * The AI's thinking state and its last decision. Its evaluation is never shown.
 */
export function AIStatusPanel() {
  const ai = useGameStore((s) => s.ai);
  const difficulty = useGameStore((s) => s.difficulty);
  const humanColor = useGameStore((s) => s.humanColor);
  const match = useGameStore((s) => s.match);
  const hardThinkMs = useGameStore((s) => s.settings.hardThinkMs);
  const aiColor = (humanColor ^ 1) as Player;
  const now = useNow(200, ai.thinking);

  const pvText = useMemo(() => {
    if (!ai.thinking || ai.pv.length === 0) return [];
    const pos = match.position.clone();
    const out: string[] = [];
    for (const m of ai.pv.slice(0, 6)) {
      if (!isLegalMove(pos, m)) break;
      out.push(moveNotation(pos, m));
      pos.makeMove(m);
    }
    return out;
  }, [ai.thinking, ai.pv, match.position]);

  const elapsed = ai.thinking && ai.startedAt ? Math.max(0, now - ai.startedAt) : 0;
  const budget = difficulty === 'hard' ? hardThinkMs : difficulty === 'medium' ? 1500 : 800;

  return (
    <div className="space-y-4">
      <div>
        <div className="flex items-center gap-2 text-sm text-fg" aria-live="polite">
          {ai.thinking && <Spinner className="h-3.5 w-3.5 text-accent" />}
          {ai.thinking
            ? 'Thinking'
            : match.result
              ? 'Game finished'
              : match.position.turn === humanColor
                ? 'Waiting for your move'
                : 'Preparing'}
          <span className="ml-auto text-xs text-fg-3">
            {PLAYER_NAMES[aiColor]}, {DIFFICULTY_LABELS[difficulty]}
          </span>
        </div>
        <div className="num mt-1 text-xs text-fg-3">
          {ai.thinking
            ? `depth ${ai.depth || '-'}  ${(ai.nodes / 1000).toFixed(0)}k nodes  ${(elapsed / 1000).toFixed(1)}s`
            : ai.last
              ? `last: depth ${ai.last.depth}  ${(ai.last.nodes / 1000).toFixed(0)}k nodes  ${(ai.last.timeMs / 1000).toFixed(2)}s`
              : 'No moves yet'}
        </div>
        {ai.thinking && (
          <div className="mt-2 h-px overflow-hidden bg-line">
            <div className="h-full bg-accent transition-[width] duration-200" style={{ width: `${Math.min(100, (elapsed / budget) * 100)}%` }} />
          </div>
        )}
      </div>

      {pvText.length > 0 && (
        <div>
          <div className="eyebrow mb-1">Considering</div>
          <p className="font-mono text-xs leading-relaxed text-fg-2">{pvText.join('   ')}</p>
        </div>
      )}

      {ai.last && !ai.thinking && (
        <div className="border-l-2 border-line-strong pl-3">
          <p className="text-sm text-fg">{ai.last.description}</p>
          <p className="mt-0.5 text-xs text-fg-3">{REASONS[ai.last.reason] ?? ai.last.reason}</p>
        </div>
      )}
      {ai.error && <p className="text-xs text-bad">AI error: {ai.error}</p>}
    </div>
  );
}
