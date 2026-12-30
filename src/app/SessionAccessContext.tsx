import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { getAccountView, type AccountScreen, type Preferences } from "../shared/api/account";
import { getBillingAccess, type BillingAccessView } from "../shared/api/billing";
import { getClinicalAccess, type ClinicalDocumentPermissions, type ClinicalPermissions } from "../shared/api/clinical";
import { getCoreStatus, type CoreStatus } from "../shared/api/identity";
import { getInventoryAccess, type InventoryAccessView } from "../shared/api/inventory";
import {
  subscribeAccountChanges,
  subscribeOutboxChanges,
  subscribeSyncUpdates,
} from "../shared/api/sync-events";
import { clearTransientUiSessionStorage } from "../shared/ui/session-storage";
import { setDisplayHourFormat } from "../features/appointments/presentation";

export interface ClinicalAccessSnapshot {
  clinicalPermissions: ClinicalPermissions;
  clinicalDocumentPermissions?: ClinicalDocumentPermissions;
}

export interface SessionAccessValue {
  coreStatus: CoreStatus | null;
  signedIn: boolean;
  accessStatus: CoreStatus["access"];
  coreAccountId: string | null;
  accountScreen: AccountScreen | null;
  clinicalAccess: ClinicalAccessSnapshot | null;
  billingAccess: BillingAccessView | null;
  inventoryAccess: InventoryAccessView | null;
  canReadInventory: boolean;
  canManageInventory: boolean;
  canReadBilling: boolean;
  attentionCount: number;
  sessionEpoch: number;
  loading: boolean;
  refreshSession: () => Promise<void>;
  refreshCoreOnly: () => Promise<void>;
  updatePreferences: (preferences: Preferences | ((prev: Preferences) => Preferences)) => void;
}

const SessionAccessContext = createContext<SessionAccessValue | null>(null);

export function useSessionAccess(): SessionAccessValue {
  const ctx = useContext(SessionAccessContext);
  if (!ctx) {
    throw new Error("useSessionAccess debe usarse dentro de SessionAccessProvider");
  }
  return ctx;
}

export function useOptionalSessionAccess(): SessionAccessValue | null {
  return useContext(SessionAccessContext);
}

interface SessionAccessProviderProps {
  initialCore?: CoreStatus | null;
  onAuthChanged?: () => void;
  children: ReactNode;
}

function outboxAttentionCount(status: CoreStatus | null): number {
  const outbox = status?.sync?.outbox;
  return outbox ? outbox.conflicts + outbox.rejected + outbox.reviewRequired : 0;
}

