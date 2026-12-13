# Realms: balance and depth report

This report covers whether the design in the brief is balanced and strategically deep, what was changed to improve it, and what is still open. Every number below comes from engine self-play. The AI that played those games is the same one you play against in the app. All experiments can be reproduced with `scripts/design-lab.ts`.

**Method.**
- Hard against Hard at the "fast" budget of 40,000 nodes per move, which searches roughly 6 to 8 plies.
- The first 4 half-moves of each game are chosen at random so games differ, and games are capped at 400 half-moves.
- 120 to 160 games per configuration. Each win rate has a sampling margin of about ±7 percentage points at 95% confidence.
- Piece-value and skill-ladder experiments swap colours on every opening, so the colour advantage cancels out.

> **Limits of this method.** These are engine games. Strong engines draw much more often than people do: they defend precisely and almost never take a risk. Treat the draw rates below as an upper bound for human play. The balance and depth results transfer much better.

---

## 1. The brief's rules are structurally unbalanced

| Configuration (Hard vs Hard) | Blue wins | Purple wins | Draws | Avg length (half-moves) |
| --- | --- | --- | --- | --- |
| **Original rules** (Surface D4, Surface E4, Shadow D4) | **78.3%** | **0.8%** | 20.8% | 66 |
| Original nodes, **Purple moves first** | 63.1% | 1.9% | 35.0% | 75 |
| Nodes mirrored one rank toward Purple | 8.3% | 56.7% | 35.0% | 84 |
| Mirrored nodes, Purple first | 0.6% | 67.5% | 31.9% | 70 |
| Original rules, Medium vs Medium | 70.6% | 2.5% | 26.9% | 134 |

**Cause.** The starting position is symmetric under a 180° rotation, but all three nodes sit on rank 4. That is three ranks from Blue's back rank and four from Purple's. **Distance to the nodes decides the game. Moving first barely matters:** Blue still wins 63% while moving second. A side that reaches the nodes a tempo earlier wins the race almost every time.

## 2. What was tried

| Idea | Result | Verdict |
| --- | --- | --- |
| **Hold-to-win**: after occupying all three nodes, the opponent gets one reply to break the hold | Draws 81–93% under every layout | Rejected: defending becomes too easy |
| **Split layouts** (Surface D4 + E5 and a Shadow node on D4/E4/D5/E5) | Draws 67–80%, still lopsided | Rejected |
| **Compact pair near one side, Shadow node near the other** | The side nearer the Surface pair wins (Blue 31–39% vs 6–7%, or Purple 24–27% vs 6–7%) | Rejected: the Surface pair dominates |
| **Vertical Surface pair straddling the centre** (D4/D5 or E4/E5) | D4/D5 + Shadow D5: **Blue 13.1%, Purple 18.8%, draws 68%** | Adopted |
| **Capture-only 100-move counter** | With the Balanced node layout, Medium games stalled at the 400-half-move cap went from 36% (58 of 160) to 0.6% (1 of 160) | Adopted |
| **Guard may also capture diagonally** | Draws 78%, comebacks fell from 30% to 6% | Rejected |
| **Warden slides two squares diagonally** | Draws 78%, comebacks fell to 8% | Rejected |

Moving the nodes was the only change that fixed balance. The vertical pair has one Surface node on each side of the centre line. With the Shadow node on D5, Purple's proximity to it offsets Blue's first move.

## 3. The Balanced ruleset

**Changes from the brief:**
1. **Objective nodes are Surface D4, Surface D5 and Shadow D5** (instead of Surface D4, Surface E4 and Shadow D4).
2. **The 100 half-move draw counter resets only on a capture.** Under the brief's rule, stepping on and off a node reset it, so games could stall indefinitely. With the Balanced node layout and the brief's counter, 58 of 160 Medium games hit the 400-half-move cap; with the capture-only counter, 1 of 160. (Under the Original rules, 31 of 160 hit the cap; see the table below.)

Pieces, movement, abilities, the starting position, Blue moving first and the instant three-node win are all unchanged. The original rules remain available everywhere.

