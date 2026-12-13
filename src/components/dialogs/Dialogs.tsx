import { ChartLine, Flag, RotateCcw, Settings, Swords } from 'lucide-react';
import { useMemo, useState, type CSSProperties } from 'react';
import { Position } from '../../engine/gameState';
import { MAX_TIME_MS, MIN_TIME_MS, TIME_PRESETS, describeTimeControl, formatClock, parseCustomTime, type TimeControl } from '../../engine/clock';
import { resultSummary } from '../../engine/game';
import { defaultRulesetId, getVariant, playableRulesets } from '../../engine/variants';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { NodeMark } from '../Board/BoardShell';
import { MiniBoard } from '../Board/MiniBoard';
import { LogoMark } from '../GameControls/TopBar';
import { DIFFICULTY_LABELS, PLAYER_NAMES, PieceType, RESULT_REASON_LABELS, type Difficulty, type Player, type RulesConfig } from '../../types/game';
import { hasWebGL } from '../../hooks/useWebGL';
import { DEFAULT_SETTINGS, useGameStore, type Settings as SettingsShape } from '../../store/gameStore';
import { PieceToken } from '../Piece/PieceToken';
import { Button, Modal, Segmented, Toggle } from '../ui';

const NUMBER_WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
const numberWord = (n: number) => NUMBER_WORDS[n] ?? String(n);

/** How a ruleset is won, in one sentence: "To win, occupy all four objective nodes at the same moment, ..." */
function winSentence(rules: Partial<RulesConfig>): string {
  const total = rules.objectives?.length ?? 3;
  const need = Math.min(total, rules.nodesToWin ?? total);
  const nodes = need === total ? `all ${numberWord(total)} objective nodes` : `any ${numberWord(need)} of the ${numberWord(total)} objective nodes`;
  const how = rules.victory === 'hold' ? 'and keep them through the AI’s reply' : 'at the same moment';
  const elimination = rules.elimination === false ? '' : ', or capture every enemy piece';
  return `To win, occupy ${nodes} ${how}${elimination}.`;
}

const DIFFICULTY_INFO: Record<Difficulty, string> = {
  easy: 'Looks two moves ahead and sometimes settles for a weaker move. Still stops an immediate win.',
  medium: 'Looks four moves ahead and resolves every capture sequence before judging a position.',
  hard: 'Searches as deep as its thinking time allows (usually ten moves or more), with a self-trained evaluation.',
};

function Choice({
  selected,
  onSelect,
  children,
  className = '',
}: {
  selected: boolean;
  onSelect: () => void;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={`relative rounded-[6px] border text-left transition-colors duration-150 ${
        selected ? 'border-accent bg-accent-soft' : 'border-line bg-elev-2/40 hover:border-line-strong hover:bg-elev-2'
      } ${className}`}
    >
      {children}
    </button>
  );
}

/**
 * The welcome, every time the site opens: what Realms is, the two boards in
 * their starting position and the goal, appearing one after another, then the
 * button that starts a new game (colour and difficulty next), bottom centre.
 * A player with an unfinished game can go back to it instead.
 */
