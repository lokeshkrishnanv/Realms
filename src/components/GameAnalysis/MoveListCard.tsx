import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { squareLabel } from '../../engine/board';
import type { MoveRecord } from '../../engine/game';
import { MoveKind, PLAYER_NAMES, type Player, type Square } from '../../types/game';
import { Segmented } from '../ui';
import { TEAM_COLORS } from './chartTheme';
import { formatThink, moveLabel } from './format';
import { AnalysisSection, NodeStateMarks, Swatch } from './parts';

type MoveFilter = 'all' | 'captures' | 'abilities' | 'objectives';

const FILTERS: Record<MoveFilter, (r: MoveRecord) => boolean> = {
  all: () => true,
  captures: (r) => r.captured !== null,
  abilities: (r) => r.kind === MoveKind.Shift || r.kind === MoveKind.Shield || r.kind === MoveKind.Push || r.kind === MoveKind.Recruit,
  objectives: (r) => r.objectiveChanged || r.wonGame,
};

/** Text tags; only objective events wear the brass accent. */
const TAG_STYLE = {
  win: { text: 'Winning move', cls: 'border-accent bg-accent text-accent-fg' },
  node: { text: 'Node', cls: 'border-accent/45 text-accent' },
  capture: { text: 'Capture', cls: 'border-line-strong text-fg-2' },
  shift: { text: 'Shift', cls: 'border-line-strong text-fg-2' },
  push: { text: 'Push', cls: 'border-line-strong text-fg-2' },
  shield: { text: 'Shield', cls: 'border-line-strong text-fg-2' },
  recruit: { text: 'Recruit', cls: 'border-accent/50 text-accent' },
} satisfies Record<string, { text: string; cls: string }>;
type TagKind = keyof typeof TAG_STYLE;

function tagsOf(r: MoveRecord, winning: boolean): TagKind[] {
  const tags: TagKind[] = [];
  if (winning) tags.push('win');
  if (r.captured) tags.push('capture');
  if (r.kind === MoveKind.Shift) tags.push('shift');
  if (r.kind === MoveKind.Push) tags.push('push');
  if (r.kind === MoveKind.Shield) tags.push('shield');
  if (r.kind === MoveKind.Recruit) tags.push('recruit');
  if (r.objectiveChanged && !winning) tags.push('node');
  return tags;
}

function Tag({ kind }: { kind: TagKind }) {
  const t = TAG_STYLE[kind];
  return (
    <span className={`inline-flex items-center rounded-[3px] border px-1 text-[10px] font-medium leading-[15px] tracking-[0.02em] ${t.cls}`}>
      {t.text}
    </span>
  );
}

const MoveRow = memo(function MoveRow({
  rec,
  selected,
  winning,
  humanColor,
  firstPlayer,
  objectives,
  onSelect,
}: {
  rec: MoveRecord;
  selected: boolean;
  /** This move won the game (completed the nodes, or captured the last enemy piece). */
  winning: boolean;
  humanColor: Player;
  firstPlayer: Player;
  objectives: Square[];
  onSelect: (ply: number) => void;
}) {
  const tags = tagsOf(rec, winning);
  const nodes = objectives
    .map((sq, i) => {
      const o = rec.objectivesAfter[i];
      return `${squareLabel(sq)} ${o === -1 || o === undefined ? 'empty' : PLAYER_NAMES[o]}`;
    })
    .join(', ');
  return (
    <li data-ply={rec.ply}>
      <button
        type="button"
        onClick={() => onSelect(rec.ply)}
        aria-current={selected ? 'step' : undefined}
        className={`grid w-full grid-cols-[2.75rem_minmax(0,1fr)_auto] items-start gap-x-3 rounded-[4px] px-2.5 py-2.5 text-left transition-colors duration-150 ${
          selected ? 'bg-elev-2 shadow-[inset_2px_0_0_var(--accent)]' : 'hover:bg-fg/[0.04]'
        }`}
      >
        <span className="num pt-px text-xs leading-tight text-fg-2">
          {moveLabel(rec.ply, rec.player, firstPlayer)}
          <span className="block text-[10px] text-fg-3">ply {rec.ply}</span>
        </span>
        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="inline-flex items-center gap-1.5 text-[11px] text-fg-3">
              <Swatch color={TEAM_COLORS[rec.player]} />
              {rec.player === humanColor ? 'You' : 'AI'}
            </span>
            <span className={`num text-[13px] ${winning ? 'font-medium text-accent' : 'text-fg'}`}>{rec.notation}</span>
            {tags.map((t) => (
              <Tag key={t} kind={t} />
            ))}
          </span>
          <span className="mt-0.5 block text-xs leading-snug text-fg-3">{rec.description}</span>
        </span>
        <span className="flex flex-col items-end gap-1.5 pt-px">
          <span title={nodes} className="inline-flex">
            <span className="sr-only">Nodes after the move: {nodes}. </span>
            <NodeStateMarks owners={rec.objectivesAfter} />
          </span>
          <span className="num text-[10px] text-fg-3" title="Thinking time">
            <span className="sr-only">Thinking time </span>
            {formatThink(rec.thinkMs)}
          </span>
        </span>
      </button>
    </li>
  );
});

