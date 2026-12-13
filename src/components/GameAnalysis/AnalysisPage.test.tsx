// @vitest-environment jsdom
/**
 * Game Analysis page: renders real engine-played human-vs-AI games and checks
 * the wiring that matters - game selection, the clear-history confirmation,
 * the JSON export round trip, and that malformed saved history (it comes from
 * localStorage unvalidated) can never blank the app.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chooseMove } from '../../engine/ai';
import { parseSquare } from '../../engine/board';
import { agreeDraw, createMatch, deserializeMatch, playMove, resign, serializeMatch, tryAction, type MatchState } from '../../engine/game';
import { defaultRulesetId, getVariant } from '../../engine/variants';
import type { ActionRequest } from '../../engine/validation';
import AnalysisPage from '../../pages/AnalysisPage';
import { useGameStore, type CompletedGame } from '../../store/gameStore';
import { PieceType, type Difficulty, type Player } from '../../types/game';
import { formatLongDate, formatShortDate } from './format';

/** Fault injection for the sidebar's error boundary: make the date formatter throw on demand. */
const fault = vi.hoisted(() => ({ dates: false }));
vi.mock('./format', async (importOriginal) => {
  const real = await importOriginal<typeof import('./format')>();
  return {
    ...real,
    formatShortDate: (ts: number) => {
      if (fault.dates) throw new Error('Date formatting failed.');
      return real.formatShortDate(ts);
    },
  };
});

/**
 * Play a real game: both sides use the engine; the AI side records its evaluation (Blue perspective).
 * Games use the ruleset new games use (Standard) unless the test names another.
 */
function playGame(opts: {
  human: Player;
  seed: number;
  plies: number;
  start: number;
  end?: 'resign' | 'agree';
  ruleset?: string;
}): MatchState {
  let now = opts.start;
  let match = createMatch({ now, id: `test-${opts.seed}`, rules: getVariant(opts.ruleset ?? defaultRulesetId()).rules });
  const ai = (opts.human ^ 1) as Player;
  for (let i = 0; i < opts.plies && !match.result; i++) {
    now += 1500 + ((opts.seed * 7919 + i * 104729) % 4000);
    const res = chooseMove(match.position, 'easy', { timeLimitMs: 0, nodeLimit: 600, seed: opts.seed * 100 + i });
    const isAI = match.position.turn === ai;
    match = playMove(match, res.move, {
      now,
      evaluation: isAI ? (ai === 0 ? res.score : -res.score) : undefined,
      searchDepth: isAI ? res.depth : undefined,
    });
  }
  if (!match.result && opts.end === 'resign') match = resign(match, opts.human, now + 1000);
  if (!match.result && opts.end === 'agree') match = agreeDraw(match, now + 1000);
  return match;
}

function asCompleted(match: MatchState, human: Player, difficulty: Difficulty, undoUsed = false): CompletedGame {
  return {
    id: match.id,
    humanColor: human,
    difficulty,
    result: match.result!,
    startedAt: match.startedAt,
    endedAt: match.endedAt ?? match.lastMoveAt,
    plies: match.records.length,
    undoUsed,
    match: serializeMatch(match),
  };
}

const T0 = Date.UTC(2026, 10, 2, 18, 0, 0);
const resigned = playGame({ human: 0, seed: 3, plies: 18, start: T0, end: 'resign' });
const drawn = playGame({ human: 1, seed: 5, plies: 14, start: T0 + 86_400_000, end: 'agree' });
const live = playGame({ human: 0, seed: 9, plies: 10, start: Date.now() - 120_000 });

function seedStore(history: unknown[], current: MatchState = live) {
  act(() => {
    useGameStore.setState({
      page: 'analysis',
      match: current,
      humanColor: 0,
      difficulty: 'medium',
      undoUsed: false,
      completedGames: history as CompletedGame[],
      analysisGameId: null,
    });
  });
}

function blobText(b: Blob): Promise<string> {
  if (typeof b.text === 'function') return b.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(b);
  });
}

function gameOptions() {
  return within(screen.getByRole('radiogroup', { name: 'Game to analyse' })).getAllByRole('radio');
}

/** The analysed game's result headline. The sidebar sections ("Games", "Your record") are second-level headings too. */
function resultHeading(): HTMLElement {
  const headings = screen.getAllByRole('heading', { level: 2 }).filter((h) => h.id === 'analysis-result-heading');
  expect(headings).toHaveLength(1);
  return headings[0];
}

