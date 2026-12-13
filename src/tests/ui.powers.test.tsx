// @vitest-environment jsdom
/**
 * The Standard rules on the play screen, through the real <App/>:
 *  - the Ram's push: a selected Ram's push destinations are marked (keyed by
 *    the square the enemy is driven into, so a capture of the same piece stays
 *    possible), a click there plays the push, impossible pushes are explained;
 *  - the Push power: its button and the P key select a Ram that can push and
 *    cycle through them;
 *  - the Shifter gate: the Shift button and S move the selected piece through
 *    the gate when it stands next to its Shifter, otherwise the Shifter;
 *  - four objective nodes (all four, or any three of them), and the win by
 *    capturing every enemy piece.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import App from '../App';
import { pieceAbilityNote } from '../components/Piece/pieceInfo';
import { parseSquare } from '../engine/board';
import { createMatch } from '../engine/game';
import { getVariant } from '../engine/variants';
import { useGameStore } from '../store/gameStore';
import type { ReserveSetup } from '../engine/gameState';
import { BLUE, MoveKind, PURPLE, PieceType, SHADOW, type Player, type RulesConfig } from '../types/game';

afterEach(() => cleanup());

const sq = (code: string) => parseSquare(code);

type Placement = [PieceType, Player, string];
const { Core, Guard, Tower, Lancer, Shifter, Warden, Ram } = PieceType;

/**
 * Both armies, with Blue's Rams next to enemy pieces: the Surface Ram on D3 can
 * push the Guard on D4 (into D5) and the Lancer on E4 (into F5); the Shadow Ram
 * on E4 can push the Lancer on E5 (into E6). Blue's Guard on Shadow C2 stands
 * next to its Shifter on D2, so it may cross to Surface C2.
 */
const POSITION: Placement[] = [
  [Tower, BLUE, 'Su:A1'], [Guard, BLUE, 'Su:C1'], [Core, BLUE, 'Su:F1'], [Lancer, BLUE, 'Su:H2'], [Ram, BLUE, 'Su:D3'],
  [Warden, BLUE, 'Sh:A1'], [Guard, BLUE, 'Sh:C2'], [Shifter, BLUE, 'Sh:D2'], [Lancer, BLUE, 'Sh:H2'], [Ram, BLUE, 'Sh:E4'],
  [Tower, PURPLE, 'Su:H8'], [Guard, PURPLE, 'Su:D4'], [Core, PURPLE, 'Su:C8'], [Lancer, PURPLE, 'Su:E4'], [Ram, PURPLE, 'Su:E7'],
  [Warden, PURPLE, 'Sh:H8'], [Guard, PURPLE, 'Sh:F8'], [Shifter, PURPLE, 'Sh:C8'], [Lancer, PURPLE, 'Sh:E5'], [Ram, PURPLE, 'Sh:D7'],
];

/** A new Easy game as Blue (Standard unless `ruleset` says otherwise), then optionally a custom position. */
function start(pieces?: Placement[], ruleset = 'standard') {
  useGameStore.getState().updateSettings({ aiMoveDelayMs: 0, animations: false, showLegalMoves: true });
  useGameStore.getState().setBoardView('both');
  useGameStore.getState().newGame({ humanColor: BLUE, difficulty: 'easy', ruleset });
  if (pieces) {
    const rules: Partial<RulesConfig> = getVariant(ruleset).rules;
    const setup = { pieces: pieces.map(([type, owner, at]) => ({ type, owner, square: sq(at) })), rules };
    useGameStore.setState({ match: createMatch({ rules, setup }), selected: null, notice: null, dialog: 'none' });
  }
}

function button(container: HTMLElement, at: string): HTMLElement {
  const btn = container.querySelector<HTMLElement>(`button[data-square="${sq(at)}"]`);
  if (!btn) throw new Error(`square button ${at} not rendered`);
  return btn;
}
const label = (container: HTMLElement, at: string) => button(container, at).getAttribute('aria-label') ?? '';
const click = (container: HTMLElement, at: string) => fireEvent.click(button(container, at));

function powers() {
  const group = screen.getByRole('group', { name: 'Special powers' });
  const [shift, shield, push, recruit] = within(group).getAllByRole('button');
  return { shift, shield, push, recruit };
}
const records = () => useGameStore.getState().match.records;