| Measure | Original rules | **Balanced** |
| --- | --- | --- |
| Blue / Purple / draw (Hard vs Hard) | 78.3 / 0.8 / 20.8% | **11.3 / 17.5 / 71.3%** |
| Blue / Purple / draw (Medium vs Medium) | 70.6 / 2.5 / 26.9% | **10.0 / 21.9 / 68.1%** |
| Games hitting the 400-move cap (Medium) | 31 of 160 | **1 of 160** |
| Average length, Hard (half-moves) | 66 | **99** |
| Games where the eventual winner was clearly behind at some point | 1–7% | **~30%** |
| Skill depth (Elo gained from 64× more search) | +290 | **+367** |

The winner was counted as clearly behind when the AI's evaluation had them at −1.5 or worse after the opening.

Interpreting the table:
- The Blue/Purple gap under Balanced is within sampling noise.
- Comebacks happen five to thirty times more often, so the game is not decided by who arrives first.
- The game rewards calculation more, which section 4 shows in detail.

## 4. Skill depth: does thinking further keep paying off?

Each step quadruples the AI's search budget. Each pairing plays 80 games with colours swapped.

| Step | Original rules | Balanced |
| --- | --- | --- |
| 10k vs 2.5k nodes | 63.7% (+98 Elo) | 69.4% (+142) |
| 40k vs 10k | 63.1% (+93) | 68.1% (+132) |
| 160k vs 40k | 63.7% (+98) | 63.1% (+93) |
| **Total over 64× compute** | **+290 Elo** | **+367 Elo** |

At every step the deeper searcher wins clearly and the gains have not levelled off. That is the signature of a deep game: there is always more to calculate. Chess engines gain roughly 50–100 Elo per doubling of search at comparable depths. Realms is in that range, and the Balanced ruleset gains more from deeper search than the original.

## 5. Is any piece overpowered?

Each pairing plays 80 games where one side starts without a given piece, with colours alternating. The Elo cost is how much that side's results drop.

| Piece removed (Balanced) | Score without it | Approx. value | Brief's value |
| --- | --- | --- | --- |
| Shifter | 13.8% | ~319 Elo | 5 |
| Tower | 14.4% | ~310 Elo | 5 |
| Core | 15.0% | ~301 Elo | 10 |
| Surface Lancer | 22.5% | ~215 Elo | 4 |
| Shadow Lancer | 38.1% | ~84 Elo | 4 |
| Surface Guard | 45.0% | ~35 Elo | 3 |
| Shadow Guard | 50.0% | ~0 Elo | 3 |
| Warden | 50.6% | ~0 Elo | 4 |

**No piece dominates.** The Shifter, Tower and Core are worth about the same, much like the heavy pieces in chess, and none is worth more than about one-third of a game. The Shifter's dimension shift is valuable but not overpowered: it is the only piece that can bring material across boards, and that is its intended role.

**The weak end of the table matters more.** The Warden (including its one-turn shield) and the Shadow Guard barely affect the result. Buffing their movement made them only marginally more useful and made the game more drawish (section 2), so it was not adopted.

The underlying cause is structural. **The Shadow board holds a single node, so Shadow pieces other than the Shifter rarely decide games.** This is the main open design question; see section 7.

## 6. Other observations

- **The shield** is used in about 0.3–0.6 of a game on average, mostly as a last-ditch defence. As specified (once per match, lasting one turn) it is a rarely relevant tactical resource.
- **Dimension shifts** happen about 2.5–3.5 times per game. The Shifter crossing boards to complete the node set is a recurring winning motif.
- **Lancers** are the most frequently captured pieces. They are the main early attackers.
- **The AI's own strength.** At the "fast" budget, Hard beats Medium 60% and Medium beats Easy 100%. Self-play tuning of the evaluation weights added about +74 Elo: 60.5% ±6.8% over 200 games against the brief-derived weights.

## 7. Recommendations

1. **Use the Balanced ruleset** for play and for any future competitive version. It fixes the structural imbalance and is deeper, with only two documented rule changes.
2. **Give the Shadow board more weight.** This is the most promising next experiment, because the weakest pieces all live there. Candidates to test, using the Test Lab and `scripts/design-lab.ts`:
   - a second Shadow node with a two-and-two layout and a "hold 3 of 4" win
   - a shield that lasts until the shielding player's next turn
3. **Measure human play before tuning further.** Engine games overstate draws. The analysis page already records every human game.

