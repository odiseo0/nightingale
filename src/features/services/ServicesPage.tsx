import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { CircleNotch, Lock, Plus, Power } from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import {
  createService, listCatalog, offerService, removeServiceOfferPrice, setServiceOfferPrice,
  setServicePrice, setServiceStatus, updateService,
  type CatalogRow, type CatalogScreen, type ServiceCurrency, type ServiceOfferPriceDraft,
  type ServiceOfferPriceView, type ServicePriceDraft, type ServicePriceView,
} from "../../shared/api/services";
import { getPreferences, setPreference } from "../../shared/api/account";
import { mutationErrorMessage } from "../appointments/presentation";
import {
  subscribeAccountChanges,
  subscribeOutboxChanges,
  subscribeSyncUpdates,
} from "../../shared/api/sync-events";
import Select from "../../components/primitives/Select";
import { normalizeSearchText } from "../../components/primitives/picker-utils";
import { useKeyboardShortcuts } from "../../shared/ui/useKeyboardShortcuts";
import NoActiveAccountState, { isNoActiveAccountError } from "../settings/NoActiveAccountState";

type Editor =
  | { kind: "none" }
  | { kind: "new-service"; createdServiceId?: string; offered?: boolean }
  | {
      kind: "edit-service";
      serviceId: string;
      name: string;
      duration: string;
      priceAmount: string;
      priceCurrency: ServiceCurrency;
      pricePending: boolean;
      servicePending: boolean;
      offer?: {
        professionalId: string;
        serviceId: string;
        version: number;
        amount: string;
        currency: ServiceCurrency;
        hasExisting: boolean;
        pending: boolean;
      } | null;
    }
  | {
      kind: "offer-price";
      professionalId: string;
      serviceId: string;
      serviceName: string;
      version: number;
      amount: string;
      currency: ServiceCurrency;
      hasExisting: boolean;
    };

function normalizePriceInput(raw: string): string | null {
  const normalized = raw.trim().replace(",", ".");
  if (!normalized) return null;
  if (!/^\d{1,10}(?:\.\d{1,2})?$/.test(normalized)) return null;
  const [wholeRaw, fracRaw = ""] = normalized.split(".");
  const whole = wholeRaw.replace(/^0+/, "") || "0";
  const frac = fracRaw.padEnd(2, "0");
  return `${whole}.${frac}`;
}

function formatPriceLabel(row?: CatalogRow<ServicePriceView, ServicePriceDraft>): string | null {
  const current = row?.provisional ?? row?.accepted ?? null;
  if (!current) return null;
  return current.currency === "VES" ? `Bs. ${current.amount}` : `$${current.amount} USD`;
}

function formatOfferPriceLabel(
  row?: CatalogRow<ServiceOfferPriceView, ServiceOfferPriceDraft>,
): string | null {
  if (!row) return null;
  if (row.provisional?.removed) return null;
  const amount = row.provisional?.amount ?? row.accepted?.amount ?? null;
  const currency = row.provisional?.currency ?? row.accepted?.currency ?? null;
  if (!amount || !currency) return null;
  return currency === "VES" ? `Bs. ${amount}` : `$${amount} USD`;
}

