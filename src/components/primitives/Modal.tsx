import { useEffect, useId, useRef, type CSSProperties, type ReactNode, type RefObject } from "react";
import { X } from "@phosphor-icons/react";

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
  maxWidth = 440,
  restoreFocus = true,
  initialFocusRef,
  children,
}: Props) {
  const effectiveClosedBy = closedBy ?? (alert ? "closerequest" : "any");
  const dialogRef = useRef<HTMLDialogElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);
  const pressedOutsideRef = useRef(false);
  const generatedHeadingId = useId();
  const effectiveLabelledBy = title ? generatedHeadingId : labelledBy;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !wasOpenRef.current) {
      previousFocusRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      if (!dialog.open) dialog.showModal();
      const target =
        initialFocusRef?.current ??
        dialog.querySelector<HTMLElement>("[autofocus]") ??
        headingRef.current;
      target?.focus({ preventScroll: true });
    } else if (!open && wasOpenRef.current) {
      if (dialog.open) dialog.close();
      const returnTarget = previousFocusRef.current;
      previousFocusRef.current = null;
      if (
        restoreFocus &&
        returnTarget?.isConnected &&
        !document.querySelector("dialog[open]")
      ) {
        returnTarget.focus({ preventScroll: true });
      }
    }

    wasOpenRef.current = open;
  }, [open, restoreFocus, initialFocusRef]);

  return (
    <dialog
      ref={dialogRef}
      className="modal"
      role={alert ? "alertdialog" : undefined}
      aria-label={effectiveLabelledBy ? undefined : label}
      aria-labelledby={effectiveLabelledBy}
      {...({ closedby: effectiveClosedBy } as Record<string, string>)}
      style={{ "--modal-max-width": `${maxWidth}px` } as CSSProperties}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onPointerDown={(event) => {
        const dialog = dialogRef.current;
        if (effectiveClosedBy !== "any" || !dialog || "closedBy" in HTMLDialogElement.prototype) {
          pressedOutsideRef.current = false;
          return;
        }
        pressedOutsideRef.current = isOutsideDialogBox(event.clientX, event.clientY, dialog);
      }}
      onPointerUp={(event) => {
        const dialog = dialogRef.current;
        const wasOutside = pressedOutsideRef.current;
        pressedOutsideRef.current = false;
        if (effectiveClosedBy !== "any" || !dialog || "closedBy" in HTMLDialogElement.prototype) return;
        if (wasOutside && isOutsideDialogBox(event.clientX, event.clientY, dialog)) {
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
      {children}
    </dialog>
  );
}
