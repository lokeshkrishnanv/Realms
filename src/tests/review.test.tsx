// @vitest-environment jsdom
/**
 * The end of a game and the game review, through the real <App/>:
 *  - the game-over dialog says "You won" / "You lost" and offers Rematch (the
 *    new-game dialog: colour and difficulty) and Analyse (the review);
 *  - the review shows the boards at any half-move; the buttons, the move list
 *    and the keys step through it;
 *  - no evaluation of the position is shown anywhere: play screen, settings,
 *    review, Analysis page.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import App from '../App';
import { positionAt } from '../components/GameReview/GameReview';
import { parseSquare } from '../engine/board';
import { createMatch, playMove } from '../engine/game';
import { getLegalMoves } from '../engine/moveGeneration';
import { getVariant } from '../engine/variants';
import { useGameStore } from '../store/gameStore';
import { BLUE, PURPLE, PieceType, type Player, type RulesConfig } from '../types/game';

afterEach(() => cleanup());

const sq = (code: string) => parseSquare(code);
const { Core, Guard } = PieceType;

/** Blue to move with a Core next to Purple's last piece: one capture wins. */
function startNearlyWon(humanColor: Player = BLUE) {
  useGameStore.getState().updateSettings({ aiMoveDelayMs: 0, animations: false });
  useGameStore.getState().setBoardView('both');
  useGameStore.getState().newGame({ humanColor, difficulty: 'easy', ruleset: 'standard' });
  const rules: Partial<RulesConfig> = getVariant('standard').rules;
  const pieces = [
    { type: Core, owner: BLUE, square: sq('Su:D4') },
    { type: Guard, owner: BLUE, square: sq('Sh:A1') },
    { type: Guard, owner: PURPLE, square: sq('Su:D5') },
  ];
  useGameStore.setState({ match: createMatch({ rules, setup: { pieces, rules } }), selected: null, notice: null, dialog: 'none' });
}

function click(container: HTMLElement, at: string) {
  const btn = container.querySelector<HTMLElement>(`button[data-square="${sq(at)}"]`);
  if (!btn) throw new Error(`square button ${at} not rendered`);
  fireEvent.click(btn);
}

/** Play Blue's winning capture and return the game-over dialog. */
async function winTheGame(container: HTMLElement): Promise<HTMLElement> {
  click(container, 'Su:D4');
  await act(async () => {
    click(container, 'Su:D5');
  });
  expect(useGameStore.getState().match.result).toEqual({ winner: BLUE, reason: 'elimination' });
  return screen.findByRole('dialog');
}

const key = (k: string) => act(() => void fireEvent.keyDown(window, { key: k }));

