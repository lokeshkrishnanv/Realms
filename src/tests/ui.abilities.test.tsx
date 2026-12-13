// @vitest-environment jsdom
/**
 * The play screen's special powers and layout, through the real <App/>:
 *  - the large buttons (Shift, Raise shield and, under the Standard rules,
 *    Push) say when and why they are unavailable, perform the power when
 *    clicked, and answer to S, W and P (pushes and the Shifter gate are
 *    covered in detail by ui.powers.test.tsx);
 *  - the move list is shown beside the boards (not behind a tab);
 *  - the 2D board is the default, and older saved settings are moved to it.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { useGameStore } from '../store/gameStore';
import { MoveKind } from '../types/game';

afterEach(() => cleanup());

// The Standard formation: Blue's Lancer on Surface C1, its Shifter on Shadow C1, its Wardens on Surface F1 and Shadow E1.
const SURFACE_C1 = 2;
const SURFACE_D3 = 19;
const SHADOW_C1 = 66;
const SURFACE_F1 = 5;

function clickSquare(container: HTMLElement, sq: number) {
  const btn = container.querySelector(`button[data-square="${sq}"]`);
  if (!btn) throw new Error(`square button ${sq} not rendered`);
  fireEvent.click(btn);
}

function powers() {
  const group = screen.getByRole('group', { name: 'Special powers' });
  const [shift, shield, push] = within(group).getAllByRole('button');
  return { shift, shield, push };
}

async function humanToMove() {
  await waitFor(
    () => {
      const s = useGameStore.getState();
      expect(s.match.position.turn).toBe(s.humanColor);
    },
    { timeout: 15000 },
  );
}

describe('special powers on the play screen', () => {
  it('Shift explains why it is unavailable, then shifts the Shifter when clicked', async () => {
    useGameStore.getState().updateSettings({ aiMoveDelayMs: 0, animations: false });
    useGameStore.getState().newGame({ humanColor: 0, difficulty: 'easy' });
    const { container } = render(<App />);

    // At the start the Blue Lancer stands on Surface C1, the Shifter's destination.
    let { shift, shield } = powers();
    const { push } = powers();
    expect(shift.getAttribute('aria-disabled')).toBe('true');
    expect(shift.textContent).toMatch(/Surface C1 is occupied/);
    // Two Wardens: the shield first asks which one.
    expect(shield.getAttribute('aria-disabled')).toBe('false');
    expect(shield.textContent).toMatch(/Two Wardens: press to pick one, then again to raise/);
    // Standard rules: a third power, Push, with its own shortcut; no enemy is next to a Ram yet.
    expect(push).toBe(screen.getByRole('button', { name: 'Push: No enemy next to your Rams with room behind it' }));
    expect(push.getAttribute('aria-disabled')).toBe('true');
    expect(push.textContent).toMatch(/No enemy next to your Rams with room behind it/);
    expect([shift, shield, push].map((b) => b.getAttribute('aria-keyshortcuts'))).toEqual(['S', 'W', 'P']);

    // A click on an unavailable power does nothing.
    fireEvent.click(shift);
    expect(useGameStore.getState().match.records.length).toBe(0);

    // Free Surface C1 (Lancer C1 -> D3) and let the AI reply.
    await act(async () => {
      clickSquare(container, SURFACE_C1);
      clickSquare(container, SURFACE_D3);
    });
    await humanToMove();

    ({ shift } = powers());
    expect(shift.getAttribute('aria-disabled')).toBe('false');
    expect(shift.textContent).toMatch(/Shadow C1 to Surface C1/);
    await act(async () => {
      fireEvent.click(shift);
    });
    const after = useGameStore.getState().match;
    const rec = after.records[2];
    expect(rec.kind).toBe(MoveKind.Shift);
    expect(rec.from).toBe(SHADOW_C1);
    expect(rec.to).toBe(SURFACE_C1);
  }, 60_000);

  it('S and W use the powers from the keyboard', async () => {
    useGameStore.getState().updateSettings({ aiMoveDelayMs: 0, animations: false });
    useGameStore.getState().newGame({ humanColor: 0, difficulty: 'easy' });
    const { container } = render(<App />);

    // S while the destination is occupied: nothing is played, the reason is shown.
    await act(async () => {
      fireEvent.keyDown(window, { key: 's' });
    });
    expect(useGameStore.getState().match.records.length).toBe(0);
    expect((await screen.findByRole('alert')).textContent).toMatch(/occupied/);

    // W with two Wardens: the first press picks one (no move is played), the second raises the shield there (it uses the turn).
    await act(async () => {
      fireEvent.keyDown(window, { key: 'w' });
    });
    expect(useGameStore.getState().match.records.length).toBe(0);
    expect(useGameStore.getState().selected).toBe(SURFACE_F1);
    await act(async () => {
      fireEvent.keyDown(window, { key: 'w' });
    });
    const recs = useGameStore.getState().match.records;
    expect(recs[0].kind).toBe(MoveKind.Shield);
    expect(recs[0].from).toBe(SURFACE_F1);
    // The shield is not spent for the match: it recharges.
    expect(Array.from(useGameStore.getState().match.position.shieldAvail)[0]).toBe(1);

    await humanToMove();
    // The shield recharges: back on Blue's turn after the AI's reply, four more moves to wait.
    expect(powers().shield.textContent).toMatch(/Recharging: ready after 4 more moves/);
    void container;
  }, 60_000);

  it('shows the move list beside the boards, without a tab', async () => {
    useGameStore.getState().updateSettings({ aiMoveDelayMs: 0, animations: false });
    useGameStore.getState().newGame({ humanColor: 0, difficulty: 'easy' });
    const { container } = render(<App />);
    const column = screen.getByRole('complementary', { name: 'Moves' });
    expect(within(column).getByText('Moves')).toBeTruthy();
    expect(screen.queryByRole('radio', { name: 'Moves' })).toBeNull();

    await act(async () => {
      clickSquare(container, SURFACE_C1);
      clickSquare(container, SURFACE_D3);
    });
    await humanToMove();
    // The human's move is listed in the column (compact notation: Su L C1-D3).
    expect(within(column).getAllByText('L C1-D3').length).toBeGreaterThan(0);
  }, 60_000);

  it('uses the 2D board by default', () => {
    useGameStore.getState().newGame({ humanColor: 0, difficulty: 'easy' });
    const { container } = render(<App />);
    expect(useGameStore.getState().settings.boardRenderer).toBe('2d');
    // The flat board renders its 128 square buttons directly (no canvas).
    expect(container.querySelectorAll('button[data-square]').length).toBe(128);
    expect(container.querySelector('canvas')).toBeNull();
  });
});

describe('saved settings', () => {
  it('moves an older save to the 2D board once, keeping its other choices', async () => {
    localStorage.clear();
    localStorage.setItem('realms.settings.v1', JSON.stringify({ boardRenderer: '3d', theme: 'light', hardThinkMs: 5000 }));
    vi.resetModules();
    const { useGameStore: fresh } = await import('../store/gameStore');
    const s = fresh.getState().settings;
    expect(s.boardRenderer).toBe('2d');
    expect(s.theme).toBe('light');
    expect(s.hardThinkMs).toBe(5000);

    // A later choice of 3D is kept (version-2 settings).
    fresh.getState().updateSettings({ boardRenderer: '3d' });
    vi.resetModules();
    const { useGameStore: again } = await import('../store/gameStore');
    expect(again.getState().settings.boardRenderer).toBe('3d');
    localStorage.clear();
  });
});
