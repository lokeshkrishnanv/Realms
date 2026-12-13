/**
 * Tiny store for drag-and-drop feedback shared by both boards (which square a
 * piece is being dragged from, and which square is under the pointer).
 * Kept separate from the game store so pointer movement never touches game state.
 */
import { create } from 'zustand';
import type { Square } from '../types/game';

interface DragState {
  /** Square of the piece being dragged, or null. */
  from: Square | null;
  /** Square currently under the pointer while dragging, or null. */
  hover: Square | null;
}

export const useDragStore = create<DragState>()(() => ({ from: null, hover: null }));
