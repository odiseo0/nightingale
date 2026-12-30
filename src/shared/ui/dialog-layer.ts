/** Module-level stack tracking native `<dialog>` elements in actual open order. */

type Listener = (top: HTMLDialogElement | null) => void;

const openStack: HTMLDialogElement[] = [];
const listeners = new Set<Listener>();

function emitTop() {
  const top = getTopOpenDialog();
  for (const listener of listeners) {
    listener(top);
  }
}

export function getTopOpenDialog(): HTMLDialogElement | null {
  for (let i = openStack.length - 1; i >= 0; i -= 1) {
    const candidate = openStack[i];
    if (candidate.isConnected && candidate.open) {
      return candidate;
    }
  }
  return null;
}

export function pushOpenDialog(dialog: HTMLDialogElement): void {
  const existing = openStack.indexOf(dialog);
  if (existing !== -1) openStack.splice(existing, 1);
  openStack.push(dialog);
  emitTop();
}

export function popOpenDialog(dialog: HTMLDialogElement): void {
  const existing = openStack.indexOf(dialog);
  if (existing === -1) return;
  openStack.splice(existing, 1);
  emitTop();
}

export function subscribeTopOpenDialog(listener: Listener): () => void {
  listeners.add(listener);
  listener(getTopOpenDialog());
  return () => {
    listeners.delete(listener);
  };
}
