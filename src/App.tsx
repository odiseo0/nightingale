import { useEffect } from "react";
import { createHashRouter, Navigate, RouterProvider } from "react-router-dom";
import { installUserInvalidAriaSync } from "./shared/ui/syncUserInvalidAria";
import AppLayout from "./app/AppLayout";
import DevelopmentPage from "./app/DevelopmentPage";
import { RouteErrorBoundary } from "./app/ErrorBoundary";
import AgendaPage from "./features/appointments/AgendaPage";
import AppointmentPage from "./features/appointments/AppointmentPage";
import AppointmentEditorPage from "./features/appointments/AppointmentEditorPage";
import ReschedulePage from "./features/appointments/ReschedulePage";
import SyncReviewPage from "./features/sync/SyncReviewPage";
import AccessPage from "./features/identity/AccessPage";
import DiagnosticsPage from "./features/diagnostics/DiagnosticsPage";
import SettingsLayout from "./features/settings/SettingsLayout";
import AccountSettingsPage from "./features/settings/AccountSettingsPage";
import ServicesPage from "./features/services/ServicesPage";
import ScheduleSettingsPage from "./features/scheduling/ScheduleSettingsPage";
import PatientsPage from "./features/patients/PatientsPage";
import PatientEditorPage from "./features/patients/PatientEditorPage";
import PatientRecordPage from "./features/patients/PatientRecordPage";
import ClinicalRecordPage from "./features/clinical/ClinicalRecordPage";
import ClinicalEditorPage from "./features/clinical/ClinicalEditorPage";
import TeamClinicalSettingsPage from "./features/settings/TeamClinicalSettingsPage";
import ClinicalTemplateSettingsPage from "./features/settings/ClinicalTemplateSettingsPage";
import CommunicationsSettingsPage from "./features/settings/CommunicationsSettingsPage";
import DevicesSettingsPage from "./features/settings/DevicesSettingsPage";
import VademecumMonographPage from "./features/vademecum/VademecumMonographPage";
import VademecumPage from "./features/vademecum/VademecumPage";
import VademecumProductPage from "./features/vademecum/VademecumProductPage";
import InventoryPage from "./features/inventory/InventoryPage";
import InventoryItemDetailPage from "./features/inventory/InventoryItemDetailPage";
import InventoryCycleCountPage from "./features/inventory/InventoryCycleCountPage";
import InventoryRestockPage from "./features/inventory/InventoryRestockPage";
import "./App.css";

// createHashRouter (data router) habilita la API oficial de bloqueo de
// navegación useBlocker para la protección de cambios sin guardar del editor.
// https://reactrouter.com/api/routers/createHashRouter
const router = createHashRouter([
  {
    element: <AppLayout />,
    errorElement: <RouteErrorBoundary />,
    children: [
      {
        errorElement: <RouteErrorBoundary />,
        children: [
          { index: true, element: <Navigate to="/agenda" replace /> },
          { path: "/agenda", element: <AgendaPage /> },
          { path: "/pacientes", element: <PatientsPage /> },
          { path: "/pacientes/nueva", element: <PatientEditorPage /> },
          { path: "/paciente/:patientId/editar", element: <PatientEditorPage /> },
          { path: "/paciente/:patientId/clinica", element: <ClinicalRecordPage /> },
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
          { path: "/cambios", element: <SyncReviewPage /> },
          { path: "/acceso", element: <AccessPage /> },
          { path: "/diagnostico", element: <DiagnosticsPage /> },
          {
            path: "/configuracion",
            element: <SettingsLayout />,
            children: [
              { index: true, element: <Navigate to="/configuracion/cuenta" replace /> },
              { path: "cuenta", element: <AccountSettingsPage /> },
              { path: "servicios", element: <ServicesPage /> },
              { path: "horarios", element: <ScheduleSettingsPage /> },
              { path: "comunicaciones", element: <CommunicationsSettingsPage /> },
              { path: "permisos-clinicos", element: <TeamClinicalSettingsPage /> },
              { path: "dispositivos", element: <DevicesSettingsPage /> },
              { path: "plantillas", element: <ClinicalTemplateSettingsPage /> },
            ],
          },
          { path: "/desarrollo", element: <DevelopmentPage /> },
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