/** Every half-move with notation and description; captures, shifts, shields and node changes are tagged. */
export const MoveListCard = memo(function MoveListCard({
  records,
  objectives,
  winningPly = null,
  abilitiesTitle = 'Dimension shifts and Warden shields',
  humanColor,
  firstPlayer,
  selectedPly,
  onSelectPly,
}: {
  records: MoveRecord[];
  objectives: Square[];
  /** Half-move that won the game (lab/records winningPlyOf), or null. */
  winningPly?: number | null;
  /** What the Abilities filter covers under this game's rules. */
  abilitiesTitle?: string;
  humanColor: Player;
  firstPlayer: Player;
  /** Pinned ply (null = following the latest move). */
  selectedPly: number | null;
  onSelectPly: (ply: number) => void;
}) {
  const [filter, setFilter] = useState<MoveFilter>('all');
  const scroller = useRef<HTMLDivElement>(null);
  // The boards open on the latest / final position, so the list opens on the latest / final move too.
  const stickToEnd = useRef(true);
  const prevSelected = useRef<number | null>(selectedPly);

  const counts = useMemo(() => {
    const c: Record<MoveFilter, number> = { all: 0, captures: 0, abilities: 0, objectives: 0 };
    for (const r of records) for (const f of Object.keys(FILTERS) as MoveFilter[]) if (FILTERS[f](r)) c[f]++;
    return c;
  }, [records]);
  const shown = useMemo(() => records.filter(FILTERS[filter]), [records, filter]);
  const activePly = selectedPly ?? records.length;

  // Following the game (nothing pinned): keep the newest move in view unless the user has scrolled up.
  useEffect(() => {
    const el = scroller.current;
    const wasPinned = prevSelected.current !== null;
    prevSelected.current = selectedPly;
    if (!el || selectedPly !== null) return;
    // "Back to the latest / final position" brings the list back to the end as well.
    if (wasPinned) stickToEnd.current = true;
    if (stickToEnd.current) el.scrollTop = el.scrollHeight;
  }, [records.length, selectedPly, filter]);

  // The list box changes height with the layout (boards beside it, rotation, window resize): stay at the end.
  // After each commit prevSelected mirrors selectedPly, so null here means "following".
  useEffect(() => {
    const el = scroller.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      if (stickToEnd.current && prevSelected.current === null) el.scrollTop = el.scrollHeight;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Bring a ply chosen elsewhere (chart, stepper) into view inside the list only.
  useEffect(() => {
    const el = scroller.current;
    if (!el || selectedPly === null) return;
    if (selectedPly === 0) {
      el.scrollTop = 0; // start position: the list starts at move 1
      return;
    }
    const row = el.querySelector<HTMLElement>(`[data-ply="${selectedPly}"]`);
    if (!row) return;
    const top = row.offsetTop;
    const bottom = top + row.offsetHeight;
    if (top < el.scrollTop) el.scrollTop = top - 8;
    else if (bottom > el.scrollTop + el.clientHeight) el.scrollTop = bottom - el.clientHeight + 8;
  }, [selectedPly, filter]);

  const filterLabel = (text: string, f: MoveFilter) => (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      {text}
      <span className="num text-[10px] text-fg-3">{counts[f]}</span>
    </span>
  );

  return (
    <AnalysisSection title="Move list" caption="Choose a move to show its position on the boards." className="flex flex-col">
      <div className="-mx-1 mb-3 overflow-x-auto px-1 py-0.5">
        <Segmented<MoveFilter>
          ariaLabel="Filter moves"
          size="sm"
          value={filter}
          onChange={setFilter}
          className="[&>button]:h-9 sm:[&>button]:h-7"
          options={[
            { value: 'all', label: filterLabel('All', 'all') },
            { value: 'captures', label: filterLabel('Captures', 'captures') },
            {
              value: 'abilities',
              label: filterLabel('Abilities', 'abilities'),
              title: abilitiesTitle,
            },
            {
              value: 'objectives',
              label: filterLabel('Nodes', 'objectives'),
              title: 'Moves that changed objective control',
            },
          ]}
        />
      </div>

      {/* Fixed height on small screens; on desktop the list fills the row next to the boards. */}
      <div className="relative -mx-1 h-[26rem] border-y border-line lg:h-auto lg:min-h-[22rem] lg:flex-1">
        <div
          ref={scroller}
          onScroll={(e) => {
            const el = e.currentTarget;
            stickToEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 32;
          }}
          className="absolute inset-0 overflow-y-auto px-1"
        >
          {shown.length === 0 ? (
            <p className="py-10 text-center text-[13px] text-fg-3">
              {records.length === 0 ? 'No moves yet.' : 'No moves match this filter.'}
            </p>
          ) : (
            <ol className="divide-y divide-line py-1" aria-label="Moves - choose one to show its position on the boards">
              {shown.map((r) => (
                <MoveRow
                  key={r.ply}
                  rec={r}
                  selected={r.ply === activePly}
                  winning={r.wonGame || r.ply === winningPly}
                  humanColor={humanColor}
                  firstPlayer={firstPlayer}
                  objectives={objectives}
                  onSelect={onSelectPly}
                />
              ))}
            </ol>
          )}
        </div>
      </div>

      <div className="mt-3 space-y-1.5 text-[11px] leading-snug text-fg-3">
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>
            One mark per node after the move ({objectives.map((sq) => squareLabel(sq)).join(', ')}):
          </span>
          <span className="inline-flex items-center gap-1.5">
            <NodeStateMarks owners={[0]} /> Blue
          </span>
          <span className="inline-flex items-center gap-1.5">
            <NodeStateMarks owners={[1]} /> Purple
          </span>
          <span className="inline-flex items-center gap-1.5">
            <NodeStateMarks owners={[-1]} /> empty
          </span>
        </p>
      </div>
    </AnalysisSection>
  );
});
