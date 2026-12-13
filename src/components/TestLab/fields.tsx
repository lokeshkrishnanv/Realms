/**
 * Form primitives for the Test Lab configuration column.
 */
import { useEffect, useState, type ReactNode } from 'react';

/**
 * For the shared <Segmented>: its unselected options are text-fg-3 on bg-sunken, which is 4.2:1 in the
 * light theme (below AA for 12-14px text). In the lab they use text-fg-2 instead (hover still brightens).
 */
export const LEGIBLE_SEGMENTS = '[&>button[aria-checked=false]]:text-fg-2 [&>button[aria-checked=false]:hover]:text-fg';

/** Id of the hint element rendered by <Field htmlFor={id} hint=...> (for aria-describedby). */
export const hintId = (id: string) => `${id}-hint`;

/** A labelled control: label (and an optional readout) on one line, the control, then a hint. */
export function Field({
  label,
  htmlFor,
  hint,
  aside,
  children,
}: {
  label: ReactNode;
  htmlFor?: string;
  hint?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
}) {
  const labelClass = 'text-[13px] font-medium text-fg';
  return (
    <div>
      <div className="mb-2 flex min-h-5 items-baseline justify-between gap-3">
        {htmlFor ? (
          <label htmlFor={htmlFor} className={labelClass}>
            {label}
          </label>
        ) : (
          <span className={labelClass}>{label}</span>
        )}
        {aside}
      </div>
      {children}
      {hint && (
        <p id={htmlFor ? hintId(htmlFor) : undefined} className="mt-2 text-xs leading-5 text-fg-3">
          {hint}
        </p>
      )}
    </div>
  );
}

/**
 * A group of related fields under a small-caps heading, separated from the
 * next by a hairline. With an `id` the group can be the target of a jump; its
 * heading then takes focus, so keyboard users continue from there.
 */
export function FieldGroup({ id, title, children, className = '' }: { id?: string; title: string; children: ReactNode; className?: string }) {
  return (
    <section id={id} className={`min-w-0 border-t border-line py-5 first:border-t-0 first:pt-1 last:pb-0 ${className}`}>
      <h3 tabIndex={id ? -1 : undefined} className="eyebrow mb-4 scroll-mt-4">
        {title}
      </h3>
      <div className="space-y-5">{children}</div>
    </section>
  );
}

/** Numeric input that lets the user type freely and clamps on blur / Enter. */
export function NumberInput({
  id,
  value,
  min,
  max,
  step = 1,
  onCommit,
  className = '',
  ariaLabel,
  ariaDescribedBy,
}: {
  id?: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onCommit: (value: number) => void;
  className?: string;
  ariaLabel?: string;
  ariaDescribedBy?: string;
}) {
  const [draft, setDraft] = useState(String(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) setDraft(String(value));
  }, [value, focused]);

  const commit = () => {
    const n = Number(draft);
    if (draft.trim() === '' || !Number.isFinite(n)) {
      setDraft(String(value));
      return;
    }
    onCommit(Math.min(max, Math.max(min, Math.round(n))));
  };

  return (
    <input
      id={id}
      type="number"
      inputMode="numeric"
      min={min}
      max={max}
      step={step}
      value={draft}
      aria-label={ariaLabel}
      aria-describedby={ariaDescribedBy}
      onFocus={() => setFocused(true)}
      onBlur={() => {
        setFocused(false);
        commit();
      }}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
      }}
      className={`num h-9 rounded-[5px] border border-line-strong bg-sunken px-2.5 text-right text-sm text-fg transition-colors duration-150 hover:border-fg-3/60 focus:border-accent ${className}`}
    />
  );
}

/** Range input drawn as an instrument scale: hairline track, brass thumb (also used by the spectator's scrubber). */
export const RANGE_CLASS = [
  'block h-9 w-full cursor-pointer appearance-none bg-transparent',
  '[&::-webkit-slider-runnable-track]:h-[2px] [&::-webkit-slider-runnable-track]:rounded-[1px] [&::-webkit-slider-runnable-track]:bg-line-strong',
  '[&::-webkit-slider-thumb]:-mt-[7px] [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:appearance-none',
  '[&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-elev [&::-webkit-slider-thumb]:bg-accent',
  '[&::-moz-range-track]:h-[2px] [&::-moz-range-track]:rounded-[1px] [&::-moz-range-track]:bg-line-strong',
  '[&::-moz-range-thumb]:h-3 [&::-moz-range-thumb]:w-3 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-elev [&::-moz-range-thumb]:bg-accent',
  'disabled:cursor-not-allowed disabled:opacity-45',
].join(' ');

/**
 * A range slider drawn like an instrument scale: a hairline track, a brass
 * thumb and a tick for every step (when there are few enough to read).
 */
export function RangeInput({
  id,
  value,
  min,
  max,
  step = 1,
  onChange,
  ariaLabel,
  ariaDescribedBy,
  ariaValueText,
  ticks = true,
  disabled = false,
}: {
  id?: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
  ariaLabel?: string;
  ariaDescribedBy?: string;
  ariaValueText?: string;
  ticks?: boolean;
  disabled?: boolean;
}) {
  const count = Math.floor((max - min) / step) + 1;
  const showTicks = ticks && count > 1 && count <= 24;
  return (
    <div className="relative">
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-describedby={ariaDescribedBy}
        aria-valuetext={ariaValueText}
        onChange={(e) => onChange(Number(e.target.value))}
        className={RANGE_CLASS}
      />
      {showTicks && (
        <div aria-hidden className="pointer-events-none relative mx-2 -mt-2.5 h-1.5">
          {Array.from({ length: count }, (_, i) => (
            <span
              key={i}
              className={`absolute top-0 w-px ${min + i * step === value ? 'h-1.5 bg-accent' : 'h-1 bg-line-strong'}`}
              style={{ left: `${(i / (count - 1)) * 100}%` }}
            />
          ))}
        </div>
      )}
      <div aria-hidden className="mt-1.5 flex justify-between text-[11px] text-fg-3">
        <span className="num">{min}</span>
        <span className="num">{max}</span>
      </div>
    </div>
  );
}

/** Quick presets for a numeric field: a joined row of toggle buttons. */
export function Presets({
  values,
  value,
  onPick,
  label,
  format = (v) => v.toLocaleString('en-US'),
  describe,
}: {
  values: readonly number[];
  value: number;
  onPick: (v: number) => void;
  label: string;
  format?: (v: number) => string;
  describe?: (v: number) => string;
}) {
  return (
    <div role="group" aria-label={label} className="flex w-full rounded-[6px] border border-line bg-sunken p-0.5">
      {values.map((v) => {
        const active = v === value;
        return (
          <button
            key={v}
            type="button"
            aria-pressed={active}
            title={describe?.(v)}
            onClick={() => onPick(v)}
            className={`num h-7 min-w-0 flex-1 rounded-[4px] text-xs transition-colors duration-150 max-sm:h-9 ${
              active ? 'bg-elev-2 text-fg shadow-[0_1px_0_var(--line-strong)]' : 'text-fg-2 hover:text-fg'
            }`}
          >
            {format(v)}
          </button>
        );
      })}
    </div>
  );
}
