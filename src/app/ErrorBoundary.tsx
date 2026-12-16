import { Component, type ErrorInfo, type ReactNode } from "react";
import { isRouteErrorResponse, useNavigate, useRouteError } from "react-router-dom";
import { ArrowClockwise, CalendarBlank, WarningCircle } from "@phosphor-icons/react";

interface BoundaryProps {
  children: ReactNode;
}

interface BoundaryState {
  hasError: boolean;
}

function ErrorFallbackCard({
  title,
  detail,
  onRetry,
  onGoAgenda,
}: {
  title: string;
  detail: string;
  onRetry: () => void;
  onGoAgenda: () => void;
}) {
  return (
    <div className="state-block" role="alert">
      <WarningCircle size={28} aria-hidden="true" />
      <h2>{title}</h2>
      <p className="muted">{detail}</p>
      <div className="toolbar">
        <button type="button" className="btn btn--primary" onClick={onRetry}>
          <ArrowClockwise size={16} aria-hidden="true" />
          Reintentar
        </button>
        <button type="button" className="btn" onClick={onGoAgenda}>
          <CalendarBlank size={16} aria-hidden="true" />
          Ir a Agenda
        </button>
      </div>
    </div>
  );
}

/** Captura errores síncronos de renderizado en toda la aplicación. */
export class ErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { hasError: false };

  static getDerivedStateFromError(): BoundaryState {
    return { hasError: true };
  }

  componentDidCatch(_error: unknown, _info: ErrorInfo) {
    // Mantiene aislamiento sin exponer detalles técnicos crudos en la interfaz.
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="page-container">
          <ErrorFallbackCard
            title="Ocurrió un error inesperado en esta vista"
            detail="Los datos guardados localmente permanecen seguros. Puedes recargar la vista o volver a la agenda."
            onRetry={() => this.setState({ hasError: false })}
            onGoAgenda={() => {
              this.setState({ hasError: false });
              window.location.hash = "#/agenda";
              window.location.reload();
            }}
          />
        </main>
      );
    }
    return this.props.children;
  }
}

/** Captura errores de renderizado y carga dentro de las rutas de React Router. */
export function RouteErrorBoundary() {
  const error = useRouteError();
  const navigate = useNavigate();

  const title = isRouteErrorResponse(error)
    ? `No se pudo abrir la vista (${error.status})`
    : "Ocurrió un error inesperado al mostrar esta sección";

  const detail =
    "Los registros locales siguen intactos. Intenta recargar la vista o regresar a la agenda.";

  return (
    <ErrorFallbackCard
      title={title}
      detail={detail}
      onRetry={() => window.location.reload()}
      onGoAgenda={() => void navigate("/agenda", { replace: true })}
    />
  );
}
