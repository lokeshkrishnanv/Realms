/**
 * Shared UI primitives - the REALMS design system in components.
 * Quiet surfaces, hairlines, one brass accent; real hover / pressed / disabled /
 * loading states; accessible modals and tooltips.
 */
import { X, type LucideIcon } from 'lucide-react';
import {
  cloneElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactElement,
  type Ref,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';

/* ------------------------------ Spinner ----------------------------- */

export function Spinner({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={`animate-spin ${className}`} aria-hidden>
      <circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="1.75" />
      <path d="M8 1.75a6.25 6.25 0 0 1 6.25 6.25" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
    </svg>
  );
}

/* ------------------------------ Button ------------------------------ */

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'gold';
type ButtonSize = 'sm' | 'md' | 'lg';

const VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-accent text-accent-fg shadow-[inset_0_1px_0_rgb(255_255_255/0.25)] hover:bg-accent-strong',
  secondary: 'border border-line-strong bg-elev-2 text-fg hover:border-fg-3/50 hover:bg-elev',
  ghost: 'text-fg-2 hover:bg-fg/[0.06] hover:text-fg',
  danger: 'border border-bad/40 text-bad hover:bg-bad/10',
  // Kept for older call sites: an outlined accent button.
  gold: 'border border-accent/50 text-accent hover:bg-accent-soft',
};
const SIZES: Record<ButtonSize, string> = {
  sm: 'h-8 px-2.5 text-[13px] gap-1.5',
  md: 'h-9 px-3.5 text-sm gap-2',
  lg: 'h-11 px-5 text-[15px] gap-2',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Lets a page move focus to the button (React 19 passes refs as props). */
  ref?: Ref<HTMLButtonElement>;
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: LucideIcon;
  /** Shows a spinner, disables the button and announces "busy". */
  loading?: boolean;
}

export function Button({
  variant = 'secondary',
  size = 'md',
  icon: Icon,
  loading = false,
  disabled,
  className = '',
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type="button"
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`inline-flex select-none items-center justify-center whitespace-nowrap rounded-[5px] font-medium transition-[background-color,border-color,color,transform] duration-150 active:translate-y-px disabled:pointer-events-none disabled:opacity-45 ${VARIANTS[variant]} ${SIZES[size]} ${className}`}
      {...rest}
    >
      {loading ? <Spinner className={size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4'} /> : Icon && <Icon className={size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4'} strokeWidth={1.75} />}
      {children}
    </button>
  );
}

/* ------------------------- Segmented control ------------------------ */

