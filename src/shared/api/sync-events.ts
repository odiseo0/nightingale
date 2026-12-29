import { listen } from "@tauri-apps/api/event";

export const SYNC_UPDATED_EVENT = "nightingale:sync-updated";

/**
 * Suscribe un callback a las actualizaciones de sincronización (SSE / sync_now).
 * Seguro fuera de Tauri (tests/browser) y cancela aunque el efecto desmonte
 * antes de resolver la promesa de `listen`.
 */
export function subscribeSyncUpdates(onUpdate: () => void): () => void {
  if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
    return () => {};
  }

  let disposed = false;
  let unlisten: (() => void) | null = null;

  void listen(SYNC_UPDATED_EVENT, () => {
    if (!disposed) onUpdate();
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
