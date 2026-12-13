/**
 * Configuration column: the experiment's protocol, grouped like a spec sheet
 * (sample, players, search, execution, rules).
 */
import { ChevronRight, Dices, RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { squareLabel } from '../../engine/board';
import { Position } from '../../engine/gameState';
import { SIM_BUDGET_LABELS } from '../../engine/simulation';
import { defaultRulesetId, getVariant, type RuleVariant } from '../../engine/variants';
import {
  LIMITS,
  OPENING_MARGIN,
  SEED_LIMITS,
  SIM_BUDGETS,
  defaultWorkers,
  depthCap,
  hardwareThreads,
  maxWorkers,
  nodeBudget,
  randomSeed,
  variantObjectives,
} from '../../lab/config';
import { int, typeset } from '../../lab/format';
import { useLabStore } from '../../lab/labStore';
import type { FirstMoverMode, SeedMode } from '../../lab/types';
import { KIND_LABELS, KIND_TONES, ruleTags, variantGroups, variantHistory, variantKind } from '../../lab/variantInfo';
import { DIFFICULTIES, DIFFICULTY_LABELS, DIMENSION_NAMES, type Difficulty, type Player } from '../../types/game';
import { NodeMark } from '../Board/BoardShell';
import { MiniBoard } from '../Board/MiniBoard';
import { PieceToken } from '../Piece/PieceToken';
import { Button, Segmented, type SegmentOption } from '../ui';
import { Field, FieldGroup, LEGIBLE_SEGMENTS, NumberInput, Presets, RangeInput, hintId } from './fields';

const DIFF_OPTIONS: SegmentOption<Difficulty>[] = DIFFICULTIES.map((d) => ({ value: d, label: DIFFICULTY_LABELS[d] }));

const FIRST_OPTIONS: SegmentOption<FirstMoverMode>[] = [
  { value: 'blue', label: 'Blue', title: 'Blue moves first in every match, as in the game' },
  { value: 'purple', label: 'Purple', title: 'Purple moves first in every match' },
  { value: 'alternate', label: 'Alternate', title: 'Swap the first player every match' },
];

const SEED_OPTIONS: SegmentOption<SeedMode>[] = [
  { value: 'random', label: 'New each run' },
  { value: 'fixed', label: 'Fixed' },
];

const MATCH_PRESETS = [10, 50, 100, 250, 500, 1000];
const CAP_PRESETS = [200, 400, 800];

/** Difficulties whose search is the same under every budget (read from the AI settings, not assumed). */
const BUDGET_FREE = DIFFICULTIES.filter((d) => SIM_BUDGETS.every((b) => nodeBudget(d, b) === nodeBudget(d, SIM_BUDGETS[0])));

/** "Easy ignores the budget: 20,000 nodes per move, at most 2 half-moves deep." */
function fixedNote(blue: Difficulty, purple: Difficulty): string | null {
  const shown = [...new Set([blue, purple])].filter((d) => BUDGET_FREE.includes(d));
  if (shown.length === 0) return null;
  return shown
    .map((d) => {
      const cap = depthCap(d);
      return `${DIFFICULTY_LABELS[d]} ignores the budget: ${int(nodeBudget(d, SIM_BUDGETS[0]))} nodes per move${cap < 64 ? `, at most ${cap} half-moves deep` : ''}.`;
    })
    .join(' ');
}

/** Full-width segmented control with equal segments (taller on touch screens). */
const FULL_SEGMENTS = `w-full [&>button]:flex-1 [&>button]:justify-center max-sm:[&>button]:h-9 ${LEGIBLE_SEGMENTS}`;

/** The sheet's groups, in reading order (also the targets of the section index). */
const GROUPS = [
  { id: 'lab-cfg-sample', title: 'Sample' },
  { id: 'lab-cfg-players', title: 'Players' },
  { id: 'lab-cfg-search', title: 'Search' },
  { id: 'lab-cfg-execution', title: 'Execution' },
  { id: 'lab-cfg-rules', title: 'Rules' },
] as const;
type GroupId = (typeof GROUPS)[number]['id'];
const groupId = (title: (typeof GROUPS)[number]['title']): GroupId => GROUPS.find((g) => g.title === title)!.id;

/**
 * While the sheet scrolls on its own (wide screens): whether it does, which
 * group is at its top, and a jump to a group (the group's heading takes focus).
 */
function useSheetScroll() {
  const body = useRef<HTMLDivElement | null>(null);
  const [scrollable, setScrollable] = useState(false);
  const [active, setActive] = useState<GroupId>(GROUPS[0].id);
  /** The group a jump is heading for: it stays marked while the sheet glides past the others. */
  const heading = useRef<{ id: GroupId; timer: ReturnType<typeof setTimeout> } | null>(null);

  // Measured before paint, so the index never appears a frame late.
  useLayoutEffect(() => {
    const el = body.current;
    if (!el) return;
    const update = () => {
      const can = getComputedStyle(el).overflowY !== 'visible' && el.scrollHeight > el.clientHeight + 1;
      setScrollable(can);
      if (!can || heading.current) return;
      // Groups are stacked in one column whenever the sheet scrolls; offsets are relative to the body.
      let current: GroupId = GROUPS[0].id;
      for (const g of GROUPS) {
        const t = document.getElementById(g.id);
        if (t && t.offsetTop - 24 <= el.scrollTop) current = g.id;
      }
      const atEnd = el.scrollHeight - el.clientHeight - el.scrollTop <= 4;
      setActive(atEnd ? GROUPS[GROUPS.length - 1].id : current);
    };
    const settle = () => {
      if (!heading.current) return;
      clearTimeout(heading.current.timer);
      heading.current = null;
    };
    update();
    el.addEventListener('scroll', update, { passive: true });
    el.addEventListener('scrollend', settle);
    // A wheel or touch takes over from a jump at once.
    el.addEventListener('wheel', settle, { passive: true });
    el.addEventListener('touchstart', settle, { passive: true });
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    ro?.observe(el);
    // The fields' own height changes too (a disclosure opens, a hint appears).
    if (el.lastElementChild) ro?.observe(el.lastElementChild);
    window.addEventListener('resize', update);
    return () => {
      settle();
      el.removeEventListener('scroll', update);
      el.removeEventListener('scrollend', settle);
      el.removeEventListener('wheel', settle);
      el.removeEventListener('touchstart', settle);
      ro?.disconnect();
      window.removeEventListener('resize', update);
    };
  }, []);

  const jump = useCallback((id: GroupId) => {
    const el = body.current;
    const target = document.getElementById(id);
    if (!el || !target) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    if (heading.current) clearTimeout(heading.current.timer);
    // Released by 'scrollend', or after a second where that event is not supported.
    heading.current = { id, timer: setTimeout(() => (heading.current = null), 1000) };
    setActive(id);
    el.scrollTo({ top: Math.max(0, target.offsetTop - 16), behavior: reduce ? 'auto' : 'smooth' });
    target.querySelector<HTMLElement>('h3')?.focus({ preventScroll: true });
  }, []);

  return { body, scrollable, active, jump };
}

/** The sheet's table of contents, shown while it scrolls: where you are, and a jump to each group. */
function SheetIndex({ active, onJump }: { active: GroupId; onJump: (id: GroupId) => void }) {
  return (
    <nav aria-label="Configuration sections" className="flex shrink-0 justify-between gap-3 border-b border-line px-5">
      {GROUPS.map((g) => {
        const current = g.id === active;
        return (
          <button
            key={g.id}
            type="button"
            onClick={() => onJump(g.id)}
            aria-current={current ? 'true' : undefined}
            className={`relative h-9 text-[11px] font-semibold uppercase tracking-[0.12em] transition-colors duration-150 ${
              current ? 'text-fg' : 'text-fg-3 hover:text-fg-2'
            }`}
          >
            {g.title}
            <span aria-hidden className={`absolute inset-x-0 bottom-0 h-px transition-colors duration-150 ${current ? 'bg-accent' : 'bg-transparent'}`} />
          </button>
        );
      })}
    </nav>
  );
}

/**
 * The configuration sheet. `className` places it in the page; on wide screens
 * the page gives it a maximum height, and then its header stays put while the
 * fields scroll beneath it.
 */
export function ConfigPanel({ className = '' }: { className?: string }) {
  const config = useLabStore((s) => s.config);
  const update = useLabStore((s) => s.updateConfig);
  const reset = useLabStore((s) => s.resetConfig);
  const running = useLabStore((s) => s.run?.status === 'running');
  const maxW = maxWorkers();
  const sheet = useSheetScroll();

  return (
    <section aria-labelledby="lab-config-title" className={`panel @container flex flex-col ${className}`}>
      {/* Stacked (below xl) the sheet shares the report's inner edge; as the narrow xl sidebar it keeps 20px. */}
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-line px-5 py-4 sm:px-7 xl:px-5">
        <h2 id="lab-config-title" className="display text-xl font-medium text-fg">
          Configuration
        </h2>
        <Button size="sm" variant="ghost" icon={RotateCcw} onClick={reset} title="Restore the default settings" className="max-sm:h-9">
          Defaults
        </Button>
      </div>
      {sheet.scrollable && <SheetIndex active={sheet.active} onJump={sheet.jump} />}

      {/*
        On wide screens this body scrolls. It is positioned so that it contains the visually hidden
        (absolutely positioned) radio inputs; otherwise they would escape the scroll box and stretch the
        page. The scrollbar's gutter is always reserved there, so the fields never shift when it appears.
      */}
      <div ref={sheet.body} className="relative min-h-0 flex-1 px-5 pb-5 pt-4 sm:px-7 xl:overflow-y-auto xl:pl-5 xl:pr-3 xl:[scrollbar-gutter:stable]">
        {running && (
          <p className="mb-5 border-l-2 border-accent pl-3 text-xs leading-5 text-fg-2">
            A run is in progress with a snapshot of these settings. Changes apply to the next run and to spectated matches.
          </p>
        )}

        {/* One column in the sidebar; two when the sheet spans a tablet-wide page. */}
        <div className="@3xl:grid @3xl:grid-cols-2 @3xl:grid-rows-[auto_auto_1fr_auto] @3xl:gap-x-10">
          <FieldGroup id={groupId('Sample')} title="Sample" className="@3xl:col-start-1 @3xl:row-start-1">
            <Field
              label="Matches"
              htmlFor="lab-matches"
              aside={
                <NumberInput
                  id="lab-matches"
                  value={config.matches}
                  min={LIMITS.matches.min}
                  max={LIMITS.matches.max}
                  onCommit={(v) => update({ matches: v })}
                  className="w-24"
                  ariaDescribedBy={hintId('lab-matches')}
                />
              }
              hint={`${LIMITS.matches.min} to ${int(LIMITS.matches.max)} matches per run.`}
            >
              <Presets label="Match count presets" values={MATCH_PRESETS} value={config.matches} onPick={(v) => update({ matches: v })} describe={(v) => `Run ${int(v)} matches`} />
            </Field>
          </FieldGroup>

          <FieldGroup id={groupId('Players')} title="Players" className="@3xl:col-start-1 @3xl:row-start-2">
            <div className="space-y-2.5">
              {([0, 1] as Player[]).map((p) => {
                const side = p === 0 ? 'blue' : 'purple';
                const name = p === 0 ? 'Blue' : 'Purple';
                return (
                  <div key={p} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                    <span className="flex items-center gap-2 text-[13px] font-medium text-fg">
                      <span aria-hidden className="inline-flex">
                        <PieceToken type={0} owner={p} size="1.5rem" shadow={false} />
                      </span>
                      {name} AI
                    </span>
                    <Segmented
                      size="sm"
                      ariaLabel={`${name} AI difficulty`}
                      value={config[side]}
                      onChange={(v) => update(p === 0 ? { blue: v } : { purple: v })}
                      options={DIFF_OPTIONS}
                      className={`max-sm:[&>button]:h-9 ${LEGIBLE_SEGMENTS}`}
                    />
                  </div>
                );
              })}
            </div>
            <Field
              label="First move"
              hint="In the game Blue always moves first. Alternate swaps the first player every match, which separates a colour advantage from a first-move advantage."
            >
              <Segmented
                ariaLabel="Who moves first"
                size="sm"
                value={config.firstMover}
                onChange={(v) => update({ firstMover: v })}
                options={FIRST_OPTIONS}
                className={FULL_SEGMENTS}
              />
            </Field>
          </FieldGroup>

          <FieldGroup id={groupId('Search')} title="Search" className="@3xl:col-start-2 @3xl:row-span-3 @3xl:row-start-1 @3xl:border-t-0 @3xl:pt-1">
            <Field
              label="Search budget"
              hint="Positions each AI may examine per move. There is no time limit, so results do not depend on this computer's speed; bigger budgets play stronger and take longer."
            >
              <Segmented
                ariaLabel="Search budget"
                size="sm"
                value={config.budget}
                onChange={(v) => update({ budget: v })}
                options={SIM_BUDGETS.map((b) => ({ value: b, label: SIM_BUDGET_LABELS[b] }))}
                className={FULL_SEGMENTS}
              />
              <table className="mt-3 w-full text-xs">
                <caption className="sr-only">Search limits per side with the selected budget</caption>
                <thead>
                  <tr className="text-[11px] text-fg-3">
                    <th scope="col" className="pb-1.5 text-left font-medium">
                      Side
                    </th>
                    <th scope="col" className="pb-1.5 text-right font-medium">
                      Nodes / move
                    </th>
                    <th scope="col" className="pb-1.5 text-right font-medium">
                      Depth
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {(['blue', 'purple'] as const).map((side) => {
                    const d = config[side];
                    const cap = depthCap(d);
                    return (
                      <tr key={side} className="border-t border-line">
                        <th scope="row" className="py-1.5 text-left font-normal text-fg-2">
                          {side === 'blue' ? 'Blue' : 'Purple'} {DIFFICULTY_LABELS[d]}
                        </th>
                        <td className="num py-1.5 text-right text-fg">{int(nodeBudget(d, config.budget))}</td>
                        <td className="num py-1.5 text-right text-fg">{cap >= 64 ? 'any' : `≤ ${cap}`}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {fixedNote(config.blue, config.purple) && <p className="mt-2 text-xs leading-5 text-fg-3">{fixedNote(config.blue, config.purple)}</p>}
            </Field>

            <Field
              label="Random opening"
              htmlFor="lab-opening"
              aside={
                <span className="text-xs text-fg-3">
                  <span className="num text-[13px] text-fg">{config.openingPlies}</span> half-moves
                </span>
              }
              hint={`For the first N half-moves each AI picks at random among moves within ${OPENING_MARGIN} evaluation points of its best (found by a short search of at most 3 half-moves). This prevents identical games: at 0, Hard against Hard with the same first player replays one game.`}
            >
              <RangeInput
                id="lab-opening"
                min={LIMITS.openingPlies.min}
                max={LIMITS.openingPlies.max}
                value={config.openingPlies}
                onChange={(v) => update({ openingPlies: v })}
                ariaDescribedBy={hintId('lab-opening')}
                ariaValueText={`${config.openingPlies} half-moves`}
              />
            </Field>

            <Field
              label="Length cap"
              htmlFor="lab-cap"
              aside={
                <span className="flex items-center gap-2 text-xs text-fg-3">
                  <NumberInput
                    id="lab-cap"
                    value={config.maxPlies}
                    min={LIMITS.maxPlies.min}
                    max={LIMITS.maxPlies.max}
                    step={10}
                    onCommit={(v) => update({ maxPlies: v })}
                    className="w-24"
                    ariaDescribedBy={hintId('lab-cap')}
                  />
                  half-moves
                </span>
              }
              hint="Matches still running at the cap stop and count as draws (simulation length cap). The normal draw rules, a position repeated three times and 100 half-moves without progress, still apply."
            >
              <Presets
                label="Length cap presets"
                values={CAP_PRESETS}
                value={config.maxPlies}
                onPick={(v) => update({ maxPlies: v })}
                describe={(v) => `Cap matches at ${v} half-moves`}
              />
            </Field>
          </FieldGroup>

          <FieldGroup id={groupId('Execution')} title="Execution" className="@3xl:col-start-1 @3xl:row-start-3">
            <Field
              label="Parallel workers"
              htmlFor="lab-workers"
              aside={<span className="num text-[13px] text-fg">{Math.min(config.workers, maxW)}</span>}
              hint={`${hardwareThreads()} logical cores detected. The default, ${defaultWorkers()}, keeps one core free for the interface. Each worker plays one match at a time.`}
            >
              <RangeInput
                id="lab-workers"
                min={1}
                max={maxW}
                value={Math.min(config.workers, maxW)}
                onChange={(v) => update({ workers: v })}
                ariaDescribedBy={hintId('lab-workers')}
              />
            </Field>

            <Field label="Seed" hint="Match i uses the base seed plus i. Searches use node budgets rather than time limits, so a fixed seed reproduces exactly the same matches.">
              <Segmented ariaLabel="Seed mode" size="sm" value={config.seedMode} onChange={(v) => update({ seedMode: v })} options={SEED_OPTIONS} className={FULL_SEGMENTS} />
              {config.seedMode === 'fixed' && (
                <div className="mt-2.5 flex items-center gap-2">
                  <NumberInput
                    value={config.seed}
                    min={SEED_LIMITS.min}
                    max={SEED_LIMITS.max}
                    onCommit={(v) => update({ seed: v })}
                    ariaLabel="Base seed"
                    className="min-w-0 flex-1 text-left"
                  />
                  <Button icon={Dices} onClick={() => update({ seed: randomSeed() })} title="Pick a new random base seed">
                    Randomise
                  </Button>
                </div>
              )}
            </Field>
          </FieldGroup>

          <FieldGroup id={groupId('Rules')} title="Rules" className="@3xl:col-span-2 @3xl:row-start-4">
            <VariantPicker value={config.variantId} onChange={(variantId) => update({ variantId })} />
          </FieldGroup>
        </div>
      </div>
    </section>
  );
}

/** One ruleset as a native radio: arrow keys move through the group, the whole row is the target. */
function VariantOption({ v, active, onPick }: { v: RuleVariant; active: boolean; onPick: (id: string) => void }) {
  const kind = variantKind(v);
  const descId = `lab-variant-${v.id}-desc`;
  const tags = ruleTags(v);
  return (
    <label
      className={`flex w-full cursor-pointer gap-3 rounded-[5px] px-2 py-2.5 transition-colors duration-150 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--focus)] ${
        // A lighter brass wash in the light theme keeps every label in the row at AA contrast.
        active ? 'bg-accent/[0.07] dark:bg-accent-soft' : 'hover:bg-fg/[0.04]'
      }`}
    >
      <input
        type="radio"
        name="lab-variant"
        value={v.id}
        checked={active}
        onChange={() => onPick(v.id)}
        aria-label={`${v.name}, ${KIND_LABELS[kind].toLowerCase()}`}
        aria-describedby={descId}
        className="sr-only"
      />
      <span aria-hidden className={`mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full border ${active ? 'border-accent' : 'border-line-strong'}`}>
        {active && <span className="h-2 w-2 rounded-full bg-accent" />}
      </span>
      <span className="block min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className="text-[13px] font-medium text-fg">{v.name}</span>
          <span aria-hidden className={`shrink-0 text-[11px] font-semibold uppercase tracking-[0.12em] ${KIND_TONES[kind]}`}>
            {KIND_LABELS[kind]}
          </span>
        </span>
        <span id={descId} className={`mt-1 block text-xs leading-5 ${active ? 'text-fg-2' : 'text-fg-3'}`}>
          {typeset(v.description)}
          {v.id === defaultRulesetId() && ' New games use this ruleset unless the player picks another.'}
          {variantHistory(v.id) && ` ${variantHistory(v.id)}`}
        </span>
        <span aria-hidden className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-fg-2">
          {variantObjectives(v).map((sq) => (
            <span key={sq} className="num inline-flex items-center gap-1">
              <NodeMark />
              {squareLabel(sq)}
            </span>
          ))}
          {tags.map((tag) => (
            <span key={tag} className={kind === 'experimental' ? 'text-warn' : 'text-fg-2'}>
              {tag}
            </span>
          ))}
        </span>
      </span>
    </label>
  );
}

function VariantPicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const selected = getVariant(value);
  const selectedKind = variantKind(selected);
  const groups = useMemo(() => variantGroups(), []);
  const position = useMemo(() => Position.initial(selected.rules), [selected]);
  const [moreOpen, setMoreOpen] = useState(() => selectedKind === 'experimental');

  // An experiment chosen from elsewhere (Re-use settings in Run history) must not stay hidden.
  useEffect(() => {
    if (selectedKind === 'experimental') setMoreOpen(true);
  }, [selected.id, selectedKind]);

  return (
    <div className="@3xl:grid @3xl:grid-cols-[minmax(0,1fr)_minmax(0,19rem)] @3xl:items-start @3xl:gap-x-10">
      <div role="radiogroup" aria-label="Rule variant" className="-mx-2">
        {groups.main.map((v) => (
          <VariantOption key={v.id} v={v} active={v.id === selected.id} onPick={onChange} />
        ))}
        {groups.experimental.length > 0 && (
          <details open={moreOpen} onToggle={(e) => setMoreOpen(e.currentTarget.open)} className="group/more mt-1 border-t border-line pt-1">
            <summary className="flex h-9 cursor-pointer list-none items-center justify-between gap-2 rounded-[5px] px-2 text-[13px] text-fg-2 transition-colors duration-150 hover:bg-fg/[0.04] hover:text-fg [&::-webkit-details-marker]:hidden">
              <span className="inline-flex items-center gap-2">
                <ChevronRight aria-hidden className="h-3.5 w-3.5 text-fg-3 transition-transform duration-150 group-open/more:rotate-90" strokeWidth={1.75} />
                Experimental variants
              </span>
              <span className="num text-xs text-fg-3">{groups.experimental.length}</span>
            </summary>
            <p className="px-2 pb-1 pt-1 text-xs leading-5 text-fg-3">Balance experiments that exist only in the lab. Their results are labelled experimental.</p>
            {groups.experimental.map((v) => (
              <VariantOption key={v.id} v={v} active={v.id === selected.id} onPick={onChange} />
            ))}
          </details>
        )}
      </div>

      <figure className="mt-5 @3xl:mt-0" aria-label={`Starting position and objective nodes for ${selected.name}`}>
        <div className="grid grid-cols-2 gap-3">
          {([0, 1] as const).map((d) => (
            <div key={d} className="min-w-0">
              <div className={`eyebrow mb-1.5 ${d === 0 ? 'text-dim-surface' : 'text-dim-shadow'}`}>{DIMENSION_NAMES[d]}</div>
              <MiniBoard position={position} dimension={d} showCoordinates={false} showTitle={false} />
            </div>
          ))}
        </div>
        <figcaption className="mt-2 text-xs leading-5 text-fg-3">Starting position with the objective nodes of {selected.name}.</figcaption>
      </figure>
    </div>
  );
}
