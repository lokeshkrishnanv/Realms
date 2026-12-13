import { EMPTY_COLOR } from './chartTheme';
import { useElementWidth, useSvgId } from './hooks';

export interface BarSegment {
  key: string;
  value: number;
  color: string;
  /** Hover text, e.g. "Blue - 3:12 (41%)". */
  label: string;
}

/**
 * Thin horizontal part-to-whole bar drawn in SVG (pixel space, so the rounded
 * ends never stretch). Parts are separated by a 2px surface gap; a part at
 * zero draws nothing. The segment order is the caller's: the Analysis page
 * always passes Blue first and Purple last, so side is readable from position.
 *
 * With `scaleMax` the bar's length encodes its total relative to `scaleMax`
 * (for comparing bars); otherwise the parts fill the full width.
 */
export function SegmentedBar({
  segments,
  ariaLabel,
  height = 8,
  scaleMax,
  radius,
}: {
  segments: BarSegment[];
  ariaLabel: string;
  height?: number;
  scaleMax?: number;
  radius?: number;
}) {
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const clipId = useSvgId('bar');
  const total = segments.reduce((sum, s) => sum + Math.max(0, s.value), 0);
  const denom = Math.max(scaleMax ?? total, total);
  const visible = segments.filter((s) => s.value > 0);
  const gap = 2;
  const barWidth = denom > 0 ? (width * total) / denom : 0;
  const usable = Math.max(0, barWidth - gap * Math.max(0, visible.length - 1));
  const rx = radius ?? height / 2;

  let x = 0;
  const rects = visible.map((s) => {
    const w = total > 0 ? (usable * s.value) / total : 0;
    const r = { s, x, w };
    x += w + gap;
    return r;
  });

  return (
    <div ref={ref} className="relative w-full min-w-0" style={{ height }}>
      {width > 0 && (
        <svg className="absolute inset-0 block overflow-visible" width={width} height={height} role="img" aria-label={ariaLabel}>
          {total === 0 ? (
            scaleMax === undefined && <rect width={width} height={height} rx={rx} fill={EMPTY_COLOR} />
          ) : (
            <>
              <defs>
                <clipPath id={clipId}>
                  <rect width={Math.max(barWidth, 1)} height={height} rx={Math.min(rx, barWidth / 2)} />
                </clipPath>
              </defs>
              <g clipPath={`url(#${clipId})`}>
                {rects.map(({ s, x: x0, w }) => (
                  <rect
                    key={s.key}
                    x={x0}
                    width={Math.max(w, 0.75)}
                    height={height}
                    fill={s.color}
                    className="transition-opacity duration-150 hover:opacity-75"
                  >
                    <title>{s.label}</title>
                  </rect>
                ))}
              </g>
            </>
          )}
        </svg>
      )}
    </div>
  );
}