## 8. Standard rules: four nodes, the Shifter gate and the Ram (December 2026)

**What players reported.** Playing the game, the designer found two problems:
- The Shadow board mattered less than the Surface: it held a single node.
- Armies got stuck on one board: only the Shifter could cross, so after exchanges a side could be left unable to fill the nodes on one board.

They also asked that capturing every enemy piece should win. The open question in section 7, the weight of the Shadow board, pointed the same way.

**What changed.** The **Standard** rules, now the default:

| Change | Rule |
| --- | --- |
| Four nodes | Two per board: Surface D5 and E4, Shadow D4 and E5. A player wins by occupying **all four at once**, which is the designer's choice. |
| Shifter gate | Any piece standing next to its own Shifter may shift to the identical square on the other board, if it is empty. |
| The Ram (new piece) | Two per side, one per board (Blue: Surface D2, Shadow E2; Purple mirrored: Surface E7, Shadow D7). It moves one square in any direction. Instead of moving, it may push an adjacent enemy piece one square straight back into an empty square. A push never captures and cannot move a shield-protected piece. |
| Elimination | Capturing every enemy piece wins, under every ruleset. |
| Counter rule | The capture-only counter from the Balanced rules is kept. |

Each node pair sits on squares that the half-turn rotation between the two armies maps onto each other, so neither colour is nearer. The layout with the Shadow pair on dark squares (reachable by Wardens) was chosen over its mirror: in testing its results were Blue 7.5% and Purple 7.5%, against Blue 5.0% and Purple 9.2%.

**Measured.** Medium AI against Medium AI, 120 games per row, fast budget, 4 random opening half-moves, 400 half-move cap:

| Rules | Blue | Purple | Draw | Average half-moves | Won by nodes / elimination |
| --- | --- | --- | --- | --- | --- |
| Balanced (three nodes, before this change) | 11.7% | 21.7% | 66.7% | 166 | 31 / 9 |
| Balanced + Shifter gate | 25.0% | 18.3% | 56.7% | 155 | 44 / 8 |
| Four nodes, all four, gate | 5.8% | 5.0% | 89.2% | 186 | 4 / 9 |
| **Standard** (four nodes, all four, gate, Rams) | **7.5%** | **7.5%** | **85.0%** | 182 | 6 / 12 |
| Standard, any three of the four | 44.2% | 39.2% | 16.7% | 71 | 99 / 1 |

**Reading.**
- **The gate works.** On its own it cut draws by ten points and made both armies mobile.
- **The Ram helps a little.** It adds captures and evened the colours (7.5% each), but needing all four nodes at once remains very drawish for engines: a defender only has to keep one node blocked.
- **"Any three of four" is the most decisive and balanced version measured.** It is offered as a second playable ruleset ("Standard, any three nodes") so testers can compare the two directly.
- **Caveat:** as in section 2, engines draw far more often than people. Real games decide how drawish "all four" really is.

Reproduce:

```bash
npx tsx scripts/design-lab.ts --suite placement --level medium --games 120   --rulesets "vertD5:cap,vertD5:cap:gate,quadB:cap:gate,quadB:cap:gate:rams,quadB:cap:gate:rams:k3"
```

The flags are `:gate` for the Shifter gate, `:rams` for the two Rams, `:kN` for N nodes needed and `:noelim` to switch elimination off. `quadB` is the Standard layout.

## 9. The Standard formation and the second Warden (December 2026)

**What the designer asked for.** After playing the Standard rules:
- **A second Warden, on the other square colour**, so that a Warden can take part everywhere. A Warden moves diagonally, so it never changes colour: the single Shadow Warden (dark squares) could never stand on half of the board, including both Surface nodes.
- **A starting position that does not look like a draughts board.** The brief's pieces stood on spaced-out squares (A1, C1, F1, H2 on each board).
- **Equal chances** for both sides, with symmetrical positions.

**The second Warden.** Each side's new Warden stands on the Surface, on a light square: both Surface nodes (D5, E4) are light, and both Shadow nodes (D4, E5) are dark, so each board now has a Warden that can stand on its nodes. The two Wardens **share one shield charge**: either can raise it, once per match. That keeps the shield as rare as before (a second charge would make defending, already the stronger side of "all four nodes", stronger still). In the app, with two Wardens the shield goes around the selected one; with neither selected, the first press of *Raise shield* selects one.

