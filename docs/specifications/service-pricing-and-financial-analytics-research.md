# Investigación y Descubrimiento: Precios de Servicios, Facturación y Analítica Financiera del Consultorio

**Fecha:** 2026-12-16  
**Estado:** Investigación y descubrimiento (referencia documental; no autoriza código, migraciones ni cambios de contrato).  
**Ámbito:** Repositorios `nightingale-api` y `nightingale` (escritorio).

---

## 1. Contexto y alcance aclarado

Durante el descubrimiento del 2026-12-16 se aclaró el enfoque inicial deseado para la gestión de precios de servicios:

- **Enfoque simple para precios de consulta:** lo que el médico configura en su catálogo es el **precio de venta al paciente** por cada consulta o servicio ofrecido (lo que paga el paciente), **no** una estructura de costos internos por atender.
- **Puente futuro con Inventario y gastos del consultorio:** la investigación sobre costos de insumos, gastos fijos, márgenes y economía unitaria se conserva documentada en este archivo como **referencia futura**, con miras a correlacionarla más adelante con el próximo **módulo de inventario del consultorio** (hisopos, guantes, escalpelos, bisturíes y demás consumibles clínicos).

---

## 2. Estado actual en el código

### 2.1 Backend (`nightingale-api`): precios y facturación administrativa implementados

El plan `tasks/P-20261117-03-patient-billing/plan.md` figura como **Completed** (sobre la especificación `docs/patient-billing.md` y las decisiones `D16` y `D25–D28` de `docs/decisions.md`). En el código del servidor ya existen:

- **Precios configurables en el catálogo de servicios (`src/api/services/` y `src/api/billing/domain/pricing.py`):**
  - `ServicePrice` (`src/api/services/repository/models.py`): precio base definido por el profesional (`amount` `Numeric(12, 2)`, `currency`).
  - `ServiceOfferPrice` (`src/api/services/repository/models.py`): ajuste de precio por cuenta/oferta.
  - `resolve_price` (`src/api/billing/domain/pricing.py`): el precio de oferta sustituye al precio base cuando existe (`source: "offer" | "base"`). La ausencia de fila (`None`) significa «sin precio definido», mientras que `0.00` es un precio válido (servicio gratuito).
  - Monedas admitidas: `USD` y `VES` con decimal exacto (nunca punto flotante binario).
  - Acciones y proyecciones de sincronización ya expuestas (`src/api/sync/domain/operations.py`, `src/api/services/application/snapshot_cases.py`): `SetServicePrice`, `SetServiceOfferPrice`, `RemoveServiceOfferPrice`, y proyecciones `service_price` y `service_offer_price`.
- **Ciclo completo de cargos, reportes y pagos (`src/api/billing/repository/models.py`):**
  - `PatientCharge`: estados `draft`, `issued` y `cancelled`, con instantánea inmutable de `description`, `amount`, `currency` y `price_source` (`offer | base | manual`). Puede vincularse a cita (`appointment_id`), atención (`encounter_id`) o existir como cargo libre por paciente. Nunca se genera automáticamente al crear, completar o cancelar citas o atenciones.
  - `BillingExchangeRate`: registro diario de tasa BCV (`rate_ves_per_usd`, `rate_date`, `source`) por cuenta para convertir pagos en `VES` sobre cargos en `USD` sin revalorizar historia.
  - `PatientBillingGrant`, `PatientPaymentReport` y `PatientPaymentEvidence`: acceso limitado por enlace para que el paciente consulte el cargo y envíe reporte de pago con captura (`image/jpeg`, `image/png`, `application/pdf`, máx. 5 MB).
  - `BillingReview`, `PatientPayment` y `PaymentReceipt`: aprobación o rechazo humano por asistente autorizada, soporte de pagos parciales sin exceder el saldo vigente, pagos directos en consultorio (`origin = 'staff_entry'`), anulaciones trazadas con motivo y comprobante PDF administrativo no fiscal.
  - Permisos financieros independientes de los clínicos (`D27`): `billing_read`, `billing_charges` y `billing_review` (el propietario tiene acceso completo; las asistentes parten sin acceso financiero por defecto).
  - Acciones y proyecciones sync de cargos y pagos: `CreatePatientCharge`, `UpdatePatientCharge`, `IssuePatientCharge`, `CancelPatientCharge`, `SetMemberBillingPermissions`, `billing_charge` y `billing_payment`.
