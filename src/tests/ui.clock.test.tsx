// @vitest-environment jsdom
/**
 * Clocks and planned moves through the store and the real <App/>:
 *  - the New game dialog's time controls (presets, custom with validation and
 *    a preview; no game starts without a valid time);
 *  - both clocks in the player bars, the running one marked, low time marked;
 *  - a game ending on time by itself, measured from timestamps;
 *  - planning during the AI's turn (one plan, replace, cancel, Esc), the plan
 *    playing itself after the AI's move for 0.1 s, or cancelled for free;
 *  - a restored timed game waiting, clocks paused, until it is continued.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import type { SearchResult } from '../engine/ai';
import { parseSquare } from '../engine/board';
import { createMatch } from '../engine/game';
import type { PieceSetup } from '../engine/gameState';
import { encodeMove } from '../engine/moves';
import { getVariant } from '../engine/variants';
import { useGameStore } from '../store/gameStore';
import { BLUE, PURPLE, PieceType, type Move, type Player, type RulesConfig } from '../types/game';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const { Core, Tower, Guard } = PieceType;
const sq = (code: string) => parseSquare(code);
const pc = (type: PieceType, owner: Player, at: string): PieceSetup => ({ type, owner, square: sq(at) });
const STANDARD: Partial<RulesConfig> = getVariant('standard').rules;
const T0 = Date.UTC(2026, 11, 13, 12, 0, 0);

/** The human plays Blue against the Easy AI, in a timed game (3 minutes each) from `pieces`, with `turn` to move. */
function start(pieces: PieceSetup[], turn: Player, initialMs = 180_000) {
  const s = useGameStore.getState();
  s.updateSettings({ aiMoveDelayMs: 0, animations: false, showLegalMoves: true });
  s.setBoardView('both');
  s.newGame({ humanColor: BLUE, difficulty: 'easy', ruleset: 'standard', timeControl: { initialMs } });
  const match = createMatch({ setup: { pieces, rules: STANDARD, turn }, timeControl: { initialMs }, now: Date.now() });
  useGameStore.setState({ match, selected: null, premove: null, notice: null, dialog: 'none' });
}

/** The AI's answer, as the worker would return it. */
const aiResult = (move: Move): SearchResult => ({ move, score: 0, depth: 1, seldepth: 1, nodes: 1, timeMs: 1, pv: [move], rootMoves: [], reason: 'search' });

function aiPlays(from: string, to: string) {
  const s = useGameStore.getState();
  s.applyAIMove(s.match.id, s.match.records.length, aiResult(encodeMove(sq(from), sq(to))));
}

