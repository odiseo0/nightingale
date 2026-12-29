/** Vocabulario de trabajo para el centro de cambios (S11). */
export const syncWorkLabel: Record<string, string> = {
  pending: "Guardada en este equipo · Pendiente de aceptación",
  in_flight: "Enviando cambio",
  unknown: "Resultado por comprobar",
  retryable: "Pendiente de reintento",
  accepted: "Aceptada; actualizando la vista local",
  conflict: "Necesita revisión por un cambio compartido",
  rejected: "No aceptada; requiere revisión",
  review_required: "Requiere revisión",
};

export const outcomeLabel: Record<string, string> = {
  complete: "Descarga completada",
  offline: "Sin conexión; se conserva el trabajo local",
  retry_waiting: "Servicio no disponible; puedes reintentar",
  access_denied: "Acceso denegado",
  recovery_required: "Se requiere recuperar la vista local",
  failed: "Servicio no disponible; puedes reintentar",
};

export const actionLabel: Record<string, string> = {
  CreateAppointment: "Crear cita",
  RescheduleAppointment: "Reprogramar cita",
  CancelAppointment: "Cancelar cita",
  ConfirmAppointment: "Confirmar cita",
  CheckInAppointment: "Registrar llegada",
  StartAppointmentConsultation: "Iniciar consulta",
  CheckOutAppointment: "Finalizar y avisar a recepción",
  CompleteAppointment: "Registrar atención",
  MarkAppointmentNoShow: "Registrar ausencia",
  MarkNoShow: "Registrar ausencia",
  RegisterPatient: "Registrar paciente",
  UpdatePatientProfile: "Editar perfil",
  SetPatientProfileStatus: "Cambiar estado de ficha",
  AddPatientIdentifier: "Añadir documento",
  CreateContactPerson: "Registrar contacto",
  CreatePatientContactRelationship: "Vincular responsable",
  SetServicePrice: "Actualizar precio de servicio",
  SetServiceOfferPrice: "Actualizar precio de oferta",
  RemoveServiceOfferPrice: "Quitar precio de oferta",
  CreatePatientCharge: "Crear borrador de cargo",
  UpdatePatientCharge: "Editar borrador de cargo",
  IssuePatientCharge: "Emitir cargo",
  CancelPatientCharge: "Cancelar cargo",
  SetMemberBillingPermissions: "Actualizar permisos de facturación",
  CreateInventoryLocation: "Crear ubicación de inventario",
  UpdateInventoryLocation: "Editar ubicación de inventario",
  SetInventoryLocationStatus: "Cambiar estado de ubicación",
  CreateInventorySupplier: "Crear proveedor de inventario",
  UpdateInventorySupplier: "Editar proveedor de inventario",
  SetInventorySupplierStatus: "Cambiar estado de proveedor",
  CreateInventoryItem: "Crear artículo de inventario",
  UpdateInventoryItem: "Editar artículo de inventario",
  SetInventoryItemStatus: "Archivar o reactivar artículo",
  ApplyInventoryTemplate: "Cargar plantilla inicial de inventario",
  RecordInventoryUsage: "Registrar uso en consulta (-1)",
  RecordInventoryWaste: "Registrar merma de inventario",
  RecordInventoryRestockIn: "Registrar ingreso de stock",
  SetInventoryBatchQuarantine: "Cambiar cuarentena de lote",
  SubmitInventoryCycleCount: "Guardar conteo rápido",
  UpdateInventoryInstrumentStatus: "Actualizar estado de instrumental",
  CreateInventoryRestockOrder: "Crear orden de reposición",
  UpdateInventoryRestockOrder: "Editar orden de reposición",
  MarkInventoryRestockOrderSent: "Marcar orden como enviada",
  ReceiveInventoryRestockOrder: "Recibir orden de reposición",
  CancelInventoryRestockOrder: "Cancelar orden de reposición",
};

export const entityLabel: Record<string, string> = {
  appointment: "Cita",
  patient_profile: "Ficha de paciente",
  patient_identifier: "Documento",
  contact_person: "Contacto",
  patient_contact_relationship: "Vínculo",
  service: "Servicio",
  service_price: "Precio de servicio",
  service_offer_price: "Precio de oferta",
  service_offer: "Oferta",
  billing_charge: "Cargo de paciente",
  billing_payment: "Pago de paciente",
  schedule_rule: "Horario",
  inventory_item: "Artículo de inventario",
  inventory_location: "Ubicación de inventario",
  inventory_supplier: "Proveedor de inventario",
  inventory_batch: "Lote de inventario",
  inventory_restock_order: "Orden de reposición",
  inventory_movement: "Movimiento Kardex",
};

/** Solo estos estados requieren una decisión del personal; pendiente,
 * enviando, reintento y resultado desconocido siguen su recuperación
 * automática sin mostrarse en Por revisar. */
export function needsIntervention(status: string): boolean {
  return status === "conflict" || status === "rejected" || status === "review_required";
}

/** Ruta local de una revisión según su entidad y clave; null cuando no hay
 * ruta específica (la salida segura será su sección o Ayuda). No inventa
 * enlaces para entidades sin recorrido contratado. */
export function reviewRoute(entityType: string, entityKey: unknown): string | null {
  if (entityType === "service_offer_price" || entityType === "service_price") {
    return "/configuracion/servicios";
  }
  const key = typeof entityKey === "string" && entityKey !== ""
    ? entityKey
    : typeof entityKey === "object" && entityKey !== null
      ? ("appointmentId" in entityKey && typeof (entityKey as { appointmentId: unknown }).appointmentId === "string"
          ? (entityKey as { appointmentId: string }).appointmentId
          : "patientId" in entityKey && typeof (entityKey as { patientId: unknown }).patientId === "string"
            ? (entityKey as { patientId: string }).patientId
            : null)
      : null;
  if (key === null) return null;
  if (entityType === "appointment") return `/cita/${key}`;
  if (entityType === "patient_profile") return `/paciente/${key}`;
  if (entityType === "inventory_item") return `/inventario/articulo/${key}`;
  if (entityType === "inventory_restock_order") return "/inventario/reposicion";
  if (
    entityType === "inventory_location" ||
    entityType === "inventory_supplier" ||
    entityType === "inventory_batch"
  ) {
    return "/inventario";
  }
  if (entityType === "billing_charge" || entityType === "billing_payment") {
    return "/facturacion";
  }
  return null;
}
