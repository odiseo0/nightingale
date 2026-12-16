type ValidatableControl = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

function isValidatableControl(target: EventTarget | null): target is ValidatableControl {
  if (
    !(
      target instanceof HTMLInputElement ||
      target instanceof HTMLSelectElement ||
      target instanceof HTMLTextAreaElement
    )
  ) {
    return false;
  }
  if (target.disabled) return false;
  if (target.getAttribute("aria-hidden") === "true") return false;
  if (target instanceof HTMLInputElement && target.type === "hidden") return false;
  return true;
}

/**
 * Sincroniza `aria-invalid` con `:user-invalid` tras la interacción del usuario
 * sin sobrescribir estados `aria-invalid="true"` gestionados explícitamente por React.
 */
export function installUserInvalidAriaSync(): () => void {
  if (
    typeof document === "undefined" ||
    typeof CSS === "undefined" ||
    typeof CSS.supports !== "function" ||
    !CSS.supports("selector(:user-invalid)")
  ) {
    return () => {};
  }

  const managed = new WeakSet<HTMLElement>();

  function handleExternalMutations(records: MutationRecord[]) {
    for (const record of records) {
      if (record.target instanceof HTMLElement) {
        managed.delete(record.target);
      }
    }
  }

  const observer = new MutationObserver(handleExternalMutations);

  function clearManaged(target: HTMLElement) {
    handleExternalMutations(observer.takeRecords());
    if (!managed.has(target)) return;
    target.removeAttribute("aria-invalid");
    managed.delete(target);
    observer.takeRecords();
  }

  function syncControl(target: EventTarget | null) {
    if (!isValidatableControl(target)) return;
    handleExternalMutations(observer.takeRecords());
    if (target.matches(":user-invalid")) {
      if (target.getAttribute("aria-invalid") !== "true") {
        target.setAttribute("aria-invalid", "true");
        managed.add(target);
        observer.takeRecords();
      }
      return;
    }
    clearManaged(target);
  }

  observer.observe(document.documentElement, {
    subtree: true,
    attributes: true,
    attributeFilter: ["aria-invalid"],
  });

  const handleControlEvent = (event: Event) => {
    syncControl(event.target);
  };

  const handleReset = (event: Event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    const controls = Array.from(form.elements);
    queueMicrotask(() => {
      for (const control of controls) {
        if (control instanceof HTMLElement) {
          clearManaged(control);
        }
      }
    });
  };

  const handleDialogClose = (event: Event) => {
    const dialog = event.target;
    if (!(dialog instanceof HTMLDialogElement)) return;
    queueMicrotask(() => {
      if (dialog.open) return;
      for (const el of dialog.querySelectorAll("input, select, textarea")) {
        if (el instanceof HTMLElement) {
          clearManaged(el);
        }
      }
    });
  };

  document.addEventListener("blur", handleControlEvent, true);
  document.addEventListener("change", handleControlEvent, true);
  document.addEventListener("input", handleControlEvent, true);
  document.addEventListener("invalid", handleControlEvent, true);
  document.addEventListener("reset", handleReset, true);
  document.addEventListener("close", handleDialogClose, true);

  return () => {
    observer.disconnect();
    document.removeEventListener("blur", handleControlEvent, true);
    document.removeEventListener("change", handleControlEvent, true);
    document.removeEventListener("input", handleControlEvent, true);
    document.removeEventListener("invalid", handleControlEvent, true);
    document.removeEventListener("reset", handleReset, true);
    document.removeEventListener("close", handleDialogClose, true);
  };
}
