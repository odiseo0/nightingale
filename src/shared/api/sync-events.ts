import { listen } from "@tauri-apps/api/event";

export const SYNC_UPDATED_EVENT = "nightingale:sync-updated";
export const OUTBOX_CHANGED_EVENT = "nightingale:outbox-changed";
export const ACCOUNT_CHANGED_EVENT = "nightingale:account-changed";

function subscribeTauriEvent(eventName: string, onEvent: () => void): () => void {
  if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
    return () => {};
  }

  let disposed = false;
  let unlisten: (() => void) | null = null;

  void listen(eventName, () => {
    if (!disposed) onEvent();
  })
    .then((fn) => {
      if (disposed) {
        fn();
      } else {
        unlisten = fn;
      }
    })
    .catch(() => {
      /* canal de eventos no disponible fuera del runtime desktop */
    });

  return () => {
    disposed = true;
    if (unlisten) {
      unlisten();
      unlisten = null;
    }
  };
}

/**
 * Suscribe un callback a las actualizaciones de sincronización (SSE / sync_now / outbox).
 * Seguro fuera de Tauri (tests/browser) y cancela aunque el efecto desmonte
 * antes de resolver la promesa de `listen`.
 */
export function subscribeSyncUpdates(onUpdate: () => void): () => void {
  return subscribeTauriEvent(SYNC_UPDATED_EVENT, onUpdate);
}

/** Suscribe un callback a cambios locales en `sync_outbox` (payload vacío, sin PHI). */
export function subscribeOutboxChanges(onChange: () => void): () => void {
  return subscribeTauriEvent(OUTBOX_CHANGED_EVENT, onChange);
}

/** Suscribe un callback a cambios de sesión o cuenta activa (payload vacío, sin secretos). */
export function subscribeAccountChanges(onChange: () => void): () => void {
  return subscribeTauriEvent(ACCOUNT_CHANGED_EVENT, onChange);
}
