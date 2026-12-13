import { memo, useMemo, type ReactNode } from 'react';
import { RULE_VARIANTS } from '../../engine/variants';
import type { CompletedGame } from '../../store/gameStore';
import { DIFFICULTIES, DIFFICULTY_LABELS, PLAYER_NAMES, type Difficulty } from '../../types/game';
import { OUTCOME_COLORS, TEAM_COLORS } from './chartTheme';
import { ClearHistoryButton, RECORD_HEADING_ID } from './ClearHistoryButton';
import { formatPercent, outcomeOf, plural } from './format';
import { LegendItem, Swatch } from './parts';
import { isPlayer, savedResult, savedRuleset } from './savedGames';
import { SegmentedBar } from './SegmentedBar';

interface Tally {
  games: number;
  wins: number;
  draws: number;
  losses: number;
}

const emptyTally = (): Tally => ({ games: 0, wins: 0, draws: 0, losses: 0 });

/** Games whose rules match no ruleset. */
const OTHER_RULES = 'Other rules';

function computeRecord(games: CompletedGame[]) {
  const overall = emptyTally();
  const byDifficulty: Record<Difficulty, Tally> = { easy: emptyTally(), medium: emptyTally(), hard: emptyTally() };
  const byColor: [Tally, Tally] = [emptyTally(), emptyTally()];
  const byRuleset = new Map<string, Tally>();
  let undo = 0;
  for (const g of games) {
    // History comes from localStorage: a game whose result or side cannot be read is not tallied, and the
    // difficulty is looked up as an own key only (a stored "__proto__" must not reach Object.prototype).
    const result = savedResult(g);
    if (!result || !isPlayer(g.humanColor)) continue;
    const outcome = outcomeOf(result, g.humanColor);
    const level = typeof g.difficulty === 'string' && Object.hasOwn(byDifficulty, g.difficulty) ? byDifficulty[g.difficulty] : null;
    const rulesName = savedRuleset(g)?.name ?? OTHER_RULES;
    if (!byRuleset.has(rulesName)) byRuleset.set(rulesName, emptyTally());
    for (const t of [overall, level, byColor[g.humanColor], byRuleset.get(rulesName)]) {
      if (!t) continue;
      t.games++;
      if (outcome === 'win') t.wins++;
      else if (outcome === 'loss') t.losses++;
      else t.draws++;
    }
    if (g.undoUsed === true) undo++;
  }
  // Rulesets in the order the game lists them; games under unrecognised rules last.
  const order = (name: string) => {
    const i = RULE_VARIANTS.findIndex((v) => v.name === name);
    return i < 0 ? RULE_VARIANTS.length : i;
  };
  const rulesets = [...byRuleset.entries()].sort((a, b) => order(a[0]) - order(b[0]));
  return { overall, byDifficulty, byColor, rulesets, undo };
}

function TallyRow({ label, t }: { label: ReactNode; t: Tally }) {
  const none = t.games === 0;
  const cell = `num py-1.5 text-right ${none ? 'text-fg-3/70' : 'text-fg-2'}`;
  return (
    <tr>
      <th scope="row" className="py-1.5 pr-2 text-left font-normal text-fg-2">
        <span className="inline-flex items-center gap-1.5">{label}</span>
      </th>
      <td className={cell}>{t.games}</td>
      <td className={cell}>{none ? '-' : t.wins}</td>
      <td className={cell}>{none ? '-' : t.draws}</td>
      <td className={cell}>{none ? '-' : t.losses}</td>
      <td className={`${cell} pl-2 ${none ? '' : 'text-fg!'}`}>{none ? '-' : formatPercent(t.wins, t.games)}</td>
    </tr>
  );
}

function GroupRow({ children }: { children: ReactNode }) {
  return (
    <tr>
      <th scope="colgroup" colSpan={6} className="eyebrow pb-1 pt-4 text-left text-[10px]">
        {children}
      </th>
    </tr>
  );
}

/**
 * The human's wins / draws / losses across all saved games, overall and split by difficulty and colour.
 * In the sidebar it is one column; given the full width (below the xl layout) the tallies sit beside the summary.
 */
