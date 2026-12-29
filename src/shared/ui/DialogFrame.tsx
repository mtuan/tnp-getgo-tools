import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Save, X } from "lucide-react";
import { Button } from "./Button";
import { ErrorFrame } from "./ErrorFrame";
import { ConfirmPopover } from "./ConfirmPopover";
import { useSaveShortcut } from "./useSaveShortcut";
import { FormValidationContext, type FormValidator } from "./form-validation-context";
import { perfDialogCommitted } from "./perf-log";

let documentScrollLocks = 0;
let previousBodyOverflow = "";
let previousRootOverflow = "";
let previousBodyPaddingRight = "";
const escapeDialogStack: symbol[] = [];

function lockDocumentScroll(): () => void {
  if (documentScrollLocks === 0) {
    previousBodyOverflow = document.body.style.overflow;
    previousRootOverflow = document.documentElement.style.overflow;
    previousBodyPaddingRight = document.body.style.paddingRight;
    const scrollbarWidth =
      window.innerWidth - document.documentElement.clientWidth;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    if (scrollbarWidth > 0)
      document.body.style.paddingRight = `${scrollbarWidth}px`;
  }
  documentScrollLocks += 1;
  return () => {
    documentScrollLocks = Math.max(0, documentScrollLocks - 1);
    if (documentScrollLocks > 0) return;
    document.body.style.overflow = previousBodyOverflow;
    document.documentElement.style.overflow = previousRootOverflow;
    document.body.style.paddingRight = previousBodyPaddingRight;
  };
}

export interface DialogFrameProps {
  title: string;
  description?: ReactNode;
  busy: boolean;
  error: string | null;
  children: ReactNode;
  onClose(): void;
  onSubmit(event: FormEvent): void;
  onReset?: () => void;
  formId?: string;
  onDelete?: () => Promise<void>;
  deleteLabel?: string;
  deleteConfirmText?: string;
  deleteConfirmLabel?: string;
  deleteDisabled?: boolean;
  cancelLabel?: string;
  presentation?: "drawer" | "modal" | "embedded";
  submitLabel?: string;
  /** Icon on the submit button; defaults to Save. */
  submitIcon?: ReactNode;
  submitColor?: "primary" | "success" | "danger" | "warning" | "neutral";
  submitDisabled?: boolean;
  saveShortcut?: boolean;
  embeddedFooter?: boolean;
  className?: string;
  hideFooter?: boolean;
  /** Only the close button shows, in the corner over the content; screen readers still get the title. */
  hideTitleBar?: boolean;
  /** A button on the left of the close button. */
  headerAction?: ReactNode;
  footer?: ReactNode;
  leadingAction?: ReactNode;
  processingLabel?: string;
}