describe('planned moves in the store', () => {
  const pieces = [pc(Core, BLUE, 'Su:H1'), pc(Tower, BLUE, 'Su:A1'), pc(Core, PURPLE, 'Su:H8'), pc(Guard, PURPLE, 'Su:B3')];

  it('during the AI’s turn a move is planned, not played; one plan at a time, which can be replaced or cancelled', () => {
    start(pieces, PURPLE);
    const s = useGameStore.getState();
    expect(s.attemptMove(sq('Su:A1'), sq('Su:A4'))).toBe(true);
    let st = useGameStore.getState();
    expect(st.premove).toMatchObject({ from: sq('Su:A1'), to: sq('Su:A4'), notation: 'Su T A1-A4' });
    expect(st.match.records).toHaveLength(0);
    // A new plan replaces the old one.
    st.attemptMove(sq('Su:A1'), sq('Su:A2'));
    expect(useGameStore.getState().premove).toMatchObject({ to: sq('Su:A2') });
    // An opponent's piece cannot be planned with.
    st = useGameStore.getState();
    expect(st.planAction({ type: 'move', from: sq('Su:B3'), to: sq('Su:B4') })).toBe(false);
    expect(useGameStore.getState().notice?.text).toMatch(/cannot be planned: .*belongs to Purple/);
    expect(useGameStore.getState().premove).toMatchObject({ to: sq('Su:A2') });
    // Cancel, then Esc (with nothing selected) cancels too; with a piece selected, Esc only deselects.
    useGameStore.getState().cancelPremove();
    expect(useGameStore.getState().premove).toBeNull();
    expect(useGameStore.getState().notice?.text).toBe('Planned move cancelled.');
    useGameStore.getState().attemptMove(sq('Su:A1'), sq('Su:A4'));
    useGameStore.getState().selectPiece(sq('Su:H1'));
    useGameStore.getState().clearSelection();
    expect(useGameStore.getState().premove).not.toBeNull();
    useGameStore.getState().clearSelection();
    expect(useGameStore.getState().premove).toBeNull();
  });

  it('after the AI’s move the plan plays at once, for exactly 0.1 s of the player’s clock', () => {
    vi.useFakeTimers({ now: T0 });
    start(pieces, PURPLE);
    useGameStore.getState().attemptMove(sq('Su:A1'), sq('Su:A4'));
    vi.setSystemTime(T0 + 3_000);
    aiPlays('Su:H8', 'Su:G8');
    const s = useGameStore.getState();
    expect(s.match.records).toHaveLength(2);
    expect(s.match.records[1]).toMatchObject({ player: BLUE, premove: true, notation: 'Su T A1-A4' });
    expect(s.premove).toBeNull();
    expect(s.notice?.text).toBe('Planned move played: Su T A1-A4');
    // Purple used 3 s; Blue only the 0.1 s; Purple's clock runs again.
    expect(s.match.clock).toMatchObject({ running: PURPLE, remaining: [179_900, 177_000] });
  });

  it('a plan the AI’s move made illegal is cancelled, with the reason, and costs nothing', () => {
    vi.useFakeTimers({ now: T0 });
    start(pieces, PURPLE);
    useGameStore.getState().attemptMove(sq('Su:A1'), sq('Su:A4'));
    vi.setSystemTime(T0 + 2_000);
    aiPlays('Su:B3', 'Su:A3'); // the Guard steps into the Tower's path
    const s = useGameStore.getState();
    expect(s.match.records).toHaveLength(1);
    expect(s.premove).toBeNull();
    expect(s.notice?.text).toMatch(/^Planned move cancelled: /);
    expect(s.match.clock).toMatchObject({ running: BLUE, remaining: [180_000, 178_000] });
  });

  it('an illegal move on your own turn is refused and switches no clock', () => {
    vi.useFakeTimers({ now: T0 });
    start(pieces, BLUE);
    vi.setSystemTime(T0 + 1_500);
    expect(useGameStore.getState().attemptMove(sq('Su:A1'), sq('Su:B2'))).toBe(false);
    const s = useGameStore.getState();
    expect(s.match.records).toHaveLength(0);
    expect(s.match.clock).toMatchObject({ running: BLUE, remaining: [180_000, 180_000], since: T0 });
  });

  it('the game ends on time by itself when a clock reaches zero; nothing can be played or planned after', () => {
    vi.useFakeTimers({ now: T0 });
    start(pieces, BLUE, 60_000);
    act(() => vi.advanceTimersByTime(59_000));
    expect(useGameStore.getState().match.result).toBeNull();
    act(() => vi.advanceTimersByTime(1_100));
    const s = useGameStore.getState();
    expect(s.match.result).toEqual({ winner: PURPLE, reason: 'timeout' });
    expect(s.dialog).toBe('game-over');
    expect(s.match.clock).toMatchObject({ running: null, remaining: [0, 60_000] });
    expect(s.completedGames[0]?.result).toEqual({ winner: PURPLE, reason: 'timeout' });
    expect(s.attemptMove(sq('Su:A1'), sq('Su:A4'))).toBe(false);
    expect(useGameStore.getState().match.records).toHaveLength(0);
    expect(useGameStore.getState().planAction({ type: 'move', from: sq('Su:A1'), to: sq('Su:A4') })).toBe(false);
  });

  it('the AI’s clock can run out too: its late move is not played', () => {
    vi.useFakeTimers({ now: T0 });
    start(pieces, PURPLE, 60_000);
    // The flag timer is not given a chance to fire: the move itself arrives after the AI's time is up.
    vi.setSystemTime(T0 + 61_000);
    aiPlays('Su:H8', 'Su:G8');
    const s = useGameStore.getState();
    expect(s.match.result).toEqual({ winner: BLUE, reason: 'timeout' });
    expect(s.match.records).toHaveLength(0);
  });

  it('a restored timed game waits with its clocks paused until it is continued', () => {
    vi.useFakeTimers({ now: T0 });
    start(pieces, BLUE);
    const m = useGameStore.getState().match;
    useGameStore.setState({ match: { ...m, clock: { ...m.clock!, running: null } }, dialog: 'welcome' });
    vi.setSystemTime(T0 + 30_000);
    useGameStore.getState().continueGame();
    const s = useGameStore.getState();
    expect(s.dialog).toBe('none');
    expect(s.match.clock).toMatchObject({ running: BLUE, since: T0 + 30_000, remaining: [180_000, 180_000] });
  });
});

