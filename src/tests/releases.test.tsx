// @vitest-environment jsdom
/**
 * Returning players across a rules release. A saved game keeps the rules it
 * was started with, so after the Standard rules shipped, testers who came back
 * kept resuming their old three-node game and saw no change. Now:
 *  - an unfinished game started under an older release is not resumed: a new
 *    game starts on the current rules and a note says what changed;
 *  - that is decided from the game itself (saved games carry their release),
 *    so a tab still open on an older version cannot bring an old game back;
 *  - a game under the current rules, or under a ruleset the player chose that
 *    is still played the same way, is resumed;
 *  - the note lists every change since the release the player last ran, and
 *    stays until the player closes it.
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMatch, playMove, resign, serializeMatch } from '../engine/game';
import { getLegalMoves } from '../engine/moveGeneration';
import { moveFrom, moveKind, moveTo } from '../engine/moves';
import { MoveKind } from '../types/game';
import { getVariant } from '../engine/variants';
import { RELEASE_NOTE as NOTE, RULES_RELEASE as CURRENT, releaseChanges } from '../store/gameStore';

const KEY = {
  prefs: 'realms.prefs.v1',
  current: 'realms.currentMatch.v1',
  history: 'realms.humanGames.v1',
  release: 'realms.rulesRelease',
};

/** Saved by the first public version (Original rules, three nodes) after a tester's two moves: copied from that build. */
const FIRST_VERSION_PREFS = '{"humanColor":0,"difficulty":"easy","boardView":"both"}';
const FIRST_VERSION_GAME =
  '{"version":1,"id":"ed9e4284-6e6a-41e1-b120-fce7d0447b4c","setup":{"pieces":[{"type":2,"owner":0,"square":0},{"type":1,"owner":0,"square":2},{"type":0,"owner":0,"square":5},{"type":3,"owner":0,"square":15},{"type":5,"owner":0,"square":64},{"type":1,"owner":0,"square":66},{"type":4,"owner":0,"square":69},{"type":3,"owner":0,"square":79},{"type":2,"owner":1,"square":63},{"type":1,"owner":1,"square":61},{"type":0,"owner":1,"square":58},{"type":3,"owner":1,"square":48},{"type":5,"owner":1,"square":127},{"type":1,"owner":1,"square":125},{"type":4,"owner":1,"square":122},{"type":3,"owner":1,"square":112}],"turn":0,"shieldAvailable":[true,true],"activeShield":null,"halfmoveClock":0,"rules":{"objectives":[27,28,91],"firstPlayer":0,"noProgressLimit":100,"repetitionLimit":3}},"records":[{"ply":1,"player":0,"move":3855,"kind":0,"pieceId":3,"pieceType":3,"from":15,"to":30,"captured":null,"notation":"Su L H2-G4","description":"Blue Lancer moves H2 to G4 on the Surface.","objectivesBefore":[-1,-1,-1],"objectivesAfter":[-1,-1,-1],"objectiveChanged":false,"wonGame":false,"elapsedMs":421,"thinkMs":421},{"ply":2,"player":1,"move":5424,"kind":0,"pieceId":11,"pieceType":3,"from":48,"to":42,"captured":null,"notation":"Su L A7-C6","description":"Purple Lancer moves A7 to C6 on the Surface.","objectivesBefore":[-1,-1,-1],"objectivesAfter":[-1,-1,-1],"objectiveChanged":false,"wonGame":false,"elapsedMs":894,"thinkMs":473,"evaluation":44,"searchDepth":2},{"ply":3,"player":0,"move":5790,"kind":0,"pieceId":3,"pieceType":3,"from":30,"to":45,"captured":null,"notation":"Su L G4-F6","description":"Blue Lancer moves G4 to F6 on the Surface.","objectivesBefore":[-1,-1,-1],"objectivesAfter":[-1,-1,-1],"objectiveChanged":false,"wonGame":false,"elapsedMs":1049,"thinkMs":155},{"ply":4,"player":1,"move":3498,"kind":0,"pieceId":11,"pieceType":3,"from":42,"to":27,"captured":null,"notation":"Su L C6-D4","description":"Purple Lancer moves C6 to D4 on the Surface.","objectivesBefore":[-1,-1,-1],"objectivesAfter":[1,-1,-1],"objectiveChanged":true,"wonGame":false,"elapsedMs":1511,"thinkMs":462,"evaluation":36,"searchDepth":2}],"result":null,"startedAt":1796919986258,"endedAt":null,"lastMoveAt":1796919987769}';
