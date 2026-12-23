import Select from "../../components/primitives/Select";
import type { EncounterKind } from "../../shared/api/clinical";

interface Props {
  encounterKind: "" | EncounterKind;
  iceIdeas: string;
  iceConcerns: string;
  iceExpectations: string;
  whyNowNote: string;
  socratesSummary: string;
  onChangeKind: (next: "" | EncounterKind) => void;
  onChangeIceIdeas: (next: string) => void;
  onChangeIceConcerns: (next: string) => void;
  onChangeIceExpectations: (next: string) => void;
  onChangeWhyNowNote: (next: string) => void;
  onChangeSocratesSummary: (next: string) => void;
}

export default function ClinicalEncounterPediatricFields({
  encounterKind,
  iceIdeas,
  iceConcerns,
  iceExpectations,
  whyNowNote,
  socratesSummary,
  onChangeKind,
  onChangeIceIdeas,
  onChangeIceConcerns,
  onChangeIceExpectations,
  onChangeWhyNowNote,
  onChangeSocratesSummary,
}: Props) {
  return (
    <fieldset className="clinical-editor-group">
      <legend>Contexto pediátrico / ICE / SOCRATES</legend>
      <label className="field">
        <span>Tipo de atención</span>
        <Select
          value={encounterKind || "general"}
          onChange={(e) => onChangeKind(e.target.value as "" | EncounterKind)}
          options={[
            { value: "general", label: "Estándar / General" },
            { value: "well_child", label: "Control de niño sano" },
            { value: "morbidity", label: "Morbilidad" },
          ]}
        />
      </label>
      <div className="field-pair">
        <label className="field">
          <span>ICE — Ideas</span>
          <textarea
            rows={2}
            maxLength={1000}
            value={iceIdeas}
            onChange={(e) => onChangeIceIdeas(e.target.value)}
          />
        </label>
        <label className="field">
          <span>ICE — Preocupaciones</span>
          <textarea
            rows={2}
            maxLength={1000}
            value={iceConcerns}
            onChange={(e) => onChangeIceConcerns(e.target.value)}
          />
        </label>
      </div>
      <div className="field-pair">
        <label className="field">
          <span>ICE — Expectativas</span>
          <textarea
            rows={2}
            maxLength={1000}
            value={iceExpectations}
            onChange={(e) => onChangeIceExpectations(e.target.value)}
          />
        </label>
        <label className="field">
          <span>¿Por qué acude hoy?</span>
          <textarea
            rows={2}
            maxLength={1000}
            value={whyNowNote}
            onChange={(e) => onChangeWhyNowNote(e.target.value)}
          />
        </label>
      </div>
      <label className="field">
        <span>Resumen SOCRATES</span>
        <textarea
          rows={2}
          maxLength={1500}
          value={socratesSummary}
          onChange={(e) => onChangeSocratesSummary(e.target.value)}
        />
      </label>
    </fieldset>
  );
}