**Symmetry.** Purple's formation is Blue's turned a half-turn on each board. That is the symmetry the four nodes have (Surface D5 ↔ E4, Shadow D4 ↔ E5); a mirror image across the middle of the board would not be fair, because the mirror of a node is not a node. After a half-turn every piece of each side stands the same distance from the same kind of node, so the only difference left between the sides is who moves first. A half-turn also keeps square colours, so Purple's Wardens stand on the same colours as Blue's.

**The search** (`scripts/setup-search.ts`). Every candidate gives each side eleven pieces on its first two ranks: on the Surface the Core, Tower, a Guard, a Lancer, a Ram and the new Warden on a light square; in the Shadow the Shifter, a Guard, a Lancer, a Ram and the Warden on a dark square. The Core always stands on the formation's back rank. Six compact shapes, none with checkerboard spacing, eight random piece arrangements each (seeded, so every candidate can be re-run by name):

| Shape | Surface squares | Shadow squares |
| --- | --- | --- |
| row | B1–G1 | C1–G1 |
| wedge | C1–F1, D2, E2 | C1–F1, D2 |
| block | D1–F1, D2–F2 | C1–E1, C2, D2 |
| front | B2–G2 | C2–G2 |
| chevron | B1, C1, D2, E2, F1, G1 | C1, D2, E2, F1, G1 |
| bowl | B2, C2, D1, E1, F2, G2 | C2, D1, E1, F2, G2 |

The measure of balance is **Blue's score**: wins plus half the draws, divided by the games. A score of 50% means Blue and Purple win equally often; its 95% margin is 1.96 standard errors. Medium against Medium, fast budget, 4 random opening half-moves, 400 half-move cap, Blue first, Standard rules (all four nodes).

**Stage 1, screen: 49 formations × 160 games (7,840 games).**

| Shape | Formations | Blue | Purple | Draw | Average half-moves |
| --- | --- | --- | --- | --- | --- |
| row | 8 | 12.8% | 9.4% | 77.8% | 192 |
| wedge | 8 | 8.4% | 9.6% | 82.0% | 187 |
| front | 8 | 7.7% | 8.8% | 83.6% | 173 |
| block | 8 | 7.9% | 7.4% | 84.7% | 177 |
| chevron | 8 | 8.0% | 6.6% | 85.3% | 189 |
| bowl | 8 | 6.7% | 6.9% | 86.4% | 178 |
| first layout + a Warden on Surface E2 | 1 | 7.5% | 8.8% | 83.8% | 194 |

- **The back row is the most decisive shape**, with about 22% of games won against 14–18% for the others. Every other shape is as drawish as the first layout.
- 42 of the 49 formations were balanced within two standard errors. Two were clearly Blue-leaning and were dropped: wedge-7, the most decisive of all, and row-5.

**Stage 2, confirm: the eight most decisive balanced formations × 600 fresh games (4,800 games).** New seeds, so the luck that put a formation at the top of the screen does not carry over.

| Formation | Blue | Purple | Draw | Blue's score |
| --- | --- | --- | --- | --- |
| **row-7** | **11.0%** | **12.3%** | **76.7%** | **49.3% ± 1.9** |
| row-4 | 13.3% | 9.3% | 77.3% | 52.0% ± 1.9 |
| row-6 | 9.3% | 12.8% | 77.8% | 48.3% ± 1.9 |
| row-2 | 9.5% | 8.8% | 81.7% | 50.3% ± 1.7 |
| chevron-7 | 7.8% | 10.5% | 81.7% | 48.7% ± 1.7 |
| row-3 | 10.7% | 7.3% | 82.0% | 51.7% ± 1.7 |
| row-1 | 10.0% | 6.3% | 83.7% | 51.8% ± 1.6 |
| block-2 | 8.8% | 7.3% | 83.8% | 50.7% ± 1.6 |

row-7 was both the most even and the most decisive; row-6 was the most decisive of the rest. row-4 and row-1 leaned to Blue (outside two standard errors).

**Stage 3, test the two best at a second strength and under the other ruleset** (fresh seeds again):