export function SessionAccessProvider({
  initialCore = null,
  onAuthChanged,
  children,
}: SessionAccessProviderProps) {
  const [coreStatus, setCoreStatus] = useState<CoreStatus | null>(initialCore);
  const [accountScreen, setAccountScreen] = useState<AccountScreen | null>(null);
  const [clinicalAccess, setClinicalAccess] = useState<ClinicalAccessSnapshot | null>(null);
  const [billingAccess, setBillingAccess] = useState<BillingAccessView | null>(null);
  const [inventoryAccess, setInventoryAccess] = useState<InventoryAccessView | null>(null);
  const [sessionEpoch, setSessionEpoch] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const generationRef = useRef(0);
  const coreRequestRef = useRef(0);
  const prefsRef = useRef<Preferences | null>(null);
  const pendingEpochBumpRef = useRef(false);
  const prevSignedInRef = useRef<boolean | null>(initialCore?.signedIn ?? null);
  const onAuthChangedRef = useRef(onAuthChanged);

  useEffect(() => {
    onAuthChangedRef.current = onAuthChanged;
  }, [onAuthChanged]);

  const applyCoreStatus = useCallback((status: CoreStatus, requestId: number) => {
    if (requestId !== coreRequestRef.current) return;
    setCoreStatus(status);
  }, []);

  const refreshCoreOnly = useCallback(async () => {
    const coreRequest = ++coreRequestRef.current;
    try {
      const status = await getCoreStatus();
      applyCoreStatus(status, coreRequest);
    } catch {
      /* sin sesión: mantener último estado seguro */
    }
  }, [applyCoreStatus]);

  const refreshSession = useCallback(async () => {
    const request = ++generationRef.current;
    const coreRequest = ++coreRequestRef.current;
    try {
      const [status, screen, clinical, inv, billing] = await Promise.all([
        getCoreStatus().catch(() => null),
        getAccountView().catch(() => null),
        getClinicalAccess().catch(() => null),
        getInventoryAccess().catch(() => null),
        getBillingAccess().catch(() => null),
      ]);
      if (request !== generationRef.current) return;
      if (status) {
        const signedInChanged =
          prevSignedInRef.current !== null && prevSignedInRef.current !== status.signedIn;
        prevSignedInRef.current = status.signedIn;
        applyCoreStatus(status, coreRequest);
        if (signedInChanged) onAuthChangedRef.current?.();
      }
      setAccountScreen(screen);
      if (screen) {
        prefsRef.current = screen.preferences;
        setDisplayHourFormat(screen.preferences.hourFormat);
      } else {
        prefsRef.current = null;
      }
      setClinicalAccess(clinical);
      setInventoryAccess(inv);
      setBillingAccess(billing);
      if (status && pendingEpochBumpRef.current) {
        pendingEpochBumpRef.current = false;
        setSessionEpoch((n) => n + 1);
      }
    } finally {
      if (request === generationRef.current) {
        setLoading(false);
      }
    }
  }, [applyCoreStatus]);

  const initialSignedIn = initialCore?.signedIn ?? false;
  const initialAccountId = initialCore?.accountId ?? null;
  const initialAccess = initialCore?.access ?? null;

  useEffect(() => {
    if (!initialCore) return;
    coreRequestRef.current += 1;
    setCoreStatus(initialCore);
  }, [initialCore]);

  useEffect(() => {
    void refreshSession();
    return () => {
      generationRef.current += 1;
    };
  }, [refreshSession, initialSignedIn, initialAccountId, initialAccess]);

  useEffect(() => {
    const offSync = subscribeSyncUpdates(() => {
      void refreshSession();
    });
    const offAccount = subscribeAccountChanges(() => {
      clearTransientUiSessionStorage();
      prefsRef.current = null;
      setAccountScreen(null);
      setClinicalAccess(null);
      setInventoryAccess(null);
      setBillingAccess(null);
      pendingEpochBumpRef.current = true;
      void refreshSession();
    });
    const offOutbox = subscribeOutboxChanges(() => {
      void refreshCoreOnly();
    });
    return () => {
      offSync();
      offAccount();
      offOutbox();
    };
  }, [refreshSession, refreshCoreOnly]);

  const updatePreferences = useCallback(
    (next: Preferences | ((prev: Preferences) => Preferences)) => {
      const resolved =
        typeof next === "function"
          ? prefsRef.current
            ? next(prefsRef.current)
            : null
          : next;
      if (!resolved) return;
      prefsRef.current = resolved;
      setDisplayHourFormat(resolved.hourFormat);
      setAccountScreen((prev) => (prev ? { ...prev, preferences: resolved } : prev));
    },
    [],
  );

  const signedIn = coreStatus?.signedIn ?? initialSignedIn;
  const accessStatus = coreStatus?.access ?? initialAccess;
  const coreAccountId = coreStatus?.accountId ?? initialAccountId;
  const attentionCount = outboxAttentionCount(coreStatus);
  const canReadInventory = Boolean(inventoryAccess?.canRead);
  const canManageInventory = Boolean(inventoryAccess?.canManage);
  const canReadBilling = Boolean(
    billingAccess?.billingRead ||
      billingAccess?.billingCharges ||
      billingAccess?.billingReview,
  );

  const value = useMemo<SessionAccessValue>(
    () => ({
      coreStatus,
      signedIn,
      accessStatus,
      coreAccountId,
      accountScreen,
      clinicalAccess,
      billingAccess,
      inventoryAccess,
      canReadInventory,
      canManageInventory,
      canReadBilling,
      attentionCount,
      sessionEpoch,
      loading,
      refreshSession,
      refreshCoreOnly,
      updatePreferences,
    }),
    [
      coreStatus,
      signedIn,
      accessStatus,
      coreAccountId,
      accountScreen,
      clinicalAccess,
      billingAccess,
      inventoryAccess,
      canReadInventory,
      canManageInventory,
      canReadBilling,
      attentionCount,
      sessionEpoch,
      loading,
      refreshSession,
      refreshCoreOnly,
      updatePreferences,
    ],
  );

  return (
    <SessionAccessContext.Provider value={value}>
      {children}
    </SessionAccessContext.Provider>
  );
}
