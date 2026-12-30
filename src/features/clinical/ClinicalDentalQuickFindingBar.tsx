import { useEffect, useRef, useState } from "react";
import { Plus } from "@phosphor-icons/react";
import { civilToday } from "../appointments/presentation";
import {
  recordDentalFinding,
  type DentalFindingKind,
  type DentalSurface,
} from "../../shared/api/clinical";
import { clinicalErrorMessage } from "./presentation";

const QUICK_FINDING_PRESETS: ReadonlyArray<{ kind: DentalFindingKind; label: string }> = [
  { kind: "caries", label: "Caries" },
  { kind: "filling", label: "Restauración" },
  { kind: "fracture", label: "Fractura" },
  { kind: "missing", label: "Ausente" },
  { kind: "crown", label: "Corona" },
];

const QUICK_SURFACES: ReadonlyArray<{ surface: DentalSurface; short: string; label: string }> = [
  { surface: "oclusal", short: "O", label: "Oclusal" },
  { surface: "mesial", short: "M", label: "Mesial" },
  { surface: "distal", short: "D", label: "Distal" },
  { surface: "vestibular", short: "V", label: "Vestibular" },
  { surface: "lingual", short: "L", label: "Lingual" },
  { surface: "palatina", short: "P", label: "Palatina" },
];

interface Props {
  patientId: string;
  toothFdi: number;
  zone: string;
  disabled?: boolean;
  onSaved: () => Promise<void>;
}

/** T18 · Barra rápida inline (2–3 clics) para hallazgos frecuentes del odontograma. */
export default function ClinicalDentalQuickFindingBar({
  patientId,
  toothFdi,
  zone,
  disabled = false,
  onSaved,
}: Props) {
  const [selectedKind, setSelectedKind] = useState<DentalFindingKind | null>(null);
  const [surface, setSurface] = useState<DentalSurface | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);

  useEffect(() => {
    setSelectedKind(null);
    setSurface(null);
    setError(null);
  }, [patientId, toothFdi]);

  async function commitQuickFinding(kind: DentalFindingKind, pickedSurface: DentalSurface | null) {
    if (busyRef.current || disabled) return;
    busyRef.current = true;
    setSaving(true);
    setError(null);
    try {
      await recordDentalFinding({
        layer: "active_finding",
        patientId,
        toothFdi,
        findingKind: kind,
        surface: pickedSurface,
        encounterId: null,
        recordedDate: civilToday(zone),
        capturedAtLocal: new Date().toISOString(),
        note: null,
      });
      setSelectedKind(null);
      setSurface(null);
      await onSaved();
    } catch (err: unknown) {
      setError(clinicalErrorMessage(err));
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
  }

  return (
    <section className="dental-quick-bar" aria-label={`Registro rápido para pieza ${toothFdi}`}>
      <div className="dental-quick-chips" role="group" aria-label="Hallazgos frecuentes">
        {QUICK_FINDING_PRESETS.map((preset) => {
          const isWholeTooth = preset.kind === "missing" || preset.kind === "crown";
          const active = selectedKind === preset.kind;
          return (
            <button
              key={preset.kind}
              type="button"
              className="btn small-button dental-quick-chip"
              aria-pressed={active}
              disabled={disabled || saving}
              onClick={() => {
                setError(null);
                if (isWholeTooth) {
                  void commitQuickFinding(preset.kind, null);
                } else {
                  setSelectedKind(active ? null : preset.kind);
                  setSurface(null);
                }
              }}
            >
              <Plus size={14} aria-hidden="true" />
              {preset.label}
            </button>
          );
        })}
      </div>

      {selectedKind && (
        <div className="dental-quick-chips" role="group" aria-label="Superficie dental">
          {QUICK_SURFACES.map((s) => (
            <button
              key={s.surface}
              type="button"
              className="btn small-button dental-quick-chip"
              aria-pressed={surface === s.surface}
              aria-label={s.label}
              title={s.label}
              disabled={saving}
              onClick={() => setSurface((prev) => (prev === s.surface ? null : s.surface))}
            >
              {s.short}
            </button>
          ))}
          <button
            type="button"
            className="btn btn--primary small-button"
            disabled={saving}
            onClick={() => void commitQuickFinding(selectedKind, surface)}
          >
            {saving ? "Guardando…" : "Guardar"}
          </button>
        </div>
      )}

      {error && (
        <p className="field-error small" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