const prefs = (ruleset?: string) => JSON.stringify({ humanColor: 0, difficulty: 'easy', boardView: 'both', ...(ruleset ? { ruleset } : {}) });

/** Loads the store as a page load would, from whatever is in storage now. */
async function pageLoad() {
  vi.resetModules();
  return import('../store/gameStore');
}

function savedGame() {
  return JSON.parse(localStorage.getItem(KEY.current) ?? 'null');
}

/** An unfinished game under a ruleset, with one move played, as saved before games carried their release. */
function gameInProgress(ruleset: string): string {
  const m = createMatch({ rules: getVariant(ruleset).rules });
  return JSON.stringify(serializeMatch(playMove(m, getLegalMoves(m.position)[0])));
}

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe('returning players after the Standard rules release', () => {
  it('a game saved by the first public version is not resumed: a Standard game starts with a note', async () => {
    localStorage.setItem(KEY.prefs, FIRST_VERSION_PREFS);
    localStorage.setItem(KEY.current, FIRST_VERSION_GAME);
    const { useGameStore, RULES_RELEASE } = await pageLoad();
    const s = useGameStore.getState();

    expect(s.ruleset).toBe('standard');
    expect(s.match.rules.rams).toBe(true);
    expect(s.match.rules.objectives).toHaveLength(4);
    expect(s.match.records).toHaveLength(0);
    expect(s.releaseNote).toEqual({ closedOldGame: true, since: 1 });
    // No "restored" notice: nothing was restored.
    expect(s.notice).toBeNull();
    // Every visit opens on the welcome; the note waits on the play screen behind it.
    expect(s.dialog).toBe('welcome');
    expect(s.humanColor).toBe(0);
    expect(s.difficulty).toBe('easy');
    // The new game replaced the old one in storage, carrying its release; the release is recorded.
    expect(savedGame().id).toBe(s.match.id);
    expect(savedGame().rulesRelease).toBe(RULES_RELEASE);
    expect(localStorage.getItem(KEY.release)).toBe(String(RULES_RELEASE));

    // The next page load resumes the new game, with no note.
    const again = (await pageLoad()).useGameStore.getState();
    expect(again.match.id).toBe(s.match.id);
    expect(again.releaseNote).toBeNull();
    expect(again.notice).toBeNull();
  });

  it('a tab still open on an older version cannot bring its game back after the release was recorded', async () => {
    localStorage.setItem(KEY.prefs, FIRST_VERSION_PREFS);
    localStorage.setItem(KEY.current, FIRST_VERSION_GAME);
    await pageLoad();
    expect(localStorage.getItem(KEY.release)).toBe(String(CURRENT));
    // The old tab plays on and saves its three-node game again (old builds save without a release).
    localStorage.setItem(KEY.current, FIRST_VERSION_GAME);
    const s = (await pageLoad()).useGameStore.getState();
    expect(s.match.rules.rams).toBe(true);
    expect(s.match.records).toHaveLength(0);
    expect(s.releaseNote).toEqual({ closedOldGame: true, since: 1 });
    expect(savedGame().rulesRelease).toBe(CURRENT);
  });

  it('a first-version player who never chose settings gets the note too, behind the welcome', async () => {
    // Closing the first-visit dialog in the first version saved the game but no settings.
    localStorage.setItem(KEY.current, FIRST_VERSION_GAME);
    const s = (await pageLoad()).useGameStore.getState();
    expect(s.dialog).toBe('welcome');
    expect(s.releaseNote).toEqual({ closedOldGame: true, since: 1 });
    expect(s.match.rules.rams).toBe(true);
  });

  it('a finished game from the first version: the note, a new game, and the history kept', async () => {
    localStorage.setItem(KEY.prefs, FIRST_VERSION_PREFS);
    localStorage.setItem(KEY.current, JSON.stringify({ ...JSON.parse(FIRST_VERSION_GAME), result: { winner: 1, reason: 'resignation' } }));
    localStorage.setItem(KEY.history, JSON.stringify([{ id: 'earlier-game' }]));
    const s = (await pageLoad()).useGameStore.getState();
    expect(s.releaseNote).toEqual({ closedOldGame: false, since: 1 });
    expect(s.match.rules.rams).toBe(true);
    expect(s.completedGames.map((g) => g.id)).toEqual(['earlier-game']);
  });

  it('a Standard game on the current formation saved before games carried their release is resumed, without a note', async () => {
    localStorage.setItem(KEY.release, String(CURRENT));
    localStorage.setItem(KEY.prefs, prefs('standard'));
    const game = gameInProgress('standard');
    localStorage.setItem(KEY.current, game);
    const { useGameStore, RULES_RELEASE } = await pageLoad();
    const s = useGameStore.getState();
    expect(s.match.id).toBe(JSON.parse(game).id);
    expect(s.match.records).toHaveLength(1);
    expect(s.notice?.text).toBe('Your unfinished game was restored.');
    expect(s.releaseNote).toBeNull();
    expect(localStorage.getItem(KEY.release)).toBe(String(RULES_RELEASE));
  });

  it('a game on the first Standard layout is replaced by one on the current Standard rules, with a note on what changed since', async () => {
    // Saved by the Standard release: the brief's squares plus Rams, one Warden each, stamped with release 2.
    localStorage.setItem(KEY.release, '2');
    localStorage.setItem(KEY.prefs, prefs('standard'));
    localStorage.setItem(KEY.current, JSON.stringify({ ...JSON.parse(gameInProgress('standard-first')), rulesRelease: 2 }));
    const s = (await pageLoad()).useGameStore.getState();
    expect(s.match.records).toHaveLength(0);
    expect(s.match.rules.formation).toBe('standard');
    expect(s.releaseNote).toEqual({ closedOldGame: true, since: 2 });
    // Every change since release 2: the formation, recruitment, recharging abilities and one ruleset, then recruits returning to their board.
    expect(releaseChanges(2)).toEqual([...NOTE.changes[3], ...NOTE.changes[4], ...NOTE.changes[5], ...NOTE.changes[6]]);
    expect(savedGame().rulesRelease).toBe(CURRENT);
  });

  it('a Standard game from before recruitment is replaced, and the note lists what came since', async () => {
    localStorage.setItem(KEY.release, '3');
    localStorage.setItem(KEY.prefs, prefs('standard'));
    localStorage.setItem(KEY.current, JSON.stringify({ ...JSON.parse(gameInProgress('standard-norecruit')), rulesRelease: 3 }));
    const s = (await pageLoad()).useGameStore.getState();
    expect(s.match.records).toHaveLength(0);
    expect(s.match.rules.recruitment).toBeDefined();
    expect(s.releaseNote).toEqual({ closedOldGame: true, since: 3 });
    expect(releaseChanges(3)).toEqual([...NOTE.changes[4], ...NOTE.changes[5], ...NOTE.changes[6]]);
  });

  it('a Standard game from before recharging abilities is replaced, and the note lists what came since', async () => {
    localStorage.setItem(KEY.release, '4');
    localStorage.setItem(KEY.prefs, prefs('standard'));
    localStorage.setItem(KEY.current, JSON.stringify({ ...JSON.parse(gameInProgress('standard-no-recharge')), rulesRelease: 4 }));
    const s = (await pageLoad()).useGameStore.getState();
    expect(s.match.records).toHaveLength(0);
    expect(s.match.rules.abilityCooldown).toBe(5);
    expect(s.releaseNote).toEqual({ closedOldGame: true, since: 4 });
    expect(releaseChanges(4)).toEqual([...NOTE.changes[5], ...NOTE.changes[6]]);
  });

  it('a game where recruits could go on either board is replaced, and the note gives the new rule only', async () => {
    localStorage.setItem(KEY.release, '5');
    localStorage.setItem(KEY.prefs, prefs('standard'));
    localStorage.setItem(KEY.current, JSON.stringify({ ...JSON.parse(gameInProgress('standard-any-board')), rulesRelease: 5 }));
    const s = (await pageLoad()).useGameStore.getState();
    expect(s.match.records).toHaveLength(0);
    expect(s.match.rules.recruitment?.sameBoard).toBe(true);
    expect(s.releaseNote).toEqual({ closedOldGame: true, since: 5 });
    expect(releaseChanges(5)).toEqual([...NOTE.changes[6]]);
    expect(NOTE.changes[6].join(' ')).toMatch(/returns to the board it was captured on/);
  });

  it('an Original-rules game the player chose earlier is replaced by a Standard game: the Original rules are retired', async () => {
    // The Standard build (before release records) saved the choice in the settings.
    localStorage.setItem(KEY.prefs, prefs('official'));
    const game = gameInProgress('official');
    localStorage.setItem(KEY.current, game);
    const s = (await pageLoad()).useGameStore.getState();
    expect(s.match.id).not.toBe(JSON.parse(game).id);
    expect(s.ruleset).toBe('standard');
    expect(s.match.rules.abilityCooldown).toBe(5);
    expect(s.releaseNote).toEqual({ closedOldGame: true, since: 2 });
    // The next load resumes the new game, without the note.
    const again = (await pageLoad()).useGameStore.getState();
    expect(again.match.id).toBe(s.match.id);
    expect(again.releaseNote).toBeNull();
  });

  it('a game carrying the current release is resumed whatever its rules; one carrying an older release is not', async () => {
    localStorage.setItem(KEY.release, String(CURRENT));
    localStorage.setItem(KEY.prefs, prefs('standard'));
    localStorage.setItem(KEY.current, JSON.stringify({ ...JSON.parse(FIRST_VERSION_GAME), rulesRelease: CURRENT }));
    let s = (await pageLoad()).useGameStore.getState();
    expect(s.match.records).toHaveLength(4);
    expect(s.releaseNote).toBeNull();

    localStorage.setItem(KEY.current, JSON.stringify({ ...JSON.parse(gameInProgress('standard')), rulesRelease: 1 }));
    s = (await pageLoad()).useGameStore.getState();
    expect(s.match.records).toHaveLength(0);
    expect(s.releaseNote).toEqual({ closedOldGame: true, since: 1 });
  });

  it('games are saved with their release as they are played', async () => {
    const { useGameStore, RULES_RELEASE } = await pageLoad();
    useGameStore.getState().newGame({ humanColor: 0, difficulty: 'easy' });
    expect(savedGame().rulesRelease).toBe(RULES_RELEASE);
    expect(savedGame().id).toBe(useGameStore.getState().match.id);
  });

  it('a first visit: no note, the welcome opens, and the release is recorded', async () => {
    const { useGameStore, RULES_RELEASE } = await pageLoad();
    const s = useGameStore.getState();
    expect(s.releaseNote).toBeNull();
    expect(s.notice).toBeNull();
    expect(s.dialog).toBe('welcome');
    expect(s.ruleset).toBe('standard');
    expect(localStorage.getItem(KEY.release)).toBe(String(RULES_RELEASE));
  });

  it('unreadable saved data counts as an older release and is replaced', async () => {
    localStorage.setItem(KEY.prefs, FIRST_VERSION_PREFS);
    localStorage.setItem(KEY.current, '{"version":1,"setup":"garbage","records":[]}');
    localStorage.setItem(KEY.release, '"two"');
    const s = (await pageLoad()).useGameStore.getState();
    expect(s.match.rules.rams).toBe(true);
    expect(s.releaseNote).not.toBeNull();
    expect(savedGame().rulesRelease).toBe(CURRENT);
  });

  it('saved rules that cannot be read never stop the game from starting', async () => {
    localStorage.setItem(KEY.prefs, prefs('official'));
    const broken = JSON.parse(FIRST_VERSION_GAME);
    broken.setup.rules.objectives = 5;
    localStorage.setItem(KEY.current, JSON.stringify(broken));
    const s = (await pageLoad()).useGameStore.getState();
    expect(s.match.records).toHaveLength(0);
    expect(s.releaseNote).toEqual({ closedOldGame: true, since: 1 });
    for (const value of ['5', '"text"', '[1,2]', '{"version":1,"setup":{"rules":"x"}}']) {
      localStorage.setItem(KEY.current, value);
      const t = (await pageLoad()).useGameStore.getState();
      expect(t.match.result).toBeNull();
    }
  });

  it('a finished Standard game in storage: a fresh game, no note, no notice', async () => {
    localStorage.setItem(KEY.release, String(CURRENT));
    localStorage.setItem(KEY.prefs, prefs('standard'));
    const m = createMatch({ rules: getVariant('standard').rules });
    localStorage.setItem(KEY.current, JSON.stringify({ ...serializeMatch(resign(m, 0)), rulesRelease: CURRENT }));
    const s = (await pageLoad()).useGameStore.getState();
    expect(s.match.result).toBeNull();
    expect(s.match.id).not.toBe(m.id);
    expect(s.releaseNote).toBeNull();
    expect(s.notice).toBeNull();
  });

  it('a newer release recorded by a later version is not turned back', async () => {
    localStorage.setItem(KEY.release, String(CURRENT + 1));
    localStorage.setItem(KEY.prefs, prefs('standard'));
    await pageLoad();
    expect(localStorage.getItem(KEY.release)).toBe(String(CURRENT + 1));
  });
});

