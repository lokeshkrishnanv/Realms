/**
 * 02 Balance findings: the engine's heuristic balance report, typeset as a
 * list of findings with restrained severity markers, next to the sample-size
 * and scope caveats that qualify every one of them.
 */
import { squareLabel } from '../../engine/board';
import { OFFICIAL_OBJECTIVES } from '../../engine/gameState';
import { SIM_BUDGET_LABELS, type BalanceSeverity } from '../../engine/simulation';
import { matchupLabel, nodeBudget } from '../../lab/config';
import { int, marginOfError, pct, reasonLabel, typeset } from '../../lab/format';
import type { RunView } from '../../lab/runView';
import type { Square } from '../../types/game';
import { ReportSection } from './parts';

/**
 * The engine's report numbers objective nodes ("Objective #2"); show the
 * actual square instead ("Objective Surface E4"). Display only - text that
 * does not match is left unchanged.
 */
function nameNodes(text: string, objectives: Square[]): string {
  return text.replace(/Objective #(\d+)/g, (m, d: string) => {
    const sq = objectives[Number(d) - 1];
    return sq === undefined ? m : `Objective ${squareLabel(sq)}`;
  });
}

/** The engine's context note about the official node placement (attached to win-rate findings). */
const RANK_NOTE = /\s*Note: the official objectives \([^)]*\) sit on rank 4[^.]*\./;

/** The engine's explanation of stalled matches, which holds under the brief's counter rule only. */
const SHUFFLE_NOTE = /\s*Objective-node shuffling resets the 100 half-move counter[^.]*\./;

/** The engine's list of every ending, as "(reasons: move-cap 5, elimination 1)", attached to "ended without a winner". */
const DRAWN_REASONS = /ended without a winner \(reasons: ([^)]*)\)/;

/** Endings with a winner: they do not explain why matches were drawn. */
const DECISIVE_REASONS: ReadonlySet<string> = new Set(['objectives', 'elimination', 'resignation']);

/**
 * "ended without a winner (simulation length cap: 5)": only the draw reasons,
 * in words. The engine lists every ending there with its id, wins included.
 */
function drawReasons(text: string, view: RunView): string {
  return text.replace(DRAWN_REASONS, (whole, list: string) => {
    const entries = list.split(', ').map((e) => /^(\S+) (\d+)$/.exec(e));
    if (entries.some((e) => e === null)) return whole;
    const draws = (entries as RegExpExecArray[]).filter((e) => !DECISIVE_REASONS.has(e[1]));
    if (draws.length === 0) return 'ended without a winner';
    return `ended without a winner (${draws.map((e) => `${reasonLabel(e[1], view.rules).toLowerCase()}: ${e[2]}`).join('; ')})`;
  });
}

/**
 * Keep the engine's context notes only where they are true:
 *  - the rank note describes the official squares and says Blue moves first,
 *    which does not hold for other objective sets or for runs where Purple
 *    moved first or the first move alternated;
 *  - node shuffling resets the 100 half-move counter only under the brief's
 *    counter rule; under the capture-only rule (Standard) it does not;
 *  - the reasons given for drawn matches are the draw reasons only.
 */
function contextualNote(text: string, view: RunView): string {
  let out = drawReasons(text, view);
  if (view.rules.progressRule === 'capture' && SHUFFLE_NOTE.test(out)) {
    out = out.replace(SHUFFLE_NOTE, ' Under these rules only a capture resets the 100 half-move counter.');
  }
  if (!RANK_NOTE.test(out)) return out;
  const nodes = view.extras.objectives;
  const officialNodes = nodes.length === OFFICIAL_OBJECTIVES.length && OFFICIAL_OBJECTIVES.every((sq) => nodes.includes(sq));
  if (!officialNodes) return out.replace(RANK_NOTE, '');
  if (view.config.firstMover === 'blue') return out;
  return out.replace(RANK_NOTE, " Note: the official objectives sit on rank 4, one rank closer to Blue's back rank than to Purple's.");
}

