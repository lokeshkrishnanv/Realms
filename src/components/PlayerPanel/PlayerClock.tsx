/**
 * A player's clock in their bar. It shows what the engine's clock says (time
 * left is always computed from the clock's timestamps); only this small
 * component re-renders while a clock runs: every 100 ms under a minute (tenths
 * show), every 250 ms above.
 */
import { useEffect, useState } from 'react';
import { formatClock, lowTimeThreshold, timeLeft } from '../../engine/clock';
import { useGameStore } from '../../store/gameStore';
import { PLAYER_NAMES, type Player } from '../../types/game';

/** The current time, refreshed every `intervalMs` while `active`. */
function useTick(active: boolean, intervalMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [active, intervalMs]);
  return now;
}

export function PlayerClock({ player }: { player: Player }) {
  const clock = useGameStore((s) => s.match.clock);
  const over = useGameStore((s) => s.match.result !== null);
  const running = !!clock && !over && clock.running === player;
  // Tenths are shown under a minute, so the display refreshes faster there.
  const fast = !!clock && clock.remaining[player] < 61_000;
  const now = useTick(running, fast ? 100 : 250);
  if (!clock) return null;
  const left = timeLeft(clock, player, running ? Math.max(now, Date.now()) : clock.since);
  const low = left <= lowTimeThreshold(clock.initialMs);
  const out = left <= 0;
  return (
    <div
      role="timer"
      aria-label={`${PLAYER_NAMES[player]}'s clock: ${formatClock(left)}${running ? ', running' : ''}${out ? ', time is up' : ''}`}
      data-running={running || undefined}
      data-low={low || undefined}
      className={`num shrink-0 rounded-[5px] border px-2 py-1 text-[16px] font-medium leading-none tabular-nums transition-colors duration-200 sm:px-2.5 sm:text-[18px] ${
        low
          ? `border-bad/70 bg-bad/10 text-bad ${running ? 'animate-low-time' : ''}`
          : running
            ? 'border-accent/80 bg-accent-soft text-fg'
            : 'border-line text-fg-3'
      }`}
    >
      {formatClock(left)}
    </div>
  );
}
