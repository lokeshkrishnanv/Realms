/**
 * Sections of the Test Lab run report (current or saved run). Every number
 * comes from the engine's aggregateResults() plus the lab's derived extras.
 */
import { useState } from 'react';
import { squareLabel } from '../../engine/board';
import { computeTime, int, marginOfError, num, pct, reasonLabel } from '../../lab/format';
import type { RunView } from '../../lab/runView';
import type { FirstMoverSplit } from '../../lab/types';
import { PIECE_NAMES, PIECE_TYPES, PLAYER_NAMES, PieceType, type ResultReason } from '../../types/game';
import { Stat } from '../ui';
import {
  BarTable,
  CHART_COLORS,
  Legend,
  OUTCOME_LEGEND,
  SegmentedBar,
  StackedColumns,
  Swatch,
  VersusChart,
  type BarRow,
  type ColumnDatum,
  type VersusRow,
} from './charts';
import { DataTable, NodeLabel, Note, PieceLabel, ReportSection, SubHead, TableToggle } from './parts';

/** "a, b and c". */
function list(names: string[]): string {
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/**
 * The piece types a run's armies contained, in the engine's order. Types the
 * ruleset does not field (the Ram under the brief's rules) are left out, unless
 * the run somehow recorded them.
 */
function fieldedTypes(view: RunView): PieceType[] {
  const a = view.aggregate;
  return PIECE_TYPES.filter((t) => view.army[t] > 0 || (a.capturedByType[t] ?? 0) > 0 || (a.pieceMoveShare[t] ?? 0) > 0);
}

/**
 * "two Guards, Lancers and Rams but one Core, Tower, Shifter and Warden", from
 * the starting setup of the run's ruleset (types it does not field are left out).
 */
function armyDescription(army: number[]): string {
  const words = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
  const groups = new Map<number, string[]>();
  for (const t of PIECE_TYPES) {
    const c = army[t] ?? 0;
    if (c === 0) continue;
    const name = c === 1 ? PIECE_NAMES[t] : `${PIECE_NAMES[t]}s`;
    groups.set(c, [...(groups.get(c) ?? []), name]);
  }
  return [...groups.entries()]
    .sort((x, y) => y[0] - x[0])
    .map(([c, names]) => `${words[c] ?? c} ${list(names)}`)
    .join(' but ');
}

const armySize = (army: number[]) => army.reduce((x, y) => x + y, 0);

/** Results with a winner. Every other reason is a draw (the length cap is adjudicated as one). */
const DECISIVE_REASONS: ReadonlySet<string> = new Set<ResultReason>(['objectives', 'elimination', 'resignation']);

/* ------------------------------------------------------------------ */
/* 01 Outcome                                                          */
/* ------------------------------------------------------------------ */

/** A headline rate set in the display face. */
function Figure({ label, swatch, value, hint, className = '' }: { label: string; swatch?: string; value: number; hint: string; className?: string }) {
  const text = pct(value);
  const isPct = text.endsWith('%');
  return (
    <div className={`min-w-0 ${className}`}>
      <dt className="flex items-center gap-2 text-[13px] text-fg-2">
        {swatch && <Swatch color={swatch} />}
        {label}
      </dt>
      <dd className="display mt-2.5 text-[34px] leading-none text-fg sm:text-[38px]">
        {isPct ? text.slice(0, -1) : text}
        {isPct && <span className="ml-0.5 text-[0.55em] text-fg-3">%</span>}
      </dd>
      <dd className="mt-2 text-xs text-fg-3">{hint}</dd>
    </div>
  );
}

export function OutcomeSection({ view, className = '' }: { view: RunView; className?: string }) {
  const a = view.aggregate;
  const n = a.matches;
  const [table, setTable] = useState(false);
  const decisive = a.wins[0] + a.wins[1];
  const of = (k: number) => `${int(k)} of ${int(n)} matches`;

  return (
    <ReportSection
      section="outcome"
      className={className}
      action={<TableToggle on={table} onToggle={() => setTable((t) => !t)} what="outcome" />}
    >
      <dl className="grid grid-cols-2 gap-x-6 gap-y-7 @2xl:grid-cols-4">
        <Figure label="Blue wins" swatch={CHART_COLORS.blue} value={a.winRate[0]} hint={of(a.wins[0])} />
        <Figure label="Draws" swatch={CHART_COLORS.draw} value={a.drawRate} hint={of(a.draws)} />
        <Figure label="Purple wins" swatch={CHART_COLORS.purple} value={a.winRate[1]} hint={of(a.wins[1])} />
        <Figure
          label="First mover wins"
          value={a.firstMoverWinRate}
          hint={decisive > 0 ? `${pct(a.firstMoverWinRate / Math.max(1e-9, decisive / n), 0)} of decisive matches` : 'no decisive matches yet'}
          className="@2xl:border-l @2xl:border-line @2xl:pl-6"
        />
      </dl>

      <div className="mt-7">
        {table ? (
          <DataTable
            caption="Outcome of the simulated matches"
            head={['Outcome', 'Matches', 'Share']}
            rows={[
              ['Blue wins', int(a.wins[0]), pct(a.winRate[0])],
              ['Draws', int(a.draws), pct(a.drawRate)],
              ['Purple wins', int(a.wins[1]), pct(a.winRate[1])],
              ['Won by the first mover', int(Math.round(a.firstMoverWinRate * n)), pct(a.firstMoverWinRate)],
            ]}
          />
        ) : (
          <SegmentedBar
            ariaLabel={`Outcome of ${n} matches: Blue won ${pct(a.winRate[0])}, ${pct(a.drawRate)} drawn, Purple won ${pct(a.winRate[1])}`}
            parts={[
              { key: 'b', label: 'Blue wins', value: a.wins[0], color: CHART_COLORS.blue, display: pct(a.winRate[0]), detail: of(a.wins[0]) },
              { key: 'd', label: 'Draws', value: a.draws, color: CHART_COLORS.draw, display: pct(a.drawRate), detail: of(a.draws) },
              { key: 'p', label: 'Purple wins', value: a.wins[1], color: CHART_COLORS.purple, display: pct(a.winRate[1]), detail: of(a.wins[1]) },
            ]}
          />
        )}
      </div>

      <div className="mt-9 grid gap-x-12 gap-y-9 @3xl:grid-cols-2">
        <div className="min-w-0">
          <SubHead>By first mover</SubHead>
          <FirstMover view={view} />
        </div>
        <div className="min-w-0">
          <SubHead>How the matches ended</SubHead>
          <Reasons view={view} />
        </div>
      </div>

      <Note className="mt-7">
        Sample: {int(n)} match{n === 1 ? '' : 'es'}. A rate near 50% is accurate to about ±{pct(marginOfError(n))} at 95%
        confidence.
      </Note>
    </ReportSection>
  );
}

function FirstMover({ view }: { view: RunView }) {
  const splits = view.extras.firstMover;
  const mode = view.config.firstMover;
  if (splits.length < 2) {
    const who = splits[0] ? PLAYER_NAMES[splits[0].firstPlayer] : mode === 'purple' ? 'Purple' : 'Blue';
    return (
      <p className="max-w-[56ch] text-[13px] leading-relaxed text-fg-2">
        {mode === 'alternate'
          ? `Only matches in which ${who} moved first have finished so far; the split appears once both orders have results.`
          : `${who} moved first in every match, so a colour advantage and a first-move advantage cannot be told apart. Choose Alternate under First move to separate them.`}
      </p>
    );
  }
  return (
    <div>
      <p className="mb-5 max-w-[56ch] text-[13px] leading-relaxed text-fg-2">
        The first player alternated, so a colour advantage and a first-move advantage can be read separately.
      </p>
      <div className="space-y-5">
        {splits.map((s) => (
          <SplitRow key={s.firstPlayer} split={s} />
        ))}
      </div>
      <Legend className="mt-4" items={OUTCOME_LEGEND} />
    </div>
  );
}

function SplitRow({ split: s }: { split: FirstMoverSplit }) {
  const first = PLAYER_NAMES[s.firstPlayer];
  const share = (k: number) => pct(k / s.matches, 0);
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <span className="text-[13px] text-fg-2">
          {first} moved first <span className="num pl-1 text-xs text-fg-3">{int(s.matches)} matches</span>
        </span>
        <span className="num text-xs text-fg-3">
          Blue {share(s.wins[0])} · Draw {share(s.draws)} · Purple {share(s.wins[1])}
        </span>
      </div>
      <SegmentedBar
        ariaLabel={`${first} moved first in ${s.matches} matches: Blue won ${pct(s.wins[0] / s.matches)}, ${pct(s.draws / s.matches)} drawn, Purple won ${pct(s.wins[1] / s.matches)}`}
        parts={[
          { key: 'b', label: 'Blue wins', value: s.wins[0], color: CHART_COLORS.blue, display: pct(s.wins[0] / s.matches), detail: `${s.wins[0]} of ${s.matches}` },
          { key: 'd', label: 'Draws', value: s.draws, color: CHART_COLORS.draw, display: pct(s.draws / s.matches), detail: `${s.draws} of ${s.matches}` },
          { key: 'p', label: 'Purple wins', value: s.wins[1], color: CHART_COLORS.purple, display: pct(s.wins[1] / s.matches), detail: `${s.wins[1]} of ${s.matches}` },
        ]}
      />
    </div>
  );
}

