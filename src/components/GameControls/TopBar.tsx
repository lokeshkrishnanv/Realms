import { Menu, Plus, RotateCcw, Settings, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useGameStore, type BoardView, type Page } from '../../store/gameStore';
import { Button, Segmented } from '../ui';

const PAGES: { id: Page; label: string }[] = [
  { id: 'play', label: 'Play' },
  { id: 'rules', label: 'Rules' },
  { id: 'analysis', label: 'Analysis' },
  { id: 'lab', label: 'Test Lab' },
];

/** The Realms mark: two offset boards with a brass node where they overlap. */
export function LogoMark({ className = 'h-7 w-7' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <rect x="3.5" y="9.5" width="15" height="15" rx="1.5" fill="none" stroke="var(--text)" strokeWidth="2.4" />
      <rect x="13.5" y="5.5" width="15" height="15" rx="1.5" fill="none" stroke="var(--text-3)" strokeWidth="2.4" />
      <path d="M16 11.2 L19.8 15 L16 18.8 L12.2 15 Z" fill="var(--accent)" />
    </svg>
  );
}

export function Logo() {
  return (
    <span className="flex items-center gap-2.5">
      <LogoMark />
      <span className="display text-[21px] font-semibold leading-none tracking-[0.01em] text-fg">Realms</span>
    </span>
  );
}

function NavLinks({ onNavigate, vertical = false }: { onNavigate?: () => void; vertical?: boolean }) {
  const page = useGameStore((s) => s.page);
  const setPage = useGameStore((s) => s.setPage);
  return (
    <>
      {PAGES.map((p) => {
        const active = p.id === page;
        return (
          <button
            key={p.id}
            type="button"
            onClick={() => {
              setPage(p.id);
              onNavigate?.();
            }}
            aria-current={active ? 'page' : undefined}
            className={
              vertical
                ? `flex h-11 items-center rounded-[5px] px-3 text-left text-[15px] transition-colors ${active ? 'bg-fg/[0.06] text-fg' : 'text-fg-2 hover:bg-fg/[0.04] hover:text-fg'}`
                : `relative h-14 px-3 text-sm transition-colors ${active ? 'text-fg' : 'text-fg-3 hover:text-fg'}`
            }
          >
            {p.label}
            {!vertical && <span className={`absolute inset-x-3 bottom-0 h-[2px] rounded-full transition-colors ${active ? 'bg-accent' : 'bg-transparent'}`} />}
          </button>
        );
      })}
    </>
  );
}

/** Surface / Shadow / Both: which boards the play screen shows (keys 1, 2, 3). */
export function BoardViewSwitch() {
  const boardView = useGameStore((s) => s.boardView);
  const setBoardView = useGameStore((s) => s.setBoardView);
  return (
    <Segmented<BoardView>
      ariaLabel="Board view"
      value={boardView}
      onChange={setBoardView}
      size="sm"
      options={[
        { value: 'surface', label: 'Surface', title: 'Show the Surface board (1)' },
        { value: 'shadow', label: 'Shadow', title: 'Show the Shadow board (2)' },
        { value: 'both', label: 'Both', title: 'Both boards side by side (3)' },
      ]}
    />
  );
}

export function TopBar() {
  const page = useGameStore((s) => s.page);
  const setPage = useGameStore((s) => s.setPage);
  const openDialog = useGameStore((s) => s.openDialog);
  const matchInProgress = useGameStore((s) => !s.match.result && s.match.records.length > 0);
  const restart = useGameStore((s) => s.restart);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  const onRestart = () => {
    setMenuOpen(false);
    if (matchInProgress) openDialog('confirm-restart');
    else restart();
  };

  // Mobile menu: close on Escape / outside click, focus the first item when opened.
  useEffect(() => {
    if (!menuOpen) return;
    menu.current?.querySelector<HTMLElement>('button')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        menuButton.current?.focus();
      }
    };
    const onClick = (e: MouseEvent) => {
      if (!menu.current?.contains(e.target as Node) && !menuButton.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onClick);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onClick);
    };
  }, [menuOpen]);

  const viewToggle = <BoardViewSwitch />;

  return (
    <header className="sticky top-0 z-40 h-[var(--topbar-h)] border-b border-line bg-bg">
      <div className="mx-auto flex h-full max-w-[1760px] items-center gap-6 px-4 sm:px-6">
        <button
          type="button"
          onClick={() => setPage('play')}
          aria-label="Realms: back to the game"
          // A 36px touch target on phones around the 28px logo.
          className="shrink-0 max-sm:inline-flex max-sm:min-h-9 max-sm:items-center"
        >
          <Logo />
        </button>

        <nav className="hidden items-center md:flex" aria-label="Pages">
          <NavLinks />
        </nav>

        <div className="ml-auto flex items-center gap-2">
          {page === 'play' && <div className="hidden lg:block">{viewToggle}</div>}
          <Button size="sm" variant="primary" icon={Plus} onClick={() => openDialog('new-game')} title="New game (N)" className="max-sm:h-9">
            New game
          </Button>
          <div className="hidden items-center gap-1 md:flex">
            <Button size="sm" variant="ghost" icon={RotateCcw} onClick={onRestart} title="Restart with the same colour and difficulty">
              Restart
            </Button>
            <Button size="sm" variant="ghost" icon={Settings} onClick={() => openDialog('settings')} title="Settings" aria-label="Settings" />
          </div>
          <button
            ref={menuButton}
            type="button"
            className="grid h-9 w-9 place-items-center rounded-[5px] text-fg-2 transition-colors hover:bg-fg/[0.06] hover:text-fg md:hidden"
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={menuOpen}
            aria-controls="mobile-menu"
            onClick={() => setMenuOpen((o) => !o)}
          >
            {menuOpen ? <X className="h-5 w-5" strokeWidth={1.75} /> : <Menu className="h-5 w-5" strokeWidth={1.75} />}
          </button>
        </div>
      </div>

      {menuOpen && (
        <div
          id="mobile-menu"
          ref={menu}
          className="absolute inset-x-0 top-full z-40 animate-rise-in border-b border-line bg-bg px-4 pb-4 pt-2 shadow-[var(--shadow-2)] md:hidden"
        >
          <nav className="flex flex-col" aria-label="Pages">
            <NavLinks vertical onNavigate={() => setMenuOpen(false)} />
          </nav>
          <div className="mt-3 border-t border-line pt-3">
            {page === 'play' && <div className="mb-3">{viewToggle}</div>}
            <div className="flex gap-2">
              <Button size="sm" icon={RotateCcw} onClick={onRestart}>
                Restart
              </Button>
              <Button
                size="sm"
                icon={Settings}
                onClick={() => {
                  setMenuOpen(false);
                  openDialog('settings');
                }}
              >
                Settings
              </Button>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
