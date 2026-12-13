/**
 * Run history: the last saved run summaries (settings + aggregate), each with
 * its outcome split and actions to view it, reuse its settings or delete it.
 */
import { Eye, Repeat, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { SIM_BUDGET_LABELS } from '../../engine/simulation';
import { matchupLabel } from '../../lab/config';
import { dateTime, int, pct } from '../../lab/format';
import { useLabStore } from '../../lab/labStore';
import { MAX_SAVED_RUNS } from '../../lab/storage';
import type { LabRunRecord } from '../../lab/types';
import { describeVariant, rulesName } from '../../lab/variantInfo';
import { Button, Modal, Tooltip } from '../ui';
import { CHART_COLORS, SegmentedBar } from './charts';
import { Facts, SHEET_X, StatusMark } from './parts';
import { revealWorkspace } from './workspace';

export function RunHistory() {
  const history = useLabStore((s) => s.history);
  const selectedId = useLabStore((s) => s.selectedHistoryId);
  const currentId = useLabStore((s) => s.run?.id ?? null);
  const select = useLabStore((s) => s.selectHistory);
  const remove = useLabStore((s) => s.deleteHistory);
  const clear = useLabStore((s) => s.clearHistory);
  const reuse = useLabStore((s) => s.reuseConfig);
  const [confirmClear, setConfirmClear] = useState(false);
  const [reused, setReused] = useState<string | null>(null);

  // "Settings loaded" is a short confirmation, not a lasting state.
  useEffect(() => {
    if (reused === null) return;
    const t = setTimeout(() => setReused(null), 2500);
    return () => clearTimeout(t);
  }, [reused]);

  return (
    <section aria-labelledby="lab-history-title" className="panel @container">
      <div className={`flex items-center justify-between gap-3 border-b border-line py-4 ${SHEET_X}`}>
        <h2 id="lab-history-title" className="display text-xl font-medium text-fg">
          Run history
        </h2>
        {history.length > 0 && (
          <Button size="sm" variant="ghost" onClick={() => setConfirmClear(true)} title="Delete every saved run summary" className="max-sm:h-9">
            Clear all
          </Button>
        )}
      </div>
      <div className={`pb-5 pt-4 ${SHEET_X}`}>
        <p className="max-w-[75ch] text-xs leading-5 text-fg-3">
          The last {MAX_SAVED_RUNS} runs are kept in this browser as summaries (settings and aggregate). Per-match results
          exist only for the current run, in memory.
        </p>
        {history.length === 0 ? (
          <p className="mt-4 border-t border-line pt-4 text-[13px] text-fg-2">No saved runs yet. Finished and stopped runs appear here.</p>
        ) : (
          // Wider lists are one table-like grid whose rows share its column tracks (subgrid), so every bar has
          // the same length: details beside the outcome with the actions below, then all three in one row.
          <ul className="mt-4 divide-y divide-line border-t border-line @3xl:grid @3xl:grid-cols-2 @3xl:gap-x-10 @5xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
            {history.map((rec) => {
              const isCurrent = rec.id === currentId;
              const viewing = selectedId === rec.id || (selectedId === null && isCurrent);
              return (
                <HistoryItem
                  key={rec.id}
                  rec={rec}
                  isCurrent={isCurrent}
                  viewing={viewing}
                  justReused={reused === rec.id}
                  onView={() => {
                    select(rec.id);
                    revealWorkspace();
                  }}
                  onReuse={() => {
                    reuse(rec.id);
                    setReused(rec.id);
                  }}
                  onDelete={() => remove(rec.id)}
                />
              );
            })}
          </ul>
        )}
      </div>

      <Modal
        open={confirmClear}
        onClose={() => setConfirmClear(false)}
        title="Clear run history?"
        footer={
          <>
            <Button onClick={() => setConfirmClear(false)}>Cancel</Button>
            <Button
              variant="danger"
              icon={Trash2}
              onClick={() => {
                clear();
                setConfirmClear(false);
              }}
            >
              Delete {history.length} run{history.length === 1 ? '' : 's'}
            </Button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-fg-2">
          This permanently deletes every saved Test Lab run summary from this browser. The current run&apos;s in-memory results
          and your own games are not affected.
        </p>
      </Modal>
    </section>
  );
}

function HistoryItem({
  rec,
  isCurrent,
  viewing,
  justReused,
  onView,
  onReuse,
  onDelete,
}: {
  rec: LabRunRecord;
  isCurrent: boolean;
  viewing: boolean;
  justReused: boolean;
  onView: () => void;
  onReuse: () => void;
  onDelete: () => void;
}) {
  const a = rec.aggregate;
  const title = `${matchupLabel(rec.config)}, ${SIM_BUDGET_LABELS[rec.config.budget]}`;
  const variant = describeVariant(rec.config.variantId, { name: rec.variantName, official: rec.variantOfficial });
  return (
    // Stacked when the list is narrow; a ledger row when it is wide (see the list).
    <li className="relative grid gap-y-3 py-4 pl-3 @3xl:col-span-2 @3xl:grid-cols-subgrid @3xl:items-center @5xl:col-span-3">
      <span aria-hidden className={`absolute bottom-4 left-0 top-4 w-[2px] rounded-[1px] ${viewing ? 'bg-accent' : 'bg-transparent'}`} />
      <div className="flex min-w-0 items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-fg">
            {matchupLabel(rec.config)} <span className="font-normal text-fg-3">· {SIM_BUDGET_LABELS[rec.config.budget]}</span>
          </p>
          <p className="mt-0.5 text-xs text-fg-3">
            <Facts
              items={[
                dateTime(rec.startedAt),
                <>
                  <span className="num">{int(rec.completed)}</span>
                  {rec.completed !== rec.requested && (
                    <>
                      {' '}
                      of <span className="num">{int(rec.requested)}</span>
                    </>
                  )}{' '}
                  matches
                </>,
              ]}
            />
          </p>
          <p className={`mt-0.5 truncate text-xs ${variant.kind === 'experimental' ? 'text-warn' : 'text-fg-3'}`}>{rulesName(variant)}</p>
        </div>
        <p className="flex shrink-0 flex-col items-end gap-0.5 text-[11px] font-medium uppercase tracking-[0.1em]">
          {isCurrent && <span className="text-accent">Current</span>}
          {rec.status !== 'completed' && <StatusMark status={rec.status} />}
        </p>
      </div>

      <div className="min-w-0">
        <SegmentedBar
          interactive={false}
          height={6}
          ariaLabel={`Outcome: Blue won ${pct(a.winRate[0])}, ${pct(a.drawRate)} drawn, Purple won ${pct(a.winRate[1])}`}
          parts={[
            { key: 'b', label: 'Blue wins', value: a.wins[0], color: CHART_COLORS.blue, display: pct(a.winRate[0]) },
            { key: 'd', label: 'Draws', value: a.draws, color: CHART_COLORS.draw, display: pct(a.drawRate) },
            { key: 'p', label: 'Purple wins', value: a.wins[1], color: CHART_COLORS.purple, display: pct(a.winRate[1]) },
          ]}
        />
        <div aria-hidden className="num mt-1.5 flex justify-between gap-3 whitespace-nowrap text-[11px] text-fg-3">
          <span>Blue {pct(a.winRate[0], 0)}</span>
          <span>Draw {pct(a.drawRate, 0)}</span>
          <span>Purple {pct(a.winRate[1], 0)}</span>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 @3xl:col-span-2 @5xl:col-span-1 @5xl:justify-end">
        <Button
          size="sm"
          variant="secondary"
          icon={Eye}
          onClick={onView}
          aria-pressed={viewing}
          title="Show this run's report"
          className={`max-sm:h-9 ${viewing ? 'border-accent/60' : ''}`}
        >
          {viewing ? 'Viewing' : 'View'}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          icon={Repeat}
          onClick={onReuse}
          title={`Load this run's settings into the configuration with its seed (${rec.config.seed}) fixed, so running them again reproduces these matches`}
          className="max-sm:h-9"
        >
          <span aria-live="polite">{justReused ? 'Settings loaded' : 'Re-use settings'}</span>
        </Button>
        <span className="ml-auto @5xl:ml-1">
          <Tooltip content="Delete this saved run">
            <Button size="sm" variant="ghost" icon={Trash2} onClick={onDelete} aria-label={`Delete saved run ${title}`} className="max-sm:h-9 max-sm:w-9" />
          </Tooltip>
        </span>
      </div>
    </li>
  );
}