describe('the Ram push', () => {
  it('marks a selected Ram’s push destinations and plays a push with a click there', async () => {
    start(POSITION);
    const { container } = render(<App />);
    click(container, 'Su:D3');

    // Each destination is the empty square the enemy piece would be driven into.
    expect(label(container, 'Su:D5')).toMatch(/push destination for the Guard on D4/);
    expect(label(container, 'Su:F5')).toMatch(/push destination for the Lancer on E4/);
    // The pushed pieces can still be captured instead: the same square is a legal destination.
    expect(label(container, 'Su:D4')).toMatch(/Purple Guard, legal destination, can be pushed to D5/);
    expect(label(container, 'Su:E4')).toMatch(/legal destination, can be pushed to F5/);
    // A Ram's one-square moves are ordinary destinations, not pushes.
    expect(label(container, 'Su:C3')).toMatch(/legal destination$/);
    // The other Ram's push is not shown while this one is selected.
    expect(label(container, 'Sh:E6')).not.toMatch(/push/);
    // The selection panel explains the push.
    expect(screen.getByText(/Or push an adjacent enemy one square straight back \(the arrows\)\. A push never captures\./)).toBeTruthy();

    await act(async () => {
      click(container, 'Su:D5');
    });
    const rec = records()[0];
    expect(rec.kind).toBe(MoveKind.Push);
    expect(rec.from).toBe(sq('Su:D3'));
    expect(rec.to).toBe(sq('Su:D4'));
    expect(rec.captured).toBeNull();
    expect(rec.description).toBe('Blue Ram on D3 pushes the Purple Guard from D4 to D5 on the Surface.');
    // The move list shows the push compactly, and its legend explains the ^.
    const column = screen.getByRole('complementary', { name: 'Moves' });
    expect(within(column).getAllByText('R D3^D4').length).toBeGreaterThan(0);
    expect(within(column).getByText(/\^ push/)).toBeTruthy();
  }, 60_000);

  it('a click on the enemy piece itself still captures it', async () => {
    start(POSITION);
    const { container } = render(<App />);
    click(container, 'Su:D3');
    await act(async () => {
      click(container, 'Su:D4');
    });
    const rec = records()[0];
    expect(rec.kind).toBe(MoveKind.Normal);
    expect(rec.captured?.type).toBe(Guard);
  }, 60_000);

  it('explains a push that is not possible instead of playing anything', async () => {
    // A Purple Core stands straight behind the Guard: there is no room to push it.
    start(POSITION.map(([t, o, at]) => (at === 'Su:C8' ? [t, o, 'Su:D5'] : [t, o, at])) as Placement[]);
    const { container } = render(<App />);
    click(container, 'Su:D3');
    expect(label(container, 'Su:D5')).not.toMatch(/push destination/);
    click(container, 'Su:D5');
    expect((await screen.findByRole('alert')).textContent).toMatch(/Surface D5 is occupied, so the piece in front of it cannot be pushed/);
    expect(records()).toHaveLength(0);
  });

  it('drags a Ram onto a push destination to push', async () => {
    start(POSITION);
    const { container } = render(<App />);
    // The store treats a Ram's move two squares beyond an adjacent enemy as that push (drag-and-drop uses it).
    await act(async () => {
      expect(useGameStore.getState().attemptMove(sq('Sh:E4'), sq('Sh:E6'))).toBe(true);
    });
    expect(records()[0].kind).toBe(MoveKind.Push);
    expect(records()[0].to).toBe(sq('Sh:E5'));
    void container;
  }, 60_000);
});

describe('the Push power', () => {
  it('says why it is unavailable at the start of a Standard game', () => {
    start();
    render(<App />);
    const { push } = powers();
    expect(push.getAttribute('aria-disabled')).toBe('true');
    expect(push.textContent).toMatch(/No enemy next to your Rams with room behind it/);
    // A click on an unavailable power does nothing; P explains.
    fireEvent.click(push);
    expect(useGameStore.getState().selected).toBeNull();
    fireEvent.keyDown(window, { key: 'p' });
    expect(useGameStore.getState().selected).toBeNull();
    expect(useGameStore.getState().notice?.text).toMatch(/No push right now/);
  });

  it('P and the Push button select a Ram that can push, cycling through them, without playing a move', () => {
    start(POSITION);
    render(<App />);
    let { push } = powers();
    expect(push.getAttribute('aria-disabled')).toBe('false');
    expect(push.getAttribute('aria-keyshortcuts')).toBe('P');
    expect(push.textContent).toMatch(/3 pushes available, 2\u00a0Rams/);

    // Pointing at the button previews every push on the boards.
    fireEvent.mouseEnter(push);
    expect(useGameStore.getState().abilityPreview).toBe('push');
    fireEvent.mouseLeave(push);
    expect(useGameStore.getState().abilityPreview).toBeNull();

    fireEvent.keyDown(window, { key: 'p' });
    expect(useGameStore.getState().selected).toBe(sq('Su:D3'));
    ({ push } = powers());
    expect(push.textContent).toMatch(/Choose an arrow, or press again for the next Ram/);
    fireEvent.keyDown(window, { key: 'P' });
    expect(useGameStore.getState().selected).toBe(sq('Sh:E4'));
    fireEvent.click(powers().push);
    expect(useGameStore.getState().selected).toBe(sq('Su:D3'));
    expect(records()).toHaveLength(0);
  });

  it('names the push when there is only one', () => {
    // Only the Shadow Ram has a push.
    start(POSITION.filter(([, , at]) => at !== 'Su:D4' && at !== 'Su:E4'));
    render(<App />);
    expect(powers().push.textContent).toMatch(/Ram on Shadow E4 can push the Lancer on E5/);
  });

});