const SEVERITY: Record<BalanceSeverity, { label: string; text: string; mark: string; rank: number }> = {
  critical: { label: 'Critical', text: 'text-bad', mark: 'bg-bad', rank: 0 },
  warning: { label: 'Warning', text: 'text-warn', mark: 'bg-warn', rank: 1 },
  info: { label: 'Note', text: 'text-fg-3', mark: 'border border-fg-3', rank: 2 },
  ok: { label: 'OK', text: 'text-good', mark: 'bg-good', rank: 3 },
};

const ORDER: BalanceSeverity[] = ['critical', 'warning', 'info', 'ok'];

/** A small square in the severity colour (hollow for notes). The word beside it carries the meaning. */
function SeverityMark({ severity }: { severity: BalanceSeverity }) {
  return <span aria-hidden className={`inline-block h-[7px] w-[7px] shrink-0 rounded-[1px] ${SEVERITY[severity].mark}`} />;
}

export function FindingsSection({ view, className = '' }: { view: RunView; className?: string }) {
  const n = view.aggregate.matches;
  const c = view.config;
  const findings = [...view.findings].sort((x, y) => SEVERITY[x.severity].rank - SEVERITY[y.severity].rank);
  const counts = ORDER.map((s) => ({ s, n: view.findings.filter((f) => f.severity === s).length })).filter((x) => x.n > 0);

  return (
    <ReportSection section="findings" className={className}>
      <div className="grid gap-x-12 gap-y-6 @3xl:grid-cols-[minmax(0,17rem)_minmax(0,1fr)]">
        <div className="space-y-3 text-[13px] leading-relaxed text-fg-2">
          <p>
            <span className="font-medium text-fg">
              Sample: {int(n)} match{n === 1 ? '' : 'es'}
            </span>
            {view.status === 'running' && ' so far; the findings update as matches finish'}. Win rates near 50% are accurate to
            about ±{pct(marginOfError(n))} at 95% confidence
            {n < 30 ? '. Below 30 matches every concern is downgraded to a note.' : '.'}
          </p>
          <p className="text-fg-3">
            These findings describe how {matchupLabel(c)} AIs ({SIM_BUDGET_LABELS[c.budget]} budget,{' '}
            {int(nodeBudget(c.blue, c.budget))} / {int(nodeBudget(c.purple, c.budget))} nodes per move) play each other, not
            how humans or perfect play would fare. Treat a problem found here as a hypothesis to confirm with bigger budgets,
            more matches and human playtests.
          </p>
          {view.variant.kind === 'experimental' && (
            <p className="text-warn">Experimental rules ({view.variant.name}): these findings apply to this variant only.</p>
          )}
          {counts.length > 0 && (
            <ul className="flex flex-wrap gap-x-4 gap-y-1 pt-1 text-xs" aria-label="Findings by severity">
              {counts.map(({ s, n: k }) => (
                <li key={s} className={`inline-flex items-center gap-1.5 ${SEVERITY[s].text}`}>
                  <SeverityMark severity={s} />
                  <span className="num">{k}</span> {SEVERITY[s].label.toLowerCase()}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="min-w-0">
          {findings.length === 0 ? (
            <p className="border-y border-line py-4 text-[13px] text-fg-3">No findings yet: waiting for finished matches.</p>
          ) : (
            <ol className="divide-y divide-line border-y border-line">
              {findings.map((f, i) => {
                const meta = SEVERITY[f.severity];
                return (
                  <li key={`${f.title}-${i}`} className="grid gap-x-5 gap-y-1.5 py-4 @xl:grid-cols-[6rem_minmax(0,1fr)]">
                    <span className={`inline-flex h-5 items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.12em] ${meta.text}`}>
                      <SeverityMark severity={f.severity} />
                      {meta.label}
                    </span>
                    <div className="min-w-0">
                      <p className="text-[15px] font-medium leading-snug text-fg">{typeset(nameNodes(f.title, view.extras.objectives))}</p>
                      <p className="mt-1 max-w-[72ch] text-[13px] leading-relaxed text-fg-2">
                        {typeset(nameNodes(contextualNote(f.detail, view), view.extras.objectives))}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      </div>
    </ReportSection>
  );
}
