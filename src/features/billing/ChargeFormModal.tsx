import { useEffect, useRef, useState, type FormEvent } from "react";
import { CircleNotch, WarningCircle } from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import Select from "../../components/primitives/Select";
import {
  createAndIssueBillingCharge,
  createChargeDraft,
  resolveBillingPrice,
  updateChargeDraft,
  type BillingCurrency,
  type ChargeView,
  type LocalChargeDraftView,
} from "../../shared/api/billing";
import { getPatient, listPatients, visibleOf } from "../../shared/api/patients";
import { listCatalog, type CatalogScreen } from "../../shared/api/services";
import {
  billingErrorCode,
  billingErrorMessage,
  formatMoney,
  generateUuidV7,
  isDecimalInputValid,
  isOfflineConnectivityError,
  normalizeDecimalInput,
  PRICE_SOURCE_LABELS,
} from "./presentation";

interface Props {
  open: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
  initialPatientId?: string | null;
  initialAppointmentId?: string | null;
  initialServiceId?: string | null;
  initialProfessionalId?: string | null;
  editingDraft?: LocalChargeDraftView | null;
  editingCharge?: ChargeView | null;
}

function partitionCatalogServices(catalog: CatalogScreen | null) {
  const activeOfferServiceIds = new Set<string>();
  for (const row of catalog?.offers ?? []) {
    const offer = row.accepted;
    if (offer && offer.status === "active" && offer.serviceStatus === "active") {
      activeOfferServiceIds.add(offer.serviceId);
    }
  }
  const inactiveOfferServiceIds = new Set<string>();
  for (const row of catalog?.offers ?? []) {
    const offer = row.accepted;
    if (
      offer &&
      (offer.status !== "active" || offer.serviceStatus !== "active") &&
      !activeOfferServiceIds.has(offer.serviceId)
    ) {
      inactiveOfferServiceIds.add(offer.serviceId);
    }
  }
  return { activeOfferServiceIds, inactiveOfferServiceIds };
}