describe('the Shifter gate', () => {
  it('the Shift button moves the selected piece through the gate', async () => {
    start(POSITION);
    const { container } = render(<App />);
    // With nothing selected, Shift means the Shifter.
    expect(powers().shift.textContent).toMatch(/Shadow D2 to Surface D2/);
    click(container, 'Sh:C2');
    expect(powers().shift.textContent).toMatch(/Guard C2 to Surface C2/);
    // The gate destination is marked on the other board, and the panel says so.
    expect(label(container, 'Su:C2')).toMatch(/legal destination/);
    expect(screen.getByText(/can cross to Surface C2/)).toBeTruthy();
    await act(async () => {
      fireEvent.click(powers().shift);
    });
    const rec = records()[0];
    expect(rec.kind).toBe(MoveKind.Shift);
    expect(rec.pieceType).toBe(Guard);
    expect(rec.from).toBe(sq('Sh:C2'));
    expect(rec.to).toBe(sq('Su:C2'));
  }, 60_000);

  it('S shifts the selected piece through the gate, and the Shifter otherwise', async () => {
    start(POSITION);
    const { container } = render(<App />);
    // The Warden on Shadow A1 is not next to the Shifter: S still means the Shifter.
    click(container, 'Sh:A1');
    expect(powers().shift.textContent).toMatch(/Shadow D2 to Surface D2/);
    click(container, 'Sh:C2');
    await act(async () => {
      fireEvent.keyDown(window, { key: 's' });
    });
    expect(records()[0].from).toBe(sq('Sh:C2'));
    expect(records()[0].kind).toBe(MoveKind.Shift);
  }, 60_000);
});