describe('the note on the play screen', () => {
  it('lists the changes, survives play, and closes with Got it', async () => {
    localStorage.setItem(KEY.prefs, FIRST_VERSION_PREFS);
    localStorage.setItem(KEY.current, FIRST_VERSION_GAME);
    vi.resetModules();
    const { useGameStore, RELEASE_NOTE, RELEASE_NOTE_CLOSED_GAME } = await import('../store/gameStore');
    const { default: App } = await import('../App');
    useGameStore.getState().updateSettings({ aiMoveDelayMs: 0, animations: false });
    const { container } = render(<App />);

    // A first-version player is told about every release since: the Standard rules and the new formation.
    const note = screen.getByRole('region', { name: RELEASE_NOTE.title });
    for (const change of [...RELEASE_NOTE.changes[2], ...RELEASE_NOTE.changes[3]]) expect(note.textContent).toContain(change);
    expect(note.textContent).toContain(RELEASE_NOTE_CLOSED_GAME);

    // Selecting a piece and playing a move do not clear it (they clear ordinary notices).
    const first = getLegalMoves(useGameStore.getState().match.position).find((mv) => moveKind(mv) === MoveKind.Normal)!;
    fireEvent.click(container.querySelector(`button[data-square="${moveFrom(first)}"]`)!);
    fireEvent.click(container.querySelector(`button[data-square="${moveTo(first)}"]`)!);
    await waitFor(() => expect(useGameStore.getState().match.records.length).toBeGreaterThanOrEqual(1));
    expect(screen.getByRole('region', { name: RELEASE_NOTE.title })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
    expect(screen.queryByRole('region', { name: RELEASE_NOTE.title })).toBeNull();
    expect(useGameStore.getState().releaseNote).toBeNull();
  });

  it('Read the rules closes the note and opens the Rules page', async () => {
    localStorage.setItem(KEY.prefs, FIRST_VERSION_PREFS);
    localStorage.setItem(KEY.current, FIRST_VERSION_GAME);
    vi.resetModules();
    const { useGameStore } = await import('../store/gameStore');
    const { default: App } = await import('../App');
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Read the rules' }));
    expect(useGameStore.getState().page).toBe('rules');
    expect(useGameStore.getState().releaseNote).toBeNull();
  });
});