| Formation | Test | Games | Blue | Purple | Draw | Blue's score |
| --- | --- | --- | --- | --- | --- | --- |
| row-7 | Medium, all four nodes | 1,000 | 11.2% | 10.0% | 78.8% | 50.6% ± 1.4 |
| row-7 | Hard (40,000 nodes a move), all four | 400 | 12.0% | 7.8% | 80.3% | 52.1% ± 2.2 |
| row-7 | Medium, any three of the four nodes | 400 | 57.5% | 34.8% | 7.8% | **61.4% ± 4.6** |
| row-6 | Hard, all four | 400 | 9.3% | 9.3% | 81.5% | 50.0% ± 2.1 |
| row-6 | Medium, any three | 400 | 45.0% | 47.8% | 7.2% | 48.6% ± 4.7 |

**row-7 was dropped.** It was even against the Medium AI, but it leaned to Blue at Hard (on the edge of the margin) and clearly under "any three nodes", where Blue won 57.5% of games to Purple's 34.8%. Both Standard rulesets start from the same formation, so a formation that is fair under only one of them is not good enough. **row-6 stayed even in every test** and was chosen.

**Stage 4, the chosen formation (row-6) on fresh games.** None of these games played any part in choosing it.

| Test | Games | Blue | Purple | Draw | Blue's score |
| --- | --- | --- | --- | --- | --- |
| **Medium, all four nodes (Standard)** | 1,000 | 9.9% | 10.3% | 79.8% | 49.8% ± 1.4 |
| **Hard, all four nodes (Standard)** | 400 | 8.8% | 7.8% | 83.5% | 50.5% ± 2.0 |
| **Medium, any three nodes** | 400 | 47.8% | 43.5% | 8.8% | 52.1% ± 4.7 |

**Verdict: even.** In all three tests Blue's score is within its margin of 50%: Blue and Purple win equally often, against the Medium and the Hard AI and under both Standard rulesets. Engine games are also a little more decisive than on the first layout (79.8% drawn at Medium, against 85.0%).

**The Standard formation** (row-6), Blue's back rank; Purple's is the same turned a half-turn (Surface B8–G8: Ram, Warden, Tower, Guard, Lancer, Core; Shadow C8–G8: Ram, Guard, Warden, Lancer, Shifter):

| | A | B | C | D | E | F | G | H |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Surface rank 1 | | Core | Lancer | Guard | Tower | Warden | Ram | |
| Shadow rank 1 | | | Shifter | Lancer | Warden | Guard | Ram | |

In all, 17,040 engine games were played for this search.

**Caveats.**
- These are engine games. The formation makes engine games a little more decisive (about 20% won, against 15% on the first layout), but "all four nodes" stays drawish for engines; real games decide how drawish it really is.
- 160 games per formation can only separate the screen roughly. The figures quoted for the chosen formation come from fresh games, never from the games used to choose it.
- The Original rules keep the brief's squares and one Warden: they are the brief's reference.

Reproduce:

```bash
npx tsx scripts/setup-search.ts --stage list
npx tsx scripts/setup-search.ts --stage screen --games 160 --seed 100000
npx tsx scripts/setup-search.ts --stage run --ids row-1,row-7,row-4,row-6,row-3,row-2,block-2,chevron-7 --games 600 --seed 200000
npx tsx scripts/setup-search.ts --stage run --ids row-7,row-6 --games 400 --seed 300000 --level hard
npx tsx scripts/setup-search.ts --stage run --ids row-7,row-6 --games 400 --seed 310000 --k3
npx tsx scripts/setup-search.ts --stage run --ids row-7 --games 1000 --seed 400000
npx tsx scripts/setup-search.ts --stage run --ids row-6 --games 1000 --seed 500000
npx tsx scripts/setup-search.ts --stage run --ids row-6 --games 400 --seed 510000 --k3
npx tsx scripts/setup-search.ts --stage run --ids row-6 --games 400 --seed 520000 --level hard
```

The previous Standard layout remains in the Test Lab as the experiment “Standard, first layout”; `scripts/design-lab.ts` takes `:form` for the Standard formation.

## 10. Recruitment (December 2026)