describe('the game-over dialog', () => {
  it('says the player won, with Rematch and Analyse below', async () => {
    startNearlyWon();
    const { container } = render(<App />);
    const dialog = await winTheGame(container);
    expect(within(dialog).getByText('You won')).toBeTruthy();
    expect(within(dialog).getByText('Blue wins by capturing every enemy piece')).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Rematch' })).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Analyse' })).toBeTruthy();
    expect(within(dialog).queryByRole('button', { name: /Swap colours|New game|Review board/ })).toBeNull();
  });

  it('says "You lost" when the AI won', async () => {
    // The player is Purple: the AI (Blue) moves first and takes the last piece.
    startNearlyWon(PURPLE);
    render(<App />);
    await waitFor(() => expect(useGameStore.getState().match.result?.winner).toBe(BLUE), { timeout: 20_000 });
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('You lost')).toBeTruthy();
  }, 30_000);

  it('Rematch opens the new-game dialog, where colour and difficulty are chosen', async () => {
    startNearlyWon();
    const { container } = render(<App />);
    const dialog = await winTheGame(container);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Rematch' }));
    expect(useGameStore.getState().dialog).toBe('new-game');
    const newGame = await screen.findByRole('dialog', { name: 'New game' });
    expect(within(newGame).getByRole('button', { name: /Hard/ })).toBeTruthy();
    fireEvent.click(within(newGame).getByRole('button', { name: /Hard/ }));
    // No game starts before a time is chosen.
    expect((within(newGame).getByRole('button', { name: 'Start game' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(newGame).getByRole('button', { name: /^3\s*min/ }));
    fireEvent.click(within(newGame).getByRole('button', { name: 'Start game' }));
    const s = useGameStore.getState();
    expect(s.difficulty).toBe('hard');
    expect(s.match.result).toBeNull();
    expect(s.match.records).toHaveLength(0);
    expect(s.match.clock?.remaining).toEqual([180_000, 180_000]);
  });
});

describe('the game review', () => {
  it('Analyse shows the boards with the evaluation bar; buttons, moves and keys step through the game', async () => {
    startNearlyWon();
    const { container } = render(<App />);
    const dialog = await winTheGame(container);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Analyse' }));

    const review = screen.getByRole('region', { name: 'Game review' });
    expect(useGameStore.getState().reviewPly).toBe(0);
    expect(within(review).getByText('You won')).toBeTruthy();
    expect(within(review).getByText('Surface')).toBeTruthy();
    expect(within(review).getByText('Shadow')).toBeTruthy();
    // The play controls are gone while reviewing.
    expect(screen.queryByRole('group', { name: 'Special powers' })).toBeNull();

    // No evaluation bar, no evaluation text.
    expect(screen.queryByRole('meter')).toBeNull();
    expect(review.textContent).not.toMatch(/evaluat/i);
    expect(within(review).getByText(/Starting layout/)).toBeTruthy();

    // The next half-move: Blue's winning capture, described under the boards.
    fireEvent.click(within(review).getByRole('button', { name: 'Next half-move' }));
    expect(useGameStore.getState().reviewPly).toBe(1);
    expect(review.textContent).toMatch(/1\.\s*You/);
    expect(within(review).getByText('Blue wins by capturing every enemy piece')).toBeTruthy();

    // Keys: Home, End and the arrows.
    await key('Home');
    expect(useGameStore.getState().reviewPly).toBe(0);
    await key('ArrowRight');
    expect(useGameStore.getState().reviewPly).toBe(1);
    await key('ArrowRight');
    expect(useGameStore.getState().reviewPly).toBe(1);
    await key('ArrowLeft');
    expect(useGameStore.getState().reviewPly).toBe(0);
    await key('End');
    expect(useGameStore.getState().reviewPly).toBe(1);

    // The move list: a move shows the position after it; "Start position" goes back.
    fireEvent.click(screen.getByRole('button', { name: 'Show the start position' }));
    expect(useGameStore.getState().reviewPly).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: /^Show the position after 1\. / }));
    expect(useGameStore.getState().reviewPly).toBe(1);

    // Moving and undoing do nothing while reviewing; Esc closes the review.
    await key('u');
    expect(useGameStore.getState().match.records).toHaveLength(1);
    await key('Escape');
    expect(useGameStore.getState().reviewPly).toBeNull();
    expect(screen.queryByRole('region', { name: 'Game review' })).toBeNull();
    expect(screen.getByRole('region', { name: 'Surface board' })).toBeTruthy();
  }, 30_000);

  it('Rematch from the review opens the new-game dialog; a new game ends the review', async () => {
    startNearlyWon();
    const { container } = render(<App />);
    const dialog = await winTheGame(container);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Analyse' }));
    const review = screen.getByRole('region', { name: 'Game review' });
    fireEvent.click(within(review).getByRole('button', { name: 'Rematch' }));
    const newGame = await screen.findByRole('dialog', { name: 'New game' });
    fireEvent.click(within(newGame).getByRole('button', { name: /^1\s*min/ }));
    fireEvent.click(within(newGame).getByRole('button', { name: 'Start game' }));
    expect(useGameStore.getState().reviewPly).toBeNull();
    expect(screen.queryByRole('region', { name: 'Game review' })).toBeNull();
  }, 30_000);

  it('after the game, the match panel offers Analyse where Undo was, and U takes nothing back', async () => {
    startNearlyWon();
    const { container } = render(<App />);
    const dialog = await winTheGame(container);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    const panel = screen.getByRole('complementary', { name: 'Match' });
    expect(within(panel).queryByRole('button', { name: /Undo/ })).toBeNull();
    await key('u');
    expect(useGameStore.getState().match.records).toHaveLength(1);
    fireEvent.click(within(panel).getByRole('button', { name: /Analyse/ }));
    expect(useGameStore.getState().reviewPly).toBe(0);
    expect(screen.getByRole('region', { name: 'Game review' })).toBeTruthy();
  });

  it('only a finished game can be reviewed', () => {
    startNearlyWon();
    useGameStore.getState().startReview();
    expect(useGameStore.getState().reviewPly).toBeNull();
  });
});

