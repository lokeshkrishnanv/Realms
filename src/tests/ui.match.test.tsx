// @vitest-environment jsdom
/**
 * Full-match UI integration test: renders the real <App/>, starts a game through
 * the New Game dialog (Standard rules, the default: four nodes, the Shifter
 * gate, two Rams a side) and plays the human side by clicking squares and
 * buttons exactly as a person would, until the game ends. The human's choices
 * come from the Medium engine; the AI opponent is the Easy AI running inline.
 * A Ram's push is played like a move: click the Ram, then the square the enemy
 * piece is pushed into.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import App from '../App';
import { chooseMove } from '../engine/ai';
import { pushDestination } from '../engine/board';
import { moveFrom, moveKind, moveTo, recruitType } from '../engine/moves';
import { useGameStore } from '../store/gameStore';
import { MoveKind, PIECE_NAMES } from '../types/game';

afterEach(() => cleanup());

function clickSquare(container: HTMLElement, sq: number) {
  const btn = container.querySelector(`button[data-square="${sq}"]`);
  if (!btn) throw new Error(`square button ${sq} not rendered`);
  fireEvent.click(btn);
}

describe('playing a complete match through the UI', () => {
  it('a human can play a whole game against the AI until it ends', async () => {
    useGameStore.getState().updateSettings({ aiMoveDelayMs: 0, animations: false, showLegalMoves: true });
    useGameStore.getState().setBoardView('both');
    const { container } = render(<App />);

    // A visit opens on the welcome; its button leads to the New game dialog.
    const welcome = await screen.findByRole('dialog', { name: 'Welcome to Realms' });
    fireEvent.click(within(welcome).getByRole('button', { name: 'Start a new game' }));
    // Choose Blue and the Easy AI; there is one ruleset, so no choice of rules.
    const dialog = await screen.findByRole('dialog', { name: 'New game' });
    expect(within(dialog).queryByRole('button', { name: /^Standard\s*Recommended/ })).toBeNull();
    expect(within(dialog).getByText(/To win, occupy all four objective nodes at the same moment, or capture every enemy piece\./)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: /Moves first/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: /^Easy/ }));
    // Ten minutes each: both clocks start at 10:00, Blue's running.
    fireEvent.click(within(dialog).getByRole('button', { name: /^10\s*min/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Start game' }));
    expect(useGameStore.getState().match.clock).toMatchObject({ remaining: [600_000, 600_000], running: 0 });
    expect(useGameStore.getState().humanColor).toBe(0);
    expect(useGameStore.getState().difficulty).toBe('easy');
    expect(useGameStore.getState().ruleset).toBe('standard');
    expect(useGameStore.getState().match.position.livePieces().length).toBe(22); // the Standard formation: eleven a side

    let humanMoves = 0;
    for (let guard = 0; guard < 400; guard++) {
      const s = useGameStore.getState();
      if (s.match.result) break;
      if (s.match.position.turn !== s.humanColor) {
        // Wait for the AI to reply.
        await waitFor(
          () => {
            const st = useGameStore.getState();
            expect(st.match.result !== null || st.match.position.turn === st.humanColor).toBe(true);
          },
          { timeout: 15000 },
        );
        continue;
      }
      const decision = chooseMove(s.match.position, 'medium', { timeLimitMs: 0, nodeLimit: 20000, seed: guard + 1 });
      const m = decision.move;
      const before = s.match.records.length;
      await act(async () => {
        switch (moveKind(m)) {
          case MoveKind.Normal:
          case MoveKind.Shift:
            clickSquare(container, moveFrom(m));
            clickSquare(container, moveTo(m));
            break;
          case MoveKind.Push:
            // The Ram, then the square its push drives the enemy piece into.
            clickSquare(container, moveFrom(m));
            clickSquare(container, pushDestination(moveFrom(m), moveTo(m)));
            break;
          case MoveKind.Shield:
            // Two Wardens: select the one that raises it, then press Raise shield.
            clickSquare(container, moveFrom(m));
            fireEvent.click(screen.getAllByRole('button', { name: /Raise shield/ })[0]);
            break;
          case MoveKind.Pass:
            fireEvent.click(screen.getByRole('button', { name: /Pass turn/ }));
            break;
          case MoveKind.Recruit:
            // The piece in your reserve (player bar), then its marked square.
            fireEvent.click(screen.getByRole('button', { name: new RegExp(`^Recruit a ${PIECE_NAMES[recruitType(m)]} \\(`) }));
            clickSquare(container, moveTo(m));
            break;
        }
      });
      // The click must have produced exactly the intended move.
      const after = useGameStore.getState().match;
      expect(after.records.length).toBe(before + 1);
      expect(after.records[before].move).toBe(m);
      humanMoves++;
    }

    const final = useGameStore.getState();
    expect(final.match.result).not.toBeNull();
    expect(humanMoves).toBeGreaterThan(0);
    // The game-over dialog is shown and the game is stored for analysis.
    const overDialog = await screen.findByRole('dialog');
    expect(within(overDialog).getByText('Game over')).toBeTruthy();
    expect(final.dialog).toBe('game-over');
    expect(final.completedGames[0]?.id).toBe(final.match.id);

    // Rematch opens the new-game dialog; starting restores every piece (eleven a side: the Standard formation), shield charge and objective.
    fireEvent.click(within(overDialog).getByRole('button', { name: 'Rematch' }));
    // The time chosen last time is chosen again.
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'New game' })).getByRole('button', { name: 'Start game' }));
    const fresh = useGameStore.getState().match;
    expect(fresh.records.length).toBe(0);
    expect(fresh.result).toBeNull();
    expect(fresh.position.livePieces().length).toBe(22);
    expect(Array.from(fresh.position.objectives).length).toBe(4);
    expect(Array.from(fresh.position.shieldAvail)).toEqual([1, 1]);
  }, 180_000);

  it('explains an illegal move instead of playing it', async () => {
    useGameStore.getState().newGame({ humanColor: 0, difficulty: 'easy' });
    const { container } = render(<App />);
    // Blue Guard on Surface D1 (square 3) cannot move diagonally to C2 (square 10).
    clickSquare(container, 3);
    clickSquare(container, 10);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/Guards move exactly one square horizontally or vertically/);
    expect(useGameStore.getState().match.records.length).toBe(0);
  });
});
