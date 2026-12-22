import { useEffect, useState } from "react";
import { civilToday } from "../appointments/presentation";
import * as api from "../../shared/api/clinical";
import { canReadSection } from "./presentation";
import {
  buildClinicalSafetySummary,
  hasAnyClinicalRead,
} from "./record-helpers";
import type { ClinicalSafetyStripData } from "./ClinicalSafetyStrip";

export type ClinicalAccessSnapshot = Awaited<ReturnType<typeof api.getClinicalAccess>>;

interface UsePatientClinicalStripInput {
  patientId?: string;
  enabled: boolean;
  clinicalAccess: ClinicalAccessSnapshot | null;
  pediatricsActive: boolean;
  birthDate: string | null;
  legalGuardianSummary: string | null;
  contactsReady?: boolean;
  zone: string;
  initialData?: ClinicalSafetyStripData | null;
}

/** Carga los chips clínicos para Datos y citas respetando cada ClinicalPermission de forma independiente. */
export function usePatientClinicalStrip({
  patientId,
  enabled,
  clinicalAccess,
  pediatricsActive,
  birthDate,
  legalGuardianSummary,
  contactsReady = false,
  zone,
  initialData = null,
}: UsePatientClinicalStripInput): ClinicalSafetyStripData | null {
  const seeded = initialData && patientId && initialData.patientId === patientId ? initialData : null;
  const [data, setData] = useState<ClinicalSafetyStripData | null>(seeded);

  useEffect(() => {
    if (seeded) {
      setData(seeded);
    } else if (!patientId || !enabled) {
      setData(null);
    }
  }, [patientId, enabled, seeded]);

  useEffect(() => {
    if (!enabled || !patientId || !clinicalAccess) return;
    const perms = clinicalAccess.clinicalPermissions;
    const docPerms = clinicalAccess.clinicalDocumentPermissions ?? null;
    if (!hasAnyClinicalRead(perms, docPerms)) {
      setData(null);
      return;
    }

    let cancelled = false;
    const canReadBaseProfile = canReadSection(perms.clinicalProfile);
    const canReadAllergies = canReadSection(perms.allergies);
    const canReadConditions = canReadSection(perms.conditions);
    const canReadMeasurements = pediatricsActive && canReadSection(perms.measurements);
    const todayIso = civilToday(zone);

    Promise.all([
      canReadBaseProfile
        ? (api.getClinicalProfile(patientId, todayIso) as Promise<api.ClinicalProfileState>).catch(() => null)
        : Promise.resolve(null),
      canReadAllergies
        ? (api.listAllergies(patientId) as Promise<api.EntityView<api.AllergyState>[]>).catch(() => [])
        : Promise.resolve([]),
      canReadAllergies
        ? api.getSectionReview(patientId, "allergies").catch(() => null)
        : Promise.resolve(null),
      canReadConditions
        ? (api.listConditions(patientId) as Promise<api.EntityView<api.ConditionState>[]>).catch(() => [])
        : Promise.resolve([]),
      canReadConditions
        ? api.getSectionReview(patientId, "conditions").catch(() => null)
        : Promise.resolve(null),
      canReadMeasurements
        ? (api.getMeasurementSummary(patientId) as Promise<api.MeasurementState[]>).catch(() => [])
        : Promise.resolve([]),
    ]).then(([clinicalProfile, allergies, allergyReview, conditions, conditionReview, measurementsSummary]) => {
      if (cancelled) return;
      const summary = buildClinicalSafetySummary({
        loadState: "ready",
        canReadBaseProfile,
        clinicalProfile,
        canReadAllergies,
        allergies,
        allergyReview,
        canReadConditions,
        conditions,
        conditionReview,
      });
      const latestWeight = canReadMeasurements
        ? measurementsSummary.find((m) => m.kind === "weight") ?? null
        : null;
      const resolvedBirthDate = clinicalProfile?.birthDate ?? birthDate ?? null;
      setData({
        patientId,
        pediatricsModuleActive: pediatricsActive,
        showSafetyStrip: summary.showSafetyStrip,
        showPediatricStrip:
          pediatricsActive && Boolean(resolvedBirthDate || latestWeight || legalGuardianSummary),
        birthDate: resolvedBirthDate,
        gestationalAgeWeeks: canReadBaseProfile ? clinicalProfile?.gestationalAgeWeeks ?? null : null,
        gestationalAgeDays: canReadBaseProfile ? clinicalProfile?.gestationalAgeDays ?? null : null,
        latestWeight,
        canReadMeasurements,
        legalGuardianSummary,
        safetySexLabel: summary.safetySexLabel,
        canReadAllergies,
        activeAllergyCount: summary.activeAllergyCount,
        allergyChipText: summary.allergyChipText,
        allergyChipTitle: summary.allergyChipTitle,
        canReadConditions,
        conditionChipText: summary.conditionChipText,
        conditionChipTitle: summary.conditionChipTitle,
        zone,
      });
    });

    return () => {
      cancelled = true;
    };
  }, [enabled, patientId, clinicalAccess, pediatricsActive, birthDate, legalGuardianSummary, zone]);

  if (!enabled || !patientId) return null;
  if (!data || data.patientId !== patientId) return null;

  const resolvedBirthDate = data.birthDate ?? birthDate;
  const resolvedGuardian = contactsReady
    ? legalGuardianSummary
    : (legalGuardianSummary ?? data.legalGuardianSummary);
  return {
    ...data,
    pediatricsModuleActive: pediatricsActive,
    birthDate: resolvedBirthDate,
    legalGuardianSummary: resolvedGuardian,
    showPediatricStrip:
      pediatricsActive && Boolean(resolvedBirthDate || data.latestWeight || resolvedGuardian),
    zone,
  };
}