- **Primer panel operativo de facturación (`src/api/billing/application/metrics_cases.py`, `src/api/billing/infrastructure/metrics_api.py`):**
  - Endpoint `GET /v1/accounts/{account_id}/billing/metrics` (`getBillingMetrics`, esquema `BillingMetricsResponse`).
  - Entrega 7 indicadores separados por moneda (`USD` y `VES`, sin sumarlos ni revalorizarlos):
    1. `charged` (total cargado, por `issueDate`)
    2. `collected` (total cobrado, por `approvalDate`)
    3. `outstanding` (saldo pendiente)
    4. `pending_review` (reportes pendientes de revisión)
    5. `partially_paid` (cargos con pago parcial)
    6. `paid_charges` (cargos pagados en su totalidad)
    7. `annulments` (anulaciones)

### 2.2 Escritorio (`nightingale`): aún pendiente de consumir precios y facturación

- Los contratos exportados en `docs/contracts/api-v1/` (`openapi.json`, `capabilities.json`, `accepted-operations.schema.json`) ya incluyen `SetServicePrice`, `billing_charge` y `getBillingMetrics`.
- Sin embargo, como registra `docs/master-plan.md`, facturación aún está fuera del alcance implementado en el cliente de escritorio:
  - El módulo Rust de servicios (`src-tauri/src/components/services/domain.rs`) y la migración `src-tauri/migrations/0006_services.sql` solo modelan `name`, `default_duration_minutes`, `duration_minutes_override` y `status`.
  - La interfaz React (`src/features/services/ServicesPage.tsx`) permite gestionar nombre, duración y estado activo/inactivo, pero no tiene configuración de precio/moneda.
  - No existe componente `billing` en `src-tauri/src/components/` ni vistas de cargos, caja o analítica financiera en `src/features/`.

### 2.3 Brecha actual en `analytics` y costos/gastos

1. **Analítica financiera y operativa en `analytics`:** `src/api/analytics/application/etl_cases.py` (`run_etl`, `rebuild_analytics`) hoy solo proyecta mediciones clínicas (`patient_measurement` y curvas OMS), sin ETL ni tableros para rendimiento financiero, agenda o productividad del consultorio.
2. **Costos, insumos y gastos operativos:** no existen aún tablas ni campos para costos directos de insumos por servicio, gastos fijos del consultorio ni inventario de consumibles.

---

## 3. Investigación de mercado y mejores prácticas en consultorios médicos

### 3.1 Precios y tabuladores de servicios

- **Catálogo vs. instantánea histórica:** los sistemas médicos maduros (incluidos referentes regionales como **Nimbo**, **HuliPractice**, **Medilink**, **Doctoralia**, **Doctocliq** y **AgendaPro**) separan el tabulador vigente del monto efectivamente cobrado en cada visita. Editar el precio del catálogo solo afecta cotizaciones y cargos futuros, manteniendo intactos los cargos ya emitidos. *(Ya resuelto en `nightingale-api`.)*
- **Configuración por tipo de servicio:** diferenciar consulta de primera vez, consulta subsecuente/control, telemedicina o procedimientos por duración y tarifa, permitiendo ajustes por cuenta/sede o excepciones autorizadas en el cargo.
- **Criterios prácticos para fijar tarifas al paciente:** aunque en el día a día los médicos suelen guiarse por referencia de mercado (especialidad y zona) y valor percibido (duración, experiencia, equipamiento), combinar esa tarifa con el piso de costo real evita operar con pérdidas ocultas cuando la agenda está llena.

