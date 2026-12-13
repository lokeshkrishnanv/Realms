import { useMemo, type ReactNode } from 'react';
import { coordName } from '../../engine/board';
import { useGameStore } from '../../store/gameStore';
import { PieceType } from '../../types/game';
import { NodeMark } from '../Board/BoardShell';
import { PieceToken } from '../Piece/PieceToken';
import { Button } from '../ui';
import { buildIllegalExamples, buildPushDemo, perSide, type PushDemo } from './diagrams';
import { useManualRules, type ManualRules } from './manualRules';
import { BOARD_INK, Kbd, MEASURE, MarkerGlyph, Notation, RuleSection, SubSection } from './RulesUI';
import { SECTIONS } from './rulesNav';

function steps(m: ManualRules, push: PushDemo | null): { title: string; text: ReactNode }[] {
  return [
  {
    title: 'Select a piece',
    text: (
      <>
        Click or tap one of your pieces: dots mark its legal destinations and enemy pieces you can capture are ringed, and a
        line under the boards explains how it moves. Point at any piece, yours or the AI’s, for a card with its rules; you
        can do this while the AI is thinking.
      </>
    ),
  },
  {
    title: 'Make your move',
    text: (
      <>
        Click a marked square to play the move, or drag the piece there with mouse or touch. Click the selected piece again,
        press <Kbd>Esc</Kbd> or use <em>Deselect</em> to cancel; clicking another of your pieces switches to it.
        {m.rams && (
          <>
            {' '}
            With a Ram selected, arrows mark where each enemy beside it would be pushed: click an arrow to push.
          </>
        )}
      </>
    ),
  },
  {
    title: 'Use a special power',
    text: (
      <>
        {['Two', 'Three', 'Four'][(m.rams ? 1 : 0) + (m.rules.recruitment ? 1 : 0)]} large buttons under the boards are always in view. <em>Shift</em> moves your Shifter to the
        same square on the other board
        {m.gate && <>, or, when you have selected a piece standing next to your Shifter, sends that piece through the gate</>}.{' '}
        <em>Raise shield</em> uses your {m.cooldown ? `shield, which recharges every ${m.cooldown} moves` : 'once-per-match shield'}
        {perSide(PieceType.Warden, m.rules) > 1
          ? ': around the Warden you have selected, and with neither selected the first press picks one'
          : ', around your Warden'}
        .
        {m.rams && (
          <>
            {' '}
            <em>Push</em> picks one of your Rams that can push and marks its pushes on the board; press it again for your other
            Ram.
          </>
        )}
        {m.rules.recruitment && (
          <>
            {' '}
            <em>Recruit</em> picks a piece from your reserve (press again for the next type) and marks where it can enter; click a
            marked square to deploy it. You can also click a piece in your reserve, in your bar under the boards.
          </>
        )}{' '}
        Each says what it will do, or why it cannot be used yet
        {m.cooldown ? `: Shift, Raise shield and Push each say how many moves are left while they recharge (once every ${m.cooldown} of your moves)` : ''}
        , and pointing at it previews the result on the boards. Keys{' '}
        <Kbd>S</Kbd>
        {m.rams && <>, </>}
        {m.rams && <Kbd>P</Kbd>}
        {m.rules.recruitment && <>, </>}
        {m.rules.recruitment && <Kbd>R</Kbd>} and <Kbd>W</Kbd> do the same.
      </>
    ),
  },
  {
    title: 'Choose a view',
    text: (
      <>
        <em>Surface</em>, <em>Shadow</em> or <em>Both</em>, from the switch in the top bar (in its menu on a phone) or with
        keys <Kbd>1</Kbd> <Kbd>2</Kbd> <Kbd>3</Kbd>. In a single-board view a live miniature of the other board sits
        alongside; click it to switch. On a phone, both-board view shows one board at a time with a switch above it.
      </>
    ),
  },
  {
    title: 'Follow the moves',
    text: (
      <>
        The move list runs down the left of the boards on wide screens and along one line above them on smaller ones, with
        the latest move highlighted. A move reads board, piece letter, then squares: <Notation>Su T A4xD4</Notation> is the
        Surface Tower capturing on D4; <Notation>&gt;</Notation> marks a shift
        {push && (
          <>
            , <Notation>^</Notation> a push (<Notation>{push.notation}</Notation>: the Ram on {coordName(push.ram)} pushes the
            piece on {coordName(push.target)} to {coordName(push.to)})
          </>
        )}{' '}
        and <Notation>#</Notation> the winning move.
      </>
    ),
  },
  {
    title: 'Match controls',
    text: (
      <>
        In the match panel: <em>Undo</em> takes back your last move together with the AI’s reply, <em>Draw</em> offers the AI
        a draw, <em>Resign</em> ends the game after a confirmation, and <em>Pass turn</em> appears only when you have no legal
        action. <em>New game</em> and <em>Restart</em> are in the top bar (<em>Restart</em> in its menu on a phone).
      </>
    ),
  },
  {
    title: 'The clocks',
    text: (
      <>
        Every game is timed. Choose the time for each player when you start it: 1, 3, 5 or 10 minutes, or your own (15
        seconds to 3 hours). Each player&apos;s clock sits in their bar and runs only on their turn; it turns red when time is
        short. When a clock reaches zero, that player loses on time (a draw if the other side could no longer win at all).
      </>
    ),
  },
  {
    title: 'Plan your next move',
    text: (
      <>
        While the AI is thinking, select one of your pieces and a square (or use a power): the move is planned, marked with
        a dashed brass outline and arrow, and plays itself the moment your turn begins, for 0.1 s of your clock. If the
        AI&apos;s move made it illegal, it is cancelled for free and you are told why. One plan at a time: a new one replaces
        it; <em>Cancel</em> or <Kbd>Esc</Kbd> drops it.
      </>
    ),
  },
  {
    title: 'After the game',
    text: (
      <>
        A box says whether you won or lost. <em>Rematch</em> opens the new-game choices (colour and difficulty).{' '}
        <em>Analyse</em> (also in the match panel, where <em>Undo</em> was) opens the game review: both boards at any
        half-move. Step with the arrows under the boards, <Kbd>←</Kbd> <Kbd>→</Kbd>, or a click on a move in the list.
      </>
    ),
  },
  ];
}

