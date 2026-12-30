import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CheckCircle, Info, WarningCircle, X } from "@phosphor-icons/react";
import { subscribeTopOpenDialog } from "../../shared/ui/dialog-layer";
import {
  dismissToast,
  getToasts,
  subscribeToasts,
  type ToastItem,
  type ToastTone,
} from "../../shared/ui/toast";

type NotifyDocument = Document & {
  ariaNotify?: (text: string) => void;
};

function ToastToneIcon({ tone }: { tone: ToastTone }) {
  if (tone === "error") {
    return <WarningCircle size={16} aria-hidden="true" />;
  }
  if (tone === "info") {
    return <Info size={16} aria-hidden="true" />;
  }
  return <CheckCircle size={16} aria-hidden="true" />;
}

/** Anfitrión único de notificaciones toast en el Top Layer (`popover="manual"`).
 * Cuando un `<dialog>` modal está abierto, monta la pila dentro del diálogo
 * superior mediante portal para evitar `inert`, conservar foco y mantenerse visible
 * sin observadores globales del DOM ni sondeos. */
export default function ToastHost() {
  const containerId = `ng-toast-stack-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const [toasts, setToasts] = useState<readonly ToastItem[]>(() => getToasts());
  const [topDialog, setTopDialog] = useState<HTMLDialogElement | null>(null);
  const [liveAnnouncement, setLiveAnnouncement] = useState("");
  const popoverRef = useRef<HTMLDivElement>(null);
  const pausedRef = useRef(false);
  const hoveredRef = useRef(false);
  const focusedRef = useRef(false);
  const dismissingRef = useRef(false);
  const priorFocusRef = useRef<HTMLElement | null>(null);
  const closeRefs = useRef(new Map<string, HTMLButtonElement>());
  const remainingRef = useRef(new Map<string, number>());
  const timersRef = useRef(new Map<string, number>());
  const startedAtRef = useRef(new Map<string, number>());
  const announcedIdsRef = useRef(new Set<string>());
  const toastsRef = useRef<readonly ToastItem[]>(toasts);
  toastsRef.current = toasts;

  const clearTimer = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    startedAtRef.current.delete(id);
  }, []);

  const scheduleTimers = useCallback(() => {
    if (pausedRef.current) return;
    for (const item of toastsRef.current) {
      if (timersRef.current.has(item.id)) continue;
      const wait = remainingRef.current.get(item.id) ?? item.durationMs;
      startedAtRef.current.set(item.id, Date.now());
      const timer = window.setTimeout(() => {
        timersRef.current.delete(item.id);
        startedAtRef.current.delete(item.id);
        remainingRef.current.delete(item.id);
        dismissToast(item.id);
      }, Math.max(0, wait));
      timersRef.current.set(item.id, timer);
    }
  }, []);

  const pauseTimers = useCallback(() => {
    pausedRef.current = true;
    const now = Date.now();
    for (const [id, timer] of timersRef.current.entries()) {
      window.clearTimeout(timer);
      const started = startedAtRef.current.get(id) ?? now;
      const currentRemaining = remainingRef.current.get(id) ?? 0;
      remainingRef.current.set(id, Math.max(0, currentRemaining - (now - started)));
    }
    timersRef.current.clear();
    startedAtRef.current.clear();
  }, []);

  const resumeTimersIfIdle = useCallback(() => {
    if (hoveredRef.current || focusedRef.current) return;
    pausedRef.current = false;
    scheduleTimers();
  }, [scheduleTimers]);

  useEffect(() => subscribeToasts(setToasts), []);
  useEffect(() => subscribeTopOpenDialog(setTopDialog), []);

  useEffect(() => {
    // Portal reparenting unmounts the previous stack without firing mouseleave/blur.
    hoveredRef.current = false;
    focusedRef.current = false;
    pausedRef.current = false;
    priorFocusRef.current = null;
    scheduleTimers();
  }, [topDialog, scheduleTimers]);

  useEffect(() => {
    const activeIds = new Set(toasts.map((item) => item.id));
    for (const id of Array.from(timersRef.current.keys())) {
      if (!activeIds.has(id)) clearTimer(id);
    }
    for (const id of Array.from(remainingRef.current.keys())) {
      if (!activeIds.has(id)) remainingRef.current.delete(id);
    }
    for (const id of Array.from(announcedIdsRef.current)) {
      if (!activeIds.has(id)) announcedIdsRef.current.delete(id);
    }
    for (const item of toasts) {
      if (!remainingRef.current.has(item.id)) {
        remainingRef.current.set(item.id, item.durationMs);
      }
    }
    if (toasts.length === 0) {
      hoveredRef.current = false;
      focusedRef.current = false;
      pausedRef.current = false;
      priorFocusRef.current = null;
    }
    scheduleTimers();
  }, [toasts, clearTimer, scheduleTimers]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const timer of timers.values()) {
        window.clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  useEffect(() => {
    const el = popoverRef.current;
    if (!el || typeof el.showPopover !== "function" || typeof el.hidePopover !== "function") {
      return;
    }
    try {
      if (toasts.length === 0) {
        if (el.matches(":popover-open")) el.hidePopover();
        return;
      }
      // Show without hide/show cycling so focused controls and paused timers stay intact.
      if (!el.matches(":popover-open")) {
        el.showPopover();
      }
    } catch {
      /* ignorar si el nodo no está conectado o el entorno no soporta popover */
    }
  }, [toasts, topDialog]);

  useEffect(() => {
    if (toasts.length === 0) return;
    const doc = document as NotifyDocument;
    for (const item of toasts) {
      if (announcedIdsRef.current.has(item.id)) continue;
      announcedIdsRef.current.add(item.id);
      if (typeof doc.ariaNotify === "function") {
        doc.ariaNotify(item.message);
      } else {
        setLiveAnnouncement((prev) => {
          if (prev === item.message) {
            window.requestAnimationFrame(() => setLiveAnnouncement(item.message));
            return "";
          }
          return item.message;
        });
      }
    }
  }, [toasts]);

  function handleManualDismiss(id: string) {
    const stackEl = popoverRef.current;
    const hadFocusInside = Boolean(
      stackEl && document.activeElement instanceof Node && stackEl.contains(document.activeElement),
    );
    const remaining = toasts.filter((item) => item.id !== id);
    const restoreTarget = remaining.length === 0 ? priorFocusRef.current : null;
    if (remaining.length === 0) {
      priorFocusRef.current = null;
    }
    clearTimer(id);
    remainingRef.current.delete(id);
    dismissToast(id);

    if (hadFocusInside) {
      if (remaining.length > 0) dismissingRef.current = true;
      window.requestAnimationFrame(() => {
        dismissingRef.current = false;
        if (remaining.length > 0) {
          closeRefs.current.get(remaining[0].id)?.focus({ preventScroll: true });
        } else if (
          restoreTarget?.isConnected &&
          !restoreTarget.closest("dialog:not([open])")
        ) {
          restoreTarget.focus({ preventScroll: true });
        }
      });
    }
  }

  const toastRegion = (
    <div className="ng-toast-region" role="region" aria-label="Notificaciones">
      <p className="sr-only">Anuncios de notificaciones</p>
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>
      <div
        ref={popoverRef}
        id={containerId}
        className="ng-toast-stack"
        popover="manual"
        onMouseEnter={() => {
          hoveredRef.current = true;
          pauseTimers();
        }}
        onMouseLeave={() => {
          hoveredRef.current = false;
          resumeTimersIfIdle();
        }}
        onFocus={(event) => {
          if (!focusedRef.current && event.relatedTarget instanceof HTMLElement) {
            priorFocusRef.current = event.relatedTarget;
          }
          focusedRef.current = true;
          pauseTimers();
        }}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            focusedRef.current = false;
            if (!dismissingRef.current) {
              priorFocusRef.current = null;
            }
            resumeTimersIfIdle();
          }
        }}
      >
        {toasts.map((item) => (
          <div key={item.id} className="ng-toast" data-tone={item.tone}>
            <span className="ng-toast-icon" data-tone={item.tone} aria-hidden="true">
              <ToastToneIcon tone={item.tone} />
            </span>
            <p className="ng-toast-message">{item.message}</p>
            <button
              ref={(node) => {
                if (node) closeRefs.current.set(item.id, node);
                else closeRefs.current.delete(item.id);
              }}
              type="button"
              className="ng-toast-close"
              aria-label="Cerrar notificación"
              onClick={() => handleManualDismiss(item.id)}
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );

  return topDialog ? createPortal(toastRegion, topDialog) : toastRegion;
}
