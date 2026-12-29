import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { DownloadSimple, FileCsv, FileJs, Info, Lock } from "@phosphor-icons/react";
import Select from "../../components/primitives/Select";
import { getAccountView, type AccountScreen } from "../../shared/api/account";
import { formatApiError } from "../../shared/api/errors";
import {
  exportOriginLabel,
  exportPatientClinicalJson,
  exportPatientsCsv,
  triggerTextFileDownload,
  type ExportPatientClinicalJsonOutput,
  type ExportPatientsCsvOutput,
} from "../../shared/api/exports";
import {
  listPatients,
  visibleOf,
  type EntityRow,
  type ProfileState,
} from "../../shared/api/patients";
import { formatPatientDisplayName } from "../../shared/ui/format";
import NoActiveAccountState, { isNoActiveAccountError } from "./NoActiveAccountState";

/** T13 · Centro de Respaldo y Exportación portable (`owner`-only, CSV y JSON online/offline). */
export default function ExportSettingsPage() {
  const [screen, setScreen] = useState<AccountScreen | null>(null);
  const [loading, setLoading] = useState(true);
  const [noSession, setNoSession] = useState(false);
  const [accessError, setAccessError] = useState<string | null>(null);
  const [patients, setPatients] = useState<EntityRow<ProfileState>[]>([]);
  const [patientsTruncated, setPatientsTruncated] = useState(false);
  const [patientsError, setPatientsError] = useState<string | null>(null);
  const [patientFilter, setPatientFilter] = useState("");
  const [selectedPatientId, setSelectedPatientId] = useState("");
  const [includeErrors, setIncludeErrors] = useState(false);

  const [csvBusy, setCsvBusy] = useState(false);
  const [csvResult, setCsvResult] = useState<ExportPatientsCsvOutput | null>(null);
  const [csvError, setCsvError] = useState<string | null>(null);

  const [jsonBusy, setJsonBusy] = useState(false);
  const [jsonResult, setJsonResult] = useState<ExportPatientClinicalJsonOutput | null>(null);
  const [jsonError, setJsonError] = useState<string | null>(null);

  const filterId = useId();
  const patientSelectId = useId();
  const includeErrId = useId();
  const loadGenRef = useRef(0);
  const mountedRef = useRef(true);
  const csvBusyRef = useRef(false);
  const jsonBusyRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    const gen = ++loadGenRef.current;
    const isStale = () => !mountedRef.current || gen !== loadGenRef.current;
    setLoading(true);
    setNoSession(false);
    setAccessError(null);
    setPatientsTruncated(false);
    try {
      const view = await getAccountView();
      if (isStale()) return;
      setScreen(view);
      if (view.viewerRole === "owner") {
        setPatientsError(null);
        try {
          const allItems: EntityRow<ProfileState>[] = [];
          let pageNum = 1;
          let expectedTotal = Infinity;
          while (pageNum <= 20 && allItems.length < expectedTotal) {
            const page = await listPatients({ page: pageNum, shows: 500 });
            if (isStale()) return;
            expectedTotal = page.total;
            if (page.items.length === 0) break;
            allItems.push(...page.items);
            if (page.items.length < 500) break;
            pageNum += 1;
          }
          if (isStale()) return;
          setPatients(allItems);
          setPatientsTruncated(Number.isFinite(expectedTotal) && expectedTotal > allItems.length);
        } catch (patientErr: unknown) {
          if (isStale()) return;
          setPatients([]);
          setPatientsTruncated(false);
          setPatientsError(formatApiError(patientErr, "No se pudo cargar el directorio."));
        }
      } else {
        setPatients([]);
        setPatientsTruncated(false);
        setPatientsError(null);
      }
    } catch (err: unknown) {
      if (isStale()) return;
      if (isNoActiveAccountError(err)) {
        setNoSession(true);
      } else {
        setAccessError(formatApiError(err, "No se pudo verificar el acceso a esta sección."));
      }
    } finally {
      if (!isStale()) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const patientOptions = useMemo(() => {
    const query = patientFilter.trim().toLocaleLowerCase("es");
    return patients
      .map((row) => visibleOf(row))
      .filter((p): p is ProfileState => p !== null)
      .filter((p) => {
        if (!query) return true;
        const name = (p.fullName ?? "").toLocaleLowerCase("es");
        const mrn = (p.medicalRecordNumber ?? "").toLocaleLowerCase("es");
        return name.includes(query) || mrn.includes(query) || p.patientId.toLowerCase().includes(query);
      })
      .sort((a, b) => (a.fullName ?? "").localeCompare(b.fullName ?? "", "es"));
  }, [patients, patientFilter]);

  const selectedIsVisible = useMemo(
    () =>
      Boolean(selectedPatientId) &&
      patientOptions.some((patient) => patient.patientId === selectedPatientId),
    [patientOptions, selectedPatientId],
  );

  useEffect(() => {
    if (selectedPatientId && !selectedIsVisible) {
      setSelectedPatientId("");
    }
  }, [selectedPatientId, selectedIsVisible]);

  async function handleExportCsv() {
    if (csvBusyRef.current) return;
    csvBusyRef.current = true;
    setCsvBusy(true);
    setCsvError(null);
    try {
      const output = await exportPatientsCsv();
      if (!mountedRef.current) return;
      triggerTextFileDownload(output.filename, output.content, "text/csv;charset=utf-8");
      setCsvResult(output);
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      setCsvError(formatApiError(err, "No se pudo exportar el directorio en CSV."));
    } finally {
      csvBusyRef.current = false;
      if (mountedRef.current) setCsvBusy(false);
    }
  }

  async function handleExportJson() {
    if (jsonBusyRef.current || !selectedIsVisible) return;
    jsonBusyRef.current = true;
    setJsonBusy(true);
    setJsonError(null);
    try {
      const output = await exportPatientClinicalJson({
        patientId: selectedPatientId,
        includeEnteredInError: includeErrors,
      });
      if (!mountedRef.current) return;
      triggerTextFileDownload(output.filename, output.content, "application/json;charset=utf-8");
      setJsonResult(output);
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      setJsonError(formatApiError(err, "No se pudo exportar el expediente en JSON."));
    } finally {
      jsonBusyRef.current = false;
      if (mountedRef.current) setJsonBusy(false);
    }
  }

  if (noSession) {
    return <NoActiveAccountState />;
  }

  if (loading) {
    return (
      <p className="muted" role="status">
        Cargando opciones de respaldo y exportación…
      </p>
    );
  }

  if (accessError) {
    return (
      <section className="settings-panel">
        <div className="settings-block-head">
          <div className="settings-block-head-copy">
            <h1 className="page-heading">Respaldo y exportación</h1>
            <p role="alert">{accessError}</p>
          </div>
          <button type="button" className="btn" onClick={() => void load()}>
            Reintentar
          </button>
        </div>
      </section>
    );
  }

  if (screen?.viewerRole !== "owner") {
    return (
      <section className="settings-panel">
        <div className="settings-block-head">
          <div className="settings-block-head-copy">
            <h1 className="page-heading">Respaldo y exportación</h1>
            <p className="settings-inline-heading" role="alert">
              <Lock size={14} aria-hidden="true" /> Esta sección está reservada al propietario de la cuenta.
            </p>
          </div>
        </div>
      </section>
    );
  }

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-heading">Respaldo y exportación</h1>
          <p className="muted">
            Descarga copias portables de los datos de esta cuenta. Funciona con conexión desde la API o sin conexión usando los datos guardados en este equipo.
          </p>
        </div>
      </div>

      <div className="settings-stack">
        <section className="settings-panel" aria-labelledby="export-csv-heading">
          <div className="settings-block-head">
            <div className="settings-block-head-copy">
              <h2 id="export-csv-heading" className="settings-inline-heading">
                <FileCsv size={18} aria-hidden="true" /> Directorio de pacientes (CSV)
              </h2>
              <p>
                Incluye identificación administrativa, teléfono, domicilio, estado e identificadores de los pacientes de la cuenta activa. Aplica neutralización automática contra fórmulas de hoja de cálculo.
              </p>
            </div>
            <button
              type="button"
              className="btn btn--primary"
              disabled={csvBusy}
              onClick={() => void handleExportCsv()}
            >
              <DownloadSimple size={16} aria-hidden="true" />
              {csvBusy ? "Generando CSV…" : "Descargar directorio (CSV)"}
            </button>
          </div>
          {csvError && (
            <p className="field-error small" role="alert">
              {csvError}
            </p>
          )}
          {csvResult && (
            <p className="notice small" role="status">
              <span>
                Archivo <strong className="tabular">{csvResult.filename}</strong> descargado (
                <span className="tabular">{csvResult.rowCount}</span>{" "}
                {csvResult.rowCount === 1 ? "paciente" : "pacientes"}).{" "}
                {exportOriginLabel(csvResult.origin)}.
              </span>
            </p>
          )}
        </section>

        <section className="settings-panel" aria-labelledby="export-json-heading">
          <div className="settings-block-head">
            <div className="settings-block-head-copy">
              <h2 id="export-json-heading" className="settings-inline-heading">
                <FileJs size={18} aria-hidden="true" /> Expediente clínico por paciente (JSON)
              </h2>
              <p>
                Genera un archivo JSON estructurado con datos del paciente, consultas, diagnósticos, adendas, mediciones, antecedentes, documentos clínicos y registros de especialidad.
              </p>
            </div>
          </div>

          <div className="notice small" role="status">
            <Info size={16} aria-hidden="true" />
            <span>
              <strong>Nota sobre archivos adjuntos:</strong> los archivos adjuntos binarios (estudios, imágenes y PDF emitidos) se respaldan aparte. El JSON incluye únicamente sus metadatos y rutas de referencia.
            </span>
          </div>

          {patientsError && (
            <p className="field-error small" role="alert">
              No se pudo cargar el listado de pacientes: {patientsError}
            </p>
          )}
          {patientsTruncated && (
            <div className="notice small" role="status">
              <Info size={16} aria-hidden="true" />
              <span>
                Mostrando los primeros <strong className="tabular">{patients.length}</strong>{" "}
                pacientes en este selector. Si el expediente buscado no aparece aquí, búscalo en el
                directorio de Pacientes o descarga el directorio completo en CSV.
              </span>
            </div>
          )}

          <div className="settings-grid-2">
            <label className="field" htmlFor={filterId}>
              <span>Filtrar pacientes</span>
              <input
                id={filterId}
                type="search"
                value={patientFilter}
                placeholder="Buscar por nombre o N° de historia…"
                onChange={(e) => setPatientFilter(e.target.value)}
              />
            </label>
            <label className="field" htmlFor={patientSelectId}>
              <span>Paciente a exportar</span>
              <Select
                id={patientSelectId}
                value={selectedIsVisible ? selectedPatientId : ""}
                onChange={(e) => setSelectedPatientId(e.target.value)}
              >
                <option value="">Selecciona un paciente…</option>
                {patientOptions.map((patient) => (
                  <option key={patient.patientId} value={patient.patientId}>
                    {formatPatientDisplayName(patient.fullName)}
                    {patient.medicalRecordNumber ? ` · ${patient.medicalRecordNumber}` : ""}
                  </option>
                ))}
              </Select>
            </label>
          </div>
          {!patientsError && patientOptions.length === 0 && (
            <p className="small muted" role="status">
              {patients.length === 0
                ? "Todavía no hay pacientes registrados en esta cuenta."
                : "No hay pacientes que coincidan con el filtro aplicado."}
            </p>
          )}

          <label className="settings-check-row" htmlFor={includeErrId}>
            <input
              id={includeErrId}
              type="checkbox"
              checked={includeErrors}
              onChange={(e) => setIncludeErrors(e.target.checked)}
            />
            <span>Incluir registros anulados por error</span>
          </label>

          <div className="settings-form-footer">
            <p className="muted">
              No mezcla información de otras cuentas. Recomendado guardar el archivo en un medio cifrado y de acceso restringido.
            </p>
            <button
              type="button"
              className="btn btn--primary"
              disabled={jsonBusy || !selectedIsVisible}
              onClick={() => void handleExportJson()}
            >
              <DownloadSimple size={16} aria-hidden="true" />
              {jsonBusy ? "Generando JSON…" : "Descargar expediente (JSON)"}
            </button>
          </div>

          {jsonError && (
            <p className="field-error small" role="alert">
              {jsonError}
            </p>
          )}
          {jsonResult && (
            <p className="notice small" role="status">
              <span>
                Archivo <strong className="tabular">{jsonResult.filename}</strong> descargado (
                <span className="tabular">{jsonResult.counts.encounters}</span> atenciones,{" "}
                <span className="tabular">{jsonResult.counts.diagnoses}</span> diagnósticos,{" "}
                <span className="tabular">{jsonResult.counts.addenda}</span> adendas,{" "}
                <span className="tabular">{jsonResult.counts.documents}</span> documentos,{" "}
                <span className="tabular">{jsonResult.counts.attachments}</span> referencias a adjuntos).{" "}
                {exportOriginLabel(jsonResult.origin)}.
              </span>
            </p>
          )}
        </section>
      </div>
    </>
  );
}