/* ---------------------------- Board markers ---------------------------- */

type MarkerKey = 'select' | 'move' | 'capture' | 'shift' | 'push' | 'deploy' | 'mirror' | 'node' | 'shield' | 'preview' | 'last';

function markers(m: ManualRules): { key: MarkerKey; title: string; text: string }[] {
  return [
  { key: 'select', title: 'Selected piece', text: 'The piece you picked is framed in brass.' },
  { key: 'move', title: 'Legal destination', text: 'A small dot. Click it to move there.' },
  { key: 'capture', title: 'Capture', text: 'A ring around an enemy piece you can take.' },
  {
    key: 'shift',
    title: 'Shift destination',
    text: m.gate
      ? 'A brass ring on the other board, where your Shifter, or a selected piece next to it, would land.'
      : 'A brass ring on the other board, where your Shifter would land.',
  },
  ...(m.rams
    ? [
        {
          key: 'push' as const,
          title: 'Push',
          text: 'An arrow in a soft disc where a Ram would drive an enemy piece; a small chevron on that piece points the same way.',
        },
      ]
    : []),
  ...(m.rules.recruitment
    ? [
        {
          key: 'deploy' as const,
          title: 'Deployment square',
          text: 'In recruit mode, a brass plus in a dashed circle on each square of your first two ranks where the chosen piece can enter; point at one to see the piece there.',
        },
      ]
    : []),
  { key: 'mirror', title: 'Same coordinate', text: 'A faint dashed outline: your selected piece’s square on the other board.' },
  { key: 'node', title: 'Objective node', text: 'A brass inlay set into the square.' },
  { key: 'shield', title: 'Active shield', text: 'A tinted zone around the Warden, and a small brass or silver shield badge on each protected piece (on the 3D board, a glass dome over the zone).' },
  {
    key: 'preview',
    title: 'Shield reach',
    text: `With ${perSide(PieceType.Warden, m.rules) > 1 ? 'a' : 'your'} Warden selected, or while you point at Raise shield: the squares its shield would cover.`,
  },
  {
    key: 'last',
    title: 'Last move',
    text: m.rams
      ? 'Its from- and to-squares are tinted; after a push, so is the square the pushed piece landed on.'
      : 'Its from- and to-squares are tinted.',
  },
  ];
}

