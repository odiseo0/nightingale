import { useEffect, useRef, useState } from "react";
import { CircleNotch, Sparkle } from "@phosphor-icons/react";
import {
  generateConsultationDraft,
  parseAiError,
  type AiDraftBundle,
} from "../../shared/api/ai";
import AiDraftReviewCard, { type SelectedAiDraftPayload } from "./AiDraftReviewCard";

interface Props {
  patientId: string;
  encounterId: string | null;
  clinicianInput: string;
  disabled?: boolean;
  isConfidentialEncounter?: boolean;
  onApplyEncounterDraft: (draft: NonNullable<SelectedAiDraftPayload["encounterDraft"]>) => void;
}

/**
 * Inline collapsible trigger + HITL review block for `ClinicalVisitModals.tsx`.
 * Avoids nested modal dialogs inside the encounter modal while keeping it under 1000 lines.
 */
export default function AiEncounterDraftTrigger({
  patientId,
  encounterId,
  clinicianInput,
  disabled = false,
  isConfidentialEncounter = false,
  onApplyEncounterDraft,
}: Props) {
  const [expanded, setExpanded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [bundle, setBundle] = useState<AiDraftBundle | null>(null);
  const [error, setError] = useState<string | null>(null);
  const genRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      genRef.current += 1;
    };
  }, []);

  useEffect(() => {
    genRef.current += 1;
    setExpanded(false);
    setBundle(null);
    setError(null);
  }, [patientId, encounterId]);

  const effectiveDisabled = disabled || isConfidentialEncounter;

  async function handleStructure() {
    if (effectiveDisabled || loading) return;
    const req = ++genRef.current;
    setExpanded(true);
    setLoading(true);
    setError(null);
    setBundle(null);
    try {
      const res = await generateConsultationDraft({
        patientId,
        encounterId,
        clinicianInput,
      });
      if (!mountedRef.current || req !== genRef.current) return;
      setBundle(res);
    } catch (err: unknown) {
      if (mountedRef.current && req === genRef.current) {
        setError(parseAiError(err).message);
      }
    } finally {
      if (mountedRef.current && req === genRef.current) {
        setLoading(false);
      }
    }
  }

  return (
    <div className="ai-encounter-inline-review">
      <button
        type="button"
        className="btn btn--subtle small-button"
        disabled={effectiveDisabled || loading || !clinicianInput.trim()}
        title={
          isConfidentialEncounter
            ? "Atención confidencial (D52): la asistencia externa con IA está deshabilitada."
            : undefined
        }
        onClick={() => void handleStructure()}
      >
        {loading ? (
          <CircleNotch size={14} className="spin" aria-hidden="true" />
        ) : (
          <Sparkle size={14} aria-hidden="true" />
        )}
        Estructurar con IA
      </button>

      {expanded && (
        <div className="ai-encounter-inline-review__panel">
          {loading && (
            <div className="state-block" role="status">
              <CircleNotch size={24} className="spin" aria-hidden="true" />
              <p className="muted">Estructurando borrador revisable…</p>
            </div>
          )}
          {error && (
            <p className="field-error" role="alert">
              {error}
            </p>
          )}
          {bundle && (
            <AiDraftReviewCard
              bundle={bundle}
              encounterOnly
              canWriteEncounters={!effectiveDisabled}
              isConfidentialEncounter={isConfidentialEncounter}
              onDismiss={() => {
                setExpanded(false);
                setBundle(null);
              }}
              onApply={(selected) => {
                if (selected.encounterDraft) {
                  onApplyEncounterDraft(selected.encounterDraft);
                }
                setExpanded(false);
                setBundle(null);
              }}
            />
          )}
        </div>
      )}
    </div>
  );
}
