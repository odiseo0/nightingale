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
import { useLocation, useNavigate } from "react-router-dom";
import {
  setPreference,
  type AccountScreen,
  type OnboardingState,
  type OnboardingTourId,
  type Preferences,
} from "../../shared/api/account";
import { getClinicalAccess } from "../../shared/api/clinical";
import type { CoreStatus } from "../../shared/api/identity";
import {
  buildOnboardingCapabilities,
  DEFAULT_ONBOARDING_STATE,
  getAvailableTours,
  getWizardSteps,
  isTourAvailableOnPath,
  type OnboardingCapabilities,
  type OnboardingTourDefinition,
  type WizardStepDefinition,
} from "./catalog";

interface OnboardingContextValue {
  isEligible: boolean;
  onboardingState: OnboardingState;
  capabilities: OnboardingCapabilities;
  wizardSteps: WizardStepDefinition[];
  availableTours: OnboardingTourDefinition[];
  wizardOpen: boolean;
  activeTour: OnboardingTourDefinition | null;
  activeTourStepIndex: number;
  busy: boolean;
  showAgendaBanner: boolean;
  openWizard: () => void;
  requestWelcomeWizard: () => void;
  closeWizard: (markDismissed?: boolean) => Promise<void>;
  completeWizard: () => Promise<void>;
  dismissBanner: () => Promise<void>;
  startTour: (tourId: OnboardingTourId) => void;
  nextTourStep: () => Promise<void>;
  prevTourStep: () => void;
  closeTour: () => void;
  resetOnboarding: () => Promise<boolean>;
  isTourAvailableHere: (tour: OnboardingTourDefinition) => boolean;
  refreshAccount: () => void;
}

const DEFAULT_CAPABILITIES: OnboardingCapabilities = buildOnboardingCapabilities({
  viewerRole: "assistant",
  canManage: false,
  canReadInventory: false,
});

const OnboardingContext = createContext<OnboardingContextValue | null>(null);

interface OnboardingProviderProps {
  accountScreen: AccountScreen | null;
  signedIn: boolean;
  accessStatus: CoreStatus["access"];
  canReadInventory: boolean;
  canManageInventory: boolean;
  onPreferencesChange: (preferences: Preferences) => void;
  onRefreshAccount?: () => void;
  children: ReactNode;
}