**What the designer asked for.** A captured piece goes into the capturer's reserve. Instead of any other action, a player may spend the turn deploying one reserve piece on an empty square of their deployment zone (Blue ranks 1-2, Purple ranks 7-8, either board, never on a node); it joins their army with its own type and movement and acts from their next turn. Keep it modular, keep the other rules unchanged, teach the AI to use it, and report the balance.

**How it works in the engine** (`src/engine/recruitment.ts` holds every adjustable part):
- A reserve is a count per player and piece type; the pieces themselves stay in the game (off the boards, still owned by the side they were captured from) until recruited, when they change owner.
- A recruitment is its own move kind (`Su +G C2`), generated by the move generator, so validation, the AI, undo, saved games and replays all treat it like any other action. A player who can recruit is never forced to pass.
- Reserves are part of the position: they are in the hash (so repetition and the AI's tables tell positions apart), and a recruitment can never be repeated past, like a capture.
- "Can this side still win?" counts reserve pieces as able to fill any node (they can enter on either board, on either colour).
- Adjustable in the rules: the zone depth (`zoneRanks`), deploying on nodes (`onNodes`), which types can be recruited (`types`), and `once` (below).
- Two rules that recruitment touches were kept as they were: elimination still means capturing every piece **on the boards** (a reserve does not save a side), and only captures reset the draw counter (recruiting does not).

**The AI.** Reserve pieces are worth a share of their value in the evaluation (`reserveValue`), so recruiting is worth a turn when nothing better is on, a capture also gains a future recruit, and the search compares recruiting with every other move (it blocks an immediate loss with a recruit, recruits a piece that wins by force, and takes a free capture or a win instead when those are better; see `src/tests/recruitment.test.ts`). The share was chosen by AI-against-AI duels (Medium, colours swapped every game, Standard with recruitment, 200 games each):

| Reserve value | Result for 60% |
| --- | --- |
| 60% against 35% | 69 wins, 103 draws, 28 losses: 60.3% ± 4.6 |
| 60% against 85% | 58 wins, 112 draws, 30 losses: 57.0% ± 4.5 |

**Measured** (Medium against Medium, fast budget, 4 random opening half-moves, 400 half-move cap, the same 1,000 seeds for each row):

| Rules | Blue | Purple | Draw | Average half-moves | Reached the cap | Captures per match | Recruitments per side |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Standard before recruitment | 11.8% | 11.0% | 77.2% | 194 | 0.3% | 15.7 | none |
| **Standard with recruitment, as specified** | **17.7%** | **18.2%** | 64.1% | 317 | **59.4%** | 71.2 | 34.3 |
| Experiment: recruits change sides once | 26.9% | 25.7% | 47.4% | 235 | 6.8% | 29.7 | 8.1 |

| Other checks | Games | Blue | Purple | Draw | Notes |
| --- | --- | --- | --- | --- | --- |
| Any three nodes, with recruitment (Medium) | 400 | 49.0% | 49.8% | 1.3% | average 50 half-moves |
| Standard with recruitment (Hard) | 150 | **21.3%** | **9.3%** | 69.3% | average 330 half-moves; 95 reached the cap; Blue's score 56.0% ± 4.3 |
| Recruits change sides once (Hard) | 150 | 27.3% | 24.7% | 48.0% | average 249 half-moves; 9 reached the cap |

**Reading.**
- **Balance mostly holds.** Against the Medium AI, Blue and Purple win equally often under every version, and "change sides once" is even against the Hard AI too. The exception is recruitment as specified against the Hard AI: Blue won 21.3% of games and Purple 9.3%, a score of 56.0% ± 4.3 for Blue, outside the margin. Only 46 of those 150 games finished before the cap, so the sample is small, but it is a warning that the first move matters more when games are long exchanges.
- **As specified, games stop ending.** A piece never leaves the game: every capture puts it in a reserve, and it comes back. Every capture also resets the draw counter, so a game of exchanges can run for ever: the engines made 71 captures and 34 recruitments a side per game, and 59% of games were still going at the 400-half-move cap, where the test counts them as draws (no game ended by elimination). The lower draw rate in the table is partly that cap.
- **"Recruits change sides once" fixes it.** When a recruited piece that is captured again leaves the game for good, material can run out again: games are the most decisive measured under "all four nodes" (52.6% won), they end on their own (6.8% reach the cap), eliminations happen again (64 in 1,000), and Blue and Purple stay level, at Medium and at Hard. It is a rule option (`recruitment: { once: true }`). The designer kept recruitment as specified (section 11); the option stays in the engine.
- **Any three nodes** with recruitment is fast and decisive (1.3% draws, 50 half-moves on average) and even.

**Test Lab.** Every run under rules with recruitment reports recruitments per match by side, recruitments by piece type, the share of matches with a recruitment, and the outcome and length of matches with and without one; the CSV export has a column per side. Matches with a recruitment are also the ones with captures, so that comparison describes games with exchanges; to measure recruitment itself, compare rules with and without it, as above (since release 5, with `scripts/design-lab.ts` flags).

Reproduce (these were run with `npm run simulate` before release 5 retired the comparison rulesets; the same rules can be run with `scripts/design-lab.ts`, whose seeds differ):

```bash
npx tsx scripts/design-lab.ts --suite placement --level medium --games 1000 --rulesets "quadB:cap:gate:rams:form:recruit,quadB:cap:gate:rams:form,quadB:cap:gate:rams:form:once,quadB:cap:gate:rams:form:recruit:k3"
npx tsx scripts/design-lab.ts --suite placement --level hard --games 150 --rulesets "quadB:cap:gate:rams:form:recruit,quadB:cap:gate:rams:form:once"
```

## 11. Recharging abilities and one ruleset (December 2026, rules release 5)

**What the designer decided.** After seeing section 10:
- **Abilities recharge.** A shift, raising the shield and a Ram's push can each be used once every five of a player's moves. The shield is no longer once per match.
- **One ruleset.** Only Standard is played: four nodes, all four needed, with recruitment exactly as specified (not the "change sides once" option). The Original rules, "any three nodes" and every Test Lab experiment are retired.

**How the recharge works** (rule option `abilityCooldown`, 5 in Standard):
- An ability used on a player's move can be used again on their fifth move after it; every action counts as a move, recruiting and passing included.
- It is counted per player and per ability. All shifts share one recharge (the Shifter's own and those through its gate), both Rams share the push, both Wardens share the shield. Recruiting has no recharge: it was not among the abilities named, and it already costs the turn.
- The position records the half-move at which each player last used each ability. The waits still to run are part of the hash, so repetition and the AI's tables tell such positions apart; move generation offers an ability only when it is ready, and validation explains the wait ("Shift is recharging: … ready again after 3 more moves").
- Retired rulesets stay in `RETIRED_RULESETS` only to name games and Test Lab runs saved under them. An unfinished game saved under any of them is replaced by a Standard game on the next visit, with a note listing what changed since that player's last visit; finished games stay in the Analysis history.

**Measured** (Standard as now played; Medium against Medium on the same 1,000 seeds as section 10, and Hard against Hard; fast budget, 4 random opening half-moves, 400 half-move cap):

| Rules | Games | Blue | Purple | Draw | Average half-moves | Reached the cap | Captures per match | Recruitments per side |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Recruitment, no recharge (section 10), Medium | 1,000 | 17.7% | 18.2% | 64.1% | 317 | 59.4% | 71.2 | 34.3 |
| **Standard now (recruitment + recharge)**, Medium | 1,000 | 20.1% | 19.4% | 60.5% | 315 | 58.4% | 71.2 | 34.2 |
| **Standard now**, Hard | 150 | 14.0% | 12.7% | 73.3% | 351 | 72.0% | 68.1 | 32.6 |

| Standard now, Hard thinking 5 s a move (time limit, 14 games at once) | 29 | 6.9% | 17.2% | 75.9% | 352 | 72.4% | 65.3 | 31.3 |

**Reading.**
- **Even.** Blue and Purple win equally often against the Medium AI (20.1% to 19.4%) and the Hard AI (14.0% to 12.7%, Blue's score 50.7% ± 4.1). The Blue lean measured at Hard before the recharge (section 10: 21.3% to 9.3%) did not reappear.
- **Games still stall.** The recharge limits shifts, pushes and the shield, but not recruitment: captured pieces still come back and every capture still resets the draw counter, so 58% of Medium games and 72% of Hard games were still going at the 400-half-move cap. This is the structural point of section 10, unchanged by the recharge.
- **The shield is used more** (1.5 a game at Medium, against 0.7 when it was once per match) but is no longer a one-off: it can come back every five moves.
- **Search depth.** Recruitment adds a move for every reserve piece on every free square of the first two ranks, so a node-limited search completes fewer half-moves: Medium averaged 2.3 completed half-moves with recruitment against 3.6 without (8,000 nodes a move), Hard 3.6 (40,000 nodes).
- **Hard with real thinking time.** In the time-limited run (5 seconds a move, 14 games sharing the machine, one hour, new games started in the first 30 minutes) Hard completed 6.4 half-moves on average (7.1 in its deepest game). The picture did not change with the deeper search: 22 of 29 games were drawn, 21 of them at the 400-half-move cap and one by repetition. Purple won 5 and Blue 2; with only 7 decisive games that difference is well within chance (Blue's score 44.8%, two-sided p ≈ 0.45), so it is no evidence of a lean.

Reproduce:

```bash
npm run simulate -- --matches 1000 --blue medium --purple medium --budget fast --ruleset standard
npm run simulate -- --matches 150 --blue hard --purple hard --budget fast --ruleset standard
```

## 12. Recruits return to the board they were captured on (December 2026, rules release 6)

**What the designer decided.** A recruit can only be deployed on the board where it was captured: a piece taken on the Shadow goes back to the Shadow, one taken on the Surface to the Surface, "so that the Shifter does not lose its value". Everything else in Standard is unchanged (rule option `recruitment.sameBoard`).

**Measured** (same seeds and settings as section 11: fast budget, 4 random opening half-moves, 400 half-move cap):

| Rules | Games | Blue | Purple | Draw | Average half-moves | Reached the cap | Captures per match | Recruitments per side | Shifts per match |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Release 5 (either board), Medium | 1,000 | 20.1% | 19.4% | 60.5% | 315 | 58.4% | 71.2 | 34.2 | n/a |
| **Release 6 (same board)**, Medium | 1,000 | 24.2% | 25.4% | 50.4% | 296 | 47.9% | 65.1 | 31.0 | 2.9 |
| Release 5 (either board), Hard | 150 | 14.0% | 12.7% | 73.3% | 351 | 72.0% | 68.1 | 32.6 | 4.5 |
| **Release 6 (same board)**, Hard | 150 | 28.7% | 32.7% | 38.7% | 287 | 35.3% | 53.3 | 24.7 | 4.0 |

**Reading.**
- **Still even.** Blue scores 49.4% at Medium and 48.0% at Hard (Purple's lead of 6 games in 150 is well inside chance).
- **Far fewer stalled games, above all at Hard.** Draws fell from 73% to 39% and games hitting the cap from 72% to 35%; at Medium, draws fell from 61% to 50%. A recruit can no longer be dropped straight onto the board where it is needed, so a side that wins material on one board keeps the advantage there, and games are decided on the nodes (92 of 150 Hard games, against about 40 before).
- **Fewer captures and recruitments** (Hard: 53 captures and 25 recruitments a side per game, against 68 and 33), and games are shorter (287 half-moves against 351).
- Shifts per match barely moved (4.0 against 4.5 at Hard): the Shifter is used as often, and it is now the only way to move strength between the boards.

Reproduce:

```bash
npm run simulate -- --matches 1000 --blue medium --purple medium --budget fast --ruleset standard
npm run simulate -- --matches 150 --blue hard --purple hard --budget fast --ruleset standard
```

## Reproduce

```bash
npx tsx scripts/design-lab.ts --suite placement --rulesets "official,vertD5:cap" --games 160
npx tsx scripts/design-lab.ts --suite ladder    --rulesets "official,vertD5:cap" --games 80
npx tsx scripts/design-lab.ts --suite pieces    --rulesets vertD5:cap --games 80
```

Ruleset ids: a layout name (`official`, `mirrored`, `vertD5`, …), optionally followed by flags:
- `:cap` for the capture-only counter
- `:hold` for hold-to-win
- `:p1` for Purple moving first
- `:gcap` for Guard diagonal captures
- `:w2` for Warden range 2
