/**
 * Design QA view for the piece set (open the app with ?gallery).
 * Shows the seven flat pieces of both teams as portraits and at play sizes, on the
 * interface backgrounds of both themes and on the four board squares at every board
 * size, the selected, shielded and dimmed states on every square, and the sculpted
 * models of the optional 3D board.
 */
import { lazy, Suspense, useEffect } from 'react';
import { markReady, trackFonts } from '../app/readiness';
import { PieceArt } from '../pieces/PieceArt';
import { PIECE_NAMES, PIECE_TYPES, PieceType, type Player } from '../types/game';

// three.js is only fetched for the 3D section, after the flat set has rendered. The gallery
// is a dev-only view: in production builds this import is dropped, so three.js stays in the
// 3D board's own lazy chunk.
const PieceModels3D = import.meta.env.DEV ? lazy(() => import('./PieceModels3D')) : null;

const TEAMS: readonly { owner: Player; title: string }[] = [
  { owner: 0, title: 'Blue, the light side: porcelain, cobalt and brass in a dark-navy contour' },
  { owner: 1, title: 'Purple, the dark side: aubergine, amethyst and silver with a pale lilac rim' },
];
const SQUARES = [
  { name: 'Surface light', className: 'sq-surface-light' },
  { name: 'Surface dark', className: 'sq-surface-dark' },
  { name: 'Shadow light', className: 'sq-shadow-light' },
  { name: 'Shadow dark', className: 'sq-shadow-dark' },
] as const;
/** The panel colours of the two themes (bg-elev), where captured pieces and player bars sit. */
const PANELS = [
  { name: 'Dark theme', bg: '#1f1e1c', fg: '#968d82' },
  { name: 'Light theme', bg: '#f9f6f0', fg: '#6b6258' },
] as const;
const PLAY_SIZES = ['64px', '44px', '32px', '24px', '22px'] as const;
/** Square sizes of the 2D board, from a wide desktop down to a phone, and the captured-piece size. */
const BOARD_SIZES = [66, 44, 32, 22] as const;
const STATES = [
  { name: 'Normal', props: {} },
  { name: 'Selected (lifted)', props: { selected: true } },
  { name: 'Shielded', props: { shielded: true } },
  { name: 'Selected and shielded', props: { selected: true, shielded: true } },
  { name: 'Dimmed', props: { dimmed: true } },
] as const;
/** Six pieces per state cell: three of each team, the Ram's horns among them. */
const STATE_PIECES: readonly [PieceType, Player][] = [
  [PieceType.Warden, 0],
  [PieceType.Guard, 0],
  [PieceType.Ram, 0],
  [PieceType.Lancer, 1],
  [PieceType.Core, 1],
  [PieceType.Ram, 1],
];

export default function PieceGallery() {
  // This view replaces the app, so it reports the loader's milestones itself.
  useEffect(() => {
    markReady('app');
    markReady('board');
    trackFonts();
  }, []);
  return (
    <div className="min-h-screen space-y-10 bg-bg p-8 text-fg">
      <header className="space-y-1">
        <h1 className="display text-3xl">Piece set</h1>
        <p className="max-w-3xl text-sm text-fg-2">
          The flat 2D set (src/pieces/flatSet.ts, drawn by src/pieces/PieceArt.tsx): seven pieces in solid fills and one crisp
          outline, every piece on the same baseline. Portraits of 80 px and more use the lighter display contour.
        </p>
      </header>

      {TEAMS.map(({ owner, title }) => (
        <section key={owner} className="space-y-3">
          <div className="eyebrow">{title}</div>
          <div className="flex flex-wrap items-end gap-6">
            {PIECE_TYPES.map((t) => (
              <figure key={t} className="flex flex-col items-center gap-1">
                <PieceArt type={t} owner={owner} size="150px" />
                <figcaption className="text-sm text-fg-2">{PIECE_NAMES[t]}</figcaption>
              </figure>
            ))}
          </div>
        </section>
      ))}

      <section className="space-y-3">
        <div className="eyebrow">Play sizes on the interface: 64, 44, 32, 24 and 22 px (captured pieces)</div>
        <div className="flex flex-wrap gap-4">
          {PANELS.map((panel) => (
            <div key={panel.name} className="space-y-2 rounded-md p-4" style={{ background: panel.bg }}>
              <div className="text-xs" style={{ color: panel.fg }}>
                {panel.name}
              </div>
              {PLAY_SIZES.map((size) => (
                <div key={size} className="flex items-end gap-5">
                  {TEAMS.map(({ owner }) => (
                    <div key={owner} className="flex items-end gap-1">
                      {PIECE_TYPES.map((t) => (
                        <PieceArt key={t} type={t} owner={owner} size={size} />
                      ))}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <div className="eyebrow">On the four board squares (56 px)</div>
        <div className="flex flex-wrap gap-4">
          {SQUARES.map((sq) => (
            <figure key={sq.name} className="space-y-1">
              {TEAMS.map(({ owner }) => (
                <div key={owner} className="flex">
                  {PIECE_TYPES.map((t) => (
                    <div key={t} className={`h-14 w-14 ${sq.className}`}>
                      <PieceArt type={t} owner={owner} size="56px" />
                    </div>
                  ))}
                </div>
              ))}
              <figcaption className="text-xs text-fg-3">{sq.name}</figcaption>
            </figure>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <div className="eyebrow">Board sizes: 66, 44, 32 and 22 px on the four squares</div>
        <div className="space-y-3">
          {BOARD_SIZES.map((px) => (
            <div key={px} className="space-y-1">
              <div className="text-sm text-fg-2">{px} px</div>
              <div className="flex flex-wrap gap-4">
                {SQUARES.map((sq) => (
                  <div key={sq.name}>
                    {TEAMS.map(({ owner }) => (
                      <div key={owner} className="flex">
                        {PIECE_TYPES.map((t) => (
                          <div key={t} className={sq.className} style={{ width: px, height: px }}>
                            <PieceArt type={t} owner={owner} size={`${px}px`} />
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <div className="eyebrow">States on every square</div>
        <div className="space-y-3">
          {STATES.map((state) => (
            <div key={state.name} className="space-y-1">
              <div className="text-sm text-fg-2">{state.name}</div>
              <div className="flex flex-wrap gap-4">
                {SQUARES.map((sq) => (
                  <div key={sq.name} className="flex">
                    {STATE_PIECES.map(([t, owner]) => (
                      <div key={`${t}-${owner}`} className={`h-14 w-14 ${sq.className}`}>
                        <PieceArt type={t} owner={owner} size="56px" {...state.props} />
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <div className="eyebrow">3D models</div>
        <p className="text-sm text-fg-3">
          The optional 3D board keeps the sculpted models of src/pieces/design.ts. Choose it under Settings, Board.
        </p>
        {PieceModels3D && (
          <Suspense fallback={<p className="text-sm text-fg-3">Loading the 3D models...</p>}>
            <PieceModels3D />
          </Suspense>
        )}
      </section>
    </div>
  );
}
