import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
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
      const target =
        initialFocusRef?.current ??
        dialog.querySelector<HTMLElement>("[autofocus]") ??
        headingRef.current;
      target?.focus({ preventScroll: true });
    } else if (open && !dialog.open) {
      if (dialog.isConnected) dialog.showModal();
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
  }, [open, nativeCloseTick, restoreFocus, initialFocusRef]);

  const hasShell = footer !== undefined;

  return (
    <dialog
      ref={dialogRef}
      className={hasShell ? "modal modal--shell" : "modal"}
      role={alert ? "alertdialog" : undefined}
      aria-label={effectiveLabelledBy ? undefined : label}
      aria-labelledby={effectiveLabelledBy}
      {...({ closedby: effectiveClosedBy } as Record<string, string>)}
      style={{ "--modal-max-width": `${resolvedMaxWidth}px` } as CSSProperties}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClose={(event) => {
        event.currentTarget.returnValue = "";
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