/** One Surface square showing a play-board marker, drawn with the diagrams' marker glyphs. */
function MarkerSwatch({ kind }: { kind: MarkerKey }) {
  const shadow = kind === 'shift';
  return (
    <div
      aria-hidden
      className={`relative h-11 w-11 shrink-0 overflow-hidden rounded-[3px] ${shadow ? 'sq-shadow-light' : 'sq-surface-dark'} ${
        BOARD_INK[shadow ? 1 : 0]
      }`}
    >
      {kind === 'last' && (
        <>
          {/* The play board's pale brass tint: the dark-theme brass reads like it on the Surface's squares. */}
          <span className="theme-dark absolute inset-0 bg-accent/30" />
          <span className="absolute inset-0">
            <PieceToken type={PieceType.Lancer} owner={1} />
          </span>
        </>
      )}
      {kind === 'select' && (
        <>
          <MarkerGlyph kind="highlight" />
          <span className="absolute inset-0">
            <PieceToken type={PieceType.Tower} owner={0} selected />
          </span>
        </>
      )}
      {kind === 'move' && <MarkerGlyph kind="move" />}
      {kind === 'capture' && (
        <>
          <span className="absolute inset-0">
            <PieceToken type={PieceType.Guard} owner={1} />
          </span>
          <MarkerGlyph kind="capture" />
        </>
      )}
      {kind === 'shift' && <MarkerGlyph kind="shift" />}
      {kind === 'push' && <MarkerGlyph kind="push" />}
      {kind === 'deploy' && <MarkerGlyph kind="deploy" />}
      {/* As on the play board: a small dashed square in pale ink at the centre of the square. */}
      {kind === 'mirror' && <span className="theme-dark absolute inset-[30%] rounded-[4px] border border-dashed border-fg/50" />}
      {kind === 'node' && (
        <>
          <span className="objective-node absolute inset-[12%]" />
          <span className="absolute inset-0 grid place-items-center text-[16px] leading-none">
            <NodeMark />
          </span>
        </>
      )}
      {kind === 'shield' && (
        <>
          <span className="absolute inset-0 bg-team-blue/25" />
          <span className="absolute inset-0">
            <PieceToken type={PieceType.Warden} owner={0} shielded />
          </span>
        </>
      )}
      {kind === 'preview' && <span className="absolute inset-[6%] border border-dashed border-accent" />}
    </div>
  );
}

/* ------------------------------ Shortcuts ------------------------------ */

function shortcuts(m: ManualRules): { keys: string[]; action: string; where?: string }[] {
  return [
  { keys: ['1'], action: 'Surface view', where: 'Play' },
  { keys: ['2'], action: 'Shadow view', where: 'Play' },
  { keys: ['3'], action: 'Both boards', where: 'Play' },
  {
    keys: ['S'],
    action: m.gate ? 'Shift: the selected piece next to your Shifter, otherwise the Shifter' : 'Shift your Shifter to the other board',
    where: 'Play',
  },
  ...(m.rams ? [{ keys: ['P'], action: 'Push: pick a Ram that can push (again for the next)', where: 'Play' }] : []),
  ...(m.rules.recruitment
    ? [{ keys: ['R'], action: 'Recruit: pick a piece from your reserve (again for the next type), then click a marked square', where: 'Play' }]
    : []),
  {
    keys: ['W'],
    action: perSide(PieceType.Warden, m.rules) > 1 ? 'Raise the shield around the selected Warden (first press picks one)' : 'Raise your Warden’s shield',
    where: 'Play',
  },
  { keys: ['Esc'], action: 'Deselect the current piece (with none selected, cancel a planned move); in the game review, close it', where: 'Play' },
  { keys: ['←', '→'], action: 'Previous or next half-move', where: 'Review' },
  { keys: ['Home', 'End'], action: 'Start or final position', where: 'Review' },
  { keys: ['U'], action: 'Undo your last move', where: 'Play' },
  { keys: ['N'], action: 'New game (opens the new-game dialog)' },
  { keys: ['?'], action: 'Open these rules' },
  ];
}

