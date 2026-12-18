import { useEffect, useId, useRef, useState } from "react";
import { CheckCircle, Info, WarningCircle, X } from "@phosphor-icons/react";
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

function hasBlockingLayer(): boolean {
  return Boolean(document.querySelector("dialog[open], .phone-links:not([hidden])"));
}

function ToastToneIcon({ tone }: { tone: ToastTone }) {
  if (tone === "error") {
    return <WarningCircle size={16} aria-hidden="true" />;
  }
  if (tone === "info") {
    return <Info size={16} aria-hidden="true" />;
  }
  return <CheckCircle size={16} aria-hidden="true" />;
}

/** Anfitrión único de notificaciones toast en el Top Layer (`popover="manual"`). */
export default function ToastHost() {
  const containerId = `ng-toast-stack-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const [toasts, setToasts] = useState<readonly ToastItem[]>(() => getToasts());
  const [liveAnnouncement, setLiveAnnouncement] = useState("");
  const [layerBlocked, setLayerBlocked] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);
  const pausedRef = useRef(false);
  const focusedRef = useRef(false);
  const priorFocusRef = useRef<HTMLElement | null>(null);
  const closeRefs = useRef(new Map<string, HTMLButtonElement>());
  const elapsedRef = useRef(new Map<string, number>());
  const announcedIdsRef = useRef(new Set<string>());

  useEffect(() => subscribeToasts(setToasts), []);

  useEffect(() => {
    const activeIds = new Set(toasts.map((item) => item.id));
    for (const id of elapsedRef.current.keys()) {
      if (!activeIds.has(id)) elapsedRef.current.delete(id);
    }
    for (const id of announcedIdsRef.current) {
      if (!activeIds.has(id)) announcedIdsRef.current.delete(id);
    }
  }, [toasts]);

  useEffect(() => {
    const el = popoverRef.current;
    if (!el || typeof el.showPopover !== "function" || typeof el.hidePopover !== "function") {
      return;
    }

    const syncVisibility = () => {
      const blocked = hasBlockingLayer();
      setLayerBlocked(blocked);
      if (toasts.length === 0 || blocked) {
        try {
          if (el.matches(":popover-open")) el.hidePopover();
        } catch {
          // Ignorar si el entorno no soporta :popover-open.
        }
        return;
      }
      try {
        if (!el.matches(":popover-open")) el.showPopover();
      } catch {
        // Ignorar si el nodo todavía no está conectado.
      }
    };

    syncVisibility();

    if (toasts.length > 0) {
      const openDialog = document.querySelector("dialog[open]");
      const onDialogClose = () => syncVisibility();
      openDialog?.addEventListener("close", onDialogClose, { once: true });
      const observer = new MutationObserver(() => syncVisibility());
      observer.observe(document.body, {
        attributes: true,
        childList: true,
        subtree: true,
        attributeFilter: ["open", "hidden"],
      });
      return () => {
        openDialog?.removeEventListener("close", onDialogClose);
        observer.disconnect();
      };
    }
  }, [toasts.length]);

  useEffect(() => {
    if (toasts.length === 0 || layerBlocked || hasBlockingLayer()) return;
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
  }, [toasts, layerBlocked]);

  useEffect(() => {
    if (toasts.length === 0) return;
    const stepMs = 250;
    const timer = window.setInterval(() => {
      if (pausedRef.current || hasBlockingLayer()) return;
      for (const item of toasts) {
        const nextElapsed = (elapsedRef.current.get(item.id) ?? 0) + stepMs;
        elapsedRef.current.set(item.id, nextElapsed);
        if (nextElapsed >= item.durationMs) {
          dismissToast(item.id);
        }
      }
    }, stepMs);
    return () => window.clearInterval(timer);
  }, [toasts]);

  function handleManualDismiss(id: string) {
    const stackEl = popoverRef.current;
    const hadFocusInside = Boolean(
      stackEl && document.activeElement instanceof Node && stackEl.contains(document.activeElement),
    );
    const remaining = toasts.filter((item) => item.id !== id);
    dismissToast(id);

    if (hadFocusInside) {
      window.requestAnimationFrame(() => {
        if (remaining.length > 0) {
          closeRefs.current.get(remaining[0].id)?.focus({ preventScroll: true });
        } else if (priorFocusRef.current?.isConnected) {
          priorFocusRef.current.focus({ preventScroll: true });
          priorFocusRef.current = null;
        }
      });
    }
  }

  return (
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
          pausedRef.current = true;
        }}
        onMouseLeave={() => {
          if (!focusedRef.current) pausedRef.current = false;
        }}
        onFocus={(event) => {
          if (!focusedRef.current && event.relatedTarget instanceof HTMLElement) {
            priorFocusRef.current = event.relatedTarget;
          }
          focusedRef.current = true;
          pausedRef.current = true;
        }}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            focusedRef.current = false;
            pausedRef.current = false;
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
              popoverTarget={toasts.length === 1 ? containerId : undefined}
              popoverTargetAction={toasts.length === 1 ? "hide" : undefined}
              onClick={() => handleManualDismiss(item.id)}
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