function WelcomeDialog() {
  const open = useGameStore((s) => s.dialog === 'welcome');
  const close = useGameStore((s) => s.closeDialog);
  const openDialog = useGameStore((s) => s.openDialog);
  const continueGame = useGameStore((s) => s.continueGame);
  const unfinished = useGameStore((s) => !s.match.result && s.match.records.length > 0);
  const animations = useGameStore((s) => s.settings.animations);
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const rules = getVariant(defaultRulesetId()).rules;
  const start = useMemo(() => Position.initial(rules), [rules]);
  const recruitment = rules.recruitment;
  // Each part rises in after the one before; with animations off everything is there at once.
  const calm = !animations || reducedMotion;
  const appear = (i: number): CSSProperties => ({ animation: `rise-in 560ms cubic-bezier(0.2,0.8,0.2,1) ${calm ? 0 : 120 + i * 280}ms both` });

  return (
    <Modal open={open} onClose={close} title="Welcome to Realms" width="max-w-[600px]" dismissible={false} bare>
      <div className="flex flex-col items-center px-1 pb-2 pt-5 text-center sm:px-4">
        <div style={appear(0)} className="flex items-center gap-3">
          <LogoMark className="h-10 w-10" />
          <span className="display text-[40px] font-semibold leading-none tracking-[0.01em] text-fg">Realms</span>
        </div>
        <p style={appear(1)} className="mt-3 max-w-[40ch] text-[15px] leading-relaxed text-fg-2">
          A strategy game for two, played on two linked boards.
        </p>

        <div style={appear(2)} className="mt-6 grid w-full max-w-[420px] grid-cols-2 gap-4">
          {([0, 1] as const).map((dim) => (
            <figure key={dim} className="min-w-0">
              <MiniBoard position={start} dimension={dim} showTitle={false} showCoordinates={false} />
              <figcaption className="display mt-1.5 text-[14px] text-fg">{dim === 0 ? 'The Surface' : 'The Shadow'}</figcaption>
            </figure>
          ))}
        </div>

        <ul style={appear(3)} className="mt-6 max-w-[440px] space-y-2.5 text-left text-[14px] leading-snug text-fg-2">
          <li className="flex gap-2.5">
            <NodeMark className="mt-[0.35em] shrink-0" />
            <span>
              <strong className="font-medium text-fg">Win</strong> by occupying all four nodes at the same moment, or by capturing
              every enemy piece.
            </span>
          </li>
          <li className="flex gap-2.5">
            <NodeMark className="mt-[0.35em] shrink-0" />
            <span>
              <strong className="font-medium text-fg">Cross</strong> between the boards with your Shifter: it, and any piece beside
              it, can step to the same square on the other board.
            </span>
          </li>
          {recruitment && (
            <li className="flex gap-2.5">
              <NodeMark className="mt-[0.35em] shrink-0" />
              <span>
                <strong className="font-medium text-fg">Recruit</strong> the pieces you capture: spend a turn to bring one back,
                on your side{recruitment.sameBoard ? ' of the board where you took it' : ''}.
              </span>
            </li>
          )}
        </ul>

        <div style={appear(5)} className="mt-8 flex flex-col items-center gap-2.5">
          {/* A game only starts once a time control is chosen: cancelling the next dialog comes back here. */}
          <Button variant="primary" size="lg" icon={Swords} onClick={() => openDialog('new-game', 'welcome')} data-autofocus>
            Start a new game
          </Button>
          {unfinished && (
            <button
              type="button"
              onClick={continueGame}
              className="min-h-9 text-[13px] text-fg-3 underline-offset-2 transition-colors hover:text-fg hover:underline sm:min-h-0"
            >
              Continue your unfinished game
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}

function NewGameDialog() {
  const open = useGameStore((s) => s.dialog === 'new-game');
  const close = useGameStore((s) => s.closeDialog);
  const newGame = useGameStore((s) => s.newGame);
  const currentColor = useGameStore((s) => s.humanColor);
  const currentDifficulty = useGameStore((s) => s.difficulty);
  const currentRuleset = useGameStore((s) => s.ruleset);
  const [color, setColor] = useState<'0' | '1' | 'random'>(String(currentColor) as '0' | '1');
  const [difficulty, setDifficulty] = useState<Difficulty>(currentDifficulty);
  const [ruleset, setRuleset] = useState<string>(currentRuleset);
  const rulesets = playableRulesets();
  const chosenRules = getVariant(ruleset).rules;
  // Time for each player: a preset, or a custom time typed in minutes and seconds. None is chosen until the player picks.
  const lastTc = useGameStore((s) => s.timeControl);
  const lastPreset = lastTc ? TIME_PRESETS.findIndex((p) => p.initialMs === lastTc.initialMs) : -1;
  const [timeChoice, setTimeChoice] = useState<number | 'custom' | null>(lastTc ? (lastPreset >= 0 ? lastPreset : 'custom') : null);
  const [customMin, setCustomMin] = useState(lastTc && lastPreset < 0 ? String(Math.floor(lastTc.initialMs / 60_000)) : '2');
  const [customSec, setCustomSec] = useState(lastTc && lastPreset < 0 ? String(Math.round(lastTc.initialMs / 1000) % 60) : '30');
  const custom = parseCustomTime(customMin, customSec);
  const timeControl: TimeControl | null =
    timeChoice === null ? null : timeChoice === 'custom' ? (custom.ok ? custom.tc : null) : TIME_PRESETS[timeChoice];

  return (
    <Modal
      open={open}
      onClose={close}
      title="New game"
      icon={Swords}
      width="max-w-[560px]"
      footer={
        <>
          <Button variant="ghost" onClick={close}>
            Cancel
          </Button>
          <Button
            variant="primary"
            data-autofocus
            disabled={timeControl === null}
            title={timeControl === null ? 'Choose the time for each player first' : undefined}
            onClick={() =>
              timeControl && newGame({ humanColor: color === 'random' ? 'random' : (Number(color) as Player), difficulty, ruleset, timeControl })
            }
          >
            Start game
          </Button>
        </>
      }
    >
      <div className="space-y-6">
        <section>
          <h3 className="eyebrow mb-2">Play as</h3>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { v: '0', label: 'Blue', sub: 'Moves first', owner: 0 as Player },
                { v: '1', label: 'Purple', sub: 'Moves second', owner: 1 as Player },
                { v: 'random', label: 'Random', sub: 'Decided now', owner: null },
              ] as const
            ).map((o) => (
              <Choice key={o.v} selected={color === o.v} onSelect={() => setColor(o.v)} className="flex flex-col items-center px-3 pb-3 pt-2">
                <span className="flex h-14 items-end">
                  {o.owner === null ? (
                    <span className="flex items-end">
                      <PieceToken type={PieceType.Core} owner={0} size="40px" />
                      <span className="-ml-3">
                        <PieceToken type={PieceType.Core} owner={1} size="40px" />
                      </span>
                    </span>
                  ) : (
                    <PieceToken type={PieceType.Core} owner={o.owner} size="52px" />
                  )}
                </span>
                <span className="mt-1.5 text-sm font-medium text-fg">{o.label}</span>
                <span className="text-xs text-fg-3">{o.sub}</span>
              </Choice>
            ))}
          </div>
        </section>

        <section>
          <h3 className="eyebrow mb-2">Opponent</h3>
          <div className="divide-y divide-line overflow-hidden rounded-[6px] border border-line">
            {(['easy', 'medium', 'hard'] as Difficulty[]).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDifficulty(d)}
                aria-pressed={difficulty === d}
                className={`flex w-full items-start gap-3 px-3.5 py-2.5 text-left transition-colors ${
                  difficulty === d ? 'bg-accent-soft' : 'hover:bg-elev-2'
                }`}
              >
                <span
                  className={`mt-1 grid h-3.5 w-3.5 shrink-0 place-items-center rounded-full border ${
                    difficulty === d ? 'border-accent' : 'border-line-strong'
                  }`}
                  aria-hidden
                >
                  {difficulty === d && <span className="h-1.5 w-1.5 rounded-full bg-accent" />}
                </span>
                <span>
                  <span className="block text-sm font-medium text-fg">{DIFFICULTY_LABELS[d]}</span>
                  <span className="block text-xs leading-snug text-fg-3">{DIFFICULTY_INFO[d]}</span>
                </span>
              </button>
            ))}
          </div>
        </section>

        {rulesets.length > 1 && (
          <section>
            <h3 className="eyebrow mb-2">Rules</h3>
            <div className="grid gap-2">
              {rulesets.map((r) => (
                <Choice key={r.id} selected={ruleset === r.id} onSelect={() => setRuleset(r.id)} className="px-3.5 py-2.5">
                  <span className="flex items-baseline gap-2 text-sm font-medium text-fg">
                    {r.name}
                    {r.recommended && <span className="text-[11px] font-medium text-accent">Recommended</span>}
                  </span>
                  <span className="mt-0.5 block text-xs leading-snug text-fg-3">{r.description}</span>
                </Choice>
              ))}
            </div>
          </section>
        )}

        <section>
          <h3 className="eyebrow mb-2">Time for each player</h3>
          <div className="grid grid-cols-5 gap-2" role="group" aria-label="Time for each player">
            {/* Each time reads "10 min", centred in its box. */}
            {TIME_PRESETS.map((p, i) => (
              <Choice key={p.initialMs} selected={timeChoice === i} onSelect={() => setTimeChoice(i)} className="flex min-h-12 items-center justify-center px-1 py-2.5">
                <span className="flex items-baseline justify-center gap-1 whitespace-nowrap">
                  <span className="num text-[17px] font-medium leading-none text-fg">{p.initialMs / 60_000}</span>
                  <span className="text-[13px] leading-none text-fg-2">min</span>
                  <span className="sr-only"> each</span>
                </span>
              </Choice>
            ))}
            <Choice selected={timeChoice === 'custom'} onSelect={() => setTimeChoice('custom')} className="flex min-h-12 items-center justify-center px-1 py-2.5">
              <span className="text-[14px] font-medium leading-none text-fg">Custom</span>
            </Choice>
          </div>
          {timeChoice === 'custom' && (
            <div className="mt-3 flex flex-wrap items-end gap-3">
              <label className="text-xs text-fg-3">
                Minutes
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={MAX_TIME_MS / 60_000}
                  value={customMin}
                  onChange={(e) => setCustomMin(e.target.value)}
                  aria-invalid={!custom.ok || undefined}
                  className="num mt-1 block h-9 w-20 rounded-[5px] border border-line-strong bg-elev-2 px-2 text-sm text-fg"
                />
              </label>
              <label className="text-xs text-fg-3">
                Seconds
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={59}
                  value={customSec}
                  onChange={(e) => setCustomSec(e.target.value)}
                  aria-invalid={!custom.ok || undefined}
                  className="num mt-1 block h-9 w-20 rounded-[5px] border border-line-strong bg-elev-2 px-2 text-sm text-fg"
                />
              </label>
              <p className={`pb-2 text-xs ${custom.ok ? 'text-fg-3' : 'text-bad'}`} role={custom.ok ? undefined : 'alert'}>
                {custom.ok
                  ? `From ${formatClock(MIN_TIME_MS)} to ${MAX_TIME_MS / 3_600_000} hours each.`
                  : custom.reason}
              </p>
            </div>
          )}
          <p className="mt-3 text-xs leading-relaxed text-fg-3" aria-live="polite">
            {timeControl ? (
              <>
                Each player starts with <span className="num text-fg">{formatClock(timeControl.initialMs)}</span> (
                {describeTimeControl(timeControl)}): Blue <span className="num">{formatClock(timeControl.initialMs)}</span>, Purple{' '}
                <span className="num">{formatClock(timeControl.initialMs)}</span>. A clock runs only on its player&apos;s turn; at zero,
                that player loses on time.
              </>
            ) : (
              'Choose the time for each player to start.'
            )}
          </p>
        </section>

        <p className="text-xs leading-relaxed text-fg-3">
          {winSentence(chosenRules)} New to Realms? The Rules page explains every piece.
        </p>
      </div>
    </Modal>
  );
}

