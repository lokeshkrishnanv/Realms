import { Trash } from 'lucide-react';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { useGameStore } from '../../store/gameStore';
import { Button, Modal } from '../ui';
import { plural } from './format';

/** The "Your record" heading: where focus goes once the history (and with it this button) is gone. */
export const RECORD_HEADING_ID = 'analysis-record-heading';

/**
 * "Clear history" with a confirmation dialog. Used by the record panel and by
 * the fallback shown when saved games cannot be displayed at all.
 */
export function ClearHistoryButton({
  count,
  variant = 'ghost',
}: {
  /** Number of saved games that will be deleted (for the wording). */
  count: number;
  variant?: 'ghost' | 'secondary' | 'danger';
}) {
  const clearHistory = useGameStore((s) => s.clearHistory);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const games = count > 0 ? plural(count, 'game') : 'all saved games';

  const onDelete = () => {
    clearHistory();
    setConfirmOpen(false);
    // Deleting unmounts this button, so the dialog cannot hand focus back to it: move focus to the record
    // heading once React has committed the empty history.
    window.setTimeout(() => document.getElementById(RECORD_HEADING_ID)?.focus(), 0);
  };

  return (
    <>
      <Button
        size="sm"
        variant={variant}
        icon={Trash}
        onClick={() => setConfirmOpen(true)}
        aria-haspopup="dialog"
        className="max-sm:h-9"
      >
        Clear history
      </Button>

      {/* Portalled to <body> so the fixed overlay is never positioned inside an animated (transformed) ancestor.
          Always rendered: the Modal plays its exit transition and returns focus to this button when closed. */}
      {createPortal(
        <Modal
          open={confirmOpen}
          onClose={() => setConfirmOpen(false)}
          title="Clear game history?"
          footer={
            <>
              {/* The safe choice takes the initial focus (the Modal honours data-autofocus). */}
              <Button data-autofocus onClick={() => setConfirmOpen(false)}>
                Cancel
              </Button>
              <Button variant="danger" icon={Trash} onClick={onDelete}>
                Delete {games}
              </Button>
            </>
          }
        >
          <p className="text-sm leading-relaxed text-fg-2">
            This permanently removes {count > 0 ? plural(count, 'finished game') : 'every saved game'} and their analysis from
            this browser, and resets your record. Your current game is not affected.
          </p>
        </Modal>,
        document.body,
      )}
    </>
  );
}
