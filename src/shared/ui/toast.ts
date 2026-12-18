export type ToastTone = "success" | "info" | "error";

export interface ToastItem {
  id: string;
  message: string;
  tone: ToastTone;
  durationMs: number;
}

const MAX_TOASTS = 3;
const DEFAULT_DURATION_MS = 4500;

let items: ToastItem[] = [];
const listeners = new Set<(next: readonly ToastItem[]) => void>();
let seq = 0;

function emit() {
  for (const listener of listeners) {
    listener(items);
  }
}

export function showToast(
  message: string,
  options?: { tone?: ToastTone; durationMs?: number },
): string {
  const trimmed = message.trim();
  if (!trimmed) return "";

  const item: ToastItem = {
    id: `toast-${++seq}`,
    message: trimmed,
    tone: options?.tone ?? "success",
    durationMs: options?.durationMs ?? DEFAULT_DURATION_MS,
  };
  items = [...items, item].slice(-MAX_TOASTS);
  emit();
  return item.id;
}

export function dismissToast(id: string): void {
  const next = items.filter((item) => item.id !== id);
  if (next.length === items.length) return;
  items = next;
  emit();
}

export function clearToasts(): void {
  if (items.length === 0) return;
  items = [];
  emit();
}

export function getToasts(): readonly ToastItem[] {
  return items;
}

export function subscribeToasts(
  listener: (next: readonly ToastItem[]) => void,
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