export function AppGuideSection() {
  const m = useManualRules();
  const { rules } = m;
  const examples = useMemo(() => buildIllegalExamples(rules), [rules]);
  const push = useMemo(() => (m.rams ? buildPushDemo(rules) : null), [m.rams, rules]);
  const STEPS = steps(m, push);
  const MARKERS = markers(m);
  const SHORTCUTS = shortcuts(m);
  const openDialog = useGameStore((s) => s.openDialog);
  const setPage = useGameStore((s) => s.setPage);

  return (
    <RuleSection
      section={SECTIONS.app}
      lead="Everything you need to drive the game interface: selecting, moving, the special powers and the shortcuts."
    >
      <ol className="grid gap-x-10 gap-y-6 md:grid-cols-2">
        {STEPS.map((s, i) => (
          <li key={s.title} className="grid grid-cols-[1.75rem_minmax(0,1fr)] border-t border-line pt-3.5">
            <span className="num pt-[3px] text-[12px] text-fg-3" aria-hidden>
              {i + 1}.
            </span>
            <div>
              <h3 className="text-[15px] font-medium text-fg">{s.title}</h3>
              <p className="mt-1 text-[14px] leading-[1.6] text-fg-2">{s.text}</p>
            </div>
          </li>
        ))}
      </ol>

      <SubSection title="Reading the board">
        <ul className="grid gap-x-8 gap-y-4 sm:grid-cols-2 xl:grid-cols-3">
          {MARKERS.map((k) => (
            <li key={k.key} className="flex items-center gap-3.5">
              <MarkerSwatch kind={k.key} />
              <span className="min-w-0">
                <span className="block text-[14px] font-medium text-fg">{k.title}</span>
                <span className="block text-[13px] leading-snug text-fg-3">{k.text}</span>
              </span>
            </li>
          ))}
        </ul>
      </SubSection>

      <SubSection title="Illegal moves are explained">
        <p className="max-w-[68ch] text-[15px] leading-[1.65] text-fg-2">
          If you try something illegal, nothing moves: a notice tells you exactly which rule stopped you. These are real
          messages from the game engine, for attempts made from the starting position.
        </p>
        <dl className="mt-4 max-w-[68ch] border-t border-line">
          {examples.map((e) => (
            <div key={e.attempt} className="border-b border-line py-3">
              <dt className="text-[12.5px] text-fg-3">{e.attempt}</dt>
              <dd className="mt-0.5 text-[14px] leading-[1.55] text-fg">“{e.reason}”</dd>
            </div>
          ))}
        </dl>
      </SubSection>

      <div className="grid gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
        <SubSection title="Keyboard shortcuts" className={MEASURE}>
          <table className="w-full text-[14px]">
            <caption className="sr-only">Keyboard shortcuts</caption>
            <thead>
              <tr className="border-b border-line-strong text-left">
                <th scope="col" className="eyebrow py-2.5 pr-3 font-semibold">
                  Key
                </th>
                <th scope="col" className="eyebrow py-2.5 pr-3 font-semibold">
                  Action
                </th>
                <th scope="col" className="eyebrow py-2.5 text-right font-semibold">
                  Page
                </th>
              </tr>
            </thead>
            <tbody>
              {SHORTCUTS.map((s) => (
                <tr key={s.action} className="border-b border-line">
                  <td className="py-2.5 pr-3">
                    {s.keys.map((k) => (
                      <Kbd key={k}>{k}</Kbd>
                    ))}
                  </td>
                  <th scope="row" className="py-2.5 pr-3 text-left font-normal text-fg">
                    {s.action}
                  </th>
                  <td className="py-2.5 text-right text-[13px] text-fg-3">{s.where ?? 'Any'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-3 max-w-[68ch] text-[13px] leading-[1.6] text-fg-3">
            Shortcuts are ignored while a dialog is open or while you type in a field. To play by keyboard, <Kbd>Tab</Kbd> to a
            square and press <Kbd>Enter</Kbd> to select a piece or move to it; on the 3D board the arrow keys also step from
            square to square.
          </p>
        </SubSection>

        <div className="max-w-[68ch] space-y-8">
          <SubSection title="Settings">
            <p className="text-[14px] leading-[1.6] text-fg-2">
              Choose the colour theme and the board: the 2D board (the default), or sculpted 3D pieces seen from an angle or
              from above. Turn legal-move and last-move marks, coordinates, turning the boards to your side when you play
              Purple and animations on or off, and set the Hard AI’s thinking time and the AI’s minimum
              move delay.
            </p>
            <Button className="mt-3" onClick={() => openDialog('settings')}>
              Open settings
            </Button>
          </SubSection>
          <SubSection title="Your games are saved">
            <p className="text-[14px] leading-[1.6] text-fg-2">
              An unfinished game is saved automatically and restored when you come back. Finished games are listed on the
              Analysis page.
            </p>
            <Button className="mt-3" onClick={() => setPage('analysis')}>
              Open Analysis
            </Button>
          </SubSection>
        </div>
      </div>
    </RuleSection>
  );
}
