import { useEffect, useRef } from "react";

export interface ShortcutKeyEvent {
  key: string;
  keyCode?: number;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  isComposing?: boolean;
  defaultPrevented: boolean;
  target: EventTarget | null;
}

export interface ShortcutSpec {
  key: string;
  ctrlOrMeta?: boolean;
  alt?: boolean;
  shift?: boolean;
  allowInInputs?: boolean;
  allowInDialog?: boolean;
  enabled?: boolean;
  handler: (event: KeyboardEvent) => void;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== "object") return false;
  const el = target as {
    tagName?: string;
    isContentEditable?: boolean;
    getAttribute?: (name: string) => string | null;
    closest?: (selector: string) => unknown;
  };
  const tag = el.tagName?.toUpperCase();
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || tag === "OPTION") return true;
  if (el.isContentEditable) return true;
  const role = el.getAttribute?.("role");
  if (role === "textbox" || role === "combobox" || role === "listbox") return true;
  if (typeof el.closest === "function") {
    return Boolean(
      el.closest('select, [contenteditable="true"], [role="textbox"], [role="combobox"], [role="listbox"]'),
    );
  }
  return false;
}

/** Pure matcher for keyboard shortcuts (IME, editable target, modal dialog, and ES `/` layout safe). */
export function shouldTriggerShortcut(
  event: ShortcutKeyEvent,
  shortcut: Omit<ShortcutSpec, "handler">,
  hasOpenDialog: boolean,
): boolean {
  if (shortcut.enabled === false) return false;
  if (event.isComposing || event.keyCode === 229 || event.defaultPrevented) return false;
  if (hasOpenDialog && !shortcut.allowInDialog) return false;
  if (!shortcut.allowInInputs && isEditableTarget(event.target)) return false;

  if (shortcut.ctrlOrMeta) {
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return false;
  } else if (shortcut.alt) {
    if (!event.altKey || event.ctrlKey || event.metaKey) return false;
  } else if (event.ctrlKey || event.metaKey || event.altKey) {
    return false;
  }

  if (shortcut.shift === true) {
    if (!event.shiftKey) return false;
  } else if (shortcut.shift === false) {
    if (event.shiftKey) return false;
  } else if (shortcut.key !== "/") {
    // Allow Shift+7 -> "/" on Spanish/LatAm keyboards; reject Shift for other plain keys.
    if (event.shiftKey) return false;
  }

  return event.key.toLowerCase() === shortcut.key.toLowerCase();
}

/** Registers declarative window keydown shortcuts behind one stable listener. */
export function useKeyboardShortcuts(
  shortcuts: readonly ShortcutSpec[],
  enabled = true,
): void {
  const shortcutsRef = useRef(shortcuts);
  shortcutsRef.current = shortcuts;

  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const hasOpenDialog = Boolean(
        document.querySelector('dialog[open], .phone-links:not([hidden]), [role="alertdialog"]'),
      );
      let hasOpenPopoverOrMenu = false;
      try {
        hasOpenPopoverOrMenu = Boolean(
          document.querySelector('[role="menu"], :popover-open:not(.ng-toast-stack)'),
        );
      } catch {
        hasOpenPopoverOrMenu = Boolean(document.querySelector('[role="menu"]'));
      }
      for (const spec of shortcutsRef.current) {
        if (!spec.ctrlOrMeta && !spec.allowInDialog && hasOpenPopoverOrMenu) {
          continue;
        }
        if (shouldTriggerShortcut(event, spec, hasOpenDialog)) {
          event.preventDefault();
          spec.handler(event);
          return;
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enabled]);
}
