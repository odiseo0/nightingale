import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { ArrowLeft, ArrowRight, CheckCircle, X } from "@phosphor-icons/react";
import { useOnboarding } from "./OnboardingContext";

type PopoverMode = "measuring" | "anchored" | "centered";

interface HighlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

const VIEWPORT_MARGIN = 16;
const POPOVER_GAP = 12;

function hasBlockingLayer(): boolean {
  return Boolean(document.querySelector("dialog[open], .phone-links:not([hidden])"));
}

function isElementRenderable(el: HTMLElement): boolean {
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;
  const style = window.getComputedStyle(el);
  return style.visibility !== "hidden" && style.display !== "none";
}

function getVisibleTargetRect(el: HTMLElement): DOMRect | null {
  if (!isElementRenderable(el)) return null;
  const rect = el.getBoundingClientRect();

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  if (rect.bottom <= 0 || rect.top >= vh || rect.right <= 0 || rect.left >= vw) {
    return null;
  }

  const left = Math.max(2, rect.left);
  const top = Math.max(2, rect.top);
  const right = Math.min(vw - 2, rect.right);
  const bottom = Math.min(vh - 2, rect.bottom);
  const width = right - left;
  const height = bottom - top;
  if (width <= 0 || height <= 0) return null;

  return new DOMRect(left, top, width, height);
}

function computePopoverCoords(
  targetRect: DOMRect,
  popoverRect: DOMRect,
  preferred: "bottom" | "top" | "right" | "left" = "bottom",
): { top: number; left: number } {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const pw = Math.min(popoverRect.width || 360, vw - VIEWPORT_MARGIN * 2);
  const ph = Math.min(popoverRect.height || 220, vh - VIEWPORT_MARGIN * 2);

  const clampLeft = (val: number) =>
    Math.max(VIEWPORT_MARGIN, Math.min(val, vw - pw - VIEWPORT_MARGIN));
  const clampTop = (val: number) =>
    Math.max(VIEWPORT_MARGIN, Math.min(val, vh - ph - VIEWPORT_MARGIN));

  const fitsBottom = targetRect.bottom + POPOVER_GAP + ph <= vh - VIEWPORT_MARGIN;
  const fitsTop = targetRect.top - POPOVER_GAP - ph >= VIEWPORT_MARGIN;
  const fitsRight = targetRect.right + POPOVER_GAP + pw <= vw - VIEWPORT_MARGIN;
  const fitsLeft = targetRect.left - POPOVER_GAP - pw >= VIEWPORT_MARGIN;

  if (preferred === "right" && fitsRight) {
    return {
      top: clampTop(targetRect.top),
      left: targetRect.right + POPOVER_GAP,
    };
  }
  if (preferred === "left" && fitsLeft) {
    return {
      top: clampTop(targetRect.top),
      left: targetRect.left - POPOVER_GAP - pw,
    };
  }
  if (preferred === "top" && fitsTop) {
    return {
      top: targetRect.top - POPOVER_GAP - ph,
      left: clampLeft(targetRect.left),
    };
  }
  if (fitsBottom) {
    return {
      top: targetRect.bottom + POPOVER_GAP,
      left: clampLeft(targetRect.left),
    };
  }
  if (fitsTop) {
    return {
      top: targetRect.top - POPOVER_GAP - ph,
      left: clampLeft(targetRect.left),
    };
  }
  if (fitsRight) {
    return {
      top: clampTop(targetRect.top),
      left: targetRect.right + POPOVER_GAP,
    };
  }
  if (fitsLeft) {
    return {
      top: clampTop(targetRect.top),
      left: targetRect.left - POPOVER_GAP - pw,
    };
  }

  return {
    top: clampTop(vh - ph - VIEWPORT_MARGIN),
    left: clampLeft((vw - pw) / 2),
  };
}

