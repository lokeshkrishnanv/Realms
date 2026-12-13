# Realms: Strategy Reimagined

## ▶ Play now: [play-realms.vercel.app](https://play-realms.vercel.app)

Nothing to install and no account: open **https://play-realms.vercel.app**, press **Start a new game**, choose your colour, the AI's strength and the time for each player, and play in your browser, on a computer or a phone.

---

Realms is a two-player strategy game played across two linked 8 × 8 boards, the **Surface** and the **Shadow**. You win by occupying all four objective nodes (two on each board) at the same moment, or by capturing every enemy piece. Captured pieces can be recruited to your side, and the special abilities recharge every five moves.

This repository is a complete, playable prototype:
- Matches against a search-based AI.
- Flat, readable 2D pieces on physical-looking boards by default, and sculpted 3D pieces as an option.
- Analysis of every human game.
- A lab that runs hundreds of AI-vs-AI games to measure balance.

**Purpose:** decide whether Realms deserves a competitive multiplayer platform. Online play, accounts and ratings are out of scope.

---

## Quick start

You need **Node.js 20 or newer** (developed on Node 26) and npm.

```bash
npm install
npm run dev
```

Open the URL Vite prints (normally <http://localhost:5173>). Every visit opens on the welcome; **Start a new game** asks for:
- your colour (Blue moves first)
- the AI difficulty
- the time for each player

Choose them and start playing.

| Script | What it does |
| --- | --- |
| `npm run dev` | Start the dev server |
| `npm run build` | Type-check, then build the production bundle into `dist/` |
| `npm run preview` | Serve the production build |
| `npm test` | Run every automated test (Vitest) |
| `npm run typecheck` | TypeScript only |
| `npm run simulate -- --matches 100 --blue hard --purple hard` | AI-vs-AI balance run from the command line, using every CPU core |
| `npm run tune -- --iterations 150` | Self-play training of the AI's evaluation weights (SPSA) |
| `npx tsx scripts/design-lab.ts --suite placement` | Balance and skill-depth experiments (see `docs/design-report.md`) |
| `npx tsx scripts/bench.ts` | Move-generation perft counts and AI speed |
| `npx tsx scripts/setup-search.ts --stage screen` | The starting-formation search (screen, confirm, validate; see `docs/design-report.md`, section 9) |

### Deployment

The game is hosted on Vercel: **https://play-realms.vercel.app** (Vercel project `realms`).

- **What runs where:** it is a static site with no server or database. Every game runs in the player's browser, including the AI and the Test Lab, and is saved in that browser only.
- **Visitor counts:** Vercel Web Analytics (`@vercel/analytics`, enabled in the Vercel project) counts page views on the deployed site only, without cookies. Its script and data stay on the site's own address, so the security policy needs no exception. The in-app pages are reported as `/`, `/rules`, `/analysis` and `/test-lab`, so the dashboard shows how many testers open each one. Nothing about the games themselves is sent.
- **To redeploy** from this folder: `npx vercel@latest deploy --prod --yes`. Vercel runs `npm ci` and `npm run build` itself, using `vercel.json`.
- **Security headers** (`vercel.json`):
  - a strict Content Security Policy: only the site's own scripts can run, and the game cannot be embedded in other pages
  - `nosniff`, a referrer policy, and camera, microphone and location disabled
  - long-lived caching for the hashed build files
  - `index.html` therefore has no inline scripts: the startup scripts live in `public/boot-*.js`.
- **Updates reach testers who already have the game open or saved:**
  - Every build writes `version.json`, naming its main script. That file name is a hash of the content, so it changes exactly when the app's files do, and a redeploy of unchanged code changes nothing. An open tab compares it with the script it runs: once when the page starts, when the player comes back to the tab, every ten minutes while it is in view, when the connection returns, and when a part of the app fails to load. When a newer version is deployed it offers **Reload** (`src/app/updates.ts`). A part that cannot be loaded says why: a new version, or no connection.
  - A saved unfinished game keeps the rules it was started with, and saved games record the rules release they belong to. **When the rules change, bump `RULES_RELEASE` and rewrite `RELEASE_NOTE` in `src/store/gameStore.ts`.** On their next visit, returning players get a new game on the new rules and a note listing what changed, which stays until they close it. A game an older version saves later, from a tab that is still open, is replaced the same way.
- **If something breaks for a tester:**
  - A crash shows a recovery screen with **Reload**, **Copy error details** (to paste into a bug report) and **Reset saved data**.
  - The loading screen offers the same options if the game cannot start.

---

## Rules

The **Rules** page in the app is the full manual. It explains every piece with diagrams generated by the engine.

Realms has **one ruleset, Standard** (rules release 6). The Original rules of the brief, "any three nodes" and every Test Lab experiment are retired: they are no longer played or tested, and their names are kept only to label games and Test Lab runs saved under them.

| Rule | Standard |
| --- | --- |
| Objective nodes | 4: Surface D5, E4 and Shadow D4, E5 |
| To win | occupy **all four** at once, or capture every enemy piece on the boards |
| Pieces per side | 11: the brief's 8 + **a second Warden** + **two Rams** |
| Starting position | the **Standard formation**: each board's pieces side by side on the back rank |
| Crossing boards | the Shifter, and any piece next to its own Shifter (the **Shifter gate**) |
| Captured pieces | go into the capturer's **reserve**, to be **recruited** on the board where they were captured |
| Abilities | a shift (the Shifter's or through the gate), raising the shield and a Ram's push each **recharge**: once every **five** of a player's moves |
| Draw counter resets on | a capture |

**Recharging abilities** (rules release 5):
- After a player shifts, raises the shield or pushes, that ability can be used again on their fifth move after it; every action counts as a move, recruiting and passing included.
- Each ability recharges on its own and for each player. All shifts share one recharge (the Shifter's own and those through its gate), both Rams share the push, both Wardens share the shield. Recruiting does not recharge.
- The shield is no longer once per match: it recharges like the others.
- The buttons say how many moves an ability still needs ("Recharging: ready after 3 more moves"), and the engine explains a refused move the same way. The waits are part of the position (hash and repetition) and survive undo, saved games and replays.
- The number is the rules' `abilityCooldown` option (`STANDARD_ABILITY_COOLDOWN` in `src/engine/variants.ts`).

**The Standard formation** (rules release 3). Blue's back rank; Purple's is the same turned 180°, like the nodes, so both sides face exactly the same position:

| | A | B | C | D | E | F | G | H |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Surface rank 1 | | Core | Lancer | Guard | Tower | Warden | Ram | |
| Shadow rank 1 | | | Shifter | Lancer | Warden | Guard | Ram | |

- **Two Wardens a side.** A Warden moves diagonally, so it never changes square colour. The Surface Warden (F1) stands on a light square, the colour of both Surface nodes, and the Shadow Warden (E1) on a dark square, the colour of both Shadow nodes, so each can occupy the nodes of its board. They share **one** shield: either can raise it, and it recharges in five moves.
- **Chosen by simulation.** 48 compact formations (no checkerboard spacing) were tried in engine self-play; this is the one that stayed even at both AI strengths and under both versions of Standard then played. See *Why Standard exists* below and `docs/design-report.md`, section 9.

**The Ram** (new piece, two per side, starting on Surface G1 and Shadow G1 for Blue, Surface B8 and Shadow B8 for Purple):
- **Movement:** it moves one square in any direction.
- **Push:** instead of moving, it pushes an adjacent enemy piece one square straight back into an empty square. A push never captures and cannot move a shielded piece.

**Recruitment** (rules release 4):
- Every enemy piece you capture goes into **your reserve** (shown in your bar, by type and count).
- **Recruiting is a whole turn:** instead of moving, deploy one reserve piece on an empty square of your **first two ranks** (Blue ranks 1-2, Purple ranks 7-8), never on an objective node. It joins your army with its own type and movement and can act from your next turn.
- **A recruit returns to the board it was captured on** (rules release 6): a piece taken on the Shadow is deployed only on the Shadow, one taken on the Surface only on the Surface. What counts is where the piece stood when it was captured. This keeps the Shifter the only way to move strength between the boards. The reserve remembers where each piece was taken (`Position.capturedOn`, `reserveShadow`, `reserveOn()`); the play screen tags each reserve piece *Su* or *Sh*, marks only the squares on its board and explains a refused square. The rule is the `sameBoard` recruitment option; the release-5 version (either board) is the retired ruleset `standard-any-board`.
- A recruit counts as yours everywhere (nodes, elimination, the shield, the gate); captured again, it goes into the other reserve. A recruited piece looks like any other piece of its new side.
- Unchanged: elimination still means capturing every piece **on the boards** (a reserve does not save a side), and recruiting does not reset the draw counter.
- The adjustable parts (zone depth, nodes, recruitable types, `once`, `sameBoard`) live in `src/engine/recruitment.ts` and the rules' `recruitment` option.
- **Measured (see `docs/design-report.md`, section 10):** as specified, pieces never leave the game and every capture resets the draw counter, so 59% of engine games were still going at the 400-half-move test cap. Against the Medium AI the sides stay level (Blue 17.7%, Purple 18.2%, 1,000 games); against the Hard AI Blue won more (21.3% to 9.3%, 150 games, outside the margin). The rule option "recruits change sides once" (a recruit captured again leaves the game; `recruitment: { once: true }`, measured but not chosen) keeps games even and finite at both levels: Medium Blue 26.9%, Purple 25.7%, draws 47.4%, 6.8% at the cap; Hard 27.3% to 24.7%.

**Why Standard exists.** After playing, the designer asked for:
- a Shadow board that matters as much as the Surface (it held only one node)
- armies that cannot get stuck on one board (only the Shifter could cross)
- a win for capturing every enemy piece
- four nodes with all four needed, plus a new piece type
- later: a second Warden on the other square colour, and a starting position with equal chances that does not look like a draughts board

The measured trade-off, from engine-vs-engine games (Medium against Medium, 120 games per ruleset, first layout):
- Requiring all four nodes is very drawish: 85.0% of games are drawn (Blue 7.5%, Purple 7.5%).
- The "any three" version is the most decisive and balanced measured: Blue 44.2%, Purple 39.2%, draws 16.7%.
- Engines draw far more often than people, so real games decide how drawish "all four" really is.

The Standard formation, measured on fresh games that played no part in choosing it (Blue's score counts a draw as half a win; 50% means both sides win equally often):

| Test | Games | Blue | Purple | Draw | Blue's score |
| --- | --- | --- | --- | --- | --- |
| Medium AI, all four nodes | 1,000 | 9.9% | 10.3% | 79.8% | 49.8% ± 1.4 |
| Hard AI, all four nodes | 400 | 8.8% | 7.8% | 83.5% | 50.5% ± 2.0 |
| Medium AI, any three nodes | 400 | 47.8% | 43.5% | 8.8% | 52.1% ± 4.7 |

Every result is within its margin of an even game. The formation that first looked best (row-7) was even against the Medium AI only (Blue 57.5% to 34.8% under "any three"), so it was dropped. 17,040 engine games in all; details in `docs/design-report.md`, section 9.

Both were playable until rules release 5, when Standard with all four nodes became the only ruleset.

**Why Balanced existed before.** The brief's own layout is badly one-sided: Blue won 78.3% of engine games (Hard against Hard) and Purple 0.8%, because all three nodes sit one rank closer to Blue. The earlier Balanced ruleset (Surface D4, D5 and Shadow D5, with the capture-only counter) fixed that. It is retired.

**The full evidence is in [`docs/design-report.md`](docs/design-report.md).** It covers:
- every hypothesis tested, including the ones rejected
- the skill-depth ladder and each piece's measured value
- section 8: the Standard rules, the Shifter gate and the Ram

### Documented interpretations of the brief

1. "Objective change" means a change in which player, or nobody, occupies a node.
2. The "identical complete position" for threefold repetition means piece placement, side to move, each player's remaining shield charge and any active shield.
3. A player with no legal action must **pass**. If neither player can act, the game is drawn.
4. The shield covers the Warden's square and its eight neighbours on the Warden's board when raised. Under Standard each player has two Wardens but still one shield charge: either Warden can raise it. It protects pieces, not squares: they cannot be captured, nor pushed by a Ram. It expires as soon as the opponent completes their next action.
5. Under the brief, only the Shifter can change dimension; under Standard, the Shifter gate also lets a piece next to its own Shifter cross. A shift never captures.
6. Blue always moves first in real games. The Test Lab can swap the first player for experiments.
7. A completed node set wins before any draw rule is checked. Capturing every enemy piece also wins (elimination), under every ruleset; the brief did not cover this.
8. Draw offers go both ways:
   - The AI accepts yours when it is worse, when it can no longer win, or when the position is level after 30 half-moves.
   - The AI offers its own when neither side can win, or after a long level stalemate.
9. The brief's material values are scaled so they are comparable with the +120 per node.
10. Recruitment (Standard): the complete position includes both reserves; a player who can recruit never has to pass; reserve pieces do not count for elimination; recruiting is not a capture, so it does not reset the capture-only draw counter.

---

## The app

| Page | What it is |
| --- | --- |
| **Play** | You against the AI on both boards at once (or one board with a preview of the other), laid out like a chess site. See the details below. |
| **Rules** | The illustrated manual. |
| **Analysis** | Every human-vs-AI game. See the details below. |
| **Test Lab** | AI-vs-AI balance testing in parallel Web Workers. See the details below. |

**Play page:**
- **Welcome:** every visit opens on a welcome dialog: the Realms name, what the game is, both boards in their starting position and three lines on winning, crossing and recruiting, appearing one after another; then **Start a new game** fades in at the bottom centre and opens the new-game choices (colour and difficulty). A player with an unfinished game also gets *Continue your unfinished game*. The welcome cannot be dismissed otherwise, and with animations off (or reduced motion) everything appears at once.
- **Clocks** (`src/engine/clock.ts`): every game started from the New game dialog is timed. The dialog offers 1, 3, 5 or 10 minutes **for each player**, or a custom time in minutes and seconds (15 s to 3 hours, checked as you type, with a preview); *Start game* stays disabled until a valid time is chosen, and the choice is remembered for the next game.
  - Each player's clock sits in their bar and runs only on their turn: Blue's starts when the game starts (Blue moves first). Every turn-consuming action (move, capture, shift, gate crossing, push, shield, recruit, pass) stops the mover's clock and starts the opponent's; a refused action changes nothing. The running clock is outlined in brass; under 20 s (a quarter of the time in short games) it turns red and pulses. It reads `M:SS` from a minute up and `SS.t` (tenths) below.
  - Time is always measured from timestamps, never counted in ticks: the clock is `{ remaining, running, since }` and the time left is `remaining - (now - since)`. A timer set for the exact moment the running clock reaches zero ends the game; every action also checks the clocks first, so a late timer (busy or background tab) never gives anyone extra time.
  - At zero the player loses **on time** ("Blue wins on time"); if the side whose clock was still running could no longer win at all (no way onto the nodes, no way to capture every piece), it is a draw instead. Both clocks stop for every ending, and nothing can be played or planned after it.
  - The AI thinks on its own clock: at most a thirtieth of the time it has left (`aiTimeBudget`), and its usual pause before moving shrinks with it.
  - Undo keeps the time already used and starts the clock of whoever is to move. A saved game keeps its clocks; reopened, they are paused until you *Continue your unfinished game*. Games from before clocks are untimed.
- **Planned moves** (`src/engine/premove.ts`; known elsewhere as premoves): during the AI's turn you can select one of your pieces and a square, drag it, or use a power (Shift, Raise shield, Push, Recruit). The action is planned, not played:
  - It is checked against the position as it will be on your turn if the AI did nothing (the current one with the turn passed), so recharging abilities, the reserve and the same-board rule all apply; an opponent's piece or an impossible move is refused with the engine's reason.
  - It is drawn with a dashed brass outline on the piece's square and where it lands, joined by a dashed arrow on the same board (on the 3D board, tinted squares and rings), and shown under the powers with *Cancel*. One plan at a time: a new one replaces it; *Cancel* or `Esc` (with nothing selected) drops it.
  - When the AI has moved and the game goes on, the plan is checked again, in full, against the real position: the piece must still be there and still be yours, and the engine must accept the move. If so, **0.1 s is taken from your clock** and the move is played through the engine like any other (marked as planned in the record, with a brief brass ring where it lands); if the 0.1 s empties your clock, you lose on time and it is not played. If not, it is cancelled, free of charge, with the reason ("Planned move cancelled: your Tower on Surface A1 was captured.").
  - Plans live in the store and go through `planPremove` / `executePremove`, which only use validation and `playMove`: nothing touches the board directly.
- **Layout:**
  - The move list runs down the left of the boards.
  - The opponent's bar is above the boards and yours below.
  - The right rail holds match status, actions, the objective nodes and the AI's thinking. No evaluation of the position is shown anywhere in the app.
  - On phones and narrow tablets the moves become one line above the board.
- **Moving pieces:** click or drag-and-drop. Legal squares are marked, captures ringed, shift targets highlighted and a Ram's pushes marked with arrows, and illegal moves are explained.
- **Special powers:** four large buttons under the boards. Shift, Raise shield and Push recharge (once every five of your moves) and say how many moves they still need.
  - **Shift** moves the Shifter to the same square on the other board. Under Standard, when the selected piece stands next to its own Shifter, it sends that piece through the Shifter gate instead.
  - **Raise shield** activates the once-per-match shield around the selected Warden. Under Standard, with two Wardens and neither selected, the first press selects one and the second raises it there; clicking the other Warden picks that one instead.
  - **Push** selects a Ram that can push and marks its pushes on the boards; press it again for the other Ram. Then click an arrow (or drag the Ram onto it) to push.
  - **Recruit** enters recruit mode with a piece from your reserve (press again for the next type; or click the piece in your reserve): its deployment squares are marked with a brass plus on both boards, pointing at one shows the piece there, and a click deploys it. The panel under the buttons shows the reserve, the piece as it will join your army, a board switch and Cancel (`Esc`). A new recruit rises onto its square in a ring that turns from its old colour to its new one.
  - Each button says what it will do, or why it can't be used yet (for example "Surface F1 is occupied").
  - Pointing at a button previews its effect on the boards.
- **Other actions:** undo, draw offers in both directions and resign.
- **Game over:** a box says *You won*, *You lost* or *Draw*, with two buttons: **Rematch** opens the new-game choices (colour and difficulty) and **Analyse** opens the game review.
- **Game review** (`src/components/GameReview`): both boards at any half-move. Step with the buttons and slider under the boards, the move list, or `←` `→` `Home` `End`; `Esc` closes the review. Opened from the game-over box or from **Analyse**, which replaces **Undo** in the match panel once the game is over. No evaluation of the position is shown, here or anywhere else.
- **Saving:** the game autosaves and resumes after a reload.

**Analysis page:**
- **Records:** moves, duration, captures and node changes, time spent holding each node, shifts (including gate crossings), Ram pushes and shields. Each game is read under its own ruleset, so a Standard game shows four nodes and an Original-rules game three.
- **Charts:** the node-control timeline.
- **Boards:** a stepper through every position, plus your record by difficulty, colour and (when you have played more than one) ruleset.
- **Export:** each game as JSON, with its ruleset.

**Test Lab page:**
- **Setup:** batches of up to 1,000 games under the Standard rules, with per-side difficulty, first player, search budget, opening variety and length cap. Runs saved under retired rulesets still open, labelled "retired"; their settings are run again under Standard.
- **Results:** a balance report: outcomes and how matches ended (elimination included), node control, captures by piece type, abilities (shifts, gate crossings, Ram pushes, shields), pieces left, and **recruitment** (recruitments per match and by type, the share of matches with one, and how matches with and without one ended, with their length).
- **Export and replay:** CSV/JSON export (the CSV has one column per piece type and one pair per node, named by square), run history, an *Ending* filter in the match table, and a spectator mode. Results are kept separate from your own games.
- **Saved settings** live under `realms.labConfig.v2`. Settings saved under the old key on Balanced, the previous default, open on Standard; every other saved choice is kept.

Keyboard shortcuts:
- `1`, `2`, `3`: show the Surface board, the Shadow board, or both
- `Esc`: deselect
- `S`: shift: the selected piece through its Shifter gate when it can cross now, otherwise the Shifter
- `W`: raise the shield (with two Wardens: the first press picks one, the second raises it)
- `P`: select a Ram that can push (press again for the other Ram)
- `R`: recruit: pick a piece from your reserve (press again for the next type), then click a marked square
- `U`: undo
- `N`: new game
- `?`: rules
- `Tab` and arrow keys: move between squares; `Enter` selects and moves

---

## Visual design

The art direction is that of a physical strategy set: a quiet, typographic interface around boards and pieces that carry the colour.

- **Pieces.** A flat 2D set (`src/pieces/flatSet.ts`, drawn by `src/pieces/PieceArt.tsx`) is used on the default board and everywhere else. Like a good online chess set, it uses solid fills and one crisp outline, with no shading, gradients or shadows. Every piece stands on the same two-tier plinth (widest under the Core, narrowest under the Guard) and the same baseline, and its head alone identifies it, down to the 22 px captured-piece lists:
  - **Core:** the tallest piece: a crown whose two points flank a large gem.
  - **Guard:** the shortest and plainest: a domed helm with a T-shaped visor.
  - **Tower:** a beacon: a steep roof over a lantern room with one lit window.
  - **Lancer:** the one asymmetric piece: a forward-leaning lance with a swallowtail pennant.
  - **Shifter:** an orb inside a tilted ring.
  - **Warden:** a hooded sentinel behind a broad shield.
  - **Ram:** the pusher: a ram's head, its long cobalt or amethyst face between two thick curled horns of brass or silver, the muzzle resting on the collar.

  **Blue** is the light side: porcelain, cobalt and brass in a dark-navy outline. **Purple** is the dark side: aubergine, amethyst and silver with a pale lilac rim. The teams differ in lightness as well as hue, so they also separate in greyscale, and every piece stays clear on all four board squares. A piece protected by an active shield carries a small brass or silver shield badge. Open the dev server with `?gallery` to see the whole set at every board and interface size, its states and the 3D models.

  The optional **3D board** keeps seven sculpted models with the same motifs (`src/pieces/design.ts`; procedural three.js geometry with physically based materials in `src/pieces/three`).
- **The 2D board** (`src/components/Board`) is the default:
  - **Look:** flat stone squares in a wooden frame, brass objective inlays, and coordinates on the edge squares.
  - **Markers:** dots for moves, rings for captures, a brass ring for the shift destination, an arrow in a soft disc where a Ram's push would drive an enemy piece (with a small chevron on that piece), and the shield zone tinted in the owner's colour.
  - **Piece cards:** hover over a piece, or focus it with the keyboard, to see how it moves and what it can do.
- **The 3D board** (*Settings → Board → 3D*; React Three Fiber, `src/components/Board3D`):
  - **Materials:** procedural stone squares, wooden frames with engraved coordinates, brass objective inlays, contact shadows and studio lighting.
  - **Motion:** pieces glide between squares, Lancers arc over, selected pieces lift, and pieces settle on landing.
  - **Ability effects:** captured pieces sink away, Shifters phase between boards, and the shield raises a translucent dome.
  - **Hidden destinations:** with the angled camera a piece covers part of the square behind it, often its own forward move. Those destination markers are drawn over the covering piece, and a tap there plays that move.
  - **Piece cards:** hover over a piece, or move keyboard focus to one, to see how it moves and what it can do. Screen readers get the same text from the board's square descriptions.
  - **Reduced motion:** with the system's reduced-motion setting, or *Settings → Animations* off, pieces snap into place and the decorative effects are skipped.
  - **Cost:**
    - Rendering is on demand, so an idle board costs nothing.
    - A piece is about 17,000 indexed triangles, and geometry and materials are shared by every piece and both boards.
    - Both are released a few seconds after the last 3D board closes.
  - **Fallback:** without WebGL the 2D board is used, and three.js is only downloaded when the 3D board is chosen.
- **Design system.** Semantic colour tokens for the **dark and light themes** (`src/index.css`) and shared primitives (`src/components/ui`):
  - **Typefaces:** Fraunces for display, IBM Plex Sans for interface text, IBM Plex Mono for notation.
  - **Primitives:** buttons with hover, pressed, disabled and loading states; accessible modals with focus trapping and enter/exit motion; tooltips; skeletons.
- **Brand.**
  - **Logo:** two offset boards with a brass node where they meet, used in the top bar and the loader.
  - **Favicon and app icons:** the game's Blue Shifter, the piece that crosses between the two boards, drawn from the same flat art as the board. The favicon is an SVG with PNG fallbacks; the home-screen icons place it on the charcoal background. There is also a web manifest.
  - **Link previews:** Open Graph and Twitter cards, with a preview image rendered from the real board.
  - **Page title:** *Realms — Strategy Reimagined*.
- **Loading.**
  - **Loader:** a branded loader whose two boards slide into alignment. It tracks real milestones (app mounted, typefaces loaded, first board rendered) with no artificial delay, and has timeout and error fallbacks.
  - **Lazy loading:** secondary pages load lazily behind skeletons; the 3D engine loads only when the 3D board is chosen, behind a board-shaped skeleton.

---

## Architecture

```
src/
  types/game.ts        shared, framework-free type model
  engine/              the authoritative rules engine (no React, no DOM)
    gameState.ts       Position: typed arrays, make/unmake, Zobrist hash, history
    moveGeneration.ts  the ONLY source of legal moves
    validation.ts      validation with human-readable explanations
    victory.ts         objective control, wins, draws, win capability
    abilities.ts, captures.ts, notation.ts, board.ts, moves.ts
    game.ts            immutable match layer (records, results, undo, serialisation)
    evaluation.ts, ai.ts, tunedWeights.ts   the AI
    analysis.ts, simulation.ts, variants.ts  stats, AI-vs-AI runner, rulesets
  pieces/              flat 2D piece set and renderer; 3D piece designs, three.js geometry and materials
  components/          Board (2D, default), Board3D, Piece, PlayerPanel, GameControls,
                       MoveHistory, ObjectivePanel, GameAnalysis, TestLab, Rules, ui
  store/               Zustand game store (delegates every rule to the engine), powers.ts for the Shift/Push buttons
  hooks/, ai/, workers/, lab/, pages/
  tests/               Vitest suites
scripts/               simulate, tune, design-lab, bench, ladder (Node, multi-threaded)
docs/design-report.md  the balance and depth study
```

- **One authoritative model.** Legal moves come only from the engine. The UI, the AI and the simulator all ask it, and every move is re-validated before it is applied.
- **Server-ready.** The engine is plain TypeScript. Matches serialise to JSON and are replayed and re-validated on load, so a multiplayer server can reuse the engine as its authority.

---

## The AI

`src/engine/ai.ts` is a real game-playing engine.

**Search:**
- Negamax alpha-beta with principal-variation search and iterative deepening, under a time or node limit.
- A 64-bit Zobrist transposition table.
- Move ordering by MVV-LVA, killer moves and history.
- Null-move pruning, late-move reductions and quiescence search.
- **Threat handling:** when the opponent can complete the nodes it needs next move, the position is treated like check. The AI never misses an immediate win and never allows an immediate loss it can prevent.

**Evaluation:**
- Material and node control, and node safety.
- Per-piece-type move distance to each node, including the Shifter's shift.
- Mobility and threats.
- Shield value.
- A *can this side still win?* check.

**Training.** Self-play SPSA tuning (`npm run tune`) improved the Hard AI by about **+74 Elo** over the brief-derived weights. That was measured as 60.5% ±6.8% over 200 validation games.

| Level | Behaviour |
| --- | --- |
| Easy | 2-ply search, objective-first evaluation; sometimes picks a weaker move, but never one that loses on the spot |
| Medium | 4-ply search with capture resolution |
| Hard | Deepest search the think time allows (default 3 s; 1–10 s in Settings), usually 10+ plies, with the trained evaluation |

---

## Testing

```bash
npm test
```

| File | What it covers |
| --- | --- |
| `movement.test.ts` | Movement patterns, blocking, captures, shifts, turn order and starting position, against an independent reference generator; make/unmake and hash consistency over random games |
| `abilities.test.ts` | The shield: zone, dimension, protection, expiry, once per match, charges; the shift |
| `victory.test.ts` | Objective control, wins (including by capture and by shift), threefold repetition, the 100-move rule, agreement, resignation, forced pass, undo |
| `ai.test.ts` | Legal moves in random positions; immediate wins; blocking immediate losses (seven defence types); shield-only defences; forced wins in 3; material sense; time and node limits; determinism |
| `rulesets.test.ts` | The ruleset registry (Standard the only ruleset; the retired ones named, never playable), the capture-only counter, hold-to-win, piece-variant flags |
| `recharge.test.ts` | Recharging abilities: shifts (the Shifter's and through the gate), the shield and pushes each once every five moves, separately for each ability and player; every action counts; the shield not spent for the match; the explanations; waits in the hash, make/unmake, undo, saved games and replays; a win needing a shift waits; the AI never plays a recharging ability; no recharge without the rule |
| `gate.test.ts` | The Shifter gate (who may cross, empty destination, explanations, undo), four-node wins through the gate, elimination |
| `ram.test.ts` | The Ram: pushes in all directions, edge/occupied/shielded/friend cases, undo and hashing, notation, the Standard setup and rulesets |
| `recruitment.test.ts` | Recruitment: captures fill the right reserve; deploying on Surface and Shadow, ownership, the whole turn; refusals (zone, occupied, nodes, empty reserve, rules without it, malformed data); no forced pass; recruits on the nodes, in elimination and in "can still win"; a recruited Shifter's gate; hashing and make/unmake over random games; undo, saved games and replays; the `once` and `types` options; the AI (never illegal, blocks a loss, recruits into a forced win, prefers a win or a free capture) |
| `formation.test.ts` | The Standard formation: eleven pieces a side, Purple's the half-turn of Blue's, the Wardens on different colours (each on its board's node colour), one compact group per board; two Wardens sharing one shield (which Warden, refusals, the shared charge); old games still named |
| `regressions.test.ts` | Defects found by an independent audit (AI root search, save replay, setup validation) |
| `ui.match.test.tsx` | Renders the real app and plays a **complete game by clicking**, then checks the game-over screen, the saved history and that a rematch restores every piece and shield |
| `clock.test.ts` | Clocks with injected timestamps: starting values, only the running clock losing time, the switch after every turn-consuming action (move, capture, shift, gate crossing, push, shield, recruit, pass) and none after a refused one, running out (win on time; a draw when the other side could no longer win), no move after it, the clocks stopping for every ending, no negative time, custom time controls and their validation, the readout, undo, saved clocks coming back paused |
| `premove.test.ts` | Planned moves: made during the opponent's turn without changing anything; own pieces, legal actions and recharge only; the same-board rule; played at once with exactly 0.1 s taken; cancelled free of charge when blocked, captured or shielded; a destination taken meanwhile becoming a capture; both boards (the Shifter's shift, a gate crossing, a mirror square taken meanwhile); the shield, a push and a recruitment; the 0.1 s emptying the clock; never after the game ends; untimed games |
| `ui.clock.test.tsx` | Through the store and the real app: planning during the AI's turn (replace, cancel, `Esc`, an opponent's piece refused), the plan played after the AI's move with exactly 0.1 s taken or cancelled with the reason; a refused move switching no clock; a game ending on time by itself; the AI's late move after its flag fell; a restored game's paused clocks; the clocks in the player bars (running and low-time marks); the New game dialog's presets, custom times, validation and preview; planning by clicking, then the plan playing after the real AI's move |
| `review.test.tsx` | The game-over box (*You won* / *You lost*, Rematch opens the new-game choices, Analyse opens the review); the review (stepping by buttons, move list and keys, `Esc`, no undo or powers while reviewing, a new game ends it); Analyse in place of Undo after the game; no evaluation anywhere (play screen, settings, review, Analysis page) |
| `ui.abilities.test.tsx` | The special-power buttons (unavailable reasons, click, `S`, `W` and `P`), the move list beside the boards, the 2D default and the one-time move of older settings to it |
| `ui.powers.test.tsx` | The Ram's push on the play board (arrows, click, drag, a capture still possible, refusals explained), the Push button and `P` cycling, gate shifts with the Shift button and `S`, the shield's wording with Rams (no capture, no push), two Wardens (the first press picks one, a selected Warden raises it, one shared charge), recruitment (both reserves in the bars, the Recruit button and `R`, the panel, deployment squares, a click deploys, a recruit looks like any other piece, refusals explained, `Esc`), the four-node and any-three displays, the elimination game-over |
| `releases.test.tsx` | Returning players across a rules release: a game saved by the first public version (its real saved data) is replaced by a Standard game with a note, also when a tab still open on that version saves it again; games on earlier Standard rules (first layout, before recruitment, before recharge) and Original-rules games are replaced by Standard games; games under the current rules are resumed; the note lists every change since the player's last release; games carry their release; first visits, finished and unreadable saves; the note on the play screen survives play and closes with **Got it** or **Read the rules** |
| `updates.test.tsx` | New-version detection: `version.json` compared with the running script, malformed answers ignored, throttling, a check with no answer not holding back the next, a hanging request given up, one request at a time, load failures reported; the advice when a part cannot be loaded (updated, offline, connection); the reload prompt |
| `pieceArt.test.tsx` | The flat and 3D piece art: every type has its own art, palette colours only, one baseline, the states; the Ram's mirrored horns; 3D models inside their squares on a triangle budget |
| `Rules/diagrams.test.ts` | Every Rules-page diagram and verdict, computed by the engine under the Standard rules (pushes, the gate, the win explorer including elimination, the shield and its recharge, recruitment, the setup) |
| `GameAnalysis/AnalysisPage.test.tsx`, `lab/lab.test.ts`, `TestLab/ResultsView.test.tsx` | The Analysis page (statistics, stepper, an elimination game with a push, each ruleset, corrupted saves, clear history) and the Test Lab (ruleset labels, config limits and the move of old settings, statistics, replay, CSV/JSON exports, storage separation, a Standard run report, a run with recruitment (its statistics checked against the engine's own counts) and a run saved before the Ram) |

Both boards were also checked in a real Chrome browser:
- click-to-move, drag-and-drop and taps on a phone-sized touch screen
- the special-power buttons and their keyboard shortcuts, including the Ram's push and gate shifts
- full Standard games played to the end, as Blue and as Purple, with no console errors

The test agents also verified that their tests catch bugs, by injecting 44 deliberate engine faults.