/** S12 · Servicios: catálogo del profesional con duración base y precio al público. */
export default function ServicesPage() {
  const [screen, setScreen] = useState<CatalogScreen | null>(null);
  const [phase, setPhase] = useState<"loading" | "ready" | "no-session" | "error">("loading");
  const [showInactive, setShowInactive] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [editor, setEditor] = useState<Editor>({ kind: "none" });
  const [newName, setNewName] = useState("");
  const [newDuration, setNewDuration] = useState("30");
  const [newPrice, setNewPrice] = useState("");
  const [newCurrency, setNewCurrency] = useState<ServiceCurrency>("USD");
  const [offerPriceInput, setOfferPriceInput] = useState("");
  const [offerCurrencyInput, setOfferCurrencyInput] = useState<ServiceCurrency>("USD");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const savingRef = useRef(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const generation = useRef(0);
  const baseId = useId();

  useKeyboardShortcuts([
    {
      key: "/",
      handler: () => searchInputRef.current?.focus(),
    },
  ]);

  const load = useCallback(async () => {
    const request = ++generation.current;
    try {
      const [catalog, preferences] = await Promise.all([listCatalog(), getPreferences()]);
      if (request !== generation.current) return;
      setScreen(catalog);
      setShowInactive(preferences.servicesShowInactive);
      setPhase("ready");
    } catch (error: unknown) {
      if (request === generation.current) {
        setPhase(isNoActiveAccountError(error) ? "no-session" : "error");
      }
    }
  }, []);

  useEffect(() => {
    void load();
    const onChange = () => {
      void load();
    };
    const offSync = subscribeSyncUpdates(onChange);
    const offOutbox = subscribeOutboxChanges(onChange);
    const offAccount = subscribeAccountChanges(onChange);
    return () => {
      generation.current += 1;
      offSync();
      offOutbox();
      offAccount();
    };
  }, [load]);

  async function run(work: () => Promise<unknown>, success = "Cambios guardados.") {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setFormError(null);
    try {
      await work();
      setNotice(success);
      setEditor({ kind: "none" });
      await load();
    } catch (error: unknown) {
      setFormError(mutationErrorMessage(error));
      await load();
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  async function toggleShowInactive(value: boolean) {
    setShowInactive(value);
    try {
      await setPreference({ key: "servicesShowInactive", value });
    } catch { setShowInactive(!value); }
  }

  function closeEditor() {
    if (saving) return;
    setFormError(null);
    setEditor({ kind: "none" });
  }

  function submitService(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedName = newName.trim();
    const durationNum = Number(newDuration);
    if (!trimmedName) {
      setFormError("Escribe el nombre del servicio.");
      return;
    }
    if (!Number.isInteger(durationNum) || durationNum < 1 || durationNum > 1440) {
      setFormError("La duración debe ser un número entero entre 1 y 1440 minutos.");
      return;
    }
    const rawPrice = newPrice.trim();
    const normalizedPrice = rawPrice === "" ? null : normalizePriceInput(rawPrice);
    if (rawPrice !== "" && normalizedPrice === null) {
      setFormError("El precio debe ser un monto válido con hasta dos decimales (ej. 40.00).");
      return;
    }
    if (editor.kind === "edit-service" && editor.priceAmount !== "" && rawPrice === "") {
      setFormError("El precio no puede quedar vacío una vez definido; indica 0.00 si es gratuito.");
      return;
    }

    if (editor.kind === "new-service") {
      const professional = screen?.professionals[0]?.accepted;
      if (!professional) return;
      let createdServiceId = editor.createdServiceId;
      let offered = Boolean(editor.offered);
      void run(async () => {
        if (!createdServiceId) {
          const created = await createService({
            professionalId: professional.professionalId,
            name: trimmedName,
            defaultDurationMinutes: durationNum,
          });
          createdServiceId = String(created.entityKey);
          setEditor((prev) =>
            prev.kind === "new-service" ? { ...prev, createdServiceId } : prev,
          );
        }
        if (!offered) {
          await offerService({
            professionalId: professional.professionalId,
            serviceId: createdServiceId,
            durationMinutesOverride: null,
          });
          offered = true;
          setEditor((prev) =>
            prev.kind === "new-service" ? { ...prev, createdServiceId, offered: true } : prev,
          );
        }
        if (normalizedPrice !== null && screen?.canManagePrices) {
          await setServicePrice({
            serviceId: createdServiceId,
            expectedVersion: 0,
            amount: normalizedPrice,
            currency: newCurrency,
          });
        }
      }, "Servicio guardado.");
    } else if (editor.kind === "edit-service") {
      const detailsChanged =
        !editor.servicePending &&
        (trimmedName !== editor.name || String(durationNum) !== editor.duration);
      const priceChanged =
        Boolean(screen?.canManagePrices) &&
        normalizedPrice !== null &&
        !editor.pricePending &&
        (normalizedPrice !== editor.priceAmount || newCurrency !== editor.priceCurrency);

      const rawOfferPrice = offerPriceInput.trim();
      const normalizedOfferPrice = rawOfferPrice === "" ? null : normalizePriceInput(rawOfferPrice);
      if (editor.offer && screen?.canManagePrices && rawOfferPrice !== "" && normalizedOfferPrice === null) {
        setFormError("El precio de sede debe ser un monto válido con hasta dos decimales (ej. 40.00).");
        return;
      }
      const offerChanged =
        Boolean(editor.offer && screen?.canManagePrices && !editor.offer.pending) &&
        ((rawOfferPrice === "" && Boolean(editor.offer?.hasExisting)) ||
          (normalizedOfferPrice !== null &&
            (normalizedOfferPrice !== editor.offer?.amount ||
              offerCurrencyInput !== editor.offer?.currency)));

      if (!detailsChanged && !priceChanged && !offerChanged) {
        closeEditor();
        return;
      }

      const offerTarget = editor.offer ?? null;
      void run(async () => {
        if (detailsChanged) {
          await updateService({
            serviceId: editor.serviceId,
            expectedVersion: versionOfService(editor.serviceId),
            patch: { name: trimmedName, defaultDurationMinutes: durationNum },
          });
          setEditor((prev) =>
            prev.kind === "edit-service" ? { ...prev, servicePending: true } : prev,
          );
        }
        if (priceChanged) {
          await setServicePrice({
            serviceId: editor.serviceId,
            expectedVersion: versionOfPrice(editor.serviceId),
            amount: normalizedPrice,
            currency: newCurrency,
          });
          setEditor((prev) =>
            prev.kind === "edit-service" ? { ...prev, pricePending: true } : prev,
          );
        }
        if (offerChanged && offerTarget) {
          if (rawOfferPrice === "" && offerTarget.hasExisting) {
            await removeServiceOfferPrice({
              professionalId: offerTarget.professionalId,
              serviceId: offerTarget.serviceId,
              expectedVersion: offerTarget.version,
            });
          } else if (normalizedOfferPrice !== null) {
            await setServiceOfferPrice({
              professionalId: offerTarget.professionalId,
              serviceId: offerTarget.serviceId,
              expectedVersion: offerTarget.version,
              amount: normalizedOfferPrice,
              currency: offerCurrencyInput,
            });
          }
          setEditor((prev) =>
            prev.kind === "edit-service" && prev.offer
              ? { ...prev, offer: { ...prev.offer, pending: true } }
              : prev,
          );
        }
      }, "Servicio actualizado.");
    }
  }

  function versionOfService(serviceId: string): number {
    return screen?.services.find((row) => row.accepted?.serviceId === serviceId)?.accepted?.version ?? 0;
  }
  function versionOfPrice(serviceId: string): number {
    return screen?.prices.find((row) => row.accepted?.serviceId === serviceId)?.accepted?.version ?? 0;
  }

  if (phase === "loading") {
    return (
      <div className="state-block" role="status">
        <CircleNotch size={24} className="spin" aria-hidden="true" />
        <p>Cargando el catálogo…</p>
      </div>
    );
  }

  if (phase === "no-session") {
    return <NoActiveAccountState />;
  }

  if (phase === "error") {
    return (
      <div className="state-block" role="alert">
        <p>No se pudo leer el catálogo local.</p>
        <button type="button" className="btn" onClick={() => void load()}>Reintentar</button>
      </div>
    );
  }

  if (!screen) return null;
  const canManage = screen.canManage;
  const canManagePrices = screen.canManagePrices;

  const searchNeedle = normalizeSearchText(searchQuery);
  const visibleServices = screen.services.filter((row) => {
    const activeMatch = showInactive || (row.accepted?.status ?? "active") === "active";
    if (!activeMatch) return false;
    if (!searchNeedle) return true;
    const name = row.accepted?.name ?? row.provisional?.name ?? "";
    return normalizeSearchText(name).includes(searchNeedle);
  });

  const visibleOffers = screen.offers.filter((row) => {
    const activeMatch =
      showInactive ||
      ((row.accepted?.status ?? "active") === "active" &&
        (row.accepted?.serviceStatus ?? "active") === "active");
    if (!activeMatch) return false;
    if (!searchNeedle) return true;
    const name = row.accepted?.name ?? row.provisional?.serviceId ?? "";
    return normalizeSearchText(name).includes(searchNeedle);
  });

  const priceByService = new Map(
    screen.prices.map((row) => [
      row.accepted?.serviceId ?? row.provisional?.serviceId ?? "",
      row,
    ]),
  );

  const offerPriceByKey = new Map(
    (screen.offerPrices ?? []).map((row) => {
      const entry = row.accepted ?? row.provisional;
      return [`${entry?.professionalId ?? ""}:${entry?.serviceId ?? ""}`, row];
    }),
  );

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-heading">Servicios</h1>
          <p className="muted">
            Catálogo de servicios y tarifas al público de la consulta
            {!canManage && " · solo lectura (sin permiso de gestión)"}
          </p>
        </div>
        <label className="settings-check-row" htmlFor={`${baseId}-show-inactive`}>
          <input
            id={`${baseId}-show-inactive`}
            type="checkbox"
            checked={showInactive}
            onChange={(e) => void toggleShowInactive(e.target.checked)}
          />
          <span className="muted">Mostrar inactivos</span>
        </label>
      </div>

      {notice && <div className="notice" role="status" aria-live="polite"><p>{notice}</p></div>}
      {editor.kind === "none" && formError && <div className="notice" role="alert"><p>{formError}</p></div>}

      <div className="settings-stack">
        <section className="settings-panel" aria-labelledby="catalogo-titulo">
          <div className="settings-block-head">
            <div className="settings-block-head-copy">
              <h2 id="catalogo-titulo">Catálogo de servicios</h2>
              <p>Define los servicios, su duración y el precio público de cada consulta.</p>
            </div>
            {canManage && (
              <button
                type="button"
                className="btn btn--primary small-button"
                onClick={() => {
                  setFormError(null);
                  setNewName("");
                  setNewDuration("30");
                  setNewPrice("");
                  setNewCurrency("USD");
                  setEditor({ kind: "new-service" });
                }}
              >
                <Plus size={14} aria-hidden="true" />
                Nuevo servicio
              </button>
            )}
          </div>

          <div className="field">
            <label htmlFor={`${baseId}-service-search`}>Buscar servicio</label>
            <input
              ref={searchInputRef}
              id={`${baseId}-service-search`}
              type="search"
              className="input-text"
              placeholder="Nombre del servicio"
              autoComplete="off"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          {visibleServices.length === 0 ? (
            !canManage && screen.services.length === 0 && visibleOffers.length > 0 ? (
              <div className="table-scroll" tabIndex={0} role="region" aria-label="Ofertas de servicios">
                <table className="data-table data-table--cards">
                  <thead>
                    <tr>
                      <th scope="col">Servicio</th>
                      <th scope="col">Duración</th>
                      <th scope="col">Precio de sede</th>
                      <th scope="col">Estado</th>
                      <th scope="col">Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleOffers.map((row) => {
                      const offer = row.accepted;
                      const draft = row.provisional;
                      const professionalId = offer?.professionalId ?? draft?.professionalId ?? "";
                      const serviceId = offer?.serviceId ?? draft?.serviceId ?? "";
                      const name = offer?.name ?? "Servicio sin nombre";
                      const duration = offer?.effectiveDurationMinutes ?? draft?.durationMinutesOverride ?? 0;
                      const status = offer?.status ?? draft?.status ?? "active";
                      const effectiveActive =
                        status === "active" && (offer?.serviceStatus ?? "active") === "active";
                      const offerPriceRow = offerPriceByKey.get(`${professionalId}:${serviceId}`);
                      const offerPriceLabel = formatOfferPriceLabel(offerPriceRow);
                      const offerPriceAccepted = offerPriceRow?.accepted ?? null;
                      return (
                        <tr key={`${professionalId}:${serviceId}`}>
                          <td data-label="Servicio">{name}</td>
                          <td className="num" data-label="Duración">{duration} min</td>
                          <td className="num" data-label="Precio de sede">
                            {offerPriceLabel ?? <span className="muted">Sin precio de sede</span>}
                          </td>
                          <td data-label="Estado">
                            <span className="badge" data-tone={effectiveActive ? "green" : "neutral"}>
                              {effectiveActive ? "Activo" : "Inactivo"}
                            </span>
                          </td>
                          <td data-label="Acciones">
                            {offer && canManagePrices ? (
                              <button
                                type="button"
                                className="btn small-button"
                                disabled={saving || Boolean(offerPriceRow?.isProvisional)}
                                onClick={() => {
                                  setFormError(null);
                                  setNewPrice(offerPriceAccepted?.amount ?? "");
                                  setNewCurrency(offerPriceAccepted?.currency ?? "USD");
                                  setEditor({
                                    kind: "offer-price",
                                    professionalId: offer.professionalId,
                                    serviceId: offer.serviceId,
                                    serviceName: name,
                                    version: offerPriceAccepted?.version ?? 0,
                                    amount: offerPriceAccepted?.amount ?? "",
                                    currency: offerPriceAccepted?.currency ?? "USD",
                                    hasExisting: Boolean(offerPriceAccepted),
                                  });
                                }}
                              >
                                Precio sede
                              </button>
                            ) : (
                              <span className="small muted">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="muted">
                {searchNeedle
                  ? `No hay servicios que coincidan con «${searchQuery.trim()}».`
                  : "Sin servicios en los datos disponibles."}
              </p>
            )
          ) : (
            <div className="table-scroll" tabIndex={0} role="region" aria-label="Catálogo de servicios">
              <table className="data-table data-table--cards">
                <thead>
                  <tr>
                    <th scope="col">Servicio</th>
                    <th scope="col">Duración</th>
                    <th scope="col">Precio al público</th>
                    <th scope="col">Estado</th>
                    <th scope="col">Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleServices.map((row) => {
                    const service = row.accepted;
                    const draft = row.provisional;
                    const serviceId = service?.serviceId ?? draft?.serviceId ?? "";
                    const name = service?.name ?? draft?.name ?? "Servicio sin nombre";
                    const duration = service?.defaultDurationMinutes ?? draft?.defaultDurationMinutes ?? 0;
                    const status = service?.status ?? "active";
                    const busy = row.isProvisional;
                    const priceRow = priceByService.get(serviceId);
                    const priceLabel = formatPriceLabel(priceRow);
                    const activePrice = priceRow?.provisional ?? priceRow?.accepted ?? null;
                    const serviceProfessionalId = service?.professionalId ?? draft?.professionalId ?? "";
                    const offerKey = `${serviceProfessionalId}:${serviceId}`;
                    const offerPriceRow = offerPriceByKey.get(offerKey);
                    const offerPriceLabel = formatOfferPriceLabel(offerPriceRow);
                    const acceptedServiceOffers = screen.offers
                      .map((o) => o.accepted)
                      .filter((o): o is NonNullable<typeof o> => o !== null && o.serviceId === serviceId);
                    const editableOffer =
                      acceptedServiceOffers.find((o) => o.professionalId === serviceProfessionalId) ??
                      acceptedServiceOffers[0] ??
                      null;
                    const editableOfferPriceRow = editableOffer
                      ? offerPriceByKey.get(`${editableOffer.professionalId}:${editableOffer.serviceId}`)
                      : offerPriceRow;
                    const editableOfferPriceAccepted = editableOfferPriceRow?.accepted ?? null;

                    return (
                      <tr key={serviceId || `provisional-${name}`}>
                        <td data-label="Servicio">{name}</td>
                        <td className="num" data-label="Duración">{duration} min</td>
                        <td className="num" data-label="Precio al público">
                          {offerPriceLabel ? (
                            <>
                              <span>{offerPriceLabel}</span>{" "}
                              <span className="small muted">(oferta)</span>
                            </>
                          ) : (
                            priceLabel ?? <span className="muted">Sin precio</span>
                          )}
                        </td>
                        <td data-label="Estado">
                          <span className="badge" data-tone={status === "active" ? "green" : "neutral"}>
                            {status === "active" ? "Activo" : "Inactivo"}
                          </span>
                        </td>
                        <td data-label="Acciones">
                          {canManage || (canManagePrices && editableOffer) ? (
                            <div className="group">
                              {canManage && (
                                <button
                                  type="button"
                                  className="btn small-button"
                                  disabled={saving || (busy && Boolean(priceRow?.isProvisional))}
                                  onClick={() => {
                                    setFormError(null);
                                    setNewName(name);
                                    setNewDuration(String(duration));
                                    setNewPrice(activePrice?.amount ?? "");
                                    setNewCurrency(activePrice?.currency ?? "USD");
                                    setOfferPriceInput(editableOfferPriceAccepted?.amount ?? "");
                                    setOfferCurrencyInput(editableOfferPriceAccepted?.currency ?? "USD");
                                    setEditor({
                                      kind: "edit-service",
                                      serviceId,
                                      name,
                                      duration: String(duration),
                                      priceAmount: activePrice?.amount ?? "",
                                      priceCurrency: activePrice?.currency ?? "USD",
                                      pricePending: Boolean(priceRow?.isProvisional),
                                      servicePending: busy,
                                      offer: editableOffer
                                        ? {
                                            professionalId: editableOffer.professionalId,
                                            serviceId: editableOffer.serviceId,
                                            version: editableOfferPriceAccepted?.version ?? 0,
                                            amount: editableOfferPriceAccepted?.amount ?? "",
                                            currency: editableOfferPriceAccepted?.currency ?? "USD",
                                            hasExisting: Boolean(editableOfferPriceAccepted),
                                            pending: Boolean(editableOfferPriceRow?.isProvisional),
                                          }
                                        : null,
                                    });
                                  }}
                                >
                                  Editar
                                </button>
                              )}
                              {!canManage && editableOffer && canManagePrices && (
                                <button
                                  type="button"
                                  className="btn small-button"
                                  disabled={saving || Boolean(editableOfferPriceRow?.isProvisional)}
                                  onClick={() => {
                                    setFormError(null);
                                    setNewPrice(editableOfferPriceAccepted?.amount ?? "");
                                    setNewCurrency(editableOfferPriceAccepted?.currency ?? "USD");
                                    setEditor({
                                      kind: "offer-price",
                                      professionalId: editableOffer.professionalId,
                                      serviceId: editableOffer.serviceId,
                                      serviceName: name,
                                      version: editableOfferPriceAccepted?.version ?? 0,
                                      amount: editableOfferPriceAccepted?.amount ?? "",
                                      currency: editableOfferPriceAccepted?.currency ?? "USD",
                                      hasExisting: Boolean(editableOfferPriceAccepted),
                                    });
                                  }}
                                >
                                  Precio sede
                                </button>
                              )}
                              {canManage && (
                                <button
                                  type="button"
                                  className="btn small-button"
                                  disabled={busy || saving}
                                  onClick={() => service && void run(() => setServiceStatus({
                                    serviceId: service.serviceId,
                                    expectedVersion: service.version,
                                    status: status === "active" ? "inactive" : "active",
                                  }), `Servicio ${status === "active" ? "desactivado" : "activado"}.`)}
                                >
                                  <Power size={14} aria-hidden="true" />
                                  {status === "active" ? "Desactivar" : "Activar"}
                                </button>
                              )}
                            </div>
                          ) : (
                            <span className="small muted">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <Modal
        open={editor.kind === "offer-price"}
        title={
          editor.kind === "offer-price"
            ? `Precio de sede · ${editor.serviceName}`
            : "Precio de sede"
        }
        onClose={closeEditor}
        maxWidth={460}
      >
        {editor.kind === "offer-price" && (
          <form
            className="billing-stack"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              const normalized = normalizePriceInput(newPrice);
              if (normalized === null) {
                setFormError("Ingresa un monto válido (permite 0.00 para servicio gratuito).");
                return;
              }
              void run(
                () =>
                  setServiceOfferPrice({
                    professionalId: editor.professionalId,
                    serviceId: editor.serviceId,
                    expectedVersion: editor.version,
                    amount: normalized,
                    currency: newCurrency,
                  }),
                "Precio de sede guardado.",
              );
            }}
          >
            {formError && (
              <div className="notice" role="alert">
                <p>{formError}</p>
              </div>
            )}
            <p className="small muted">
              Reemplaza el precio base solo en esta cuenta. Si se retira, vuelve a aplicar el precio
              base (o «sin precio» si no existe).
            </p>
            <div className="billing-form-grid">
              <div className="field">
                <label htmlFor={`${baseId}-offer-price-amount`}>Monto</label>
                <input
                  id={`${baseId}-offer-price-amount`}
                  type="text"
                  inputMode="decimal"
                  className="tabular-nums"
                  value={newPrice}
                  placeholder="0.00"
                  onChange={(e) => setNewPrice(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor={`${baseId}-offer-price-currency`}>Moneda</label>
                <Select
                  id={`${baseId}-offer-price-currency`}
                  value={newCurrency}
                  onChange={(e) => setNewCurrency(e.target.value as ServiceCurrency)}
                >
                  <option value="USD">USD</option>
                  <option value="VES">VES</option>
                </Select>
              </div>
            </div>
            <div className="dialog-actions">
              {editor.hasExisting && (
                <button
                  type="button"
                  className="btn btn--danger"
                  disabled={saving}
                  onClick={() =>
                    void run(
                      () =>
                        removeServiceOfferPrice({
                          professionalId: editor.professionalId,
                          serviceId: editor.serviceId,
                          expectedVersion: editor.version,
                        }),
                      "Precio de sede retirado.",
                    )
                  }
                >
                  Quitar precio de sede
                </button>
              )}
              <button type="button" className="btn" disabled={saving} onClick={closeEditor}>
                Cancelar
              </button>
              <button type="submit" className="btn btn--primary" disabled={saving}>
                Guardar precio
              </button>
            </div>
          </form>
        )}
      </Modal>

      <Modal
        open={editor.kind === "new-service" || editor.kind === "edit-service"}
        title={editor.kind === "new-service" ? "Nuevo servicio" : "Editar servicio"}
        onClose={closeEditor}
        maxWidth={540}
      >
        <form className="clinical-editor-form" onSubmit={(e) => void submitService(e)}>
          {formError && (
            <div className="notice" role="alert">
              <p>{formError}</p>
            </div>
          )}
          <p className="small muted">
            <Lock size={14} aria-hidden="true" />{" "}
            Cambiar un servicio o su precio no modifica las citas ni cargos anteriores: conservan sus datos guardados.
          </p>
          <div className="field">
            <label htmlFor={`${baseId}-service-name`}>Nombre del servicio</label>
            <input
              id={`${baseId}-service-name`}
              type="text"
              required
              disabled={(editor.kind === "edit-service" && editor.servicePending) || (editor.kind === "new-service" && Boolean(editor.createdServiceId))}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
            />
          </div>
          <div className="settings-grid-3">
            <div className="field">
              <label htmlFor={`${baseId}-service-duration`}>Duración (min)</label>
              <input
                id={`${baseId}-service-duration`}
                type="number"
                inputMode="numeric"
                min={1}
                max={1440}
                required
                disabled={(editor.kind === "edit-service" && editor.servicePending) || (editor.kind === "new-service" && Boolean(editor.createdServiceId))}
                value={newDuration}
                onChange={(e) => setNewDuration(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor={`${baseId}-service-currency`}>Moneda</label>
              <Select
                id={`${baseId}-service-currency`}
                disabled={!canManagePrices || (editor.kind === "edit-service" && editor.pricePending)}
                value={newCurrency}
                onChange={(e) => setNewCurrency(e.target.value as ServiceCurrency)}
              >
                <option value="USD">USD ($)</option>
                <option value="VES">VES (Bs.)</option>
              </Select>
            </div>
            <div className="field">
              <label htmlFor={`${baseId}-service-price`}>Precio base</label>
              <input
                id={`${baseId}-service-price`}
                type="text"
                inputMode="decimal"
                className="tabular-nums"
                placeholder="0.00"
                disabled={!canManagePrices || (editor.kind === "edit-service" && editor.pricePending)}
                value={newPrice}
                onChange={(e) => setNewPrice(e.target.value)}
              />
            </div>
          </div>
          {editor.kind === "edit-service" && editor.offer && canManagePrices && (
            <fieldset className="settings-inline-editor">
              <legend className="small muted">Precio de sede (opcional)</legend>
              <div className="settings-grid-2">
                <div className="field">
                  <label htmlFor={`${baseId}-edit-offer-currency`}>Moneda sede</label>
                  <Select
                    id={`${baseId}-edit-offer-currency`}
                    disabled={saving || editor.offer.pending}
                    value={offerCurrencyInput}
                    onChange={(e) => setOfferCurrencyInput(e.target.value as ServiceCurrency)}
                  >
                    <option value="USD">USD ($)</option>
                    <option value="VES">VES (Bs.)</option>
                  </Select>
                </div>
                <div className="field">
                  <label htmlFor={`${baseId}-edit-offer-price`}>Monto de sede</label>
                  <input
                    id={`${baseId}-edit-offer-price`}
                    type="text"
                    inputMode="decimal"
                    className="tabular-nums"
                    placeholder="Usa precio base si queda vacío"
                    disabled={saving || editor.offer.pending}
                    value={offerPriceInput}
                    onChange={(e) => setOfferPriceInput(e.target.value)}
                  />
                </div>
              </div>
              <p className="small muted">
                Déjalo vacío para retirar el precio de sede y volver al precio base.
              </p>
            </fieldset>
          )}
          <div className="dialog-actions">
            <button type="button" className="btn" disabled={saving} onClick={closeEditor}>
              Cancelar
            </button>
            <button type="submit" className="btn btn--primary" disabled={saving || !newName.trim()}>
              {saving ? "Guardando…" : "Guardar servicio"}
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}