export default function SpotlightTour() {
  const location = useLocation();
  const {
    isEligible,
    activeTour,
    activeTourStepIndex,
    busy,
    nextTourStep,
    prevTourStep,
    closeTour,
  } = useOnboarding();

  const [modalBlocked, setModalBlocked] = useState(false);
  const [mode, setMode] = useState<PopoverMode>("measuring");
  const [hasHighlight, setHasHighlight] = useState(false);

  const ringRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const modeRef = useRef<PopoverMode>("measuring");
  const remeasureRafRef = useRef<number | null>(null);
  const titleId = useId();
  const descId = useId();

  modeRef.current = mode;

  const currentStep =
    activeTour && activeTour.steps[activeTourStepIndex]
      ? activeTour.steps[activeTourStepIndex]
      : null;
  const onTourRoute =
    !activeTour ||
    activeTour.kind !== "route" ||
    !activeTour.route ||
    location.pathname === activeTour.route;
  const visible = Boolean(
    isEligible && activeTour && currentStep && onTourRoute && !modalBlocked,
  );

  // Evitar colisión con modales <dialog open> o hojas móviles .phone-links:not([hidden])
  useEffect(() => {
    if (!activeTour) {
      setModalBlocked(false);
      return;
    }
    const syncBlocked = () => {
      setModalBlocked(hasBlockingLayer());
    };
    syncBlocked();
    const openDialog = document.querySelector("dialog[open]");
    openDialog?.addEventListener("close", syncBlocked, { once: true });
    const observer = new MutationObserver(syncBlocked);
    observer.observe(document.body, {
      subtree: true,
      attributes: true,
      attributeFilter: ["open", "hidden"],
      childList: true,
    });
    return () => {
      openDialog?.removeEventListener("close", syncBlocked);
      observer.disconnect();
    };
  }, [activeTour]);

  useEffect(() => {
    if (activeTour) return;
    const prev = previousFocusRef.current;
    previousFocusRef.current = null;
    if (prev?.isConnected && !hasBlockingLayer()) {
      prev.focus({ preventScroll: true });
    }
  }, [activeTour]);

  const applyMeasurements = useCallback(
    (target: HTMLElement | null) => {
      const popover = popoverRef.current;
      const ring = ringRef.current;
      if (!popover) return;

      const visibleRect = target ? getVisibleTargetRect(target) : null;
      if (!visibleRect) {
        setMode("centered");
        setHasHighlight(false);
        return;
      }

      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const top = Math.max(2, visibleRect.top - 4);
      const left = Math.max(2, visibleRect.left - 4);
      const right = Math.min(vw - 2, visibleRect.right + 4);
      const bottom = Math.min(vh - 2, visibleRect.bottom + 4);
      const highlight: HighlightRect = {
        top,
        left,
        width: Math.max(0, right - left),
        height: Math.max(0, bottom - top),
      };
      if (ring) {
        ring.style.setProperty("--onboarding-target-top", `${highlight.top}px`);
        ring.style.setProperty("--onboarding-target-left", `${highlight.left}px`);
        ring.style.setProperty("--onboarding-target-width", `${highlight.width}px`);
        ring.style.setProperty("--onboarding-target-height", `${highlight.height}px`);
      }

      const wasCentered = modeRef.current === "centered";
      const positionPopover = () => {
        const currentPop = popoverRef.current;
        if (!currentPop) return;
        const popRect = currentPop.getBoundingClientRect();
        const coords = computePopoverCoords(visibleRect, popRect, currentStep?.placement);
        currentPop.style.setProperty("--onboarding-popover-top", `${coords.top}px`);
        currentPop.style.setProperty("--onboarding-popover-left", `${coords.left}px`);
      };

      positionPopover();
      setMode("anchored");
      setHasHighlight(true);

      if (wasCentered) {
        if (remeasureRafRef.current !== null) {
          window.cancelAnimationFrame(remeasureRafRef.current);
        }
        remeasureRafRef.current = window.requestAnimationFrame(() => {
          remeasureRafRef.current = null;
          positionPopover();
        });
      }
    },
    [currentStep?.placement],
  );

  // Mantener el popover nativo abierto y guardar foco previo solo por ciclo de visibilidad
  useLayoutEffect(() => {
    const popover = popoverRef.current;
    if (!visible || !popover) return;

    if (hasBlockingLayer()) {
      setModalBlocked(true);
      return;
    }

    if (
      !previousFocusRef.current &&
      document.activeElement instanceof HTMLElement &&
      !popover.contains(document.activeElement)
    ) {
      previousFocusRef.current = document.activeElement;
    }

    const pop = popover as HTMLElement & {
      showPopover?: () => void;
      hidePopover?: () => void;
    };
    if (typeof pop.showPopover === "function") {
      try {
        if (!popover.matches(":popover-open")) {
          pop.showPopover();
        }
      } catch {
        // Ignorar si ya está abierto o sin soporte completo
      }
    }

    return () => {
      if (typeof pop.hidePopover === "function") {
        try {
          if (popover.matches(":popover-open")) {
            pop.hidePopover();
          }
        } catch {
          // Ignorar si ya está cerrado
        }
      }
    };
  }, [visible]);

  // Medir objetivo, posicionar popover y enfocar título al cambiar de paso o ruta
  useLayoutEffect(() => {
    const popover = popoverRef.current;
    if (!visible || !popover || !currentStep) return;

    if (hasBlockingLayer()) {
      setModalBlocked(true);
      return;
    }

    setHasHighlight(false);
    if (modeRef.current !== "anchored") {
      setMode("measuring");
    }

    let cancelled = false;
    let attempts = 0;
    let retryTimer: number | null = null;
    let scrollRaf: number | null = null;

    const locateAndPosition = () => {
      if (cancelled) return;
      const target = document.querySelector<HTMLElement>(
        `[data-onboarding-target="${currentStep.targetId}"]`,
      );
      if (target && isElementRenderable(target)) {
        target.scrollIntoView({
          block: "nearest",
          inline: "nearest",
          behavior: "auto",
        });
        scrollRaf = window.requestAnimationFrame(() => {
          if (cancelled) return;
          if (getVisibleTargetRect(target) || attempts >= 10) {
            applyMeasurements(target);
          } else {
            attempts += 1;
            retryTimer = window.setTimeout(locateAndPosition, 60);
          }
        });
        return;
      }
      if (attempts < 10) {
        attempts += 1;
        retryTimer = window.setTimeout(locateAndPosition, 60);
      } else {
        applyMeasurements(null);
      }
    };

    locateAndPosition();
    titleRef.current?.focus({ preventScroll: true });

    const onViewportChange = () => {
      const target = document.querySelector<HTMLElement>(
        `[data-onboarding-target="${currentStep.targetId}"]`,
      );
      applyMeasurements(target);
    };
    window.addEventListener("resize", onViewportChange);
    window.addEventListener("scroll", onViewportChange, true);

    return () => {
      cancelled = true;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      if (scrollRaf !== null) window.cancelAnimationFrame(scrollRaf);
      if (remeasureRafRef.current !== null) {
        window.cancelAnimationFrame(remeasureRafRef.current);
        remeasureRafRef.current = null;
      }
      window.removeEventListener("resize", onViewportChange);
      window.removeEventListener("scroll", onViewportChange, true);
    };
  }, [visible, currentStep, location.pathname, applyMeasurements]);

  useEffect(() => {
    if (!visible) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeTour();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [visible, closeTour]);

  if (!visible || !activeTour || !currentStep) {
    return null;
  }

  const total = activeTour.steps.length;
  const isFirst = activeTourStepIndex === 0;
  const isLast = activeTourStepIndex === total - 1;
  const fallbackNote =
    currentStep.unavailableHint ??
    "Este elemento está fuera de vista o colapsado en esta pantalla; puedes continuar la guía normalmente.";

  return (
    <>
      <div
        ref={ringRef}
        className="onboarding-spotlight-ring"
        hidden={!hasHighlight}
        aria-hidden="true"
      />
      <div
        ref={popoverRef}
        popover="manual"
        role="dialog"
        aria-modal="false"
        aria-labelledby={titleId}
        aria-describedby={descId}
        data-mode={mode}
        className="onboarding-popover"
      >
        <div className="onboarding-popover__head">
          <span className="onboarding-popover__counter" aria-live="polite">
            {activeTour.title} · Paso {activeTourStepIndex + 1} de {total}
          </span>
          <button
            type="button"
            className="icon-btn"
            aria-label="Cerrar guía"
            onClick={closeTour}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <h3 id={titleId} ref={titleRef} tabIndex={-1} className="onboarding-popover__title">
          {currentStep.title}
        </h3>

        <p id={descId} className="onboarding-popover__body">
          {currentStep.body}
        </p>

        {mode === "centered" && (
          <p className="onboarding-popover__note">{fallbackNote}</p>
        )}

        <div className="onboarding-popover__footer">
          <button
            type="button"
            className="btn btn--subtle small-button"
            disabled={busy}
            onClick={closeTour}
          >
            Cerrar
          </button>
          <div className="onboarding-popover__actions">
            {!isFirst && (
              <button
                type="button"
                className="btn small-button"
                disabled={busy}
                onClick={prevTourStep}
              >
                <ArrowLeft size={14} aria-hidden="true" />
                Anterior
              </button>
            )}
            <button
              type="button"
              className="btn btn--primary small-button"
              disabled={busy}
              onClick={() => void nextTourStep()}
            >
              {isLast ? (
                <>
                  <CheckCircle size={14} aria-hidden="true" />
                  Finalizar
                </>
              ) : (
                <>
                  Siguiente
                  <ArrowRight size={14} aria-hidden="true" />
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