/** Wins by colour for one decisive reason: exact when the run recorded it, otherwise only when one reason explains every win. */
function winsFor(view: RunView, reason: string): [number, number] | null {
  const split = view.extras.reasonsByOutcome?.[reason];
  if (split) return [split[0], split[1]];
  // Runs saved before the split was recorded: the aggregate only has the overall wins.
  const a = view.aggregate;
  const decisive = Object.entries(a.reasons).filter(([r, c]) => DECISIVE_REASONS.has(r) && c > 0);
  return decisive.length === 1 && decisive[0][0] === reason ? [a.wins[0], a.wins[1]] : null;
}

function Reasons({ view }: { view: RunView }) {
  const a = view.aggregate;
  const n = Math.max(1, a.matches);
  const entries = Object.entries(a.reasons).sort((x, y) => y[1] - x[1]);
  const rows: BarRow[] = entries.map(([reason, count]) => {
    const label = reasonLabel(reason, view.rules);
    const decisive = DECISIVE_REASONS.has(reason);
    const wins = decisive && count > 0 ? winsFor(view, reason) : null;
    return {
      key: reason,
      name: (
        <span className="block min-w-0">
          <span className="block leading-snug">{label}</span>
          {wins && (
            <span className="num block text-[11px] text-fg-3">
              Blue {int(wins[0])} · Purple {int(wins[1])}
            </span>
          )}
        </span>
      ),
      value: count / n,
      display: pct(count / n),
      color: decisive ? CHART_COLORS.objective : CHART_COLORS.draw,
      aside: int(count),
    };
  });
  if (rows.length === 0) return <p className="text-[13px] text-fg-3">No finished matches yet.</p>;
  return (
    <>
      <BarTable caption="How the matches ended, as a share of all matches" columns={['Result', 'Share of matches', 'Matches']} rows={rows} max={1} />
      <Legend
        className="mt-3"
        items={[
          { color: CHART_COLORS.objective, label: 'Decisive' },
          { color: CHART_COLORS.draw, label: 'Draw' },
        ]}
      />
      <Note className="mt-3">
        {(a.reasons.elimination ?? 0) > 0 && 'Elimination: a side captured every enemy piece. '}
        {view.rules.elimination === false && 'Capturing every enemy piece does not win under these rules. '}
        A length-cap draw is a simulation-only adjudication; the other draws follow the game rules.
      </Note>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* 03 Match length                                                     */
/* ------------------------------------------------------------------ */

export function LengthSection({ view, className = '' }: { view: RunView; className?: string }) {
  const a = view.aggregate;
  const { bins, binSize } = view.extras.lengths;
  const [table, setTable] = useState(false);
  const capped = a.reasons['move-cap'] ?? 0;
  const range = (from: number, to: number) => (binSize === 1 ? `${from}` : `${from}–${to}`);
  const data: ColumnDatum[] = bins.map((b) => ({
    key: String(b.from),
    title: `${range(b.from, b.to)} half-moves`,
    tick: String(b.from),
    segments: [
      { key: 'b', label: 'Blue wins', value: b.counts[0], color: CHART_COLORS.blue },
      { key: 'd', label: 'Draws', value: b.counts[2], color: CHART_COLORS.draw },
      { key: 'p', label: 'Purple wins', value: b.counts[1], color: CHART_COLORS.purple },
    ],
  }));

  return (
    <ReportSection
      section="length"
      className={className}
      action={<TableToggle on={table} onToggle={() => setTable((t) => !t)} what="match lengths" />}
    >
      <div className="grid grid-cols-2 gap-x-4 gap-y-4 @md:grid-cols-4">
        <Stat label="Average" value={num(a.avgPlies, 1)} hint="half-moves" />
        <Stat label="Median" value={int(a.medianPlies)} hint="half-moves" />
        <Stat label="Shortest" value={int(a.minPlies)} hint="half-moves" />
        <Stat label="Longest" value={int(a.maxPlies)} hint="half-moves" />
      </div>
      <div className="mt-6">
        {table ? (
          <DataTable
            caption="Match length distribution"
            head={['Half-moves', 'Matches', 'Blue wins', 'Draws', 'Purple wins']}
            rows={bins.map((b) => [range(b.from, b.to), b.counts[0] + b.counts[1] + b.counts[2], b.counts[0], b.counts[2], b.counts[1]])}
          />
        ) : bins.length > 0 ? (
          <>
            <StackedColumns
              data={data}
              endTick={String(bins[bins.length - 1].to + 1)}
              ariaLabel={`Histogram of match lengths in bins of ${binSize} half-moves, split by outcome`}
              yLabel="Matches"
            />
            <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
              <Legend items={OUTCOME_LEGEND} />
              <span className="text-[11px] text-fg-3">Half-moves per match, bins of {binSize}</span>
            </div>
          </>
        ) : (
          <p className="text-[13px] text-fg-3">No finished matches yet.</p>
        )}
      </div>
      <Note>
        Length cap {int(view.config.maxPlies)} half-moves
        {capped > 0
          ? `: ${int(capped)} match${capped === 1 ? '' : 'es'} (${pct(capped / Math.max(1, a.matches))}) reached it and ${capped === 1 ? 'was' : 'were'} adjudicated a draw.`
          : '; no match reached it.'}
      </Note>
    </ReportSection>
  );
}

/* ------------------------------------------------------------------ */
/* 04 Abilities, tempo and search                                      */
/* ------------------------------------------------------------------ */

export function AbilitiesSection({ view, className = '' }: { view: RunView; className?: string }) {
  const a = view.aggregate;
  const x = view.extras;
  const pair = (v: [number, number]): [string, string] => [num(v[0], 2), num(v[1], 2)];
  const row = (key: string, name: string, v: [number, number]): VersusRow => ({ key, name, values: v, display: pair(v), aside: num(v[0] + v[1], 2) });
  // Only the abilities the run's rules have (runs saved before these counts existed show none of them).
  const gate = view.rules.shiftGate === true && x.gateShiftsPerMatch ? x.gateShiftsPerMatch : null;
  const pushes = view.army[PieceType.Ram] > 0 && x.pushesPerMatch ? x.pushesPerMatch : null;
  const rows: VersusRow[] = [
    { key: 'shifts', name: 'Dimension shifts', values: a.shiftsPerMatch, display: pair(a.shiftsPerMatch), aside: num(a.avgShifts, 2) },
    ...(gate ? [row('gate', 'Gate crossings', gate)] : []),
    ...(pushes ? [row('pushes', 'Ram pushes', pushes)] : []),
    row('shields', 'Warden shields', a.shieldsPerMatch),
    { key: 'captures', name: 'Captures made', values: x.capturesPerMatch, display: pair(x.capturesPerMatch), aside: num(a.avgCaptures, 2) },
  ];

  return (
    <ReportSection section="abilities" className={className}>
      <VersusChart caption="Abilities used and captures made per match, by side" columns={['Per match', 'Blue', 'Purple', 'Both']} rows={rows} />
      <div className="mt-7 grid grid-cols-2 gap-x-4 gap-y-5">
        <Stat
          label="Repeated games"
          value={pct(a.repeatedGameRate)}
          hint="exact repeats of an earlier match"
          accent={a.repeatedGameRate > 0.2 ? 'text-warn' : 'text-fg'}
        />
        <Stat label="Node changes" value={num(x.avgObjectiveChanges, 1)} hint="half-moves per match changing control" />
        <Stat
          label="Search depth"
          value={x.avgDepth ? `${num(x.avgDepth[0], 1)} / ${num(x.avgDepth[1], 1)}` : 'n/a'}
          hint="Blue / Purple, half-moves ahead"
        />
        <Stat label="Compute" value={computeTime(x.avgComputeMs)} hint="per match, per worker" />
      </div>
      <Note>
        {gate && 'Gate crossings are the shifts made by pieces other than the Shifter, from a square next to their own Shifter; they are part of the dimension shifts. '}
        {pushes && 'A Ram push moves an adjacent enemy piece one square back instead of moving the Ram. '}
        {view.rules.abilityCooldown
          ? `Shifts, pushes and the shield recharge: each at most once every ${view.rules.abilityCooldown} of a side's moves. `
          : 'A side can raise its Warden shield at most once per match. '}
        Search depth is the deepest fully completed iteration,
        averaged over every move (random-opening moves use a short search of at most 3 half-moves). A high repeated-game
        rate means the AIs keep replaying the same game: raise the random opening.
      </Note>
    </ReportSection>
  );
}

/* ------------------------------------------------------------------ */
/* 05 Recruitment                                                      */
/* ------------------------------------------------------------------ */

export function RecruitmentSection({ view, className = '' }: { view: RunView; className?: string }) {
  const r = view.extras.recruitment;
  const n = Math.max(1, view.aggregate.matches);
  if (!r) {
    return (
      <ReportSection section="recruitment" className={className}>
        <p className="max-w-[72ch] text-[13px] leading-relaxed text-fg-2">
          {view.rules.recruitment
            ? 'This run was saved before recruitment was counted.'
            : 'These rules have no recruitment: captured pieces are gone for good.'}
        </p>
      </ReportSection>
    );
  }
  const total = r.byType.reduce((a, b) => a + b, 0);
  const without = view.aggregate.matches - r.matchesWith;
  const split = (o: [number, number, number]) => {
    const t = o[0] + o[1] + o[2];
    return { t, b: t ? o[0] / t : 0, p: t ? o[1] / t : 0, d: t ? o[2] / t : 0 };
  };
  const w = split(r.outcomesWith);
  const wo = split(r.outcomesWithout);
  const byType: BarRow[] = PIECE_TYPES.filter((t) => r.byType[t] > 0)
    .sort((a, b) => r.byType[b] - r.byType[a])
    .map((t) => ({
      key: String(t),
      name: <PieceLabel type={t} />,
      value: r.byType[t],
      display: int(r.byType[t]),
      aside: pct(total ? r.byType[t] / total : 0),
    }));
  const outcomeRow = (label: string, o: [number, number, number], s: ReturnType<typeof split>) => (
    <div className="min-w-0">
      <div className="mb-1.5 flex items-baseline justify-between gap-3 text-[13px]">
        <span className="text-fg">{label}</span>
        <span className="num text-fg-3">{int(s.t)} matches</span>
      </div>
      {s.t > 0 ? (
        <SegmentedBar
          ariaLabel={`${label}: Blue won ${pct(s.b)}, ${pct(s.d)} drawn, Purple won ${pct(s.p)}`}
          parts={[
            { key: 'b', label: 'Blue wins', value: o[0], color: CHART_COLORS.blue, display: pct(s.b), detail: `${int(o[0])} matches` },
            { key: 'd', label: 'Draws', value: o[2], color: CHART_COLORS.draw, display: pct(s.d), detail: `${int(o[2])} matches` },
            { key: 'p', label: 'Purple wins', value: o[1], color: CHART_COLORS.purple, display: pct(s.p), detail: `${int(o[1])} matches` },
          ]}
        />
      ) : (
        <p className="text-[13px] text-fg-3">None in this run.</p>
      )}
    </div>
  );

  return (
    <ReportSection section="recruitment" className={className}>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-6 @2xl:grid-cols-4">
        <Stat label="Matches with a recruitment" value={pct(r.matchesWith / n)} hint={`${int(r.matchesWith)} of ${int(view.aggregate.matches)}`} />
        <Stat label="Recruited per match" value={num(r.perMatch[0] + r.perMatch[1], 2)} hint={`Blue ${num(r.perMatch[0], 2)}, Purple ${num(r.perMatch[1], 2)}`} />
        <Stat
          label="Draw rate"
          value={`${w.t ? pct(w.d) : 'n/a'} / ${wo.t ? pct(wo.d) : 'n/a'}`}
          hint="matches with a recruitment / without"
        />
        <Stat
          label="Average length"
          value={`${w.t ? int(Math.round(r.avgPliesWith)) : 'n/a'} / ${wo.t ? int(Math.round(r.avgPliesWithout)) : 'n/a'}`}
          hint="half-moves, with / without"
        />
      </dl>
      <div className="mt-8 grid gap-x-12 gap-y-8 @3xl:grid-cols-2">
        <div className="min-w-0">
          <SubHead>Pieces recruited, by type</SubHead>
          {byType.length ? (
            <BarTable rows={byType} caption="Recruitments by piece type across the run" columns={['Piece', 'Recruited', 'Share']} />
          ) : (
            <p className="text-[13px] text-fg-3">No piece was recruited in this run.</p>
          )}
        </div>
        <div className="grid min-w-0 content-start gap-5">
          <SubHead>Outcome with and without recruitment</SubHead>
          {outcomeRow('With at least one recruitment', r.outcomesWith, w)}
          {outcomeRow('Without any recruitment', r.outcomesWithout, wo)}
        </div>
      </div>
      <Note>
        A recruitment deploys a captured enemy piece onto the recruiter&apos;s first two ranks; it uses the whole turn. Matches
        with a recruitment are also the ones with captures, so comparing them with the rest shows how games with exchanges
        end, not only what recruitment itself does. To measure recruitment on its own, run the same settings under
        “Standard without recruitment”. {without > 0 ? '' : 'Every match in this run had a recruitment.'}
      </Note>
    </ReportSection>
  );
}

/* ------------------------------------------------------------------ */
/* 06 Objective nodes                                                  */
/* ------------------------------------------------------------------ */

export function NodesSection({ view, className = '' }: { view: RunView; className?: string }) {
  const a = view.aggregate;
  const n = Math.max(1, a.matches);
  const objectives = view.extras.objectives;
  const name = (i: number) => (objectives[i] !== undefined ? <NodeLabel square={objectives[i]} /> : `Node ${i + 1}`);
  const text = (i: number) => (objectives[i] !== undefined ? squareLabel(objectives[i]) : `Node ${i + 1}`);
  const rows: VersusRow[] = a.nodeCaptures.map((row, i) => ({
    key: `n${i}`,
    name: name(i),
    values: [row[0] / n, row[1] / n],
    display: [num(row[0] / n, 2), num(row[1] / n, 2)],
    aside: num((row[0] + row[1]) / n, 2),
  }));

  return (
    <ReportSection section="nodes" className={className}>
      <div className="grid gap-x-12 gap-y-9 @3xl:grid-cols-2">
        <div className="min-w-0">
          <SubHead>Times taken per match</SubHead>
          <VersusChart caption="How often each side took control of each objective node, per match" columns={['Node', 'Blue', 'Purple', 'Both']} rows={rows} />
        </div>
        <div className="min-w-0">
          <SubHead>Hold share, by half-moves occupied</SubHead>
          <ul className="space-y-4">
            {a.nodeHoldShare.map((row, i) => {
              const empty = Math.max(0, 1 - row[0] - row[1]);
              return (
                <li key={i}>
                  <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-[13px]">
                    <span className="text-fg-2">{name(i)}</span>
                    <span className="num text-xs text-fg-3">
                      Blue {pct(row[0], 0)} · empty {pct(empty, 0)} · Purple {pct(row[1], 0)}
                    </span>
                  </div>
                  <SegmentedBar
                    ariaLabel={`${text(i)}: held by Blue ${pct(row[0])}, empty ${pct(empty)}, held by Purple ${pct(row[1])} of half-moves`}
                    parts={[
                      { key: 'b', label: 'Held by Blue', value: row[0], color: CHART_COLORS.blue, display: pct(row[0]) },
                      { key: 'e', label: 'Unoccupied', value: empty, color: CHART_COLORS.empty, display: pct(empty) },
                      { key: 'p', label: 'Held by Purple', value: row[1], color: CHART_COLORS.purple, display: pct(row[1]) },
                    ]}
                  />
                </li>
              );
            })}
          </ul>
          <Legend
            className="mt-4"
            items={[
              { color: CHART_COLORS.blue, label: 'Held by Blue' },
              { color: CHART_COLORS.empty, label: 'Unoccupied' },
              { color: CHART_COLORS.purple, label: 'Held by Purple' },
            ]}
          />
        </div>
      </div>
      <Note>
        {winCondition(view)} “Taken” counts each time a side moved onto a node it did not already hold. Hold share is the
        average fraction of half-moves, measured after each move, in which a side occupied the node.
      </Note>
    </ReportSection>
  );
}

/** "A side wins by occupying all four nodes at once." / "... any three of the four nodes at once." */
function winCondition(view: RunView): string {
  const k = view.extras.objectives.length || view.aggregate.nodeCaptures.length;
  const need = view.nodesToWin;
  if (k === 0 || need <= 0) return '';
  const words = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
  const w = (x: number) => words[x] ?? String(x);
  return need >= k
    ? `A side wins by occupying all ${w(k)} nodes at once.`
    : `A side wins by occupying any ${w(need)} of the ${w(k)} nodes at once.`;
}

/* ------------------------------------------------------------------ */
/* 06 Captured pieces                                                  */
/* ------------------------------------------------------------------ */

export function CapturesSection({ view, className = '' }: { view: RunView; className?: string }) {
  const a = view.aggregate;
  const n = Math.max(1, a.matches);
  const army = view.army;
  const captured = (t: PieceType) => a.capturedByType[t] ?? 0;
  const lost = (p: 0 | 1, t: PieceType) => a.lostByType[p]?.[t] ?? 0;
  const totalCaptured = PIECE_TYPES.reduce<number>((sum, t) => sum + captured(t), 0);
  const rows: VersusRow[] = fieldedTypes(view)
    .sort((x, y) => captured(y) - captured(x) || x - y)
    .map((t) => {
      const lostRate = army[t] > 0 ? captured(t) / (2 * army[t] * n) : 0;
      return {
        key: `t${t}`,
        name: <PieceLabel type={t} />,
        values: [lost(0, t), lost(1, t)],
        display: [int(lost(0, t)), int(lost(1, t))],
        aside: pct(lostRate, 0),
      };
    });
  const left = view.extras.piecesLeftPerMatch;

  return (
    <ReportSection section="captures" className={className}>
      {totalCaptured === 0 ? (
        <p className="text-[13px] text-fg-3">No piece was captured in these matches.</p>
      ) : (
        <VersusChart caption="Pieces captured across all matches, by type and colour" columns={['Piece', 'Blue lost', 'Purple lost', 'Lost']} rows={rows} />
      )}
      <Note>
        {int(totalCaptured)} captures in total, {num(a.avgCaptures, 2)} per match. “Lost” is the share of all pieces of that
        type, both sides and every match, that were captured: each side starts with {armyDescription(army)} (
        {armySize(army)} pieces).
        {left && (
          <>
            {' '}
            On average Blue had <span className="num">{num(left[0], 1)}</span> and Purple{' '}
            <span className="num">{num(left[1], 1)}</span> pieces left when a match ended.
          </>
        )}
      </Note>
    </ReportSection>
  );
}

/* ------------------------------------------------------------------ */
/* 07 Piece action share                                               */
/* ------------------------------------------------------------------ */

export function ActionShareSection({ view, className = '' }: { view: RunView; className?: string }) {
  const share = (t: PieceType) => view.aggregate.pieceMoveShare[t] ?? 0;
  const army = view.army;
  const size = Math.max(1, armySize(army));
  const rams = army[PieceType.Ram] > 0;
  const rows: BarRow[] = fieldedTypes(view)
    .sort((x, y) => share(y) - share(x) || x - y)
    .map((t) => ({
      key: `t${t}`,
      name: <PieceLabel type={t} />,
      value: share(t),
      display: pct(share(t)),
      aside: army[t],
      reference: army[t] / size,
    }));

  return (
    <ReportSection section="actions" className={className}>
      <BarTable caption="Share of all actions made by each piece type, both colours combined" columns={['Piece', 'Share of all actions', 'Per side']} rows={rows} />
      <div className="mt-3 flex items-center gap-2 text-xs text-fg-2">
        <span aria-hidden className="h-3.5 w-px bg-fg" />
        Share of the army ({armySize(army)} pieces per side)
      </div>
      <Note>
        Every action counts: moves, shifts{rams ? ', Ram pushes' : ''} and shield activations, both colours combined. A type
        far beyond its share of the army may be over-powered, or the others under-used.
      </Note>
    </ReportSection>
  );
}