### 3.2 Flujos de cobro y pagos (contexto LatAm / Venezuela frente a EE. UU.)

- **Realidad de consultorio privado en LatAm:** frente al modelo estadounidense centrado en aseguradoras (*claim scrubbers*, códigos CPT/RBRVS, *clearinghouses*), la práctica privada en Latinoamérica y Venezuela opera mayoritariamente con **pago directo del paciente**, múltiples métodos (efectivo, transferencia, Pago Móvil, Zelle, tarjeta), **abonos parciales** en tratamientos de varias sesiones y **entornos bimoneda (`USD` / `VES`)** referenciados a tasa oficial (BCV).
- **Buenas prácticas operativas en recepción:**
  - **Cobro en punto de atención (*point-of-service*):** reducir cuentas por cobrar registrando el cargo y el pago el mismo día de la consulta.
  - **Verificación humana con respaldo:** separar reporte/captura enviada por el paciente de la conciliación aprobada por la asistente, con registro de fecha, método y referencia parcial.
  - **Cierre o corte de caja diario:** agrupar lo cobrado por fecha, método de pago y moneda, distinguiendo pagos en consultorio (`staff_entry`) de transferencias reportadas en línea.
  - **Comprobantes administrativos claros:** entregar constancia no fiscal con el detalle del concepto, monto, moneda, tasa aplicada (si hubo conversión) y saldo restante.

### 3.3 Analítica financiera y de rendimiento del consultorio

Las métricas más accionables para un médico independiente se agrupan en **tres capas**, sin mezclar información clínica privada dentro de las vistas financieras:

#### Capa A · Cobranza y flujo de caja (basada en `billing`)
- **Total cargado vs. total cobrado** por periodo y moneda.
- **Tasa de Cobranza Neta (NCR):**

$$\text{NCR (\%)} = \frac{\text{Pagos Cobrados Aprobados}}{\text{Total Cargado Vigente}} \times 100$$

*(Referencia saludable en práctica privada: $\ge 95\%$.)*
- **Antigüedad de saldos (*A/R Aging*):** saldos pendientes segmentados por tramos (`0–30`, `31–60`, `>60` días) y **días promedio de cobro** para detectar cuentas rezagadas.
- **Desglose por método de pago y moneda:** efectivo vs. transferencias/Pago Móvil/Zelle/tarjeta, volumen de reportes pendientes de revisión y anulaciones.

#### Capa B · Rendimiento por servicio y uso de agenda (cruce `billing` + `services` + `appointments`)
- **Ingresos y volumen por servicio:** identificar qué tipos de consulta o procedimiento generan mayor facturación y ticket promedio por paciente/atención.
- **Ingreso por hora clínica:** dividir lo cobrado/cargado por servicio entre su duración efectiva (`effectiveDurationMinutes`) para comparar servicios cortos de alta rotación frente a procedimientos largos.
- **Tasa de ocupación e impacto de inasistencias (*no-shows*):** medir horas agendadas vs. horas atendidas y estimar los ingresos no percibidos por ausencias o cancelaciones tardías (horas perdidas $\times$ tarifa del servicio) para justificar recordatorios o políticas de confirmación.

#### Capa C · Economía unitaria, costos y punto de equilibrio *(referencia futura al correlacionar con Inventario y gastos)*
Cuando en el futuro se incorporen costos de insumos (desde el módulo de inventario) y gastos operativos del consultorio, estas fórmulas permiten medir rentabilidad real:
- **Gastos fijos mensuales ($\text{GF}$):** alquiler, sueldo de asistente, servicios básicos, software, seguros, honorario base del médico.
- **Costo variable unitario ($\text{GV}$):** insumos consumidos por consulta/procedimiento (hisopos, guantes, jeringas, bisturíes, etc.) + comisiones de cobro si aplican.
- **Costo unitario real por consulta:**

