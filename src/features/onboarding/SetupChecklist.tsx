import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, CheckCircle, CircleNotch, Warning } from "@phosphor-icons/react";
import { loadSetupReadiness, type SetupReadinessSummary } from "./readiness";

interface SetupChecklistProps {
  onNavigate: () => void;
}

export default function SetupChecklist({ onNavigate }: SetupChecklistProps) {
  const [summary, setSummary] = useState<SetupReadinessSummary | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void loadSetupReadiness()
      .then((res) => {
        if (!cancelled) {
          setSummary(res);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSummary(null);
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (loading) {
    return (
      <div className="state-block" role="status" aria-live="polite">
        <CircleNotch size={18} className="spin" aria-hidden="true" />
        <p className="muted">Comprobando configuración local de la consulta…</p>
      </div>
    );
  }

  if (!summary) {
    return (
      <p className="onboarding-prose">
        Puedes revisar cuenta, servicios y horarios en cualquier momento desde Configuración.
      </p>
    );
  }

  return (
    <div className="onboarding-setup">
      <div className="onboarding-setup__summary">
        <span>Estado actual en este equipo</span>
        <span>
          {summary.completedRequired} de {summary.totalRequired} esenciales listos
        </span>
      </div>

      <ul className="onboarding-setup-list">
        {summary.items.map((item) => (
          <li key={item.id} className="onboarding-setup-item">
            <div className="onboarding-setup-item__main">
              {item.done ? (
                <CheckCircle
                  size={18}
                  aria-hidden="true"
                  className="onboarding-setup-item__icon onboarding-setup-item__icon--done"
                />
              ) : (
                <Warning
                  size={18}
                  aria-hidden="true"
                  className="onboarding-setup-item__icon onboarding-setup-item__icon--pending"
                />
              )}
              <div className="onboarding-setup-item__copy">
                <p className="onboarding-setup-item__title">
                  {item.title}
                  {item.optional ? " (opcional)" : ""}
                </p>
                <p className="onboarding-setup-item__detail">{item.detail}</p>
              </div>
            </div>
            <Link to={item.to} className="btn small-button" onClick={onNavigate}>
              <span>{item.ctaLabel}</span>
              <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
