import { Info, WarningCircle } from "@phosphor-icons/react";
import type { DentalAnestheticCeilingResult } from "../../shared/api/clinical";

const WEIGHT_SOURCE_LABELS: Record<DentalAnestheticCeilingResult["weightSource"], string> = {
  measured: "Peso medido local",
  override: "Peso manual de referencia",
  missing: "Sin peso disponible",
};

interface ClinicalPediatricAapdCeilingCardProps {
  formId: string;
  patientName: string;
  weightOverride: string;
  cartridgeVolume: string;
  ceiling: DentalAnestheticCeilingResult | null;
  ceilingError: string | null;
  onChangeWeightOverride: (val: string) => void;
  onChangeCartridgeVolume: (val: string) => void;
}

export function ClinicalPediatricAapdCeilingCard({
  formId,
  patientName,
  weightOverride,
  cartridgeVolume,
  ceiling,
  ceilingError,
  onChangeWeightOverride,
  onChangeCartridgeVolume,
}: ClinicalPediatricAapdCeilingCardProps) {
  return (
    <section aria-labelledby={`${formId}-aapd-title`}>
      <div className="clinical-history-head">
        <div>
          <h3 id={`${formId}-aapd-title`}>Tope ponderal AAPD de anestésicos locales</h3>
          <p className="small muted ped-dental-prose">
            Referencia informativa no bloqueante calculada 100% offline para {patientName}. No
            sustituye el criterio del odontopediatra.
          </p>
        </div>
        {ceiling ? (
          <span className="badge tabular-nums" data-tone="neutral">
            {WEIGHT_SOURCE_LABELS[ceiling.weightSource]}
            {ceiling.weightKgUsed ? ` · ${ceiling.weightKgUsed} kg` : ""}
          </span>
        ) : null}
      </div>

      <div className="clinical-editor-grid">
        <div className="field">
          <label htmlFor={`${formId}-weight-override`}>Peso manual de referencia (kg)</label>
          <input
            id={`${formId}-weight-override`}
            name="weightKgOverride"
            type="text"
            inputMode="decimal"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            className="tabular-nums"
            value={weightOverride}
            onChange={(e) => onChangeWeightOverride(e.target.value)}
            placeholder={ceiling?.weightKgUsed ?? "Ej. 22"}
            aria-describedby={`${formId}-weight-hint`}
          />
          <span id={`${formId}-weight-hint`} className="small muted">
            Opcional: si se deja vacío usa el último peso válido registrado en Mediciones.
          </span>
        </div>
        <div className="field">
          <label htmlFor={`${formId}-cartridge-ml`}>Volumen de cartucho (ml)</label>
          <input
            id={`${formId}-cartridge-ml`}
            name="cartridgeVolumeMl"
            type="text"
            inputMode="decimal"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            className="tabular-nums"
            value={cartridgeVolume}
            onChange={(e) => onChangeCartridgeVolume(e.target.value)}
            aria-describedby={`${formId}-cartridge-hint`}
          />
          <span id={`${formId}-cartridge-hint`} className="small muted">
            Estándar dental habitual: 1.8 ml (admitido de 0.5 a 5.0 ml).
          </span>
        </div>
      </div>

      {ceilingError ? (
        <p className="field-error" role="alert">
          {ceilingError}
        </p>
      ) : null}

      {ceiling?.warnings.map((warn, idx) => (
        <div key={idx} className="notice ped-dental-status-feedback ped-dental-prose" role="status">
          <WarningCircle size={16} aria-hidden="true" />
          <span>{warn}</span>
        </div>
      ))}

      {ceiling && ceiling.agents.length > 0 ? (
        <div
          className="ped-aapd-table-wrap"
          tabIndex={0}
          role="region"
          aria-labelledby={`${formId}-aapd-caption`}
        >
          <table className="ped-aapd-table">
            <caption id={`${formId}-aapd-caption`}>
              Dosis máxima estimada AAPD ({ceiling.referenceVersion}, cartucho de{" "}
              <span className="tabular-nums">{ceiling.cartridgeVolumeMl}</span> ml)
            </caption>
            <thead>
              <tr>
                <th scope="col">Anestésico</th>
                <th scope="col" className="ped-aapd-num">
                  mg/kg
                </th>
                <th scope="col" className="ped-aapd-num">
                  Techo abs.
                </th>
                <th scope="col" className="ped-aapd-num">
                  mg máx.
                </th>
                <th scope="col" className="ped-aapd-num">
                  Cartuchos exactos
                </th>
                <th scope="col" className="ped-aapd-num">
                  Tope seguro
                </th>
                <th scope="col">Precaución etaria</th>
              </tr>
            </thead>
            <tbody>
              {ceiling.agents.map((agent) => (
                <tr key={agent.agentCode}>
                  <th scope="row">
                    <div>{agent.displayName}</div>
                    <div className="small muted tabular-nums">
                      {agent.mgPerCartridge} mg / cartucho
                    </div>
                  </th>
                  <td className="ped-aapd-num" data-label="mg/kg">
                    {agent.maxMgPerKg}
                  </td>
                  <td className="ped-aapd-num" data-label="Techo abs.">
                    {agent.absoluteMaxMg} mg
                  </td>
                  <td className="ped-aapd-num" data-label="mg máx.">
                    <strong>{agent.effectiveMaxMg} mg</strong>
                  </td>
                  <td className="ped-aapd-num" data-label="Cartuchos exactos">
                    {agent.maxCartridgesExact}
                  </td>
                  <td className="ped-aapd-num ped-aapd-safe" data-label="Tope seguro">
                    {agent.maxCartridgesSafeFloor}
                  </td>
                  <td data-label="Precaución etaria">
                    {agent.agePrecaution ? (
                      <span className="badge ped-dental-badge-inline" data-tone="amber">
                        <WarningCircle size={14} aria-hidden="true" />
                        <span>{agent.agePrecaution}</span>
                      </span>
                    ) : (
                      <span className="small muted">Sin aviso etario</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : ceiling ? (
        <p className="small muted ped-dental-status-feedback ped-dental-prose">
          <Info size={16} aria-hidden="true" />
          <span>
            Ingrese un peso manual de referencia o registre el peso del paciente en Mediciones
            para calcular el tope por carpule.
          </span>
        </p>
      ) : null}
    </section>
  );
}
