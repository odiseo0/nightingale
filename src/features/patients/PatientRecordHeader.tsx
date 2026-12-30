import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft } from "@phosphor-icons/react";
import { avatarToneFor, initialsFor } from "../../app/navigation";

interface PatientRecordHeaderProps {
  patientId: string;
  patientName: string;
  activeTab: "clinical" | "administrative";
  canReadClinical: boolean;
  badges?: ReactNode;
  subtitle?: string | null;
  actions?: ReactNode;
  actionsAriaLabel: string;
  belowHeader?: ReactNode;
  sticky?: boolean;
  barOnboardingTarget?: string;
  tabLinkState?: unknown;
}

/** Cabecera compartida de ficha de paciente: h1 constante (24px), badges/acciones y 2 pestañas fijas. */
export function PatientRecordHeader({
  patientId,
  patientName,
  activeTab,
  canReadClinical,
  badges,
  subtitle = null,
  actions,
  actionsAriaLabel,
  belowHeader,
  sticky = false,
  barOnboardingTarget,
  tabLinkState,
}: PatientRecordHeaderProps) {
  return (
    <div
      className={sticky ? "clinical-patient-bar" : "patient-header-shell"}
      data-onboarding-target={barOnboardingTarget}
    >
      <header className="profile-header">
        <div className="profile-identity">
          <Link
            className="icon-btn profile-back-desktop"
            to="/pacientes"
            aria-label="Volver al directorio"
            title="Volver al directorio"
          >
            <ArrowLeft size={16} aria-hidden="true" />
          </Link>
          <span
            className={`avatar avatar--tone-${avatarToneFor(patientId)}`}
            aria-hidden="true"
          >
            {initialsFor(patientName)}
          </span>
          <div>
            <div className="profile-title-row">
              <h1 id="page-title" tabIndex={-1}>
                {patientName}
              </h1>
              {badges}
            </div>
            {subtitle && <p className="clinical-identity-meta">{subtitle}</p>}
          </div>
        </div>

        {actions && (
          <div
            className="toolbar"
            role="group"
            aria-label={actionsAriaLabel}
          >
            {actions}
          </div>
        )}
      </header>

      {belowHeader}

      {canReadClinical && (
        <nav className="record-tabs" aria-label="Ficha del paciente">
          {activeTab === "clinical" ? (
            <span className="record-tab" aria-current="page">
              Registro clínico
            </span>
          ) : (
            <Link className="record-tab" to={`/paciente/${patientId}/clinica`} state={tabLinkState}>
              Registro clínico
            </Link>
          )}
          {activeTab === "administrative" ? (
            <span className="record-tab" aria-current="page">
              Datos y citas
            </span>
          ) : (
            <Link className="record-tab" to={`/paciente/${patientId}?vista=datos`} state={tabLinkState}>
              Datos y citas
            </Link>
          )}
        </nav>
      )}
    </div>
  );
}
