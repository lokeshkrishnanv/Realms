import { ChevronDown } from 'lucide-react';
import { useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { SECTION_IDS, SECTION_ORDER, scrollToSection } from './rulesNav';

const LARGE = '(min-width: 1024px)';

/** Distance from the top of the viewport at which a chapter counts as the one being read. */
function spyOffset(): number {
  return typeof window.matchMedia === 'function' && window.matchMedia(LARGE).matches ? 140 : 180;
}

/** Id of the chapter currently being read. */
export function useActiveSection(ids: readonly string[]): string {
  const [active, setActive] = useState(ids[0]);
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      let current = ids[0];
      const offset = spyOffset();
      for (const id of ids) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top - offset <= 0) current = id;
      }
      // At the very bottom the last (short) chapter is the one being read.
      const doc = document.documentElement;
      if (window.innerHeight + window.scrollY >= doc.scrollHeight - 4) current = ids[ids.length - 1];
      setActive(current);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [ids]);
  return active;
}

const pad = (n: number) => String(n).padStart(2, '0');

function ChapterLinks({ active, onGo, roomy = false }: { active: string; onGo: (id: string) => (e: MouseEvent<HTMLAnchorElement>) => void; roomy?: boolean }) {
  return (
    <ol className="border-l border-line">
      {SECTION_ORDER.map((s, i) => {
        const current = s.id === active;
        return (
          <li key={s.id}>
            <a
              href={`#${s.id}`}
              onClick={onGo(s.id)}
              aria-current={current ? 'location' : undefined}
              className={`-ml-px flex items-baseline gap-3 border-l py-1.5 pl-4 pr-2 transition-colors duration-150 ${
                roomy ? 'min-h-10 items-center text-[15px]' : 'text-[13.5px] leading-snug'
              } ${current ? 'border-accent text-fg' : 'border-transparent text-fg-3 hover:border-line-strong hover:text-fg'}`}
            >
              <span className={`num w-5 shrink-0 text-[11px] ${current ? 'text-accent-strong' : ''}`}>{pad(i + 1)}</span>
              {s.short}
            </a>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * Sticky table of contents for large screens. Links are real anchors (#id) enhanced with smooth scrolling.
 * It tracks the chapter being read itself, so scrolling re-renders only the contents, never the manual.
 */
export function TableOfContents({ footer }: { footer?: ReactNode }) {
  const active = useActiveSection(SECTION_IDS);
  const go = (id: string) => (e: MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    scrollToSection(id);
  };
  return (
    <nav
      aria-label="Rules contents"
      className="sticky top-[calc(var(--topbar-h)+2rem)] max-h-[calc(100dvh-var(--topbar-h)-3rem)] overflow-y-auto pb-6 pt-2 sm:pt-8"
    >
      <p className="eyebrow mb-4">Contents</p>
      <ChapterLinks active={active} onGo={go} />
      {footer && <div className="mt-7">{footer}</div>}
    </nav>
  );
}

/**
 * Small and medium screens: a slim bar under the top bar that names the
 * current chapter and opens the full contents.
 */
export function ContentsBar() {
  const active = useActiveSection(SECTION_IDS);
  const [open, setOpen] = useState(false);
  const index = Math.max(0, SECTION_ORDER.findIndex((s) => s.id === active));
  const current = SECTION_ORDER[index];

  const go = (id: string) => (e: MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    // Collapse the list first so the scroll target is measured in the final layout.
    flushSync(() => setOpen(false));
    scrollToSection(id);
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <nav aria-label="Rules contents" className="sticky top-[var(--topbar-h)] z-30 border-b border-line bg-bg lg:hidden">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls="rules-contents-list"
        className="flex min-h-12 w-full items-center gap-3 text-left"
      >
        <span className="eyebrow shrink-0">Contents</span>
        <span className="min-w-0 flex-1 truncate text-[14px] text-fg">
          <span className="num mr-2 text-[11px] text-accent-strong">{pad(index + 1)}</span>
          {current.short}
        </span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-fg-3 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
          strokeWidth={1.75}
          aria-hidden
        />
      </button>
      {open && (
        <div id="rules-contents-list" className="max-h-[min(70dvh,520px)] animate-fade-in overflow-y-auto pb-4 pt-1">
          <ChapterLinks active={active} onGo={go} roomy />
        </div>
      )}
    </nav>
  );
}
