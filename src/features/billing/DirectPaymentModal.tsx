import { useEffect, useRef, useState, type FormEvent } from "react";
import { CircleNotch, Warning, WarningCircle } from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import Select from "../../components/primitives/Select";
import { getAccountView } from "../../shared/api/account";
import {
  listBillingExchangeRates,
  registerDirectPayment,
  type BillingCurrency,
  type BillingRateView,
  type ChargeView,
} from "../../shared/api/billing";
import { civilToday } from "../appointments/presentation";
import {
  billingErrorMessage,
  convertVesToUsdExact,
  formatMoney,
  generateUuidV7,
  isDecimalInputValid,
  normalizeDecimalInput,
  todayIsoDate,
} from "./presentation";

interface Props {
  open: boolean;
  charge: ChargeView | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}

export default function DirectPaymentModal({ open, charge, onClose, onSaved }: Props) {
  const [paidOn, setPaidOn] = useState(todayIsoDate());
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState<BillingCurrency>("USD");
  const [method, setMethod] = useState("efectivo");
  const [referenceLast4, setReferenceLast4] = useState("");
  const [evidenceNote, setEvidenceNote] = useState("");
  const [rates, setRates] = useState<BillingRateView[]>([]);
  const [ratesLoading, setRatesLoading] = useState(false);
  const [ratesError, setRatesError] = useState<string | null>(null);
  const [ratesReloadTick, setRatesReloadTick] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const opRef = useRef<{ key: string; id: string } | null>(null);
  const userTouchedDateRef = useRef(false);

  // Initialize fields strictly when opening or switching charge (never when changing paidOn).
  useEffect(() => {
    if (!open || !charge) {
      opRef.current = null;
      return;
    }
    userTouchedDateRef.current = false;
    setPaidOn(todayIsoDate());
    setAmount(charge.balance.outstanding);
    setCurrency(charge.currency);
    setMethod("efectivo");
    setReferenceLast4("");
    setEvidenceNote("");
    setRatesError(null);
    setError(null);
    opRef.current = null;
    let cancelled = false;
    getAccountView()
      .then((screen) => {
        if (cancelled || userTouchedDateRef.current) return;
        const zone = screen.account?.timeZone;
        if (!zone) return;
        const today = civilToday(zone);
        if (/^\d{4}-\d{2}-\d{2}$/.test(today)) {
          setPaidOn(today);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [open, charge?.chargeId]);

  const validPaidOn = /^\d{4}-\d{2}-\d{2}$/.test(paidOn);

  // Reload applicable BCV rates only when converting VES onto a USD charge.
  useEffect(() => {
    if (!open || !charge || charge.currency !== "USD" || currency !== "VES" || !validPaidOn) {
      setRates([]);
      setRatesError(null);
      setRatesLoading(false);
      return;
    }
    let cancelled = false;
    setRatesLoading(true);
    setRatesError(null);
    listBillingExchangeRates({ shows: 100, until: paidOn })
      .then((page) => {
        if (!cancelled) {
          setRates(page.items);
          setRatesError(null);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setRates([]);
          setRatesError(billingErrorMessage(err));
        }
      })
      .finally(() => {
        if (!cancelled) setRatesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, charge?.chargeId, charge?.currency, currency, paidOn, validPaidOn, ratesReloadTick]);

  const applicableRate =
    charge?.currency === "USD" && currency === "VES"
      ? rates.find((r) => r.rateDate <= paidOn) ?? null
      : null;

  const convertedPreview =
    applicableRate && isDecimalInputValid(amount, false, 2)
      ? convertVesToUsdExact(normalizeDecimalInput(amount, 2), applicableRate.rateVesPerUsd)
      : null;

  const roundsToZeroUsd = convertedPreview === "0.00";
  const isUnsupportedConversion = charge?.currency === "VES" && currency === "USD";

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!charge || saving) return;
    if (charge.currency === "USD" && currency === "VES" && ratesLoading) return;
    setError(null);

    if (isUnsupportedConversion) {
      setError("Los cargos en VES no admiten conversión automática desde USD.");
      return;
    }
    if (!paidOn || !/^\d{4}-\d{2}-\d{2}$/.test(paidOn)) {
      setError("Indica una fecha de pago válida (AAAA-MM-DD).");
      return;
    }
    if (!isDecimalInputValid(amount, false, 2)) {
      setError("Ingresa un monto válido mayor a cero (hasta 2 decimales).");
      return;
    }
    if (charge.currency === "USD" && currency === "VES" && roundsToZeroUsd) {
      setError("El monto en VES redondea a $0.00 USD con la tasa BCV aplicable.");
      return;
    }
    const trimmedMethod = method.trim();
    if (!trimmedMethod) {
      setError("Indica el método de pago.");
      return;
    }
    const trimmedRef = referenceLast4.trim();
    if (trimmedRef && !/^\d{4}$/.test(trimmedRef)) {
      setError("La referencia debe tener exactamente los últimos 4 dígitos.");
      return;
    }
    const trimmedNote = evidenceNote.trim();
    if (!trimmedNote) {
      setError("La nota de soporte es obligatoria para pagos registrados por el equipo.");
      return;
    }

    const normalizedAmount = normalizeDecimalInput(amount, 2);
    const payloadKey = JSON.stringify({
      chargeId: charge.chargeId,
      expectedVersion: charge.version,
      paidOn,
      amount: normalizedAmount,
      currency,
      method: trimmedMethod,
      referenceLast4: trimmedRef || null,
      evidenceNote: trimmedNote,
    });
    if (!opRef.current || opRef.current.key !== payloadKey) {
      opRef.current = { key: payloadKey, id: generateUuidV7() };
    }

    setSaving(true);
    try {
      await registerDirectPayment({
        chargeId: charge.chargeId,
        operationId: opRef.current.id,
        expectedVersion: charge.version,
        paidOn,
        amount: normalizedAmount,
        currency,
        method: trimmedMethod,
        referenceLast4: trimmedRef || null,
        evidenceNote: trimmedNote,
      });
      opRef.current = null;
      onSaved("Pago directo registrado correctamente.");
      onClose();
    } catch (err: unknown) {
      setError(billingErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open && charge !== null}
      title="Registrar pago directo"
      closedBy={saving ? "none" : "any"}
      onClose={() => {
        if (!saving) onClose();
      }}
      maxWidth={520}
    >
      {charge && (
        <form className="billing-stack" noValidate onSubmit={(e) => void handleSubmit(e)}>
          {error && (
            <div className="billing-notice billing-notice--error" role="alert">
              <WarningCircle size={18} aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}
          <div className="billing-notice">
            <span>
              Saldo pendiente del cargo:{" "}
              <strong className="tabular-nums">
                {formatMoney(charge.balance.outstanding, charge.currency)}
              </strong>
            </span>
          </div>

          <div className="billing-form-grid">
            <div className="field">
              <label htmlFor="dp-date">Fecha de pago</label>
              <input
                id="dp-date"
                type="date"
                className="tabular-nums"
                value={paidOn}
                onChange={(e) => {
                  userTouchedDateRef.current = true;
                  setPaidOn(e.target.value);
                }}
              />
            </div>
            <div className="field">
              <label htmlFor="dp-amount">Monto recibido</label>
              <input
                id="dp-amount"
                type="text"
                inputMode="decimal"
                className="tabular-nums"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="dp-currency">Moneda recibida</label>
              <Select
                id="dp-currency"
                value={currency}
                onChange={(e) => setCurrency(e.target.value as BillingCurrency)}
              >
                <option value="USD">USD</option>
                <option value="VES">VES</option>
              </Select>
            </div>
          </div>

          {charge.currency === "USD" && currency === "VES" && (
            <div className="billing-notice billing-notice--warn">
              <Warning size={18} aria-hidden="true" />
              {!validPaidOn ? (
                <span>
                  Indica una fecha de pago válida (AAAA-MM-DD) para consultar la tasa de cambio.
                </span>
              ) : ratesLoading ? (
                <span role="status">
                  <CircleNotch size={14} className="spin" aria-hidden="true" /> Consultando tasa de
                  cambio aplicable…
                </span>
              ) : ratesError ? (
                <span>
                  No se pudo consultar la tasa de cambio aplicable: {ratesError}{" "}
                  <button
                    type="button"
                    className="btn btn--subtle"
                    onClick={() => setRatesReloadTick((t) => t + 1)}
                  >
                    Reintentar
                  </button>
                </span>
              ) : !applicableRate ? (
                <span>
                  No se encontró tasa de cambio para <span className="tabular-nums">{paidOn}</span>.
                  Registra la tasa antes de confirmar un pago en VES sobre un cargo en USD.
                </span>
              ) : !convertedPreview ? (
                <span>
                  Tasa {applicableRate.source}{" "}
                  <span className="tabular-nums">{applicableRate.rateDate}</span> (
                  <span className="tabular-nums">{applicableRate.rateVesPerUsd}</span> VES/USD)
                  disponible. Ingresa un monto válido en VES para ver la conversión.
                </span>
              ) : (
                <span>
                  Conversión exacta con tasa {applicableRate.source}{" "}
                  <span className="tabular-nums">{applicableRate.rateDate}</span> (
                  <span className="tabular-nums">{applicableRate.rateVesPerUsd}</span> VES/USD):{" "}
                  <strong className="tabular-nums">${convertedPreview} USD</strong>.
                  {roundsToZeroUsd
                    ? " El monto es demasiado bajo y redondea a $0.00 USD."
                    : " El monto definitivo lo confirma Nightingale API."}
                </span>
              )}
            </div>
          )}

          {charge.currency === "VES" && currency === "USD" && (
            <div className="billing-notice billing-notice--error">
              <WarningCircle size={18} aria-hidden="true" />
              <span>Los cargos en VES no admiten conversión automática desde USD.</span>
            </div>
          )}

          <div className="billing-form-grid">
            <div className="field">
              <label htmlFor="dp-method">Método de pago</label>
              <input
                id="dp-method"
                type="text"
                value={method}
                placeholder="Ej. efectivo, pago móvil, transferencia"
                onChange={(e) => setMethod(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="dp-ref">Últimos 4 dígitos (opcional)</label>
              <input
                id="dp-ref"
                type="text"
                inputMode="numeric"
                className="tabular-nums"
                maxLength={4}
                value={referenceLast4}
                placeholder="0000"
                onChange={(e) => setReferenceLast4(e.target.value.replace(/\D/g, "").slice(0, 4))}
              />
            </div>
          </div>

          <div className="field">
            <label htmlFor="dp-note">Nota de soporte (obligatoria)</label>
            <input
              id="dp-note"
              type="text"
              value={evidenceNote}
              placeholder="Ej. Recibo manual #42 firmado en recepción"
              onChange={(e) => setEvidenceNote(e.target.value)}
            />
          </div>

          <div className="dialog-actions">
            <button type="button" className="btn" disabled={saving} onClick={onClose}>
              Cancelar
            </button>
            <button
              type="submit"
              className="btn btn--primary"
              disabled={
                saving ||
                isUnsupportedConversion ||
                (charge.currency === "USD" && currency === "VES" && (ratesLoading || roundsToZeroUsd))
              }
            >
              {saving ? (
                <>
                  <CircleNotch size={16} className="spin" aria-hidden="true" /> Registrando…
                </>
              ) : (
                "Registrar pago"
              )}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