export const RecordSummary = memo(function RecordSummary({ games }: { games: CompletedGame[] }) {
  const record = useMemo(() => computeRecord(games), [games]);
  const { overall } = record;

  return (
    <section className="@container panel px-4 pb-4 pt-4" aria-labelledby={RECORD_HEADING_ID}>
      <div className="flex items-center justify-between gap-3">
        {/* Focusable from script: clearing the history removes the button that had focus, so focus moves here. */}
        <h2 id={RECORD_HEADING_ID} tabIndex={-1} className="display text-[19px] font-medium leading-tight text-fg">
          Your record
        </h2>
        {games.length > 0 && <ClearHistoryButton count={games.length} />}
      </div>

      {overall.games === 0 ? (
        <p className="mt-2 text-[13px] leading-relaxed text-fg-3">
          {games.length === 0
            ? 'No finished games yet. Your wins, draws and losses against each AI difficulty will be tallied here.'
            : 'None of your saved games records a readable result, so there is nothing to tally.'}
        </p>
      ) : (
        <div className="@2xl:grid @2xl:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] @2xl:grid-rows-[auto_1fr] @2xl:gap-x-12">
          <div className="@2xl:col-start-1 @2xl:row-start-1">
            <div className="mt-4 flex items-end justify-between gap-3">
              <div>
                <div className="display text-[34px] font-medium leading-none text-fg">
                  {overall.wins}
                  <span className="px-1.5 text-fg-3/70">/</span>
                  {overall.draws}
                  <span className="px-1.5 text-fg-3/70">/</span>
                  {overall.losses}
                </div>
                <div className="mt-2 text-xs text-fg-3">wins / draws / losses in {plural(overall.games, 'game')}</div>
              </div>
              <div className="text-right">
                <div className="display text-[22px] font-medium leading-none text-fg">{formatPercent(overall.wins, overall.games)}</div>
                <div className="mt-2 text-xs text-fg-3">win rate</div>
              </div>
            </div>

            <div className="mt-4">
              <SegmentedBar
                height={8}
                ariaLabel={`${overall.wins} wins, ${overall.draws} draws, ${overall.losses} losses`}
                segments={[
                  {
                    key: 'w',
                    value: overall.wins,
                    color: OUTCOME_COLORS.win,
                    label: `Wins - ${overall.wins} (${formatPercent(overall.wins, overall.games)})`,
                  },
                  {
                    key: 'd',
                    value: overall.draws,
                    color: OUTCOME_COLORS.draw,
                    label: `Draws - ${overall.draws} (${formatPercent(overall.draws, overall.games)})`,
                  },
                  {
                    key: 'l',
                    value: overall.losses,
                    color: OUTCOME_COLORS.loss,
                    label: `Losses - ${overall.losses} (${formatPercent(overall.losses, overall.games)})`,
                  },
                ]}
              />
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-2">
                <LegendItem color={OUTCOME_COLORS.win}>Win</LegendItem>
                <LegendItem color={OUTCOME_COLORS.draw}>Draw</LegendItem>
                <LegendItem color={OUTCOME_COLORS.loss}>Loss</LegendItem>
              </div>
            </div>
          </div>

          <table className="mt-3 w-full border-collapse text-xs @2xl:col-start-2 @2xl:row-span-2 @2xl:row-start-1 @2xl:mt-1">
            <caption className="sr-only">Games, wins, draws, losses and win rate by AI difficulty, by ruleset and by your colour</caption>
            <thead>
              <tr className="eyebrow text-[10px]">
                <th scope="col" className="py-1 text-left font-semibold">
                  <span className="sr-only">Split</span>
                </th>
                <th scope="col" className="w-8 py-1 text-right font-semibold" title="Games">
                  G<span className="sr-only">ames</span>
                </th>
                <th scope="col" className="w-8 py-1 text-right font-semibold" title="Wins">
                  W<span className="sr-only">ins</span>
                </th>
                <th scope="col" className="w-8 py-1 text-right font-semibold" title="Draws">
                  D<span className="sr-only">raws</span>
                </th>
                <th scope="col" className="w-8 py-1 text-right font-semibold" title="Losses">
                  L<span className="sr-only">osses</span>
                </th>
                <th scope="col" className="w-14 py-1 pl-2 text-right font-semibold">
                  Win %
                </th>
              </tr>
            </thead>
            <tbody className="[&_tr+tr]:border-t [&_tr+tr]:border-line">
              <GroupRow>By AI difficulty</GroupRow>
              {DIFFICULTIES.map((d) => (
                <TallyRow key={d} label={DIFFICULTY_LABELS[d]} t={record.byDifficulty[d]} />
              ))}
            </tbody>
            {/* Only when the history spans rulesets: with one, the split repeats the overall record. */}
            {record.rulesets.length > 1 && (
              <tbody className="[&_tr+tr]:border-t [&_tr+tr]:border-line">
                <GroupRow>By ruleset</GroupRow>
                {record.rulesets.map(([name, t]) => (
                  <TallyRow key={name} label={name} t={t} />
                ))}
              </tbody>
            )}
            <tbody className="[&_tr+tr]:border-t [&_tr+tr]:border-line">
              <GroupRow>By your colour</GroupRow>
              {([0, 1] as const).map((p) => (
                <TallyRow
                  key={p}
                  label={
                    <>
                      <Swatch color={TEAM_COLORS[p]} />
                      {PLAYER_NAMES[p]}
                    </>
                  }
                  t={record.byColor[p]}
                />
              ))}
            </tbody>
          </table>

          {record.undo > 0 && (
            <p className="mt-3 border-t border-line pt-3 text-xs text-fg-3 @2xl:col-start-1 @2xl:row-start-2 @2xl:mt-5 @2xl:self-end">
              Undo was used in {record.undo} of {plural(overall.games, 'game')}.
            </p>
          )}
        </div>
      )}
    </section>
  );
});