export default function ChargeFormModal({
  open,
  onClose,
  onSaved,
  initialPatientId = null,
  initialAppointmentId = null,
  initialServiceId = null,
  initialProfessionalId = null,
  editingDraft = null,
  editingCharge = null,
}: Props) {
  const [patients, setPatients] = useState<{ id: string; label: string }[]>([]);
  const [patientSearch, setPatientSearch] = useState("");
  const [catalog, setCatalog] = useState<CatalogScreen | null>(null);
  const [patientId, setPatientId] = useState("");
  const [serviceId, setServiceId] = useState("");
  const [description, setDescription] = useState("");
  const [manualPrice, setManualPrice] = useState(false);
  const [changeAmount, setChangeAmount] = useState(false);
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState<BillingCurrency>("USD");
  const [adjustReason, setAdjustReason] = useState("");
  const [resolvedHint, setResolvedHint] = useState<string | null>(null);
  const [inactiveServiceNote, setInactiveServiceNote] = useState<string | null>(null);
  const [resolving, setResolving] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savingMode, setSavingMode] = useState<"draft" | "issue" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const userTouchedManualRef = useRef(false);
  const selectedPatientRef = useRef<{ id: string; label: string } | null>(null);
  const createIssueOpRef = useRef<{ key: string; chargeId: string; operationId: string } | null>(
    null,
  );

  const isEditing = editingDraft !== null || editingCharge !== null;
  const activePatientId = editingDraft?.patientId ?? editingCharge?.patientId ?? initialPatientId;
  const editingKey = editingDraft?.operationId ?? editingCharge?.chargeId ?? "new";

  useEffect(() => {
    if (!open) return;
    setError(null);
    setResolvedHint(null);
    setInactiveServiceNote(null);
    setResolving(false);
    setPatientSearch("");
    userTouchedManualRef.current = false;
    selectedPatientRef.current = null;
    createIssueOpRef.current = null;
    setSavingMode(null);
    if (editingDraft) {
      setPatientId(editingDraft.patientId);
      setServiceId(editingDraft.serviceId ?? "");
      setDescription(editingDraft.description ?? "");
      setChangeAmount(false);
      setManualPrice(Boolean(editingDraft.amount));
      setAmount(editingDraft.amount ?? "");
      setCurrency(editingDraft.currency ?? "USD");
      setAdjustReason(editingDraft.adjustReason ?? "");
    } else if (editingCharge) {
      setPatientId(editingCharge.patientId);
      setServiceId(editingCharge.serviceId ?? "");
      setDescription(editingCharge.description ?? "");
      setChangeAmount(false);
      setManualPrice(false);
      setAmount(editingCharge.amount ?? "");
      setCurrency(editingCharge.currency ?? "USD");
      setAdjustReason("");
    } else {
      setPatientId(initialPatientId ?? "");
      setServiceId(initialServiceId ?? "");
      setDescription("");
      setChangeAmount(true);
      setManualPrice(!initialServiceId);
      setAmount("");
      setCurrency("USD");
      setAdjustReason("");
    }
    let cancelled = false;
    listCatalog()
      .catch(() => null)
      .then((cat) => {
        if (!cancelled) setCatalog(cat);
      });
    return () => {
      cancelled = true;
    };
  }, [open, editingKey, initialPatientId, initialServiceId]);

  useEffect(() => {
    if (!open || isEditing) return;
    let cancelled = false;
    listPatients({
      q: patientSearch.trim() || undefined,
      page: 1,
      shows: 50,
    })
      .catch(() => ({ items: [], total: 0 }))
      .then(async (pts) => {
        if (cancelled) return;
        const mapped = pts.items
          .map((row) => {
            const p = visibleOf(row);
            return p?.fullName ? { id: p.patientId, label: p.fullName } : null;
          })
          .filter((item): item is { id: string; label: string } => item !== null);
        const pinnedIds = [activePatientId, selectedPatientRef.current?.id].filter(
          (id): id is string => Boolean(id),
        );
        for (const pinnedId of Array.from(new Set(pinnedIds))) {
          if (!mapped.some((item) => item.id === pinnedId)) {
            if (selectedPatientRef.current?.id === pinnedId) {
              mapped.unshift(selectedPatientRef.current);
            } else {
              const extra = await getPatient(pinnedId).catch(() => null);
              const visible = extra ? visibleOf(extra) : null;
              if (visible?.fullName) {
                mapped.unshift({ id: visible.patientId, label: visible.fullName });
              } else {
                mapped.unshift({ id: pinnedId, label: pinnedId });
              }
            }
          }
        }
        if (!cancelled) setPatients(mapped);
      });
    return () => {
      cancelled = true;
    };
  }, [open, isEditing, patientSearch, activePatientId]);

  useEffect(() => {
    if (!open || isEditing || !initialServiceId || !catalog) return;
    const { activeOfferServiceIds, inactiveOfferServiceIds } = partitionCatalogServices(catalog);
    const isActiveOffer = activeOfferServiceIds.has(initialServiceId);
    const isActiveSvc =
      !inactiveOfferServiceIds.has(initialServiceId) &&
      catalog.services.some(
        (r) =>
          r.accepted && r.accepted.serviceId === initialServiceId && r.accepted.status === "active",
      );
    if (isActiveOffer || isActiveSvc) return;
    const inactiveOffer = catalog.offers
      .map((r) => r.accepted)
      .find((o) => o && o.serviceId === initialServiceId);
    const inactiveSvc = catalog.services
      .map((r) => r.accepted)
      .find((s) => s && s.serviceId === initialServiceId);
    const fallbackName = inactiveOffer?.name ?? inactiveSvc?.name ?? "";
    setServiceId((prev) => (prev === initialServiceId ? "" : prev));
    if (!userTouchedManualRef.current) setManualPrice(true);
    if (fallbackName) {
      setDescription((prev) => (prev.trim() ? prev : fallbackName));
    }
    setInactiveServiceNote(
      `El servicio "${fallbackName || "de la cita"}" está inactivo. Se creó como cargo manual vinculado a la cita; indica el monto y su motivo.`,
    );
  }, [open, isEditing, initialServiceId, catalog]);

  useEffect(() => {
    if (!open || isEditing || !serviceId || !catalog) {
      setResolvedHint(null);
      setResolving(false);
      return;
    }
    const { activeOfferServiceIds, inactiveOfferServiceIds } = partitionCatalogServices(catalog);
    const isActiveOffer = activeOfferServiceIds.has(serviceId);
    const service = catalog.services
      .map((s) => s.accepted)
      .find((s) => s && s.serviceId === serviceId);
    const isActiveSvc =
      Boolean(service && service.status === "active") && !inactiveOfferServiceIds.has(serviceId);
    if (!isActiveOffer && !isActiveSvc) {
      setResolvedHint(null);
      setResolving(false);
      return;
    }
    const acceptedOffers = catalog.offers
      .map((o) => o.accepted)
      .filter(
        (o): o is NonNullable<typeof o> =>
          o !== null &&
          o.serviceId === serviceId &&
          o.status === "active" &&
          o.serviceStatus === "active",
      );
    const offer =
      (initialProfessionalId
        ? acceptedOffers.find((o) => o.professionalId === initialProfessionalId)
        : undefined) ?? acceptedOffers[0];
    const profId = initialProfessionalId ?? offer?.professionalId ?? service?.professionalId;
    if (!profId) {
      setResolving(false);
      return;
    }

    let cancelled = false;
    setResolving(true);
    resolveBillingPrice(serviceId, profId)
      .then((res) => {
        if (cancelled) return;
        setResolvedHint(
          `${PRICE_SOURCE_LABELS[res.source]}: ${formatMoney(res.amount, res.currency)}`,
        );
        if (!userTouchedManualRef.current) setManualPrice(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const offerPrice = catalog.offerPrices
          ?.map((p) => p.accepted)
          .find((p) => p && p.serviceId === serviceId && p.professionalId === profId);
        const basePrice = catalog.prices
          .map((p) => p.accepted)
          .find((p) => p && p.serviceId === serviceId);
        if (offerPrice) {
          setResolvedHint(
            `Precio de oferta local: ${formatMoney(offerPrice.amount, offerPrice.currency)}`,
          );
          if (!userTouchedManualRef.current) setManualPrice(false);
        } else if (basePrice) {
          setResolvedHint(
            `Precio base local: ${formatMoney(basePrice.amount, basePrice.currency)}`,
          );
          if (!userTouchedManualRef.current) setManualPrice(false);
        } else if (billingErrorCode(err) === "PRICE_NOT_DEFINED") {
          setResolvedHint("Sin precio definido. Activa el monto manual e indica el motivo.");
          if (!userTouchedManualRef.current) setManualPrice(true);
        } else {
          setResolvedHint(
            "No se pudo consultar el precio en línea. Puedes intentar de nuevo o indicar un monto manual.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setResolving(false);
      });
    return () => {
      cancelled = true;
      setResolving(false);
    };
  }, [open, isEditing, serviceId, catalog, initialProfessionalId]);

  const showAmountFields = isEditing ? changeAmount : manualPrice || !serviceId;

  function validateChargeInputs(): {
    trimmedDescription: string;
    normalizedAmount: string | null;
  } | null {
    if (!isEditing && !patientId) {
      setError("Selecciona un paciente.");
      return null;
    }
    const trimmedDescription = description.trim();
    if (!isEditing && !serviceId && !trimmedDescription) {
      setError("Selecciona un servicio o escribe la descripción del cargo.");
      return null;
    }
    if (isEditing && !trimmedDescription && !changeAmount) {
      setError("Actualiza la descripción o marca la opción para ajustar el monto.");
      return null;
    }
    if (showAmountFields) {
      if (!isDecimalInputValid(amount, true, 2)) {
        setError("Ingresa un monto válido (0.00 o mayor, hasta 2 decimales).");
        return null;
      }
      if (!adjustReason.trim()) {
        setError("Indica el motivo del ajuste manual.");
        return null;
      }
    }
    return {
      trimmedDescription,
      normalizedAmount: showAmountFields ? normalizeDecimalInput(amount, 2) : null,
    };
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    setError(null);
    const validated = validateChargeInputs();
    if (!validated) return;
    const { trimmedDescription, normalizedAmount } = validated;

    setSaving(true);
    setSavingMode("draft");
    try {
      if (editingDraft) {
        await updateChargeDraft({
          chargeId: editingDraft.chargeId,
          patientId: editingDraft.patientId,
          expectedVersion: editingDraft.nextExpectedVersion,
          description: trimmedDescription || null,
          amount: normalizedAmount,
          currency: normalizedAmount ? currency : null,
          adjustReason: normalizedAmount ? adjustReason.trim() : null,
        });
        onSaved("Cambios guardados en el borrador local.");
      } else if (editingCharge) {
        await updateChargeDraft({
          chargeId: editingCharge.chargeId,
          patientId: editingCharge.patientId,
          expectedVersion: editingCharge.version,
          description: trimmedDescription || null,
          amount: normalizedAmount,
          currency: normalizedAmount ? currency : null,
          adjustReason: normalizedAmount ? adjustReason.trim() : null,
        });
        onSaved("Cambios guardados en el borrador.");
      } else {
        await createChargeDraft({
          patientId,
          appointmentId: initialAppointmentId ?? null,
          serviceId: serviceId || null,
          description: trimmedDescription || null,
          amount: normalizedAmount,
          currency: normalizedAmount ? currency : null,
          adjustReason: normalizedAmount ? adjustReason.trim() : null,
        });
        onSaved("Borrador de cargo guardado localmente.");
      }
      onClose();
    } catch (err: unknown) {
      setError(billingErrorMessage(err));
    } finally {
      setSaving(false);
      setSavingMode(null);
    }
  }

  async function handleCreateAndIssue() {
    if (saving || isEditing) return;
    setError(null);
    const validated = validateChargeInputs();
    if (!validated) return;
    const { trimmedDescription, normalizedAmount } = validated;
    const payload = {
      patientId,
      appointmentId: initialAppointmentId ?? null,
      serviceId: serviceId || null,
      description: trimmedDescription || null,
      amount: normalizedAmount,
      currency: normalizedAmount ? currency : null,
      adjustReason: normalizedAmount ? adjustReason.trim() : null,
    };
    const key = JSON.stringify(payload);
    if (!createIssueOpRef.current || createIssueOpRef.current.key !== key) {
      createIssueOpRef.current = {
        key,
        chargeId: generateUuidV7(),
        operationId: generateUuidV7(),
      };
    }

    setSaving(true);
    setSavingMode("issue");
    try {
      const result = await createAndIssueBillingCharge({
        ...payload,
        chargeId: createIssueOpRef.current.chargeId,
        operationId: createIssueOpRef.current.operationId,
      });
      if (result.status === "accepted") {
        createIssueOpRef.current = null;
        onSaved("Cargo creado y emitido correctamente.");
        onClose();
      } else {
        if (result.status !== "retryable_failure") {
          createIssueOpRef.current = null;
        }
        setError(
          result.status === "retryable_failure"
            ? "No se pudo confirmar si la emisión quedó aceptada. Verifica el listado de cargos antes de crear un nuevo borrador."
            : result.code === "SUBSCRIPTION_SUSPENDED"
              ? "La cuenta se encuentra suspendida comercialmente. Regulariza la suscripción para continuar."
              : "No se pudo crear y emitir el cargo. Puedes guardarlo como borrador local.",
        );
      }
    } catch (err: unknown) {
      const baseMsg = billingErrorMessage(err);
      setError(
        isOfflineConnectivityError(err)
          ? `${baseMsg} Puedes usar «Guardar borrador» para conservarlo localmente sin perder los datos.`
          : baseMsg,
      );
    } finally {
      setSaving(false);
      setSavingMode(null);
    }
  }

  // Populate from active offers (synced to both owners and assistants); fall back to
  // owner-only catalog.services so newly created owner services still appear.
  const serviceOptions = (() => {
    const { inactiveOfferServiceIds } = partitionCatalogServices(catalog);
    const byId = new Map<string, { serviceId: string; name: string }>();
    for (const row of catalog?.offers ?? []) {
      const offer = row.accepted;
      if (offer && offer.status === "active" && offer.serviceStatus === "active") {
        if (!byId.has(offer.serviceId)) {
          byId.set(offer.serviceId, { serviceId: offer.serviceId, name: offer.name });
        }
      }
    }
    for (const row of catalog?.services ?? []) {
      const svc = row.accepted;
      if (
        svc &&
        svc.status === "active" &&
        !inactiveOfferServiceIds.has(svc.serviceId) &&
        !byId.has(svc.serviceId)
      ) {
        byId.set(svc.serviceId, { serviceId: svc.serviceId, name: svc.name });
      }
    }
    return Array.from(byId.values());
  })();
  const services = serviceOptions;

  return (
    <Modal
      open={open}
      title={isEditing ? "Editar borrador de cargo" : "Nuevo borrador de cargo"}
      closedBy={saving ? "none" : "any"}
      onClose={() => {
        if (!saving) onClose();
      }}
      maxWidth={540}
    >
      <form
        className="billing-stack"
        noValidate
        onSubmit={(e) => {
          if (!isEditing) {
            e.preventDefault();
            void handleCreateAndIssue();
          } else {
            void handleSubmit(e);
          }
        }}
      >
        {error && (
          <div className="billing-notice billing-notice--error" role="alert">
            <WarningCircle size={18} aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}
        <p className="billing-basis-note">
          Los borradores se guardan localmente y funcionan sin conexión. Emitir o cancelar un cargo
          requiere conexión con Nightingale API.
        </p>

        {!isEditing && (
          <>
            {!initialPatientId && (
              <div className="field">
                <label htmlFor="charge-patient-search">Buscar paciente</label>
                <input
                  id="charge-patient-search"
                  type="search"
                  value={patientSearch}
                  placeholder="Nombre o documento…"
                  onChange={(e) => setPatientSearch(e.target.value)}
                />
              </div>
            )}
            <div className="field">
              <label htmlFor="charge-patient">Paciente</label>
              <Select
                id="charge-patient"
                value={patientId}
                disabled={Boolean(initialPatientId)}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setPatientId(nextId);
                  selectedPatientRef.current = nextId
                    ? patients.find((p) => p.id === nextId) ?? null
                    : null;
                }}
              >
                <option value="">Selecciona un paciente</option>
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </Select>
            </div>
          </>
        )}

        {!isEditing && (
          <div className="field">
            <label htmlFor="charge-service">Servicio (opcional)</label>
            <Select
              id="charge-service"
              value={serviceId}
              onChange={(e) => {
                userTouchedManualRef.current = false;
                setInactiveServiceNote(null);
                setServiceId(e.target.value);
                if (!e.target.value) setManualPrice(true);
              }}
            >
              <option value="">Sin servicio de catálogo (monto manual)</option>
              {services.map((s) => (
                <option key={s.serviceId} value={s.serviceId}>
                  {s.name}
                </option>
              ))}
            </Select>
            {resolving && (
              <span className="muted" role="status">
                <CircleNotch size={14} className="spin" aria-hidden="true" /> Consultando precio…
              </span>
            )}
            {!resolving && resolvedHint && <span className="muted">{resolvedHint}</span>}
            {!resolving && !resolvedHint && inactiveServiceNote && (
              <span className="muted" role="status">{inactiveServiceNote}</span>
            )}
          </div>
        )}

        <div className="field">
          <label htmlFor="charge-description">Descripción</label>
          <input
            id="charge-description"
            type="text"
            value={description}
            placeholder={serviceId ? "Opcional (se tomará del servicio)" : "Ej. Consulta de control"}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>

        {isEditing ? (
          <label className="billing-checkbox-item">
            <input
              type="checkbox"
              checked={changeAmount}
              onChange={(e) => setChangeAmount(e.target.checked)}
            />
            <span>Ajustar monto manualmente</span>
          </label>
        ) : (
          serviceId && (
            <label className="billing-checkbox-item">
              <input
                type="checkbox"
                checked={manualPrice}
                onChange={(e) => {
                  userTouchedManualRef.current = true;
                  setManualPrice(e.target.checked);
                }}
              />
              <span>Usar monto manual distinto al precio de catálogo</span>
            </label>
          )
        )}

        {showAmountFields && (
          <>
            <div className="billing-form-grid">
              <div className="field">
                <label htmlFor="charge-amount">Monto (permite 0.00)</label>
                <input
                  id="charge-amount"
                  type="text"
                  inputMode="decimal"
                  className="tabular-nums"
                  value={amount}
                  placeholder="0.00"
                  onChange={(e) => setAmount(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="charge-currency">Moneda</label>
                <Select
                  id="charge-currency"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as BillingCurrency)}
                >
                  <option value="USD">USD</option>
                  <option value="VES">VES</option>
                </Select>
              </div>
            </div>
            <div className="field">
              <label htmlFor="charge-reason">Motivo del ajuste manual</label>
              <input
                id="charge-reason"
                type="text"
                value={adjustReason}
                placeholder="Ej. Cortesía, beca o tarifa especial"
                onChange={(e) => setAdjustReason(e.target.value)}
              />
            </div>
          </>
        )}

        <div className="dialog-actions">
          <button type="button" className="btn" disabled={saving} onClick={onClose}>
            Cancelar
          </button>
          {isEditing ? (
            <button type="submit" className="btn btn--primary" disabled={saving}>
              {saving && savingMode === "draft" ? (
                <>
                  <CircleNotch size={16} className="spin" aria-hidden="true" /> Guardando…
                </>
              ) : (
                "Guardar cambios"
              )}
            </button>
          ) : (
            <>
              <button
                type="button"
                className="btn"
                disabled={saving}
                onClick={(e) => void handleSubmit(e as unknown as FormEvent)}
              >
                {saving && savingMode === "draft" ? (
                  <>
                    <CircleNotch size={16} className="spin" aria-hidden="true" /> Guardando…
                  </>
                ) : (
                  "Guardar borrador"
                )}
              </button>
              <button type="submit" className="btn btn--primary" disabled={saving}>
                {saving && savingMode === "issue" ? (
                  <>
                    <CircleNotch size={16} className="spin" aria-hidden="true" /> Emitiendo…
                  </>
                ) : (
                  "Crear y emitir ahora"
                )}
              </button>
            </>
          )}
        </div>
      </form>
    </Modal>
  );
}
