import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

interface KeyboardShortcutsDialogProps {
  onClose: () => void;
}

const SHORTCUT_GROUPS = [
  {
    title: 'Deal navigation',
    shortcuts: [
      ['Arrow Up / Down', 'Move to the previous or next deal'],
      ['Home / End', 'Move to the first or last matching deal'],
      ['Page Up / Down', 'Move by approximately one visible page'],
      ['Tab / Shift + Tab', 'Enter or leave the table controls'],
    ],
  },
  {
    title: 'Deal actions',
    shortcuts: [
      ['Space', 'Select or deselect the focused deal'],
      ['Shift + Arrow Up / Down', 'Extend selection from its anchor'],
      ['Enter', 'Focus the focused deal’s stage control'],
      ['C', 'Copy the focused deal’s ID'],
      ['Escape', 'Close the active dialog'],
    ],
  },
  {
    title: 'Workspace',
    shortcuts: [
      ['/', 'Focus deal search'],
      ['?', 'Open this keyboard guide'],
    ],
  },
] as const;

export default function KeyboardShortcutsDialog({
  onClose,
}: KeyboardShortcutsDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const ignoreCleanupClose = useRef(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const body = document.body;
    const root = document.documentElement;
    const previousBodyOverflow = body.style.overflow;
    const previousRootOverflow = root.style.overflow;
    const previousScrollX = window.scrollX;
    const previousScrollY = window.scrollY;

    body.style.overflow = 'hidden';
    root.style.overflow = 'hidden';
    dialog.showModal();
    closeButtonRef.current?.focus({ preventScroll: true });

    return () => {
      if (dialog.open) {
        ignoreCleanupClose.current = true;
        dialog.close();
      }
      body.style.overflow = previousBodyOverflow;
      root.style.overflow = previousRootOverflow;
      if (
        window.scrollX !== previousScrollX ||
        window.scrollY !== previousScrollY
      ) {
        window.scrollTo(previousScrollX, previousScrollY);
      }
    };
  }, []);

  return (
    <dialog
      aria-describedby="keyboard-shortcuts-description"
      aria-labelledby="keyboard-shortcuts-title"
      className="mutation-review-dialog keyboard-shortcuts-dialog"
      ref={dialogRef}
      onCancel={(event) => {
        event.preventDefault();
        dialogRef.current?.close();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          dialogRef.current?.close();
        }
      }}
      onClose={() => {
        if (ignoreCleanupClose.current) {
          ignoreCleanupClose.current = false;
          return;
        }
        onClose();
      }}
    >
      <div className="mutation-review-content">
        <header className="mutation-review-header">
          <div>
            <p className="eyebrow">Keyboard help</p>
            <h2 id="keyboard-shortcuts-title">Keyboard shortcuts</h2>
            <p id="keyboard-shortcuts-description">
              Navigate the workspace and update deals without a mouse.
            </p>
          </div>
          <button
            aria-label="Close keyboard shortcuts"
            className="icon-button"
            ref={closeButtonRef}
            type="button"
            onClick={() => dialogRef.current?.close()}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </header>
        <div className="mutation-review-body keyboard-shortcuts-body">
          {SHORTCUT_GROUPS.map((group) => (
            <section
              aria-labelledby={`shortcut-group-${group.title
                .toLowerCase()
                .replaceAll(' ', '-')}`}
              className="shortcut-group"
              key={group.title}
            >
              <h3
                id={`shortcut-group-${group.title
                  .toLowerCase()
                  .replaceAll(' ', '-')}`}
              >
                {group.title}
              </h3>
              <dl>
                {group.shortcuts.map(([shortcut, description]) => (
                  <div className="shortcut-row" key={shortcut}>
                    <dt>
                      <kbd>{shortcut}</kbd>
                    </dt>
                    <dd>{description}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </div>
    </dialog>
  );
}