$$\text{Costo por Consulta} = \frac{\text{GF Mensuales}}{\text{Consultas Reales del Mes}} + \text{GV del Servicio}$$

- **Margen de contribución unitario:** $\text{Precio de Venta} - \text{GV}$.
- **Margen neto (\%):**

$$\text{Margen Neto (\%)} = \frac{\text{Precio de Venta} - \text{Costo por Consulta}}{\text{Precio de Venta}} \times 100$$

- **Punto de equilibrio (consultas al mes necesarias para cubrir gastos):**

$$\text{Punto de Equilibrio} = \frac{\text{GF Mensuales}}{\text{Precio Promedio} - \text{GV Promedio}}$$

---

## 4. Invariantes de arquitectura de Nightingale a preservar

1. **Aislamiento estricto clínico $\leftrightarrow$ financiero:** los permisos financieros (`billing_read`, `billing_charges`, `billing_review`) son independientes de los 12 permisos clínicos (`D27`). La historia clínica y `care_plans` (`Plan A/B/C`, `D39`) nunca almacenan precios ni cobros.
2. **Exactitud monetaria e invariantes de moneda (`D25`):** importes con decimal exacto (`Numeric(12, 2)`), nunca flotantes binarios; monedas `USD` y `VES` siempre separadas en totales; `null` = sin precio definido y `0.00` = servicio gratuito.
3. **Instantáneas inmutables:** los cambios de precio del catálogo solo aplican a cotizaciones o cargos nuevos y nunca alteran cargos emitidos ni pagos aprobados.
4. **Sin cargos automáticos por citas o atenciones:** crear, completar o cancelar una cita o atención no genera un cargo por sí solo; el cargo es una acción explícita.
5. **Local-first y seguridad de sincronización (`D28`):** el escritorio puede preparar borradores offline como operaciones tipadas que `nightingale-api` revalida al sincronizar; reportes de pago, evidencias, aprobaciones, anulaciones, pagos directos `staff_entry` y cambios de permisos son operaciones online.
6. **Separación de carga analítica (`D03`, `patient-billing.md` §19.5):** consultas acotadas del día a día viven en proyecciones de `billing`; series históricas pesadas y cruces multidimensionales corresponden al componente `analytics` mediante ETL incremental.

---

## 5. Preparación y puente hacia el próximo módulo de Inventario del consultorio

Para conectar ordenadamente esta investigación con el siguiente objetivo —un **módulo de inventario de insumos del consultorio** (hisopos, guantes, escalpelos, bisturíes, gasas, jeringas, etc.)— conviene tener presentes estos principios de diseño previo:

1. **Separación de dominios:** el catálogo de **inventario** gestiona artículos/insumos físicos, unidades de medida (caja, paquete, unidad), existencias actuales, stock mínimo/alertas de reposición, lotes/vencimientos (cuando aplique) y movimientos de entrada/salida/ajuste; es un dominio propio y separado del catálogo de servicios al paciente (`services`) y de la historia clínica (`clinical_records`).
2. **Simplicidad progresiva del precio al paciente:** el médico puede configurar y actualizar libremente el **precio al paciente** de sus consultas en el escritorio (consumiendo lo ya existente en `nightingale-api`) sin depender de tener cargado el inventario ni costos por procedimiento.
3. **Correlación futura limpia (costos y analítica):**
   - Cada artículo de inventario puede registrar su **costo de reposición / costo unitario promedio** (en moneda explícita y decimal exacto).
   - Opcionalmente, más adelante podrá vincularse una **plantilla de consumo sugerido por servicio** (por ejemplo, qué insumos suele consumir una curación o procedimiento) o registrar consumo real por atención/movimiento de salida.
   - A partir de esos dos datos (precio cobrado en `billing` + costo de insumos consumidos en `inventory` + eventuales gastos fijos), el componente `analytics` podrá calcular **margen real por servicio**, **consumo mensual de insumos** y **punto de equilibrio** sin acoplar las reglas transaccionales de cada módulo.
