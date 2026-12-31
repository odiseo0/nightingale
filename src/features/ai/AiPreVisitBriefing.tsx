import { useEffect, useRef, useState } from "react";
import { CircleNotch, Lock, ShieldCheck, Sparkle } from "@phosphor-icons/react";
import {
  generatePreVisitBriefing,
  getAiStatus,
  parseAiError,
  privacyBadgeMeta,
  type AiBriefingSummary,
  type AiPrivacyBadgeKind,
} from "../../shared/api/ai";
import { subscribeAccountChanges } from "../../shared/api/sync-events";

interface Props {
  patientId: string;
}

/**
 * On-demand 10-second pre-visit briefing (`T30`).
 * Never runs automatically on page load; displays persistent `AI-O06` privacy badge,
 * resets on patient switch, and guards async calls against stale patient results.
 */
export default function AiPreVisitBriefing({ patientId }: Props) {
  const [loading, setLoading] = useState(false);
  const [briefing, setBriefing] = useState<AiBriefingSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [configuredBadge, setConfiguredBadge] = useState<AiPrivacyBadgeKind>("none");
  const genRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    const refreshStatus = () => {
      void getAiStatus()
        .then((view) => {
          if (mountedRef.current) setConfiguredBadge(view.privacyBadge);
        })
        .catch(() => {});
    };
    refreshStatus();
    const unsub = subscribeAccountChanges(refreshStatus);
    return () => {
      mountedRef.current = false;
      genRef.current += 1;
      unsub();
    };
  }, []);

  useEffect(() => {
    genRef.current += 1;
    setBriefing(null);
    setError(null);
    setLoading(false);
  }, [patientId]);

  async function handleGenerate() {
    if (loading || !patientId) return;
    const req = ++genRef.current;
    const targetPatient = patientId;
    setLoading(true);
    setError(null);
    try {
      const res = await generatePreVisitBriefing(targetPatient);
      if (!mountedRef.current || req !== genRef.current) return;
      setBriefing(res);
    } catch (err: unknown) {
      if (!mountedRef.current || req !== genRef.current) return;
      setError(parseAiError(err).message);
    } finally {
      if (mountedRef.current && req === genRef.current) setLoading(false);
    }
  }

  const activeBadge = privacyBadgeMeta(
    briefing?.privacyReport.privacyBadge ?? configuredBadge,
  );

  return (
    <section className="consultation-card ai-briefing-card" aria-label="Resumen pre-consulta con IA">
      <div className="ai-briefing-head">
        <div>
          <h2 className="consultation-card__title">
            <Sparkle size={18} aria-hidden="true" />
            Resumen pre-consulta (10 s)
          </h2>
          <p className="small muted">
            Síntesis objetiva de antecedentes, alergias y controles previos seudonimizados.
          </p>
        </div>
        <div className="ai-draft-card__meta">
          <span className="badge" data-tone={activeBadge.tone}>
            <ShieldCheck size={14} aria-hidden="true" />
            {activeBadge.label}
          </span>
          <button
            type="button"
            className="btn btn--subtle small-button"
            disabled={loading}
            onClick={() => void handleGenerate()}
          >
            {loading ? (
              <CircleNotch size={14} className="spin" aria-hidden="true" />
            ) : (
              <Sparkle size={14} aria-hidden="true" />
            )}
            {briefing ? "Actualizar resumen" : "Generar resumen"}
          </button>
        </div>
      </div>

      {error && (
        <p className="field-error small" role="alert">
          {error}
        </p>
      )}

      {briefing && (
        <div className="ai-briefing-body">
          {briefing.privacyReport.excludedConfidentialRecords > 0 && (
            <span className="small muted">
              <Lock size={14} aria-hidden="true" />{" "}
              <span className="tabular">{briefing.privacyReport.excludedConfidentialRecords}</span>{" "}
              confidencial(es) LOPNNA excluidos
            </span>
          )}

          {briefing.activeAlerts.length > 0 && (
            <div className="notice small" role="status">
              {briefing.activeAlerts.join(" · ")}
            </div>
          )}

          <ul className="ai-draft-list small">
            {briefing.summaryBullets.map((bullet, idx) => (
              <li key={idx}>{bullet}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
