import { Copy, Shield } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { MoveRecord } from '../../engine/game';
import { MoveKind } from '../../types/game';
import { useGameStore } from '../../store/gameStore';
import { isDecisive, rulesHaveRams } from '../../store/powers';
import { Button } from '../ui';

export function MoveCell({ rec, latest, decisive = false }: { rec: MoveRecord | undefined; latest: boolean; decisive?: boolean }) {
  if (!rec) return <span />;
  if (rec.kind === MoveKind.Pass) {
    return <span className="px-1.5 font-mono text-[13px] text-fg-3">pass</span>;
  }
  const [dim, ...words] = rec.notation.split(' ');
  // Compact display of the engine's notation, so a move fits a narrow column:
  //  - a shift always lands on the other board, so its destination code is implied ("S F1>F1");
  //  - the shield is a brass glyph instead of the word ("W A1" + shield);
  //  - a push already is compact: the Ram's square, ^, the pushed piece's square ("R E2^E3");
  //  - a recruitment is the piece from the reserve and where it entered ("+G C2").
  let text = (rec.kind === MoveKind.Shield ? words.filter((w) => w !== 'shield') : words).join(' ');
  if (rec.kind === MoveKind.Shift) text = text.replace(/>(Su|Sh) /, '>');
  let tone = 'text-fg';
  if (rec.wonGame || decisive) tone = 'text-accent font-medium';
  return (
    <span
      title={rec.description}
      aria-label={`${rec.notation}: ${rec.description}`}
      className={`flex min-w-0 items-baseline gap-1 rounded-[3px] px-1.5 py-[3px] font-mono text-[13px] ${latest ? 'bg-accent-soft' : ''}`}
    >
      <span aria-hidden className={`text-[10px] ${dim === 'Su' ? 'text-dim-surface' : 'text-dim-shadow'}`}>
        {dim}
      </span>
      <span aria-hidden className={`truncate ${tone}`}>
        {text}
      </span>
      {rec.kind === MoveKind.Shield && <Shield aria-hidden className="h-3 w-3 shrink-0 self-center text-accent" strokeWidth={2} />}
    </span>
  );
}

/** The move list (one row per full move), newest at the bottom. */
export function MoveHistory() {
  const records = useGameStore((s) => s.match.records);
  const result = useGameStore((s) => s.match.result);
  const holdMode = useGameStore((s) => s.match.position.holdVictory);
  const rams = useGameStore((s) => rulesHaveRams(s.match.position));
  const recruitment = useGameStore((s) => s.match.position.recruitment);
  const scroller = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [records.length]);

  const rows: [MoveRecord | undefined, MoveRecord | undefined][] = [];
  for (let i = 0; i < records.length; i += 2) rows.push([records[i], records[i + 1]]);

  const copy = async () => {
    const text = rows.map((r, i) => `${i + 1}. ${r[0]?.notation ?? ''}${r[1] ? `  ${r[1].notation}` : ''}`).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto pr-1">
        {rows.length === 0 ? (
          <p className="py-8 text-center text-sm text-fg-3">No moves yet. Blue moves first.</p>
        ) : (
          <ol className="space-y-px">
            {rows.map((r, i) => (
              <li key={i} className="grid grid-cols-[1.8rem_1fr_1fr] items-center">
                <span className="num text-right text-[12px] text-fg-3">{i + 1}.</span>
                <MoveCell rec={r[0]} latest={r[0] === records[records.length - 1]} decisive={isDecisive(r[0], records, result)} />
                <MoveCell rec={r[1]} latest={r[1] === records[records.length - 1]} decisive={isDecisive(r[1], records, result)} />
              </li>
            ))}
          </ol>
        )}
      </div>
      <div className="mt-2 flex items-center justify-between gap-2 border-t border-line pt-2">
        <p className="text-[11px] leading-snug text-fg-3">
          <span className="text-dim-surface">Su</span> Surface, <span className="text-dim-shadow">Sh</span> Shadow, x capture, &gt; shift to the other board
          {rams ? ', ^ push' : ''}
          {recruitment ? ', + recruit from the reserve' : ''}
          {holdMode ? ', + holds the nodes' : ''}, # win
        </p>
        <Button size="sm" variant="ghost" icon={Copy} onClick={copy} disabled={records.length === 0}>
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
    </div>
  );
}