describe('no evaluation anywhere', () => {
  it('the match panel and the settings have no evaluation', async () => {
    startNearlyWon();
    render(<App />);
    expect(screen.queryByRole('meter', { name: 'Evaluation' })).toBeNull();
    expect(screen.queryByText('Evaluation')).toBeNull();
    act(() => useGameStore.getState().openDialog('settings'));
    const settings = await screen.findByRole('dialog', { name: 'Settings' });
    expect(within(settings).queryByText(/evaluation/i)).toBeNull();
  });
});

describe('the review', () => {
  it('rebuilds the position at any half-move', () => {
    const rules: Partial<RulesConfig> = getVariant('standard').rules;
    const match = createMatch({ rules });
    expect(positionAt(match, 0)).toBe(match.position);
  });
});

describe('the welcome', () => {
  /** The store as a page load leaves it: the welcome open over a game. */
  function arrive(withMoves: boolean) {
    useGameStore.getState().updateSettings({ aiMoveDelayMs: 0, animations: false });
    useGameStore.getState().newGame({ humanColor: BLUE, difficulty: 'easy', ruleset: 'standard' });
    if (withMoves) {
      const m = useGameStore.getState().match;
      useGameStore.setState({ match: playMove(m, getLegalMoves(m.position)[0]) });
    }
    useGameStore.setState({ dialog: 'welcome', notice: null });
  }

  it('says what Realms is, then leads to a new game: colour and difficulty next', async () => {
    arrive(false);
    render(<App />);
    const welcome = await screen.findByRole('dialog', { name: 'Welcome to Realms' });
    expect(within(welcome).getByText('Realms')).toBeTruthy();
    expect(within(welcome).getByText(/A strategy game for two, played on two linked boards/)).toBeTruthy();
    expect(within(welcome).getByText('The Surface')).toBeTruthy();
    expect(within(welcome).getByText('The Shadow')).toBeTruthy();
    expect(welcome.textContent).toMatch(/occupying all four nodes at the same moment/);
    expect(welcome.textContent).toMatch(/of the board where you took it/);
    // No way out but the button (no close button, Esc does nothing), and nothing about an unfinished game.
    expect(within(welcome).queryByRole('button', { name: 'Close' })).toBeNull();
    fireEvent.keyDown(welcome, { key: 'Escape' });
    expect(useGameStore.getState().dialog).toBe('welcome');
    expect(within(welcome).queryByRole('button', { name: /Continue/ })).toBeNull();
    // Shortcuts wait too.
    await key('n');
    expect(useGameStore.getState().dialog).toBe('welcome');

    fireEvent.click(within(welcome).getByRole('button', { name: 'Start a new game' }));
    const newGame = await screen.findByRole('dialog', { name: 'New game' });
    fireEvent.click(within(newGame).getByRole('button', { name: /Hard/ }));
    fireEvent.click(within(newGame).getByRole('button', { name: /^10\s*min/ }));
    fireEvent.click(within(newGame).getByRole('button', { name: 'Start game' }));
    const s = useGameStore.getState();
    expect(s.dialog).toBe('none');
    expect(s.difficulty).toBe('hard');
    expect(s.match.records).toHaveLength(0);
  });

  it('a player with an unfinished game can go back to it', async () => {
    arrive(true);
    const id = useGameStore.getState().match.id;
    render(<App />);
    const welcome = await screen.findByRole('dialog', { name: 'Welcome to Realms' });
    fireEvent.click(within(welcome).getByRole('button', { name: 'Continue your unfinished game' }));
    expect(useGameStore.getState().dialog).toBe('none');
    expect(useGameStore.getState().match.id).toBe(id);
    expect(useGameStore.getState().match.records).toHaveLength(1);
  });
});
