import { lazy, useEffect } from "react";
import { createHashRouter, Navigate, RouterProvider } from "react-router-dom";
import { installUserInvalidAriaSync } from "./shared/ui/syncUserInvalidAria";
import AuthGate from "./features/identity/AuthGate";
import { RouteErrorBoundary } from "./app/ErrorBoundary";
import "./App.css";

const AgendaPage = lazy(() => import("./features/appointments/AgendaPage"));
const AppointmentPage = lazy(() => import("./features/appointments/AppointmentPage"));
const AppointmentEditorPage = lazy(() => import("./features/appointments/AppointmentEditorPage"));
const ReschedulePage = lazy(() => import("./features/appointments/ReschedulePage"));
const SyncReviewPage = lazy(() => import("./features/sync/SyncReviewPage"));
const AccessPage = lazy(() => import("./features/identity/AccessPage"));
const RegistrationWizard = lazy(() => import("./features/identity/RegistrationWizard"));
const DiagnosticsPage = lazy(() => import("./features/diagnostics/DiagnosticsPage"));
const SettingsLayout = lazy(() => import("./features/settings/SettingsLayout"));
const AccountSettingsPage = lazy(() => import("./features/settings/AccountSettingsPage"));
const ServicesPage = lazy(() => import("./features/services/ServicesPage"));
const ScheduleSettingsPage = lazy(() => import("./features/scheduling/ScheduleSettingsPage"));
const PatientsPage = lazy(() => import("./features/patients/PatientsPage"));
const PatientEditorPage = lazy(() => import("./features/patients/PatientEditorPage"));
const PatientRecordPage = lazy(() => import("./features/patients/PatientRecordPage"));
const ClinicalRecordPage = lazy(() => import("./features/clinical/ClinicalRecordPage"));
const ClinicalConsultationWorkspace = lazy(() => import("./features/clinical/ClinicalConsultationWorkspace"));
const ClinicalEditorPage = lazy(() => import("./features/clinical/ClinicalEditorPage"));
const TeamClinicalSettingsPage = lazy(() => import("./features/settings/TeamClinicalSettingsPage"));
const ClinicalTemplateSettingsPage = lazy(() => import("./features/settings/ClinicalTemplateSettingsPage"));
const DevicesSettingsPage = lazy(() => import("./features/settings/DevicesSettingsPage"));
const ExportSettingsPage = lazy(() => import("./features/settings/ExportSettingsPage"));
const AuditLogSettingsPage = lazy(() => import("./features/settings/AuditLogSettingsPage"));
const SubscriptionSettingsPage = lazy(() => import("./features/settings/SubscriptionSettingsPage"));
const AiSettingsPage = lazy(() => import("./features/settings/AiSettingsPage"));
const VademecumMonographPage = lazy(() => import("./features/vademecum/VademecumMonographPage"));
const VademecumPage = lazy(() => import("./features/vademecum/VademecumPage"));
const VademecumProductPage = lazy(() => import("./features/vademecum/VademecumProductPage"));
const InventoryPage = lazy(() => import("./features/inventory/InventoryPage"));
const InventoryItemDetailPage = lazy(() => import("./features/inventory/InventoryItemDetailPage"));
const InventoryCycleCountPage = lazy(() => import("./features/inventory/InventoryCycleCountPage"));
const InventoryRestockPage = lazy(() => import("./features/inventory/InventoryRestockPage"));
const BillingPage = lazy(() => import("./features/billing/BillingPage"));
const AnalyticsPage = lazy(() => import("./features/analytics/AnalyticsPage"));
const DevelopmentPage = import.meta.env.DEV
  ? lazy(() => import("./app/DevelopmentPage"))
  : null;

// createHashRouter (data router) habilita la API oficial de bloqueo de
// navegación useBlocker para la protección de cambios sin guardar del editor.
// https://reactrouter.com/api/routers/createHashRouter
const router = createHashRouter([
  {
    element: <AuthGate />,
    errorElement: <RouteErrorBoundary />,
    children: [
      {
        errorElement: <RouteErrorBoundary />,
        children: [
          { index: true, element: <Navigate to="/agenda" replace /> },
          { path: "/agenda", element: <AgendaPage /> },
          { path: "/pacientes", element: <PatientsPage /> },
          { path: "/pacientes/nueva", element: <Navigate to="/pacientes?registrar=1" replace /> },
          { path: "/paciente/:patientId/editar", element: <PatientEditorPage /> },
          { path: "/paciente/:patientId/clinica", element: <ClinicalRecordPage /> },
          { path: "/paciente/:patientId/clinica/consulta/nueva", element: <ClinicalConsultationWorkspace /> },
          { path: "/paciente/:patientId/clinica/consulta/:encounterId", element: <ClinicalConsultationWorkspace /> },
          { path: "/paciente/:patientId/clinica/:section/nuevo", element: <ClinicalEditorPage /> },
          { path: "/paciente/:patientId/clinica/:section/:entityId/editar", element: <ClinicalEditorPage /> },
          { path: "/paciente/:patientId", element: <PatientRecordPage /> },
          { path: "/cita/nueva", element: <AppointmentEditorPage /> },
          { path: "/cita/:appointmentId/reprogramar", element: <ReschedulePage /> },
          { path: "/cita/:appointmentId", element: <AppointmentPage /> },
          { path: "/vademecum", element: <VademecumPage /> },
          { path: "/vademecum/monografia/:monographId", element: <VademecumMonographPage /> },
          { path: "/vademecum/producto", element: <VademecumProductPage /> },
          { path: "/inventario", element: <InventoryPage /> },
          { path: "/inventario/conteo", element: <InventoryCycleCountPage /> },
          { path: "/inventario/reposicion", element: <InventoryRestockPage /> },
          { path: "/inventario/articulo/:itemId", element: <InventoryItemDetailPage /> },
          { path: "/facturacion", element: <BillingPage /> },
          { path: "/analitica", element: <AnalyticsPage /> },
          { path: "/cambios", element: <SyncReviewPage /> },
          { path: "/acceso", element: <AccessPage /> },
          { path: "/registro", element: <RegistrationWizard /> },
          { path: "/diagnostico", element: <DiagnosticsPage /> },
          {
            path: "/configuracion",
            element: <SettingsLayout />,
            children: [
              { index: true, element: <Navigate to="/configuracion/cuenta" replace /> },
              { path: "cuenta", element: <AccountSettingsPage /> },
              { path: "servicios", element: <ServicesPage /> },
              { path: "horarios", element: <ScheduleSettingsPage /> },
              { path: "comunicaciones", element: <Navigate to="/configuracion/cuenta#comunicaciones" replace /> },
              { path: "permisos-clinicos", element: <TeamClinicalSettingsPage /> },
              { path: "dispositivos", element: <DevicesSettingsPage /> },
              { path: "plantillas", element: <ClinicalTemplateSettingsPage /> },
              { path: "exportacion", element: <ExportSettingsPage /> },
              { path: "auditoria", element: <AuditLogSettingsPage /> },
              { path: "suscripcion", element: <SubscriptionSettingsPage /> },
              { path: "inteligencia-artificial", element: <AiSettingsPage /> },
            ],
          },
          ...(DevelopmentPage
            ? [{ path: "/desarrollo", element: <DevelopmentPage /> }]
            : []),
          { path: "*", element: <Navigate to="/agenda" replace /> },
        ],
      },
    ],
  },
]);

export default function App() {
  useEffect(() => installUserInvalidAriaSync(), []);
  return <RouterProvider router={router} />;
}