export interface SegmentOption<T extends string> {
  value: T;
  label: ReactNode;
  icon?: LucideIcon;
  title?: string;
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  size = 'md',
  className = '',
  ariaLabel,
}: {
  value: T;
  options: SegmentOption<T>[];
  onChange: (v: T) => void;
  size?: 'sm' | 'md';
  className?: string;
  ariaLabel?: string;
}) {
  const group = useRef<HTMLDivElement>(null);
  const selected = Math.max(0, options.findIndex((o) => o.value === value));
  // The radio-group keyboard pattern: one tab stop (the selected option); arrow keys,
  // Home and End move the selection and the focus together.
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    let next = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (selected + 1) % options.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (selected - 1 + options.length) % options.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = options.length - 1;
    if (next < 0) return;
    e.preventDefault();
    e.stopPropagation();
    onChange(options[next].value);
    group.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus();
  };
  return (
    <div
      ref={group}
      role="radiogroup"
      aria-label={ariaLabel}
      onKeyDown={onKeyDown}
      className={`inline-flex rounded-[6px] border border-line bg-sunken p-0.5 ${className}`}
    >
      {options.map((o, i) => {
        const active = o.value === value;
        const Icon = o.icon;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={i === selected ? 0 : -1}
            title={o.title}
            onClick={() => onChange(o.value)}
            className={`inline-flex items-center gap-1.5 rounded-[4px] font-medium transition-colors duration-150 ${
              size === 'sm' ? 'h-7 px-2.5 text-xs' : 'h-8 px-3 text-sm'
            } ${active ? 'bg-elev-2 text-fg shadow-[0_1px_0_var(--line-strong)]' : 'text-fg-2 hover:text-fg'}`}
          >
            {Icon && <Icon className="h-3.5 w-3.5" strokeWidth={1.75} />}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------ Toggle ------------------------------ */

export function Toggle({
  checked,
  onChange,
  label,
  description,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: ReactNode;
  description?: ReactNode;
}) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-4 py-2.5">
      <label htmlFor={id} className="cursor-pointer">
        <span className="block text-sm text-fg">{label}</span>
        {description && <span className="block text-xs text-fg-3">{description}</span>}
      </label>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative mt-0.5 h-5 w-9 shrink-0 rounded-full border transition-colors duration-150 ${
          checked ? 'border-accent bg-accent' : 'border-line-strong bg-sunken'
        }`}
      >
        <span
          className={`absolute top-[2px] h-3.5 w-3.5 rounded-full shadow transition-transform duration-150 ${
            checked ? 'translate-x-[18px] bg-accent-fg' : 'translate-x-[2px] bg-fg-3'
          }`}
        />
      </button>
    </div>
  );
}

/* ------------------------------- Stat ------------------------------- */

export function Stat({
  label,
  value,
  hint,
  accent = 'text-fg',
}: {
  label: ReactNode;
  value: ReactNode;
  hint?: ReactNode;
  accent?: string;
}) {
  return (
    <div className="min-w-0 border-l border-line py-1 pl-3">
      <div className="eyebrow truncate">{label}</div>
      <div className={`num mt-0.5 text-lg font-medium ${accent}`}>{value}</div>
      {hint && <div className="text-[11px] text-fg-3">{hint}</div>}
    </div>
  );
}

/* ------------------------------- Badge ------------------------------ */

const BADGE_TONES = {
  blue: 'text-team-blue bg-team-blue-soft',
  purple: 'text-team-purple bg-team-purple-soft',
  gold: 'text-accent bg-accent-soft',
  neutral: 'text-fg-2 bg-fg/[0.06]',
  green: 'text-good bg-good/10',
  red: 'text-bad bg-bad/10',
} as const;

export function Badge({
  tone = 'neutral',
  children,
  className = '',
  title,
}: {
  tone?: keyof typeof BADGE_TONES;
  children: ReactNode;
  className?: string;
  title?: string;
}) {
  return (
    <span title={title} className={`inline-flex items-center gap-1 rounded-[4px] px-1.5 py-0.5 text-[11px] font-medium ${BADGE_TONES[tone]} ${className}`}>
      {children}
    </span>
  );
}

/** Player-coloured badge. */
export function PlayerBadge({ player, children }: { player: 0 | 1; children: ReactNode }) {
  return <Badge tone={player === 0 ? 'blue' : 'purple'}>{children}</Badge>;
}

/* ------------------------------ Skeleton ---------------------------- */

/** Placeholder with the same box as the content it stands in for. */
export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`skeleton ${className}`} aria-hidden />;
}

/* ------------------------------ Tooltip ----------------------------- */

/**
 * Accessible tooltip: shown on hover and keyboard focus, linked with
 * aria-describedby, dismissed with Escape. The visible bubble exists only
 * while open, in a fixed-position portal clamped to the viewport, so closed
 * tooltips never widen the page and open ones never run off a phone screen.
 */
export function Tooltip({ content, children, side = 'top' }: { content: ReactNode; children: ReactElement<Record<string, unknown>>; side?: 'top' | 'bottom' }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const anchor = useRef<HTMLSpanElement>(null);
  const bubble = useRef<HTMLSpanElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(true), 250);
  };
  const hide = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    setOpen(false);
  }, []);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  // Measure the bubble before paint, flip it if it does not fit, clamp it to the viewport.
  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    const a = anchor.current?.getBoundingClientRect();
    const b = bubble.current?.getBoundingClientRect();
    if (!a || !b) return;
    const margin = 8;
    const gap = 8;
    let place = side;
    if (place === 'top' && a.top - gap - b.height < margin) place = 'bottom';
    else if (place === 'bottom' && a.bottom + gap + b.height > window.innerHeight - margin) place = 'top';
    const left = Math.max(margin, Math.min(a.left + a.width / 2 - b.width / 2, window.innerWidth - margin - b.width));
    const top = place === 'top' ? a.top - gap - b.height : a.bottom + gap;
    setPos({ left, top });
  }, [open, side]);

  // A fixed bubble would drift away from its anchor on scroll: close instead.
  useEffect(() => {
    if (!open) return;
    window.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
    return () => {
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('resize', hide);
    };
  }, [open, hide]);

  // An icon-only control whose label already is the tooltip text needs no description (it would be read twice).
  const repeatsLabel = typeof content === 'string' && children.props['aria-label'] === content;
  return (
    <span ref={anchor} className="relative inline-flex" onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide} onKeyDown={(e) => e.key === 'Escape' && hide()}>
      {repeatsLabel ? children : cloneElement(children, { 'aria-describedby': id })}
      {!repeatsLabel && (
        <span id={id} role="tooltip" className="sr-only">
          {content}
        </span>
      )}
      {open &&
        createPortal(
          <span
            ref={bubble}
            aria-hidden
            className="pointer-events-none fixed z-[60] w-max max-w-[min(260px,calc(100vw-16px))] rounded-[5px] border border-line-strong bg-elev-2 px-2.5 py-1.5 text-xs leading-snug text-fg-2 shadow-[var(--shadow-2)]"
            style={pos ? { left: pos.left, top: pos.top, animation: 'fade-in 150ms ease-out both' } : { left: 0, top: 0, visibility: 'hidden' }}
          >
            {content}
          </span>,
          document.body,
        )}
    </span>
  );
}

/* ------------------------------- Modal ------------------------------ */

// Tab stops only: elements taken out of the tab order (tabindex -1, e.g. unselected options of a radio group) are skipped.
const FOCUSABLE =
  'a[href]:not([tabindex="-1"]), button:not([disabled]):not([tabindex="-1"]), input:not([disabled]):not([tabindex="-1"]), select:not([disabled]):not([tabindex="-1"]), textarea:not([disabled]):not([tabindex="-1"]), [tabindex]:not([tabindex="-1"])';

/**
 * Accessible dialog with enter and exit transitions, a focus trap, Escape to
 * close and focus restored to the element that opened it.
 */
export function Modal({
  open,
  onClose,
  title,
  icon: Icon,
  children,
  footer,
  width = 'max-w-lg',
  dismissible = true,
  bare = false,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  icon?: LucideIcon;
  children: ReactNode;
  footer?: ReactNode;
  width?: string;
  dismissible?: boolean;
  /** No header bar: the content carries its own heading (the title still names the dialog for screen readers). */
  bare?: boolean;
}) {
  const [mounted, setMounted] = useState(open);
  const [closing, setClosing] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const restore = useRef<HTMLElement | null>(null);
  const titleId = useId();

  useLayoutEffect(() => {
    if (open) {
      restore.current = document.activeElement as HTMLElement | null;
      setMounted(true);
      setClosing(false);
    } else if (mounted) {
      setClosing(true);
      const t = setTimeout(() => {
        setMounted(false);
        setClosing(false);
        restore.current?.focus?.();
      }, 160);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [open, mounted]);

  // Initial focus and scroll lock.
  useEffect(() => {
    if (!open || !mounted) return;
    const el = panel.current;
    const first = el?.querySelector<HTMLElement>('[data-autofocus]') ?? el?.querySelector<HTMLElement>(FOCUSABLE);
    (first ?? el)?.focus();
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open, mounted]);

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Escape' && dismissible) {
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key !== 'Tab') return;
      const items = Array.from(panel.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    },
    [dismissible, onClose],
  );

  if (!mounted) return null;
  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4" onKeyDown={onKeyDown}>
      <div
        className="absolute inset-0 bg-[rgb(10_9_8/0.62)]"
        style={{ animation: `${closing ? 'fade-out' : 'fade-in'} 160ms ease-out both` }}
        onClick={dismissible ? onClose : undefined}
        aria-hidden
      />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`relative w-full ${width} overflow-hidden rounded-[8px] border border-line-strong bg-elev shadow-[0_30px_80px_-30px_rgb(0_0_0/0.8)] outline-none`}
        style={{ animation: `${closing ? 'scale-out' : 'scale-in'} 170ms cubic-bezier(0.2,0.8,0.2,1) both` }}
      >
        {bare ? (
          <h2 id={titleId} className="sr-only">
            {title}
          </h2>
        ) : (
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            {Icon && <Icon className="h-4 w-4 text-accent" strokeWidth={1.75} />}
            <h2 id={titleId} className="display text-lg font-medium text-fg">
              {title}
            </h2>
          </div>
          {dismissible && (
            <button
              type="button"
              aria-label="Close"
              onClick={onClose}
              className="rounded-[4px] p-1 text-fg-3 transition-colors hover:bg-fg/[0.06] hover:text-fg"
            >
              <X className="h-4 w-4" strokeWidth={1.75} />
            </button>
          )}
        </div>
        )}
        <div className={`overflow-y-auto px-5 py-4 ${bare ? 'max-h-[86vh]' : 'max-h-[70vh]'}`}>{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line bg-sunken/40 px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

/* ---------------------------- Section card --------------------------- */

/** A quiet titled section. Prefer spacing and hairlines over heavy boxes. */
export function Card({
  title,
  icon: Icon,
  action,
  children,
  className = '',
}: {
  title?: ReactNode;
  icon?: LucideIcon;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`panel p-4 ${className}`}>
      {(title || action) && (
        <div className="mb-3 flex items-center justify-between gap-2">
          {title && (
            <h3 className="panel-title flex items-center gap-2">
              {Icon && <Icon className="h-3.5 w-3.5" strokeWidth={1.75} />}
              {title}
            </h3>
          )}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}