describe('on screen', () => {
  it('both clocks sit in the player bars; the running one is marked, and so is low time', () => {
    start([pc(Core, BLUE, 'Su:H1'), pc(Tower, BLUE, 'Su:A1'), pc(Core, PURPLE, 'Su:H8')], BLUE);
    render(<App />);
    const blue = screen.getByRole('timer', { name: /^Blue's clock/ });
    const purple = screen.getByRole('timer', { name: /^Purple's clock/ });
    expect(blue.textContent).toMatch(/^(3:00|2:59)$/);
    expect(purple.textContent).toBe('3:00');
    expect(blue.getAttribute('data-running')).toBe('true');
    expect(purple.getAttribute('data-running')).toBeNull();
    expect(within(screen.getByRole('generic', { name: 'You, Blue' })).getByRole('timer')).toBe(blue);
    // Low time: ten seconds left.
    act(() => {
      const m = useGameStore.getState().match;
      useGameStore.setState({ match: { ...m, clock: { ...m.clock!, remaining: [10_000, 180_000], since: Date.now() } } });
    });
    expect(screen.getByRole('timer', { name: /^Blue's clock/ }).getAttribute('data-low')).toBe('true');
    expect(screen.getByRole('timer', { name: /^Blue's clock/ }).textContent).toMatch(/^(10\.0|09\.\d)$/);
  });

  it('New game: presets or a custom time, checked, with a preview; Start only with a valid time', async () => {
    start([pc(Core, BLUE, 'Su:H1'), pc(Core, PURPLE, 'Su:H8')], BLUE);
    useGameStore.setState({ timeControl: null });
    render(<App />);
    act(() => useGameStore.getState().openDialog('new-game'));
    const dialog = await screen.findByRole('dialog', { name: 'New game' });
    const startBtn = () => within(dialog).getByRole('button', { name: 'Start game' }) as HTMLButtonElement;
    expect(startBtn().disabled).toBe(true);
    expect(dialog.textContent).toMatch(/Choose the time for each player/);
    for (const m of [1, 3, 5, 10]) expect(within(dialog).getByRole('button', { name: new RegExp(`^${m}\\s*min`) })).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: /^5\s*min/ }));
    expect(startBtn().disabled).toBe(false);
    expect(dialog.textContent).toMatch(/Each player starts with 5:00 \(5 min\): Blue 5:00, Purple 5:00/);

    fireEvent.click(within(dialog).getByRole('button', { name: /^Custom/ }));
    const minutes = within(dialog).getByLabelText('Minutes') as HTMLInputElement;
    const seconds = within(dialog).getByLabelText('Seconds') as HTMLInputElement;
    fireEvent.change(seconds, { target: { value: '75' } });
    expect(within(dialog).getByRole('alert').textContent).toBe('Seconds go from 0 to 59.');
    expect(startBtn().disabled).toBe(true);
    fireEvent.change(minutes, { target: { value: '0' } });
    fireEvent.change(seconds, { target: { value: '0' } });
    expect(within(dialog).getByRole('alert').textContent).toBe('Give each player some time.');
    fireEvent.change(seconds, { target: { value: '5' } });
    expect(within(dialog).getByRole('alert').textContent).toMatch(/shortest/);
    fireEvent.change(minutes, { target: { value: '1' } });
    fireEvent.change(seconds, { target: { value: '45' } });
    expect(startBtn().disabled).toBe(false);
    expect(dialog.textContent).toMatch(/Each player starts with 1:45 \(1 min 45 s\)/);
    fireEvent.click(startBtn());
    const s = useGameStore.getState();
    expect(s.timeControl).toEqual({ initialMs: 105_000 });
    expect(s.match.clock).toMatchObject({ initialMs: 105_000, remaining: [105_000, 105_000], running: BLUE });
    expect(screen.getByRole('timer', { name: /^Purple's clock/ }).textContent).toBe('1:45');
  });

  it('planning by clicking during the AI’s turn: marked on the board, then played as soon as the AI has moved', async () => {
    // The AI's only piece is far away on the Shadow, so the plan stays legal whatever it does.
    start([pc(Core, BLUE, 'Su:H1'), pc(Tower, BLUE, 'Su:A1'), pc(Core, PURPLE, 'Sh:H8')], PURPLE);
    const { container } = render(<App />);
    const square = (code: string) => container.querySelector<HTMLElement>(`button[data-square="${sq(code)}"]`)!;
    fireEvent.click(square('Su:A1'));
    fireEvent.click(square('Su:A4'));
    expect(useGameStore.getState().premove).toMatchObject({ from: sq('Su:A1'), to: sq('Su:A4') });
    expect(square('Su:A1').getAttribute('aria-label')).toMatch(/planned move from here/);
    expect(square('Su:A4').getAttribute('aria-label')).toMatch(/planned move to here/);
    expect(screen.getByRole('status').textContent).toMatch(/Planned move\s*·\s*Su T A1-A4/);
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
    await waitFor(() => expect(useGameStore.getState().match.records.length).toBeGreaterThanOrEqual(2), { timeout: 20_000 });
    const rec = useGameStore.getState().match.records[1];
    expect(rec).toMatchObject({ player: BLUE, premove: true, notation: 'Su T A1-A4' });
    expect(useGameStore.getState().premove).toBeNull();
  }, 30_000);
});