describe('the shield with Rams in play', () => {
  it('says shielded pieces cannot be pushed either (the engine refuses that push), and only where there are Rams', () => {
    // The Warden's card and selection line, and the notice when the shield goes up.
    expect(pieceAbilityNote(Warden, true, getVariant('standard').rules)).toMatch(/cannot be captured or pushed on the opponent's next move/);
    expect(pieceAbilityNote(Warden, true, getVariant('official').rules)).toMatch(/cannot be captured on the opponent's next move/);
    start(POSITION);
    const { container } = render(<App />);
    click(container, 'Sh:A1');
    expect(screen.getByText(/it and friendly pieces around it cannot be captured or pushed on the opponent’s next move/)).toBeTruthy();
    fireEvent.click(powers().shield);
    expect(records()[0].kind).toBe(MoveKind.Shield);
    expect(useGameStore.getState().notice?.text).toBe(
      "Warden shield raised: your Warden and adjacent pieces cannot be captured or pushed on the AI's next move.",
    );
  });
});

describe('recruitment on the play screen', () => {
  /** A quiet Standard position with reserves on both sides (Blue to move). */
  function startWithReserves(reserves: [ReserveSetup[], ReserveSetup[]]) {
    start();
    const rules: Partial<RulesConfig> = getVariant('standard').rules;
    const pieces: Placement[] = [
      [Core, BLUE, 'Su:B1'],
      [Guard, BLUE, 'Sh:F1'],
      [Core, PURPLE, 'Su:G8'],
      [Guard, PURPLE, 'Sh:C8'],
    ];
    const setup = { pieces: pieces.map(([type, owner, at]) => ({ type, owner, square: sq(at) })), rules, reserves };
    useGameStore.setState({ match: createMatch({ rules, setup }), selected: null, recruitType: null, notice: null, dialog: 'none' });
  }

  it('shows both reserves, marks the deployment squares and deploys with a click', async () => {
    // Blue took the Tower and one Guard on the Surface and the other Guard in the Shadow; Purple took a Lancer in the Shadow.
    startWithReserves([[Tower, Guard, { type: Guard, board: SHADOW }], [{ type: Lancer, board: SHADOW }]]);
    const { container } = render(<App />);
    // Your reserve can be clicked; the AI's is shown, in the colours the pieces were captured in, with the board each returns to.
    expect(screen.getByRole('button', { name: 'Recruit a Guard (2 Guards (1 from the Surface, 1 from the Shadow) in reserve)' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Recruit a Tower (1 Tower from the Surface in reserve)' })).toBeTruthy();
    expect(within(screen.getByRole('group', { name: "The AI's reserve" })).getByRole('img', { name: '1 Lancer from the Shadow' })).toBeTruthy();

    // The fourth power: Recruit (R), listing the reserve.
    const { recruit } = powers();
    expect(recruit.getAttribute('aria-keyshortcuts')).toBe('R');
    expect(recruit.textContent).toMatch(/Reserve: 2 Guards, 1 Tower/);
    fireEvent.click(recruit);
    expect(useGameStore.getState().recruitType).toBe(Guard);
    const panel = screen.getByRole('region', { name: 'Recruit' });
    expect(panel.textContent).toMatch(/Recruit a Guard/);
    expect(panel.textContent).toMatch(/30 squares/);
    expect(panel.textContent).toMatch(/of the board where each was captured \(you took one on each\)/);
    // Deployment squares: empty squares of ranks 1-2, on both boards since one Guard was taken on each, nowhere else.
    expect(label(container, 'Su:C2')).toMatch(/deploy the recruited Guard here/);
    expect(label(container, 'Sh:H1')).toMatch(/deploy the recruited Guard here/);
    expect(label(container, 'Su:B1')).not.toMatch(/deploy/);
    expect(label(container, 'Su:C3')).not.toMatch(/deploy/);

    // R again: the next type in the reserve. The Tower was taken on the Surface, so only the Surface is marked.
    fireEvent.keyDown(window, { key: 'r' });
    expect(useGameStore.getState().recruitType).toBe(Tower);
    expect(screen.getByRole('region', { name: 'Recruit' }).textContent).toMatch(/15 squares.*of the Surface, where it was captured/);
    expect(label(container, 'Su:C2')).toMatch(/deploy the recruited Tower here/);
    expect(label(container, 'Sh:H1')).not.toMatch(/deploy/);
    // The panel's chips choose directly.
    fireEvent.click(
      within(screen.getByRole('region', { name: 'Recruit' })).getByRole('radio', { name: 'Guard, 2 (1 from the Surface, 1 from the Shadow) in reserve' }),
    );
    expect(useGameStore.getState().recruitType).toBe(Guard);

    await act(async () => {
      click(container, 'Sh:C2');
    });
    const rec = records()[0];
    expect(rec).toMatchObject({ kind: MoveKind.Recruit, to: sq('Sh:C2'), pieceType: Guard, player: BLUE });
    expect(useGameStore.getState().recruitType).toBeNull();
    // On the board the recruit is simply a Blue Guard: no mark of the side it came from.
    expect(label(container, 'Sh:C2')).toMatch(/Blue Guard/);
    expect(container.querySelector('[aria-label*="recruited from"]')).toBeNull();
    expect(within(screen.getByRole('complementary', { name: 'Moves' })).getAllByText('+G C2').length).toBeGreaterThan(0);
  }, 60_000);

  it('explains a refused square, Esc leaves recruit mode, and an empty reserve says how to fill it', () => {
    startWithReserves([[Guard], []]);
    const { container } = render(<App />);
    fireEvent.keyDown(window, { key: 'r' });
    expect(useGameStore.getState().recruitType).toBe(Guard);
    click(container, 'Su:C3');
    expect(useGameStore.getState().notice?.text).toBe(
      'Blue deploys recruits only on ranks 1 and 2 of the board where the piece was captured, never on an objective node.',
    );
    // The Guard was taken on the Surface: the Shadow is refused, with the reason.
    click(container, 'Sh:C2');
    expect(useGameStore.getState().notice?.text).toBe(
      'Your Guard was captured on the Surface, so it can only be deployed on the Surface: a recruit returns to the board where it was taken.',
    );
    expect(records()).toHaveLength(0);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(useGameStore.getState().recruitType).toBeNull();
    expect(screen.queryByRole('region', { name: 'Recruit' })).toBeNull();
    // Selecting one of your pieces also leaves recruit mode.
    fireEvent.keyDown(window, { key: 'r' });
    click(container, 'Su:B1');
    expect(useGameStore.getState()).toMatchObject({ recruitType: null, selected: sq('Su:B1') });
    cleanup();

    startWithReserves([[], [Guard]]);
    render(<App />);
    const { recruit } = powers();
    expect(recruit.getAttribute('aria-disabled')).toBe('true');
    expect(recruit.textContent).toMatch(/Capture an enemy piece to fill your reserve/);
    fireEvent.keyDown(window, { key: 'r' });
    expect(useGameStore.getState().recruitType).toBeNull();
    expect(useGameStore.getState().notice?.text).toMatch(/Your reserve is empty/);
  });
});

describe('two Wardens, one shield', () => {
  /** POSITION plus a second Blue Warden on Surface E2, a light square (the first is on Shadow A1, a dark one). */
  const TWO: Placement[] = [...POSITION, [Warden, BLUE, 'Su:E2']];

  it('the first press picks a Warden, a selected Warden raises it there, and the two share one charge', async () => {
    start(TWO);
    const { container } = render(<App />);
    expect(powers().shield.getAttribute('aria-disabled')).toBe('false');
    expect(powers().shield.textContent).toMatch(/Two Wardens: press to pick one, then again to raise/);

    // First press: nothing is played; the first Warden is selected and its zone previewed.
    fireEvent.click(powers().shield);
    expect(records()).toHaveLength(0);
    expect(useGameStore.getState().selected).toBe(sq('Sh:A1'));
    expect(useGameStore.getState().notice?.text).toBe(
      'Warden on Shadow A1 selected: raise the shield again to raise it here, or select your other Warden.',
    );
    expect(powers().shield.textContent).toMatch(/Warden on Shadow A1, once every 5 moves/);
    expect(screen.getAllByText(/this Warden or the other one can raise a shield/).length).toBeGreaterThan(0);

    // The player prefers the other Warden: select it, then W.
    click(container, 'Su:E2');
    expect(powers().shield.textContent).toMatch(/Warden on Surface E2, once every 5 moves/);
    await act(async () => {
      fireEvent.keyDown(window, { key: 'w' });
    });
    expect(records()[0].kind).toBe(MoveKind.Shield);
    expect(records()[0].from).toBe(sq('Su:E2'));
    expect(useGameStore.getState().match.position.shieldCenter).toBe(sq('Su:E2'));

    // After the AI's reply the charge is spent for both Wardens.
    await waitFor(() => expect(records().length).toBeGreaterThanOrEqual(2), { timeout: 15000 });
    expect(powers().shield.textContent).toMatch(/Recharging: ready after 4 more moves/);
    click(container, 'Sh:A1');
    fireEvent.click(powers().shield);
    expect(records().filter((r) => r.kind === MoveKind.Shield)).toHaveLength(1);
  }, 60_000);
});

describe('objective nodes and elimination', () => {
  it('Standard: four nodes, all four needed', () => {
    start();
    render(<App />);
    // Both player bars and the Nodes tab count out of four.
    expect(screen.getAllByText((_, el) => el?.tagName === 'SPAN' && el.textContent === '0/4').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/Occupy all 4 nodes at the same moment to win\. Capturing every enemy piece also wins\./)).toBeTruthy();
    expect(screen.queryByText(/need \d/)).toBeNull();
    // Each board header lists its own two nodes.
    const surface = screen.getByRole('region', { name: 'Surface board' });
    expect(within(surface).getByText('D5')).toBeTruthy();
    expect(within(surface).getByText('E4')).toBeTruthy();
    const shadow = screen.getByRole('region', { name: 'Shadow board' });
    expect(within(shadow).getByText('D4')).toBeTruthy();
    expect(within(shadow).getByText('E5')).toBeTruthy();
  });

  it('capturing the last enemy piece wins, and the game-over dialog says so', async () => {
    start([
      [Core, BLUE, 'Su:D4'],
      [Guard, BLUE, 'Sh:A1'],
      [Guard, PURPLE, 'Su:D5'],
    ]);
    const { container } = render(<App />);
    click(container, 'Su:D4');
    await act(async () => {
      click(container, 'Su:D5');
    });
    const s = useGameStore.getState();
    expect(s.match.result).toEqual({ winner: BLUE, reason: 'elimination' });
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('You won')).toBeTruthy();
    expect(within(dialog).getByText('Blue wins by capturing every enemy piece')).toBeTruthy();
    expect(within(dialog).getByText(/^Elimination\./)).toBeTruthy();
    // The winner's bar says so too.
    await waitFor(() => expect(screen.getByRole('generic', { name: 'You, Blue' }).textContent).toMatch(/Won/));
  });
});
