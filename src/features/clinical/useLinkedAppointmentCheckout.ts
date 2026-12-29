import { useCallback, useEffect, useState } from "react";
import {
  checkOutAppointment,
  getAppointment,
  visibleOf as visibleAppointmentOf,
  type AppointmentState,
  type EntityRow as AppointmentRow,
} from "../../shared/api/appointments";
import { syncNow } from "../../shared/api/identity";
import { subscribeSyncUpdates } from "../../shared/api/sync-events";
import { showToast } from "../../shared/ui/toast";
import { baseOf as baseOfAppointment, mutationErrorMessage } from "../appointments/presentation";

interface UseLinkedAppointmentCheckoutOptions {
  active: boolean;
  patientId: string;
  appointmentId: string;
  canCheckout: boolean;
}

export interface CheckoutExecutionResult {
  ok: boolean;
  error: string | null;
}

/**
 * Mantiene sincronizado el estado operativo de la cita vinculada (incluidos
 * cambios SSE en vivo) y ejecuta `CheckOutAppointment` de forma local-first
 * e idempotente sin prometer entrega remota inmediata.
 */
export function useLinkedAppointmentCheckout({
  active,
  patientId,
  appointmentId,
  canCheckout,
}: UseLinkedAppointmentCheckoutOptions) {
  const [linkedAppointmentRow, setLinkedAppointmentRow] =
    useState<AppointmentRow<AppointmentState> | null>(null);
  const trimmedId = appointmentId.trim();

  const matchesPatient = useCallback(
    (row: AppointmentRow<AppointmentState> | null) =>
      row !== null && visibleAppointmentOf(row)?.patientId === patientId,
    [patientId],
  );

  useEffect(() => {
    setLinkedAppointmentRow(null);
    if (!active || !trimmedId || !patientId) {
      return;
    }
    let cancelled = false;
    const load = () => {
      void getAppointment(trimmedId)
        .then((row) => {
          if (!cancelled) setLinkedAppointmentRow(matchesPatient(row) ? row : null);
        })
        .catch(() => {
          if (!cancelled) setLinkedAppointmentRow(null);
        });
    };
    load();
    const unsubscribe = subscribeSyncUpdates(load);
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [active, trimmedId, patientId, matchesPatient]);

  const linkedAppointmentState =
    linkedAppointmentRow && matchesPatient(linkedAppointmentRow)
      ? visibleAppointmentOf(linkedAppointmentRow)
      : null;
  const canNotifyReceptionCheckout = Boolean(
    canCheckout &&
      linkedAppointmentRow &&
      linkedAppointmentState?.arrivalStatus === "in_consultation",
  );

  const executeCheckout = useCallback(
    async (targetId: string): Promise<CheckoutExecutionResult> => {
      const cleanId = targetId.trim();
      if (!cleanId) {
        return { ok: false, error: "No hay una cita vinculada." };
      }
      try {
        const freshRow = await getAppointment(cleanId);
        const freshState = visibleAppointmentOf(freshRow);
        if (!freshState || freshState.patientId !== patientId) {
          setLinkedAppointmentRow(null);
          return { ok: false, error: "La cita vinculada no pertenece a este paciente." };
        }
        setLinkedAppointmentRow(freshRow);
        if (freshState.arrivalStatus === "checked_out") {
          showToast("Salida registrada en este equipo.", { tone: "success" });
          return { ok: true, error: null };
        }
        if (freshState.arrivalStatus !== "in_consultation") {
          return { ok: false, error: "La cita vinculada no se encuentra en consulta." };
        }
        await checkOutAppointment(freshState.appointmentId, baseOfAppointment(freshRow));
        void syncNow().catch(() => {
          /* sincronización de fondo silenciosa */
        });
        const refreshedRow = await getAppointment(cleanId).catch(() => null);
        if (refreshedRow && visibleAppointmentOf(refreshedRow)?.patientId === patientId) {
          setLinkedAppointmentRow(refreshedRow);
        }
        showToast("Salida registrada en este equipo.", { tone: "success" });
        return { ok: true, error: null };
      } catch (err: unknown) {
        return { ok: false, error: mutationErrorMessage(err) };
      }
    },
    [patientId],
  );

  return {
    linkedAppointmentState,
    canNotifyReceptionCheckout,
    executeCheckout,
  };
}
