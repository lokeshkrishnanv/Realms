/**
 * Lifetime of the shared 3D piece resources (merged geometries and the two team
 * material sets). Every mounted 3D board retains them; when the last one
 * unmounts (flat board chosen, or another page opened) they are freed after a
 * short grace period, so quickly switching between board views does not
 * rebuild them. They are rebuilt on demand the next time a 3D board mounts.
 */
import { disposePieceGeometries } from './geometry';
import { disposeTeamMaterials } from './materials';

const GRACE_MS = 5000;

let users = 0;
let pending: ReturnType<typeof setTimeout> | null = null;

/** Retain the shared resources; call the returned function to release them (idempotent). */
export function retainPieceResources(): () => void {
  users++;
  if (pending) {
    clearTimeout(pending);
    pending = null;
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    users--;
    if (users > 0) return;
    pending = setTimeout(() => {
      pending = null;
      if (users === 0) {
        disposePieceGeometries();
        disposeTeamMaterials();
      }
    }, GRACE_MS);
  };
}
