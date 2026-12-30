import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { X } from "@phosphor-icons/react";
import { getTopOpenDialog, popOpenDialog, pushOpenDialog } from "../../shared/ui/dialog-layer";

interface Props {
  open: boolean;
  onClose: () => void;
  /** Título visible en cabecera estándar (.dialog-head) con botón Cerrar. */
  title?: string;
  /** Nombre accesible cuando el diálogo no tenga un encabezado propio. */
  label?: string;
  /** Id del encabezado que etiqueta el diálogo (preferido sobre `label`). */
  labelledBy?: string;
  /** Usar alertdialog para confirmaciones que exigen una decisión. */
  alert?: boolean;
  /** Política de cierre nativo (`any`, `closerequest`, `none`). */
  closedBy?: "any" | "closerequest" | "none";
  maxWidth?: number;
  /** Pie fijo opcional en el borde inferior del modal mientras el cuerpo hace scroll. */
  footer?: ReactNode;
  /** Restaura el foco al elemento disparador al cerrar el diálogo. */
  restoreFocus?: boolean;
  /** Elemento opcional que recibe el foco inicial al abrirse el diálogo. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  children: ReactNode;
}

function isOutsideDialogBox(clientX: number, clientY: number, dialog: HTMLDialogElement): boolean {
  const rect = dialog.getBoundingClientRect();
  return clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom;
}

function restoreFocusAfterClose(
  returnTarget: HTMLElement | null,
  restoreFocus: boolean,
): void {
  if (!restoreFocus) return;
  const topmostDialog = getTopOpenDialog();
  if (
    returnTarget?.isConnected &&
    !returnTarget.closest("dialog:not([open])") &&
    (topmostDialog === null || topmostDialog.contains(returnTarget))
  ) {
    returnTarget.focus({ preventScroll: true });
  } else if (topmostDialog instanceof HTMLElement) {
    const fallback =
      topmostDialog.querySelector<HTMLElement>(
        "h2[tabindex='-1'], button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex='-1'])",
      ) ?? topmostDialog;
    fallback.focus({ preventScroll: true });
  }
}

function findSubmitters(
  dialog: HTMLDialogElement,
  form: HTMLFormElement,
): Array<HTMLButtonElement | HTMLInputElement> {
  const candidates: Array<HTMLButtonElement | HTMLInputElement> = [];
  for (const el of Array.from(
    dialog.querySelectorAll<HTMLButtonElement | HTMLInputElement>(
      'button:not([type]), button[type="submit"], input[type="submit"]',
    ),
  )) {
    if (el.form === form) {
      candidates.push(el);
    }
  }
  return candidates;
}

function findEnabledSubmitter(
  dialog: HTMLDialogElement,
  form: HTMLFormElement,
): HTMLButtonElement | HTMLInputElement | null {
  for (const candidate of findSubmitters(dialog, form)) {
    if (candidate.matches(":disabled") || candidate.getAttribute("aria-disabled") === "true") {
      continue;
    }
    return candidate;
  }
  return null;
}

/** Diálogo modal común. <dialog> con showModal() aporta la condición modal,
 * la inactividad del fondo y la capa superior; `closedby` habilita light-dismiss
 * nativo con respaldo por coordenadas para navegadores sin `closedBy`.
 * Source: https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/dialog */
export default function Modal({
  open,
  onClose,
  title,
  label,
  labelledBy,
  alert = false,
  closedBy,
  maxWidth,
  footer,
  restoreFocus = true,
  initialFocusRef,
  children,
}: Props) {
  const effectiveClosedBy = closedBy ?? (alert ? "closerequest" : "any");
  const baseWidth = maxWidth ?? (alert ? 480 : 560);
  const resolvedMaxWidth =
    !alert && maxWidth !== undefined && maxWidth >= 440
      ? Math.min(880, maxWidth + 64)
      : baseWidth;
  const dialogRef = useRef<HTMLDialogElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);
  const restoreFocusRef = useRef(restoreFocus);
  restoreFocusRef.current = restoreFocus;
  const pressedOutsideRef = useRef(false);
  const [nativeCloseTick, setNativeCloseTick] = useState(0);
  const generatedHeadingId = useId();
  const effectiveLabelledBy = title ? generatedHeadingId : labelledBy;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !wasOpenRef.current) {
      previousFocusRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      if (!dialog.open) dialog.showModal();
      pushOpenDialog(dialog);
      const target =
        initialFocusRef?.current ??
        dialog.querySelector<HTMLElement>("[autofocus]") ??
        headingRef.current;
      target?.focus({ preventScroll: true });
    } else if (open && !dialog.open) {
      if (dialog.isConnected) {
        dialog.showModal();
        pushOpenDialog(dialog);
      }
    } else if (!open && wasOpenRef.current) {
      wasOpenRef.current = false;
      for (const form of dialog.querySelectorAll("form")) {
        const snapshots: Array<{
          el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
          value: string;
          checked?: boolean;
        }> = [];
        for (const el of Array.from(form.elements)) {
          if (el instanceof HTMLInputElement) {
            snapshots.push({ el, value: el.value, checked: el.checked });
          } else if (el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) {
            snapshots.push({ el, value: el.value });
          }
        }
        form.reset();
        for (const s of snapshots) {
          if (s.el instanceof HTMLInputElement && (s.el.type === "checkbox" || s.el.type === "radio")) {
            if (s.checked !== undefined) s.el.checked = s.checked;
          } else {
            s.el.value = s.value;
          }
        }
      }
      dialog.returnValue = "";
      if (dialog.open) dialog.close();
      popOpenDialog(dialog);
      const returnTarget = previousFocusRef.current;
      previousFocusRef.current = null;
      restoreFocusAfterClose(returnTarget, restoreFocus);
    }

    wasOpenRef.current = open;
  }, [open, nativeCloseTick, restoreFocus, initialFocusRef]);

  useEffect(() => {
    const dialog = dialogRef.current;
    return () => {
      if (!dialog) return;
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        popOpenDialog(dialog);
        const returnTarget = previousFocusRef.current;
        previousFocusRef.current = null;
        restoreFocusAfterClose(returnTarget, restoreFocusRef.current);
      } else {
        popOpenDialog(dialog);
      }
    };
  }, []);

  const hasShell = footer !== undefined;

  return (
    <dialog
      ref={dialogRef}
      tabIndex={-1}
      className={hasShell ? "modal modal--shell" : "modal"}
      role={alert ? "alertdialog" : undefined}
      aria-label={effectiveLabelledBy ? undefined : label}
      aria-labelledby={effectiveLabelledBy}
      {...({ closedby: effectiveClosedBy } as Record<string, string>)}
      style={{ "--modal-max-width": `${resolvedMaxWidth}px` } as CSSProperties}
      onKeyDown={(event) => {
        if (
          event.nativeEvent.isComposing ||
          event.nativeEvent.keyCode === 229 ||
          event.defaultPrevented ||
          !(event.ctrlKey || event.metaKey) ||
          event.altKey ||
          event.shiftKey ||
          event.key !== "Enter"
        ) {
          return;
        }
        const dialog = dialogRef.current;
        if (!dialog || getTopOpenDialog() !== dialog) return;
        const activeForm =
          document.activeElement instanceof HTMLElement
            ? document.activeElement.closest("form")
            : null;
        const form =
          activeForm && dialog.contains(activeForm)
            ? activeForm
            : dialog.querySelector("form");
        if (!(form instanceof HTMLFormElement)) return;
        const pickerInputs = Array.from(
          form.querySelectorAll<HTMLInputElement>("input.ng-date-input:not(:disabled)"),
        );
        const invalidPicker = pickerInputs.find((el) => el.validity.customError);
        if (invalidPicker) {
          event.preventDefault();
          invalidPicker.focus({ preventScroll: true });
          invalidPicker.reportValidity();
          return;
        }
        const pendingPicker = pickerInputs.find((el) => el.dataset.pendingCommit === "true");
        if (pendingPicker) {
          event.preventDefault();
          pendingPicker.setCustomValidity("Confirma el valor con Enter antes de enviar");
          pendingPicker.focus({ preventScroll: true });
          pendingPicker.reportValidity();
          return;
        }
        const submitBtn = findEnabledSubmitter(dialog, form);
        const hasAnySubmitter = findSubmitters(dialog, form).length > 0;
        if (hasAnySubmitter && !submitBtn) return;
        event.preventDefault();
        if (submitBtn) {
          form.requestSubmit(submitBtn);
        } else {
          form.requestSubmit();
        }
      }}
      onCancel={(event) => {
        event.preventDefault();
        if (effectiveClosedBy === "none") return;
        onClose();
      }}
      onClose={(event) => {
        if (event.currentTarget.open) return;
        event.currentTarget.returnValue = "";
        popOpenDialog(event.currentTarget);
        if (wasOpenRef.current) {
          onClose();
          setNativeCloseTick((n) => n + 1);
        }
      }}
      onPointerDown={(event) => {
        const dialog = dialogRef.current;
        if (effectiveClosedBy !== "any" || !dialog || "closedBy" in HTMLDialogElement.prototype) {
          pressedOutsideRef.current = false;
          return;
        }
        pressedOutsideRef.current =
          event.target === dialog && isOutsideDialogBox(event.clientX, event.clientY, dialog);
      }}
      onPointerUp={(event) => {
        const dialog = dialogRef.current;
        const wasOutside = pressedOutsideRef.current;
        pressedOutsideRef.current = false;
        if (effectiveClosedBy !== "any" || !dialog || "closedBy" in HTMLDialogElement.prototype) return;
        if (
          wasOutside &&
          event.target === dialog &&
          isOutsideDialogBox(event.clientX, event.clientY, dialog)
        ) {
          onClose();
        }
      }}
    >
      {title && (
        <div className="dialog-head">
          <h2 id={generatedHeadingId} ref={headingRef} tabIndex={-1}>
            {title}
          </h2>
          <button
            type="button"
            className="icon-btn"
            aria-label="Cerrar"
            onClick={onClose}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
      )}
      {hasShell ? (
        <>
          <div className="modal-body">{children}</div>
          <div className="modal-footer">{footer}</div>
        </>
      ) : (
        children
      )}
    </dialog>
  );
}