function SettingsDialog() {
  const open = useGameStore((s) => s.dialog === 'settings');
  const close = useGameStore((s) => s.closeDialog);
  const settings = useGameStore((s) => s.settings);
  const update = useGameStore((s) => s.updateSettings);
  const webgl = hasWebGL();
  return (
    <Modal
      open={open}
      onClose={close}
      title="Settings"
      icon={Settings}
      footer={
        <>
          <Button variant="ghost" onClick={() => update(DEFAULT_SETTINGS)}>
            Reset to defaults
          </Button>
          <Button variant="primary" onClick={close}>
            Done
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <section>
          <h3 className="eyebrow mb-1">Appearance</h3>
          <div className="divide-y divide-line">
            <div className="flex flex-wrap items-center justify-between gap-3 py-2.5">
              <span className="text-sm text-fg">Theme</span>
              <Segmented<SettingsShape['theme']>
                size="sm"
                ariaLabel="Theme"
                value={settings.theme}
                onChange={(v) => update({ theme: v })}
                options={[
                  { value: 'system', label: 'System' },
                  { value: 'dark', label: 'Dark' },
                  { value: 'light', label: 'Light' },
                ]}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 py-2.5">
              <span>
                <span className="block text-sm text-fg">Board</span>
                <span className="block text-xs text-fg-3">
                  {webgl ? 'The 2D board, or sculpted 3D pieces on an angled table.' : '3D is not available on this device, so the 2D board is used.'}
                </span>
              </span>
              <Segmented<SettingsShape['boardRenderer']>
                size="sm"
                ariaLabel="Board style"
                value={webgl ? settings.boardRenderer : '2d'}
                onChange={(v) => update({ boardRenderer: v })}
                options={[
                  { value: '2d', label: '2D' },
                  ...(webgl ? [{ value: '3d' as const, label: '3D' }] : []),
                ]}
              />
            </div>
            {webgl && settings.boardRenderer === '3d' && (
              <div className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                <span className="text-sm text-fg">3D camera</span>
                <Segmented<SettingsShape['camera3d']>
                  size="sm"
                  ariaLabel="3D camera"
                  value={settings.camera3d}
                  onChange={(v) => update({ camera3d: v })}
                  options={[
                    { value: 'angled', label: 'Angled' },
                    { value: 'top', label: 'Top-down' },
                  ]}
                />
              </div>
            )}
            <Toggle checked={settings.animations} onChange={(v) => update({ animations: v })} label="Animations" description="Piece movement, captures and ability effects." />
          </div>
        </section>

        <section>
          <h3 className="eyebrow mb-1">Board aids</h3>
          <div className="divide-y divide-line">
            <Toggle checked={settings.showLegalMoves} onChange={(v) => update({ showLegalMoves: v })} label="Mark legal moves" description="Dots for moves and rings for captures when a piece is selected." />
            <Toggle checked={settings.showLastMove} onChange={(v) => update({ showLastMove: v })} label="Mark the last move" />
            <Toggle checked={settings.showCoordinates} onChange={(v) => update({ showCoordinates: v })} label="Coordinates on the 2D board" />
            <Toggle
              checked={settings.orientToPlayer}
              onChange={(v) => update({ orientToPlayer: v })}
              label="Turn the boards to my side"
              description="When you play Purple, your pieces are shown at the bottom."
            />
          </div>
        </section>

        <section>
          <h3 className="eyebrow mb-1">Opponent</h3>
          <div className="divide-y divide-line">
            <div className="flex flex-wrap items-center justify-between gap-3 py-2.5">
              <span>
                <span className="block text-sm text-fg">Hard AI thinking time</span>
                <span className="block text-xs text-fg-3">More time searches deeper.</span>
              </span>
              <Segmented<string>
                size="sm"
                ariaLabel="Hard AI thinking time"
                value={String(settings.hardThinkMs)}
                onChange={(v) => update({ hardThinkMs: Number(v) })}
                options={[
                  { value: '1000', label: '1s' },
                  { value: '3000', label: '3s' },
                  { value: '6000', label: '6s' },
                  { value: '10000', label: '10s' },
                ]}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 py-2.5">
              <span className="text-sm text-fg">Minimum AI move delay</span>
              <Segmented<string>
                size="sm"
                ariaLabel="Minimum AI move delay"
                value={String(settings.aiMoveDelayMs)}
                onChange={(v) => update({ aiMoveDelayMs: Number(v) })}
                options={[
                  { value: '0', label: 'None' },
                  { value: '450', label: '0.45s' },
                  { value: '1000', label: '1s' },
                ]}
              />
            </div>
          </div>
        </section>
      </div>
    </Modal>
  );
}

/**
 * The end of a game: who won, and two choices. Rematch opens the new-game
 * dialog (colour and difficulty); Analyse opens the game review, to step
 * through the game on the boards.
 */
function GameOverDialog() {
  const open = useGameStore((s) => s.dialog === 'game-over');
  const close = useGameStore((s) => s.closeDialog);
  const match = useGameStore((s) => s.match);
  const humanColor = useGameStore((s) => s.humanColor);
  const difficulty = useGameStore((s) => s.difficulty);
  const openDialog = useGameStore((s) => s.openDialog);
  const startReview = useGameStore((s) => s.startReview);
  if (!match.result) return <Modal open={false} onClose={close} title="Game over">{null}</Modal>;
  const result = match.result;
  const won = result.winner === humanColor;
  const draw = result.winner === null;
  const title = draw ? 'Draw' : won ? 'You won' : 'You lost';
  const tone = draw ? 'text-fg' : won ? 'text-good' : 'text-bad';
  const winner: Player | null = result.winner;

  return (
    <Modal
      open={open}
      onClose={close}
      title="Game over"
      width="max-w-[480px]"
      footer={
        <div className="grid w-full grid-cols-2 gap-2">
          <Button variant="primary" icon={RotateCcw} onClick={() => openDialog('new-game')} data-autofocus>
            Rematch
          </Button>
          <Button icon={ChartLine} onClick={startReview}>
            Analyse
          </Button>
        </div>
      }
    >
      <div className="flex items-center gap-5">
        <div className="flex h-24 w-20 shrink-0 items-end justify-center">
          {winner === null ? (
            <span className="flex items-end">
              <PieceToken type={PieceType.Core} owner={0} size="56px" />
              <span className="-ml-5">
                <PieceToken type={PieceType.Core} owner={1} size="56px" />
              </span>
            </span>
          ) : (
            <PieceToken type={PieceType.Core} owner={winner} size="80px" />
          )}
        </div>
        <div>
          <div className={`display text-[34px] font-medium leading-none ${tone}`}>{title}</div>
          <p className="mt-2 text-sm text-fg">{resultSummary(result, match.rules)}</p>
          <p className="mt-0.5 text-xs text-fg-3">
            {RESULT_REASON_LABELS[result.reason]}. You played {PLAYER_NAMES[humanColor]} against the {DIFFICULTY_LABELS[difficulty]} AI.
          </p>
        </div>
      </div>
    </Modal>
  );
}

function ConfirmDialogs() {
  const dialog = useGameStore((s) => s.dialog);
  const close = useGameStore((s) => s.closeDialog);
  const restart = useGameStore((s) => s.restart);
  const resign = useGameStore((s) => s.resign);
  return (
    <>
      <Modal
        open={dialog === 'confirm-restart'}
        onClose={close}
        title="Restart the match?"
        icon={RotateCcw}
        footer={
          <>
            <Button variant="ghost" onClick={close} data-autofocus>
              Keep playing
            </Button>
            <Button variant="primary" onClick={restart}>
              Restart
            </Button>
          </>
        }
      >
        <p className="text-sm text-fg-2">
          The current game will be abandoned and a new one starts with the same colour, difficulty and rules. Every piece, shield and
          objective is reset.
        </p>
      </Modal>
      <Modal
        open={dialog === 'confirm-resign'}
        onClose={close}
        title="Resign this game?"
        icon={Flag}
        footer={
          <>
            <Button variant="ghost" onClick={close} data-autofocus>
              Cancel
            </Button>
            <Button variant="danger" onClick={resign}>
              Resign
            </Button>
          </>
        }
      >
        <p className="text-sm text-fg-2">The AI will be awarded the win. The game is saved for analysis.</p>
      </Modal>
    </>
  );
}

/** All modal dialogs of the app. */
export function Dialogs() {
  const dialog = useGameStore((s) => s.dialog);
  return (
    <>
      {dialog === 'welcome' && <WelcomeDialog />}
      {dialog === 'new-game' && <NewGameDialog />}
      <SettingsDialog />
      <GameOverDialog />
      <ConfirmDialogs />
    </>
  );
}
