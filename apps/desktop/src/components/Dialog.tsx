import { useEffect, useRef, type ReactNode } from 'react';
import { t } from '@worship-q/i18n/desktop';

/**
 * Whether Escape closes this dialog: only the one on top, as the others are behind it, and
 * not when a field or menu inside it already used the key (it calls `preventDefault`).
 */
export function closesOnEscape(
  event: { key: string; defaultPrevented: boolean },
  self: unknown,
  open: readonly unknown[],
): boolean {
  return event.key === 'Escape' && !event.defaultPrevented && open.at(-1) === self;
}

export function Dialog(props: {
  title: string;
  /**
   * Drawn in place of the title, which is then only read out by screen readers. The title
   * still names the dialog.
   */
  icon?: ReactNode;
  children?: ReactNode;
  onClose(): void;
  /** Footer buttons; null hides the footer. */
  actions?: ReactNode;
  wide?: boolean;
}) {
  const { onClose } = props;
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // After the page's own handlers, so a field or menu inside can use Escape first. Open
    // dialogs are in document order: one opened from another is inside it or after it.
    const onKey = (event: KeyboardEvent) => {
      const open = [...document.querySelectorAll('[data-dialog]')];
      if (!closesOnEscape(event, root.current, open)) return;
      event.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      ref={root}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6"
      data-dialog
    >
      <div
        className={`flex max-h-full w-full flex-col rounded-lg border border-slate-600 bg-slate-800 shadow-2xl ${
          props.wide ? 'max-w-5xl' : 'max-w-md'
        }`}
        role="dialog"
        aria-modal="true"
        aria-label={props.title}
      >
        <h2 className="relative flex items-center gap-2 border-b border-slate-700 px-5 py-3 text-base font-semibold">
          {props.icon ? (
            <>
              <span className="sr-only">{props.title}</span>
              {props.icon}
            </>
          ) : (
            props.title
          )}
        </h2>
        {props.children && (
          <div className="min-h-0 flex-1 overflow-auto px-5 py-4 text-sm text-slate-300">
            {props.children}
          </div>
        )}
        {props.actions !== null && (
          <div className="flex flex-wrap justify-end gap-2 border-t border-slate-700 px-5 py-3">
            {props.actions ?? (
              <button className="btn" onClick={onClose}>
                {t('common.close')}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Whether a confirmation opens with Cancel focused rather than its confirm button: always for
 * a red one, as Space and Enter are Live's keys and pressing either out of habit must not
 * delete, stop or disconnect anything.
 */
export function cancelHasFocus(props: { danger?: boolean; focusCancel?: boolean }): boolean {
  return props.focusCancel ?? props.danger === true;
}

export function ConfirmDialog(props: {
  title: string;
  body: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  /**
   * Opens with Cancel focused, so Enter or Space cannot confirm by accident. A red (`danger`)
   * confirmation does unless this is false.
   */
  focusCancel?: boolean;
  onConfirm(): void;
  onCancel(): void;
}) {
  const cancelFirst = cancelHasFocus(props);
  return (
    <Dialog
      title={props.title}
      onClose={props.onCancel}
      actions={
        <>
          <button className="btn" onClick={props.onCancel} autoFocus={cancelFirst}>
            {t('common.cancel')}
          </button>
          <button
            className={`btn ${props.danger ? 'btn-danger' : 'btn-primary'}`}
            onClick={props.onConfirm}
            autoFocus={!cancelFirst}
          >
            {props.confirmLabel}
          </button>
        </>
      }
    >
      {props.body}
    </Dialog>
  );
}