export function DialogFrame({
  title,
  description,
  busy,
  error,
  children,
  onClose,
  onSubmit,
  onReset,
  formId,
  onDelete,
  deleteLabel = "Delete",
  deleteConfirmText = "Delete this item?",
  deleteConfirmLabel = "Delete",
  deleteDisabled = false,
  cancelLabel = "Cancel",
  presentation = "drawer",
  submitLabel = "Save",
  submitColor,
  submitIcon,
  submitDisabled = false,
  saveShortcut = false,
  embeddedFooter = false,
  className = "",
  hideFooter = false,
  hideTitleBar = false,
  headerAction,
  footer,
  leadingAction,
  processingLabel,
}: DialogFrameProps) {
  const [deleting, setDeleting] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const formValidators = useRef(new Set<FormValidator>());
  const validationRegistry = useMemo(() => ({
    register(validator: FormValidator) {
      formValidators.current.add(validator);
      return () => formValidators.current.delete(validator);
    },
  }), []);
  useSaveShortcut({
    active: saveShortcut,
    enabled: !busy && !submitDisabled,
    onSave: () => formRef.current?.requestSubmit(),
  });
  useEffect(
    () => (presentation === "embedded" ? undefined : lockDocumentScroll()),
    [presentation],
  );
  useLayoutEffect(() => {
    if (presentation !== "embedded") perfDialogCommitted(title);
    // Only the first commit matters for the open timing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (presentation === "embedded") return;
    const dialogId = Symbol("dialog");
    escapeDialogStack.push(dialogId);
    const closeOnEscape = (event: KeyboardEvent) => {
      // Enter runs the primary (submit) button of the top modal or drawer, when it is the only one and enabled.
      if (event.key === "Enter"
        && escapeDialogStack.at(-1) === dialogId
        && !event.defaultPrevented && !event.isComposing && !event.repeat
        && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey
        && !busy && !submitDisabled && !hideFooter) {
        const form = formRef.current;
        const eventTarget = event.target instanceof Element ? event.target : null;
        const target = eventTarget && form?.closest('[role="dialog"]')?.contains(eventTarget) ? eventTarget : null;
        // An option that is already chosen (a pressed toggle, such as a picked image) accepts it.
        const chosenOption = target?.closest('button[aria-pressed="true"]')
          && !target.closest('[role="listbox"], [role="menu"], [role="dialog"] [role="dialog"]');
        // Otherwise preserve editing, pickers, and the native activation of focused controls.
        if (!chosenOption && target?.closest('textarea, [contenteditable="true"], [contenteditable="plaintext-only"], button, a, select, [role="combobox"], [role="listbox"], [role="menu"], [role="dialog"] [role="dialog"]')) return;
        const submitters = form?.querySelectorAll<HTMLButtonElement>('button[type="submit"]:not(:disabled)');
        if (form && submitters?.length === 1) {
          event.preventDefault();
          event.stopPropagation();
          form.requestSubmit(submitters[0]);
        }
        return;
      }
      if (
        event.key !== "Escape" ||
        busy ||
        escapeDialogStack.at(-1) !== dialogId
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("keydown", closeOnEscape);
      const index = escapeDialogStack.indexOf(dialogId);
      if (index >= 0) escapeDialogStack.splice(index, 1);
    };
  }, [busy, onClose, presentation, submitDisabled, hideFooter]);
  async function remove() {
    if (!onDelete) return;
    setDeleting(true);
    try {
      await onDelete();
    } finally {
      setDeleting(false);
    }
  }
  const submit = (event: FormEvent) => {
    // A dialog opened from inside this one submits its own form; React also bubbles that event up to here.
    if (event.target !== event.currentTarget) return;
    event.preventDefault();
    if (busy || submitDisabled) {
      return;
    }
    const valid = [...formValidators.current].map((validate) => validate()).every(Boolean);
    if (!valid) {
      return;
    }
    onSubmit(event);
  };
  const dialog = <FormValidationContext.Provider value={validationRegistry}>
    <section
      className={`crud-dialog presentation-${presentation} ${className}`.trim()}
      role={presentation === "embedded" ? undefined : "dialog"}
      aria-modal={presentation === "embedded" ? undefined : "true"}
      aria-labelledby="crud-title"
      aria-describedby={description ? "crud-description" : undefined}
    >
      <header className={hideTitleBar ? "is-close-only" : undefined}>
        <div className={hideTitleBar ? "sr-only" : "crud-dialog-heading"}>
          <h2 id="crud-title">{title}</h2>
          {description && <p id="crud-description">{description}</p>}
        </div>
        {headerAction}
        {presentation !== "embedded" && (
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close"
          >
            <X />
          </button>
        )}
      </header>
      <form
        id={formId}
        ref={formRef}
        onSubmit={submit}
        onReset={(event) => {
          event.preventDefault();
          onReset?.();
        }}
      >
        <div className="crud-body">
          {error && <ErrorFrame message={error} />}
          {children}
        </div>
        {!hideFooter && (presentation !== "embedded" || embeddedFooter) && (
          <footer>
            {footer ?? (
              <>
                {onDelete && (
                  <div className="delete-action">
                    <ConfirmPopover label={deleteConfirmText} description={deleteConfirmText}
                      triggerLabel={deleteLabel} confirmLabel={deleteConfirmLabel} cancelLabel={cancelLabel}
                      busy={busy || deleting} disabled={deleteDisabled} onConfirm={remove} />
                  </div>
                )}
                {!onDelete && leadingAction && (
                  <div className="delete-action">{leadingAction}</div>
                )}
                {presentation !== "embedded" && (
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={onClose}
                  >
                    {cancelLabel}
                  </Button>
                )}
                <Button
                  icon={submitIcon ?? <Save />}
                  loading={busy && !deleting}
                  disabled={submitDisabled}
                  type="submit"
                  variant="solid"
                  color={submitColor}
                >
                  {submitLabel}
                </Button>
              </>
            )}
          </footer>
        )}
      </form>
      {busy && processingLabel && <div className="crud-dialog-processing" role="status" aria-live="polite" aria-busy="true">
        <span className="ui-button-spinner" aria-hidden="true" />
        <strong>{processingLabel}</strong>
      </div>}
    </section>
  </FormValidationContext.Provider>;
  if (presentation === "embedded") return dialog;
  return createPortal(
    <div className="crud-layer">
      <div
        className={`crud-backdrop presentation-${presentation}`}
        // Dialogs can be opened from clickable rows. React events from portals
        // still bubble through their component owner, so stop them here to avoid
        // accidentally opening or navigating the row behind the dialog.
        onClick={(event) => event.stopPropagation()}
        onMouseDown={(event) => {
          event.stopPropagation();
          if (event.target === event.currentTarget && !busy) onClose();
        }}
      >
        {dialog}
      </div>
    </div>,
    document.body,
  );
}
