import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Save, Trash2, X } from "lucide-react";
import { Button } from "./Button";
import { ErrorFrame } from "./ErrorFrame";
import { useSaveShortcut } from "./useSaveShortcut";
import { FormValidationContext, type FormValidator } from "./form-validation-context";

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
  submitColor?: "primary" | "success" | "danger" | "warning" | "neutral";
  submitDisabled?: boolean;
  saveShortcut?: boolean;
  embeddedFooter?: boolean;
  className?: string;
  hideFooter?: boolean;
  footer?: ReactNode;
  leadingAction?: ReactNode;
  processingLabel?: string;
}

export function DialogFrame({
  title,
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
  submitDisabled = false,
  saveShortcut = false,
  embeddedFooter = false,
  className = "",
  hideFooter = false,
  footer,
  leadingAction,
  processingLabel,
}: DialogFrameProps) {
  const [confirmingDelete, setConfirmingDelete] = useState(false);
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
  useEffect(() => {
    if (presentation === "embedded") return;
    const dialogId = Symbol("dialog");
    escapeDialogStack.push(dialogId);
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Enter" && presentation === "modal"
        && escapeDialogStack.at(-1) === dialogId
        && !event.defaultPrevented && !event.isComposing && !event.repeat
        && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey
        && !busy && !submitDisabled && !hideFooter && footer === undefined
        && !onDelete && !leadingAction) {
        const form = formRef.current;
        const eventTarget = event.target instanceof Element ? event.target : null;
        const target = eventTarget && form?.closest('[role="dialog"]')?.contains(eventTarget) ? eventTarget : null;
        // Preserve editing, pickers, and the native activation of focused controls.
        if (target?.closest('textarea, [contenteditable="true"], button, a, select, [role="combobox"], [role="listbox"], [role="menu"], [role="dialog"] [role="dialog"]')) return;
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
  }, [busy, onClose, presentation, submitDisabled, hideFooter, footer, onDelete, leadingAction]);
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
    if (busy || submitDisabled) {
      event.preventDefault();
      return;
    }
    const valid = [...formValidators.current].map((validate) => validate()).every(Boolean);
    if (!valid) {
      event.preventDefault();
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
    >
      <header>
        <h2 id="crud-title">{title}</h2>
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
                    {confirmingDelete ? (
                      <>
                        <span>{deleteConfirmText}</span>
                        <Button
                          icon={<Trash2 />}
                          loading={deleting}
                          variant="solid"
                          color="danger"
                          disabled={deleteDisabled || (busy && !deleting)}
                          onClick={() => void remove()}
                        >
                          {deleteConfirmLabel}
                        </Button>
                        <Button
                          variant="text"
                          disabled={busy}
                          onClick={() => setConfirmingDelete(false)}
                        >
                          {cancelLabel}
                        </Button>
                      </>
                    ) : (
                      <Button
                        icon={<Trash2 />}
                        variant="solid"
                        color="danger"
                        disabled={busy || deleteDisabled}
                        onClick={() => setConfirmingDelete(true)}
                      >
                        {deleteLabel}
                      </Button>
                    )}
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
                  icon={<Save />}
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
    </div>,
    document.body,
  );
}