export function OnboardingProvider({
  accountScreen,
  signedIn,
  accessStatus,
  canReadInventory,
  canManageInventory,
  onPreferencesChange,
  onRefreshAccount,
  children,
}: OnboardingProviderProps) {
  const location = useLocation();
  const navigate = useNavigate();

  const [clinicalAccess, setClinicalAccess] = useState<{
    clinicalPermissions: Awaited<ReturnType<typeof getClinicalAccess>>["clinicalPermissions"];
    clinicalDocumentPermissions?: Awaited<ReturnType<typeof getClinicalAccess>>["clinicalDocumentPermissions"];
  } | null>(null);

  const [wizardOpen, setWizardOpen] = useState(false);
  const [activeTourId, setActiveTourId] = useState<OnboardingTourId | null>(null);
  const [activeTourStepIndex, setActiveTourStepIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const pendingAutoWizardRef = useRef(false);
  const tourRouteStateRef = useRef<{
    tourId: OnboardingTourId;
    route: string;
    arrived: boolean;
  } | null>(null);

  const account = accountScreen?.account ?? null;
  const accountId = account?.accountId ?? null;
  const isEligible = Boolean(
    signedIn &&
      account &&
      account.status === "active" &&
      accessStatus === "active",
  );

  useEffect(() => {
    if (!isEligible || !accountId) {
      setClinicalAccess(null);
      setWizardOpen(false);
      setActiveTourId(null);
      setActiveTourStepIndex(0);
      return;
    }

    let cancelled = false;
    void getClinicalAccess()
      .then((clinical) => {
        if (!cancelled) setClinicalAccess(clinical);
      })
      .catch(() => {
        if (!cancelled) setClinicalAccess(null);
      });

    return () => {
      cancelled = true;
    };
  }, [isEligible, accountId]);

  const capabilities = useMemo(
    () =>
      accountScreen
        ? buildOnboardingCapabilities({
            viewerRole: accountScreen.viewerRole,
            canManage: accountScreen.canManage,
            clinicalPermissions: clinicalAccess?.clinicalPermissions ?? null,
            clinicalDocumentPermissions: clinicalAccess?.clinicalDocumentPermissions ?? null,
            canReadInventory,
            canManageInventory,
            enabledSpecialtyModules: account?.enabledSpecialtyModules ?? [],
          })
        : DEFAULT_CAPABILITIES,
    [accountScreen, clinicalAccess, canReadInventory, canManageInventory, account?.enabledSpecialtyModules],
  );

  const wizardSteps = useMemo(() => getWizardSteps(capabilities), [capabilities]);
  const availableTours = useMemo(() => getAvailableTours(capabilities), [capabilities]);

  const onboardingState =
    accountScreen?.preferences.onboardingState ?? DEFAULT_ONBOARDING_STATE;

  const persistOnboarding = useCallback(
    async (next: OnboardingState): Promise<boolean> => {
      if (!isEligible) return false;
      setBusy(true);
      try {
        const updated = await setPreference({
          key: "onboardingState",
          value: next,
        });
        onPreferencesChange(updated);
        return true;
      } catch {
        // Conserva la operación normal aunque el guardado local falle
        return false;
      } finally {
        setBusy(false);
      }
    },
    [isEligible, onPreferencesChange],
  );

  const openWizard = useCallback(() => {
    if (!isEligible) return;
    pendingAutoWizardRef.current = false;
    setActiveTourId(null);
    setActiveTourStepIndex(0);
    setWizardOpen(true);
  }, [isEligible]);

  const requestWelcomeWizard = useCallback(() => {
    pendingAutoWizardRef.current = true;
  }, []);

  useEffect(() => {
    if (!pendingAutoWizardRef.current || !isEligible) return;
    if (onboardingState.welcomeStatus === "pending") {
      pendingAutoWizardRef.current = false;
      setActiveTourId(null);
      setActiveTourStepIndex(0);
      setWizardOpen(true);
    } else {
      pendingAutoWizardRef.current = false;
    }
  }, [isEligible, onboardingState.welcomeStatus]);

  const closeWizard = useCallback(
    async (markDismissed = false) => {
      setWizardOpen(false);
      if (markDismissed && onboardingState.welcomeStatus === "pending") {
        await persistOnboarding({
          ...onboardingState,
          welcomeStatus: "dismissed",
          bannerDismissed: true,
        });
      }
    },
    [onboardingState, persistOnboarding],
  );

  const completeWizard = useCallback(async () => {
    setWizardOpen(false);
    await persistOnboarding({
      ...onboardingState,
      welcomeStatus: "completed",
      bannerDismissed: true,
    });
  }, [onboardingState, persistOnboarding]);

  const dismissBanner = useCallback(async () => {
    await persistOnboarding({
      ...onboardingState,
      bannerDismissed: true,
    });
  }, [onboardingState, persistOnboarding]);

  const startTour = useCallback(
    (tourId: OnboardingTourId) => {
      if (!isEligible) return;
      const tour = availableTours.find((item) => item.id === tourId);
      if (!tour || tour.steps.length === 0) return;
      if (tour.kind === "contextual" && !isTourAvailableOnPath(tour, location.pathname)) {
        return;
      }
      setWizardOpen(false);
      if (tour.kind === "route" && tour.route) {
        const arrived = location.pathname === tour.route;
        tourRouteStateRef.current = { tourId, route: tour.route, arrived };
        if (!arrived) {
          navigate(tour.route);
        }
      } else {
        tourRouteStateRef.current = null;
      }
      setActiveTourStepIndex(0);
      setActiveTourId(tourId);
    },
    [isEligible, availableTours, location.pathname, navigate],
  );

  const activeTour = useMemo(
    () =>
      activeTourId
        ? availableTours.find((item) => item.id === activeTourId) ?? null
        : null,
    [activeTourId, availableTours],
  );

  // Cerrar tour si cambia de contexto (contextual o fuera de su ruta fija)
  useEffect(() => {
    if (!activeTour) {
      tourRouteStateRef.current = null;
      return;
    }
    if (
      activeTour.kind === "contextual" &&
      !isTourAvailableOnPath(activeTour, location.pathname)
    ) {
      setActiveTourId(null);
      setActiveTourStepIndex(0);
      return;
    }
    if (activeTour.kind === "route" && activeTour.route) {
      if (location.pathname === activeTour.route) {
        tourRouteStateRef.current = {
          tourId: activeTour.id,
          route: activeTour.route,
          arrived: true,
        };
      } else if (
        tourRouteStateRef.current?.tourId === activeTour.id &&
        tourRouteStateRef.current.arrived
      ) {
        tourRouteStateRef.current = null;
        setActiveTourId(null);
        setActiveTourStepIndex(0);
      }
    }
  }, [activeTour, location.pathname]);

  // Cancelar un tour de ruta fija si un useBlocker impide llegar a su destino
  useEffect(() => {
    if (
      !activeTour ||
      activeTour.kind !== "route" ||
      !activeTour.route ||
      location.pathname === activeTour.route ||
      tourRouteStateRef.current?.arrived
    ) {
      return;
    }

    let timer: number | null = null;
    const targetRoute = activeTour.route;
    const scheduleCancelCheck = (delayMs: number) => {
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (document.querySelector("dialog[open]")) return;
        if (location.pathname !== targetRoute) {
          tourRouteStateRef.current = null;
          setActiveTourId(null);
          setActiveTourStepIndex(0);
        }
      }, delayMs);
    };

    if (!document.querySelector("dialog[open]")) {
      scheduleCancelCheck(1000);
    }

    const observer = new MutationObserver(() => {
      if (document.querySelector("dialog[open]")) {
        if (timer !== null) {
          window.clearTimeout(timer);
          timer = null;
        }
      } else {
        scheduleCancelCheck(300);
      }
    });
    observer.observe(document.body, {
      subtree: true,
      attributes: true,
      attributeFilter: ["open"],
      childList: true,
    });

    return () => {
      observer.disconnect();
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [activeTour, location.pathname]);

  const closeTour = useCallback(() => {
    tourRouteStateRef.current = null;
    setActiveTourId(null);
    setActiveTourStepIndex(0);
  }, []);

  const prevTourStep = useCallback(() => {
    setActiveTourStepIndex((idx) => Math.max(0, idx - 1));
  }, []);

  const nextTourStep = useCallback(async () => {
    if (!activeTour) return;
    if (activeTourStepIndex + 1 < activeTour.steps.length) {
      setActiveTourStepIndex((idx) => idx + 1);
      return;
    }
    const finishedId = activeTour.id;
    tourRouteStateRef.current = null;
    setActiveTourId(null);
    setActiveTourStepIndex(0);
    if (!onboardingState.tours[finishedId] || !onboardingState.bannerDismissed) {
      await persistOnboarding({
        ...onboardingState,
        bannerDismissed: true,
        tours: {
          ...onboardingState.tours,
          [finishedId]: true,
        },
      });
    }
  }, [activeTour, activeTourStepIndex, onboardingState, persistOnboarding]);

  const resetOnboarding = useCallback(async (): Promise<boolean> => {
    tourRouteStateRef.current = null;
    setActiveTourId(null);
    setActiveTourStepIndex(0);
    return persistOnboarding(DEFAULT_ONBOARDING_STATE);
  }, [persistOnboarding]);

  const refreshAccount = useCallback(() => {
    onRefreshAccount?.();
  }, [onRefreshAccount]);

  const isTourAvailableHere = useCallback(
    (tour: OnboardingTourDefinition) => isTourAvailableOnPath(tour, location.pathname),
    [location.pathname],
  );

  const showAgendaBanner = Boolean(
    isEligible &&
      onboardingState.welcomeStatus === "pending" &&
      !onboardingState.bannerDismissed,
  );

  const value: OnboardingContextValue = useMemo(
    () => ({
      isEligible,
      onboardingState,
      capabilities,
      wizardSteps,
      availableTours,
      wizardOpen,
      activeTour,
      activeTourStepIndex,
      busy,
      showAgendaBanner,
      openWizard,
      requestWelcomeWizard,
      closeWizard,
      completeWizard,
      dismissBanner,
      startTour,
      nextTourStep,
      prevTourStep,
      closeTour,
      resetOnboarding,
      isTourAvailableHere,
      refreshAccount,
    }),
    [
      isEligible,
      onboardingState,
      capabilities,
      wizardSteps,
      availableTours,
      wizardOpen,
      activeTour,
      activeTourStepIndex,
      busy,
      showAgendaBanner,
      openWizard,
      requestWelcomeWizard,
      closeWizard,
      completeWizard,
      dismissBanner,
      startTour,
      nextTourStep,
      prevTourStep,
      closeTour,
      resetOnboarding,
      isTourAvailableHere,
      refreshAccount,
    ],
  );

  return (
    <OnboardingContext.Provider value={value}>
      {children}
    </OnboardingContext.Provider>
  );
}

export function useOptionalOnboarding(): OnboardingContextValue | null {
  return useContext(OnboardingContext);
}

export function useOnboarding(): OnboardingContextValue {
  const ctx = useContext(OnboardingContext);
  if (!ctx) {
    throw new Error("useOnboarding debe usarse dentro de OnboardingProvider");
  }
  return ctx;
}