/** Text of the analysis column (headline, statistics, chart summary, boards, move list, cards). */
function analysisText(): string {
  return resultHeading().closest('section')!.parentElement!.textContent ?? '';
}

beforeEach(() => {
  seedStore([asCompleted(resigned, 0, 'hard', true), asCompleted(drawn, 1, 'easy')]);
});
afterEach(() => {
  cleanup();
  fault.dates = false;
  vi.restoreAllMocks();
});

describe('Game Analysis page', () => {
  it('shows the live current game with its stats, move list and record, and finished games in the selector', () => {
    expect(live.result).toBeNull();
    render(<AnalysisPage />);
    expect(screen.getByRole('heading', { level: 1, name: /Game analysis/ })).toBeTruthy();
    const options = gameOptions();
    expect(options).toHaveLength(3);
    expect(options[0].getAttribute('aria-checked')).toBe('true');
    expect(options[0].textContent).toMatch(/Current game/);
    expect(options[0].textContent).toMatch(/In progress/);
    expect(options[1].textContent).toMatch(/undo used/);
    expect(resultHeading().textContent).toBe('In progress');
    // One page title; the sidebar sections and the result headline sit below it.
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Games', 'In progress', 'Your record']);
    expect(screen.getByLabelText('Match statistics').textContent).toContain(`${live.records.length}half-moves`);
    // Every half-move is listed, with its notation.
    const moveList = screen.getByRole('list', { name: /^Moves/ });
    expect(within(moveList).getAllByRole('listitem')).toHaveLength(live.records.length);
    expect(moveList.textContent).toContain(live.records[0].notation);
    // No evaluation is shown anywhere on the page, though the AI recorded one with its moves.
    expect(live.records.some((r) => r.evaluation !== undefined)).toBe(true);
    expect(document.body.textContent).not.toMatch(/evaluat|AI view/i);
    // Record across finished games: one loss (resigned as Blue), one draw (as Purple).
    expect(screen.getByText(/wins \/ draws \/ losses in 2 games/)).toBeTruthy();
  });

  it("names each game's ruleset and its own objective nodes", () => {
    const original = playGame({ human: 0, seed: 13, plies: 8, start: Date.now() - 60_000, ruleset: 'official' });
    const three = playGame({ human: 1, seed: 15, plies: 6, start: T0 + 2 * 86_400_000, end: 'resign', ruleset: 'standard-three' });
    const balanced = playGame({ human: 0, seed: 17, plies: 6, start: T0 + 3 * 86_400_000, end: 'agree', ruleset: 'balanced' });
    seedStore([asCompleted(resigned, 0, 'hard'), asCompleted(three, 1, 'easy'), asCompleted(balanced, 0, 'easy')], original);
    render(<AnalysisPage />);
    const nodeHeadings = () => screen.getAllByRole('heading', { level: 4 }).map((h) => h.textContent).filter((t) => /^(Surface|Shadow) /.test(t ?? ''));
    // The current game: the brief's three nodes.
    expect(screen.getByText('Original rules')).toBeTruthy();
    expect(nodeHeadings()).toEqual(['Surface D4', 'Surface E4', 'Shadow D4']);
    expect(screen.getByText(/A side wins by holding all three nodes at once/)).toBeTruthy();
    // A Standard game: four nodes, two per board, all four needed.
    fireEvent.click(gameOptions()[1]);
    expect(screen.getByText('Standard rules')).toBeTruthy();
    expect(nodeHeadings()).toEqual(['Surface D5', 'Surface E4', 'Shadow D4', 'Shadow E5']);
    expect(screen.getByText(/A side wins by holding all four nodes at once/)).toBeTruthy();
    expect(screen.getByLabelText('Match statistics').textContent).toContain('/4');
    // Any three of the four.
    fireEvent.click(gameOptions()[2]);
    expect(screen.getByText('Standard rules, any three nodes')).toBeTruthy();
    expect(nodeHeadings()).toHaveLength(4);
    expect(screen.getByText(/A side wins by holding any three of the four nodes at once/)).toBeTruthy();
    expect(screen.getByLabelText('Match statistics').textContent).toContain('3 win');
    // The earlier default keeps its three nodes.
    fireEvent.click(gameOptions()[3]);
    expect(screen.getByText('Balanced rules')).toBeTruthy();
    expect(nodeHeadings()).toEqual(['Surface D4', 'Surface D5', 'Shadow D5']);
    // The games list names each saved game's ruleset.
    expect(gameOptions()[1].textContent).toMatch(/Resignation · Standard/);
    expect(gameOptions()[2].textContent).toMatch(/Resignation · Standard, any three nodes/);
    expect(gameOptions()[3].textContent).toMatch(/Draw by agreement · Balanced/);
  });

  it('shows a game won by elimination: its result, the winning capture, the push and the Ram', () => {
    const sq = (code: string) => parseSquare(code);
    // Blue's Ram pushes Purple's last piece back, the Guard steps back in, and the Ram takes it.
    let won = createMatch({
      now: T0,
      id: 'elimination-game',
      setup: {
        pieces: [
          { type: PieceType.Ram, owner: 0, square: sq('Su:D4') },
          { type: PieceType.Core, owner: 0, square: sq('Su:A1') },
          { type: PieceType.Guard, owner: 1, square: sq('Su:D5') },
        ],
        rules: getVariant('standard').rules,
      },
    });
    const actions: ActionRequest[] = [
      { type: 'push', from: sq('Su:D4'), target: sq('Su:D5') },
      { type: 'move', from: sq('Su:D6'), to: sq('Su:D5') },
      { type: 'move', from: sq('Su:D4'), to: sq('Su:D5') },
    ];
    actions.forEach((action, i) => {
      const next = tryAction(won, action, { now: T0 + 2000 * (i + 1) });
      if (!next.ok) throw new Error(next.reason);
      won = next.match;
    });
    expect(won.result).toEqual({ winner: 0, reason: 'elimination' });

    seedStore([asCompleted(won, 0, 'medium'), asCompleted(resigned, 0, 'hard')]);
    const error = vi.spyOn(console, 'error');
    render(<AnalysisPage />);
    // Listed with its ending and tallied as a win (one win, one loss).
    expect(gameOptions()[1].textContent).toMatch(/Win vs Medium AI/);
    expect(gameOptions()[1].textContent).toMatch(/Elimination · Standard/);
    expect(screen.getByText(/wins \/ draws \/ losses in 2 games/)).toBeTruthy();

    fireEvent.click(gameOptions()[1]);
    expect(resultHeading().textContent).toBe('Blue wins by capturing every enemy piece');
    expect(screen.getByText('Victory')).toBeTruthy();
    const moves = within(screen.getByRole('list', { name: /^Moves/ })).getAllByRole('listitem');
    expect(moves[0].textContent).toContain('Push');
    expect(moves[2].textContent).toContain('Winning move');
    // The Abilities filter counts the push.
    expect(screen.getByRole('radio', { name: /Abilities/ }).getAttribute('title')).toMatch(/Ram pushes/);
    // The captures table has a Ram row, and the pushes are counted under it.
    const table = screen.getByRole('table', { name: /Pieces lost and actions/ });
    expect(within(table).getByText('Ram')).toBeTruthy();
    expect(screen.getByText(/Ram actions include its pushes/)).toBeTruthy();
    expect(screen.getByText(/0 of 1 left/)).toBeTruthy();
    expect(error).not.toHaveBeenCalled();
  });

  it("splits the player's record by ruleset when the history spans more than one", () => {
    const original = playGame({ human: 0, seed: 21, plies: 6, start: T0 + 4 * 86_400_000, end: 'resign', ruleset: 'official' });
    seedStore([asCompleted(resigned, 0, 'hard'), asCompleted(drawn, 1, 'easy'), asCompleted(original, 0, 'easy')]);
    render(<AnalysisPage />);
    const record = screen.getByRole('table', { name: /by ruleset/ });
    expect(within(record).getByText('By ruleset')).toBeTruthy();
    const standardRow = within(record).getByRole('rowheader', { name: 'Standard' }).closest('tr')!;
    const originalRow = within(record).getByRole('rowheader', { name: 'Original rules' }).closest('tr')!;
    // Standard: two games (a loss and a draw); Original: one loss.
    expect([...standardRow.querySelectorAll('td')].map((c) => c.textContent)).toEqual(['2', '0', '1', '1', '0%']);
    expect([...originalRow.querySelectorAll('td')].map((c) => c.textContent)).toEqual(['1', '0', '0', '1', '0%']);
    cleanup();
    // One ruleset only: the split would repeat the overall record, so it is left out.
    seedStore([asCompleted(resigned, 0, 'hard'), asCompleted(drawn, 1, 'easy')]);
    render(<AnalysisPage />);
    expect(screen.queryByText('By ruleset')).toBeNull();
  });

  it('selecting a finished game rebuilds it and persists the choice in the store', () => {
    render(<AnalysisPage />);
    fireEvent.click(gameOptions()[1]);
    expect(useGameStore.getState().analysisGameId).toBe(resigned.id);
    expect(resultHeading().textContent).toBe('Purple wins by resignation');
    expect(screen.getByText('Defeat')).toBeTruthy();
    // Keyboard: arrow keys move the selection.
    fireEvent.keyDown(gameOptions()[1], { key: 'ArrowDown' });
    expect(useGameStore.getState().analysisGameId).toBe(drawn.id);
    expect(resultHeading().textContent).toBe('Draw by mutual agreement');
  });

  it('pinning a move in the list steps the boards to that position', () => {
    render(<AnalysisPage />);
    const moveList = screen.getByRole('list', { name: /^Moves/ });
    fireEvent.click(within(moveList).getAllByRole('button')[2]);
    expect(screen.getByText(`After ply 3 of ${live.records.length}`)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Back to latest position/ }));
    expect(screen.getByText('Latest position')).toBeTruthy();
  });

  it('clear history asks for confirmation first, and never drops keyboard focus', async () => {
    render(<AnalysisPage />);
    const opener = screen.getByRole('button', { name: 'Clear history' });
    opener.focus();
    fireEvent.click(opener);
    const dialog = screen.getByRole('dialog');
    // The safe choice is focused first.
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Cancel' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    // The dialog plays its exit transition, then hands focus back to the button that opened it.
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Clear history' })));
    expect(useGameStore.getState().completedGames).toHaveLength(2);

    fireEvent.click(screen.getByRole('button', { name: 'Clear history' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete 2 games' }));
    expect(useGameStore.getState().completedGames).toHaveLength(0);
    expect(gameOptions()).toHaveLength(1);
    expect(screen.getByText(/^No finished games yet/)).toBeTruthy();
    // The button is gone with the history: focus moves to the record heading instead of falling to <body>.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { level: 2, name: 'Your record' })));
  });

  it('exports the selected game as JSON that the engine can replay', async () => {
    let blob: Blob | null = null;
    Object.assign(URL, {
      createObjectURL: vi.fn((b: Blob) => {
        blob = b;
        return 'blob:test';
      }),
      revokeObjectURL: vi.fn(),
    });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    render(<AnalysisPage />);
    fireEvent.click(gameOptions()[1]);
    fireEvent.click(screen.getByRole('button', { name: /Export JSON/ }));
    expect(click).toHaveBeenCalledTimes(1);
    expect(blob).not.toBeNull();
    const data = JSON.parse(await blobText(blob!));
    expect(data.meta).toMatchObject({ kind: 'human-vs-ai', human: 'Blue', difficulty: 'hard', undoUsed: true, ruleset: 'standard' });
    const replayed = deserializeMatch(data);
    expect(replayed.records.map((r) => r.notation)).toEqual(resigned.records.map((r) => r.notation));
    expect(replayed.result).toEqual({ winner: 1, reason: 'resignation' });
  });

  it('never crashes on malformed saved history', () => {
    // A finite timestamp outside the Date range used to throw inside Intl and blank the whole app.
    expect(() => formatShortDate(1e20)).not.toThrow();
    expect(formatLongDate(1e20)).toBe('Unknown date');

    const badDate = { ...asCompleted(drawn, 1, 'easy'), id: 'bad-date', startedAt: 1e20 };
    const illegal = asCompleted(resigned, 0, 'medium');
    illegal.id = 'bad-move';
    illegal.match = { ...illegal.match, records: illegal.match.records.map((r, i) => (i === 2 ? { ...r, move: 12345 } : r)) };
    seedStore([badDate, null, illegal]);
    render(<AnalysisPage />);

    const options = gameOptions();
    expect(options).toHaveLength(3); // current + 2 readable entries (null is skipped)
    expect(options[1].textContent).toContain('Unknown date');
    fireEvent.click(options[2]);
    expect(screen.getByRole('alert').textContent).toMatch(/can't be replayed/);
    fireEvent.click(screen.getByRole('button', { name: 'Analyse the current game instead' }));
    expect(useGameStore.getState().analysisGameId).toBeNull();
    expect(resultHeading().textContent).toBe('In progress');
  });

  it('keeps the page usable when the saved games cannot even be listed', () => {
    fault.dates = true; // the games list formats a date for every row
    vi.spyOn(console, 'error').mockImplementation(() => {}); // React reports the caught render error
    render(<AnalysisPage />);
    const alert = screen.getAllByRole('alert').find((a) => /saved games could not be displayed/.test(a.textContent ?? ''));
    expect(alert).toBeTruthy();
    expect(within(alert!).getByRole('button', { name: 'Clear history' })).toBeTruthy();
    // The analysis of the current game and the record still render next to it.
    expect(resultHeading().textContent).toBe('In progress');
    expect(screen.getByText(/wins \/ draws \/ losses in 2 games/)).toBeTruthy();
  });

  it('lists a saved entry with unreadable fields without inventing values', () => {
    const odd = {
      ...asCompleted(drawn, 1, 'easy'),
      id: 'odd',
      difficulty: { x: 1 },
      humanColor: 5,
      result: null,
      plies: 'many',
      match: { ...serializeMatch(drawn), result: null },
    };
    const sneaky = { ...asCompleted(resigned, 0, 'hard'), id: 'sneaky', difficulty: '__proto__' };
    seedStore([odd, sneaky]);
    const error = vi.spyOn(console, 'error');
    render(<AnalysisPage />);
    const options = gameOptions();
    expect(options[1].textContent).toMatch(/Game vs AI/);
    expect(options[1].textContent).toMatch(/Side not recorded/);
    expect(options[1].textContent).toMatch(/Result not recorded/);
    expect(options[1].textContent).toContain(`${drawn.records.length} plies`); // counted from its move list
    expect(options[2].textContent).toMatch(/Loss vs AI/);
    expect(document.body.textContent).not.toMatch(/undefined|NaN|\[object Object\]/);
    // Only the readable game is tallied, and a "__proto__" difficulty touches nothing it should not.
    expect(screen.getByText(/wins \/ draws \/ losses in 1 game$/)).toBeTruthy();
    expect(({} as Record<string, unknown>).games).toBeUndefined();
    // Selecting the unreadable game explains what is missing.
    fireEvent.click(options[1]);
    expect(screen.getByRole('alert').textContent).toMatch(/can't be replayed.*does not record which side you played/);
    expect(error).not.toHaveBeenCalled();
  });

  it('rebuilds damaged per-move data from the moves themselves', () => {
    render(<AnalysisPage />);
    fireEvent.click(gameOptions()[1]);
    const intact = analysisText();
    cleanup();

    const damaged = asCompleted(resigned, 0, 'hard', true);
    damaged.match = {
      ...damaged.match,
      records: damaged.match.records.map((r) => {
        const { objectivesBefore: _drop, ...rest } = r;
        return { ...rest, captured: null, objectivesAfter: [7, 7], notation: '??', description: '', wonGame: true, pieceType: 0 } as unknown as typeof r;
      }),
    };
    seedStore([damaged, asCompleted(drawn, 1, 'easy')]);
    render(<AnalysisPage />);
    fireEvent.click(gameOptions()[1]);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(analysisText()).toBe(intact);
  });

  it('takes the result from the board or the entry when the stored one is malformed, and says so when there is none', () => {
    const badInner = asCompleted(resigned, 0, 'hard');
    badInner.match = { ...badInner.match, result: { winner: 7 as Player, reason: 'objectives' } };
    seedStore([badInner]);
    render(<AnalysisPage />);
    fireEvent.click(gameOptions()[1]);
    expect(resultHeading().textContent).toBe('Purple wins by resignation');
    cleanup();

    const none = { ...badInner, result: { winner: 0, reason: 'agreement' } as CompletedGame['result'] }; // a draw cannot have a winner
    seedStore([none]);
    render(<AnalysisPage />);
    expect(gameOptions()[1].textContent).toMatch(/Game vs Hard AI.*Result not recorded/);
    fireEvent.click(gameOptions()[1]);
    expect(screen.getByRole('alert').textContent).toMatch(/Its result is missing/);
  });

  it('lists a repeated saved id once', () => {
    const a = asCompleted(resigned, 0, 'hard');
    seedStore([a, { ...a }, asCompleted(drawn, 1, 'easy')]);
    const error = vi.spyOn(console, 'error');
    render(<AnalysisPage />);
    expect(gameOptions()).toHaveLength(3);
    expect(error).not.toHaveBeenCalled();
  });
});
