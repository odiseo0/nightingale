import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { CircleNotch, Plus, WarningCircle } from "@phosphor-icons/react";
import { getAccountView } from "../../shared/api/account";
import {
  listBillingExchangeRates,
  registerBillingExchangeRate,
  type BillingRateView,
} from "../../shared/api/billing";
import { civilToday } from "../appointments/presentation";
import {
  billingErrorMessage,
  formatIsoDate,
  formatIsoDateTime,
  generateUuidV7,
  isDecimalInputValid,
  normalizeDecimalInput,
  todayIsoDate,
} from "./presentation";

interface Props {
  canRegister: boolean;
}

const PAGE_SIZE = 50;

export default function RatesTab({ canRegister }: Props) {
  const [rates, setRates] = useState<BillingRateView[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [rateDate, setRateDate] = useState(todayIsoDate());
  const [rateValue, setRateValue] = useState("");
  const [source, setSource] = useState("BCV");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reqRef = useRef(0);
  const opRef = useRef<{ key: string; id: string } | null>(null);
  const userTouchedDateRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    getAccountView()
      .then((screen) => {
        if (cancelled || userTouchedDateRef.current) return;
        const zone = screen.account?.timeZone;
        if (!zone) return;
        const today = civilToday(zone);
        if (/^\d{4}-\d{2}-\d{2}$/.test(today)) {
          setRateDate(today);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const load = useCallback(async () => {
    const reqId = ++reqRef.current;
    setLoading(true);
    setError(null);
    try {
      const result = await listBillingExchangeRates({ page, shows: PAGE_SIZE });
      if (reqRef.current !== reqId) return;
      if (result.items.length === 0 && page > 1 && result.total > 0) {
        setPage(Math.max(1, Math.ceil(result.total / PAGE_SIZE)));
        return;
      }
      setRates(result.items);
      setTotal(result.total);
    } catch (err: unknown) {
      if (reqRef.current === reqId) setError(billingErrorMessage(err));
    } finally {
      if (reqRef.current === reqId) setLoading(false);
    }
  }, [page]);

  useEffect(() => {
    void load();
    return () => {
      reqRef.current += 1;
    };
  }, [load]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    setError(null);
    setNotice(null);
    if (!rateDate || !/^\d{4}-\d{2}-\d{2}$/.test(rateDate)) {
      setError("Indica una fecha de tasa válida (AAAA-MM-DD).");
      return;
    }
    if (!isDecimalInputValid(rateValue, false, 6, 12)) {
      setError("Ingresa una tasa positiva válida con hasta 6 decimales.");
      return;
    }
    const trimmedSource = source.trim();
    if (!trimmedSource) {
      setError("Indica la fuente de la tasa (ej. BCV).");
      return;
    }
    const normalizedRate = normalizeDecimalInput(rateValue, 6);
    const payloadKey = JSON.stringify({
      rateDate,
      rateVesPerUsd: normalizedRate,
      source: trimmedSource,
    });
    if (!opRef.current || opRef.current.key !== payloadKey) {
      opRef.current = { key: payloadKey, id: generateUuidV7() };
    }
    setSaving(true);
    try {
      await registerBillingExchangeRate({
        operationId: opRef.current.id,
        rateDate,
        rateVesPerUsd: normalizedRate,
        source: trimmedSource,
      });
      opRef.current = null;
      setRateValue("");
      setNotice("Tasa BCV registrada correctamente.");
      if (page !== 1) {
        setPage(1);
      } else {
        await load();
      }
    } catch (err: unknown) {
      setError(billingErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="billing-stack">
      {notice && (
        <div className="billing-notice" role="status">
          {notice}
        </div>
      )}
      {error && (
        <div className="billing-notice billing-notice--error" role="alert">
          <WarningCircle size={18} aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {canRegister && (
        <form className="billing-compare-box" noValidate onSubmit={(e) => void handleSubmit(e)}>
          <h2 className="billing-section-title">Registrar tasa diaria (VES por 1 USD)</h2>
          <div className="billing-filters">
            <div className="field">
              <label htmlFor="rate-date">Fecha</label>
              <input
                id="rate-date"
                type="date"
                className="tabular-nums"
                value={rateDate}
                onChange={(e) => {
                  userTouchedDateRef.current = true;
                  setRateDate(e.target.value);
                }}
              />
            </div>
            <div className="field">
              <label htmlFor="rate-value">Tasa (VES / USD)</label>
              <input
                id="rate-value"
                type="text"
                inputMode="decimal"
                className="tabular-nums"
                value={rateValue}
                placeholder="400.250000"
                onChange={(e) => setRateValue(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="rate-source">Fuente</label>
              <input
                id="rate-source"
                type="text"
                value={source}
                onChange={(e) => setSource(e.target.value)}
              />
            </div>
            <div>
              <button type="submit" className="btn btn--primary" disabled={saving}>
                {saving ? (
                  <>
                    <CircleNotch size={16} className="spin" aria-hidden="true" /> Guardando…
                  </>
                ) : (
                  <>
                    <Plus size={16} aria-hidden="true" /> Registrar tasa
                  </>
                )}
              </button>
            </div>
          </div>
        </form>
      )}

      {loading ? (
        <p className="muted" role="status">
          <CircleNotch size={16} className="spin" aria-hidden="true" /> Cargando histórico de tasas…
        </p>
      ) : rates.length === 0 ? (
        <p className="muted">Aún no hay tasas BCV registradas.</p>
      ) : (
        <>
          <div className="table-scroll" tabIndex={0} role="region" aria-label="Tasas BCV">
            <table className="data-table data-table--cards">
              <thead>
                <tr>
                  <th scope="col">Fecha</th>
                  <th scope="col">Tasa (VES por USD)</th>
                  <th scope="col">Fuente</th>
                  <th scope="col">Registrada</th>
                </tr>
              </thead>
              <tbody>
                {rates.map((rate) => (
                  <tr key={rate.rateId}>
                    <th scope="row" data-label="Fecha" className="tabular-nums">
                      {formatIsoDate(rate.rateDate)}
                    </th>
                    <td data-label="Tasa (VES por USD)" className="tabular-nums">
                      {rate.rateVesPerUsd}
                    </td>
                    <td data-label="Fuente">{rate.source}</td>
                    <td data-label="Registrada" className="tabular-nums">
                      {formatIsoDateTime(rate.registeredAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {totalPages > 1 && (
            <div className="billing-pagination">
              <span className="small muted tabular-nums">
                Página {page} de {totalPages} ({total} tasas)
              </span>
              <div className="billing-actions-row">
                <button
                  type="button"
                  className="btn"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Anterior
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Siguiente
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
