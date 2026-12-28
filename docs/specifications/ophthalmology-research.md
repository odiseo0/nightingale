# Investigación y Descubrimiento: Software Especializado y Flujo Clínico en Oftalmología

**Fecha:** 2026-12-27 (profundización y análisis de adaptación a Nightingale: 2026-12-28)  
**Estado:** Investigación y descubrimiento (referencia documental; no autoriza código, migraciones ni cambios de contrato).  
**Origen:** Cuaderno NotebookLM *Innovaciones Tecnológicas en Oftalmología* (`e50b753a-be0c-4227-b9d5-b00f3a891439`, [abrir cuaderno](https://notebook.google.com/notebook/e50b753a-be0c-4227-b9d5-b00f3a891439)) — 14 fuentes (`[F1]`–`[F14]`), 1 informe de síntesis (`[B1]`), 1 nota (`[N1]`) y 4 turnos de exploración (`[C1]`).  
**Ámbito:** Repositorios `nightingale` (escritorio) y `nightingale-api`.

> **Convención de citas:** `[F1]`–`[F14]` remiten a las 14 fuentes del cuaderno NotebookLM; `[B1]`, `[N1]` y `[C1]` a los artefactos internos del cuaderno (*Briefing Doc*, nota y chat); `[P1]`–`[P11]` a las referencias primarias normativas, clínicas y científicas citadas dentro de dichas fuentes. El detalle bibliográfico completo y las URLs íntegras figuran en la **Sección 9**, y las siglas en la **Sección 10**.

---

## 1. Contexto, preguntas guía y resumen ejecutivo

Esta investigación recopila y sintetiza el análisis realizado sobre cómo los oftalmólogos utilizan software especializado en su práctica diaria, con el objetivo de contar con una referencia técnica y clínica completa, auditable y trazable dentro del proyecto para su lectura y evaluación `[F1][B1][C1]`.

### Preguntas guía de la exploración `[C1]`

1. ¿Qué mediciones realizan con mayor frecuencia los oftalmólogos en consulta?
2. ¿Qué tareas del día a día resultan más repetitivas y generan mayor carga operativa?
3. ¿Qué herramientas utilizan normalmente para anotar y documentar la historia clínica?
4. ¿Qué apoyo visual emplean para trabajar (imágenes oculares, mapas, diagramas, escalas)?
5. ¿Necesitan bases de datos o *datasets* comparativos en la consulta rutinaria?
6. ¿Qué soluciones existen en el mercado actual, cómo resuelven los problemas diarios y qué funciones ahorran más tiempo?
7. ¿Cómo se registran y comparan longitudinalmente las mediciones de presión intraocular (PIO)?
8. ¿Cómo se integra el software oftalmológico con los equipos diagnósticos y qué protocolos o estándares utiliza?

### Síntesis ejecutiva

La práctica oftalmológica moderna enfrenta una tensión operativa particular: combina un **alto volumen asistencial** (entre 40 y 60 pacientes diarios en especialistas de retina `[F4][B1]` y más de 100 pacientes por sesión en clínicas generales `[F2][B1]`, con consultas de 7 a 10 minutos `[F4][B1]`) con una **demanda documental altamente estructurada, visual e instrumental** `[F2][F3][B1]`.

A diferencia de especialidades centradas principalmente en la narrativa verbal, la oftalmología exige capturar simultáneamente valores numéricos discretos, lateralidad estricta (**OD** / **OS** / **OU**), dibujos anatómicos e imágenes tridimensionales o de corte transversal que deben compararse longitudinalmente visita tras visita `[F2][F3][F5][F6][B1]`. Por ello:

- **Brecha de datos estructurados (*Structured-Data Gap*):** Los EHR médicos genéricos (pensados para texto narrativo) `[F2]` y los escribas de IA ambiental independientes `[F3]` no pueden reemplazar al expediente oftalmológico especializado para gestionar grillas de refracción, mediciones instrumentales, mapas corneales o cortes de OCT `[F2][F3][B1]`.
- **Integración y estándares:** El software especializado se apoya en enlaces directos por equipo (*equipment links*) `[F2]`, el estándar **DICOM** (*Ophthalmic Tomography Image*, modalidad `OPT`) para imagenología `[F13][P5]` y los estándares de datos de la **Academia Americana de Oftalmología (AAO)** para observaciones discretas independientes por ojo `[F3][P1]`.
- **Bases de datos de referencia vs. *datasets* públicos:** En la clínica diaria son indispensables las **bases de datos de referencia (normativas)** integradas en equipos de OCT y campimetría (~300 sujetos sanos, ajustadas por covariables como edad y área del disco óptico) `[F12][B1]`, junto con la comparación longitudinal intra-paciente `[F1][F2][F12]`. En cambio, los *datasets* públicos externos (**AI-READI** `[F13]`, **OCTAVE** `[F14][P11]`) se usan en investigación y entrenamiento de modelos de IA, no en la consulta rutinaria `[F1][C1]`.

---

## 2. Paradigma clínico oftalmológico y la brecha de datos estructurados

### 2.1 Ritmo asistencial, tareas repetitivas y por qué fallan los EHR genéricos

En consultas de alto volumen, la cadencia de 7 a 10 minutos por paciente vuelve inviable la documentación extensa manual durante el encuentro `[F4][B1]`. Las fuentes identifican tres fallos recurrentes cuando se intenta operar con EHR genéricos basados en texto libre:

- **Fricción por flujo no estructurado:** Cada etapa de la consulta (pre-evaluación técnica, refracción, examen con lámpara de hendidura, imagenología, indicación y derivación) produce datos discretos `[F2]`. Si el sistema obliga a copiarlos manualmente o a navegar pantallas inconexas, la sesión pierde ritmo y aumentan los tiempos de espera `[F2]`.
- **Plantillas genéricas rígidas:** Aunque la secuencia del examen ocular es predecible, los hallazgos varían ampliamente entre pacientes; los médicos terminan invirtiendo casi el mismo tiempo editando plantillas genéricas que redactando desde cero `[F4][B1]`.
- **Documentación diferida (*en lote*) y desgaste:** Completar notas al final de la jornada agrega **1 a 2 horas diarias** de trabajo fuera de horario e incrementa el riesgo de errores al depender de la memoria para reconstruir hallazgos observados horas atrás `[F4][B1]`.

#### Tareas repetitivas del día a día que concentran la carga operativa `[F1][F2][F4]`

- Transcribir manualmente lecturas desde equipos diagnósticos cuando no existe integración directa `[F1][F2][F4]`.
- Editar plantillas repetitivas en seguimientos crónicos de alta frecuencia (glaucoma, preoperatorios de cataratas, retinopatía diabética, DMAE) `[F1][F2][F4]`.
- Verificar y mantener sin errores la lateralidad (`OD`/`OS`) en mediciones, dibujos e imágenes `[F1][F3]`.
- Redactar cartas de derivación, resúmenes de alta y actualizaciones para médicos remitentes `[F1][F2]`.
- Gestionar *recalls* (recordatorios de seguimiento por patología), autorizaciones previas y clasificación de faxes/documentos entrantes `[F1][F2][F4]`.

### 2.2 División funcional: narrativa clínica vs. datos estructurados/visuales

Las fuentes establecen una separación estricta entre las dos funciones de la historia clínica oftálmica `[F3][B1]`:

| Material de la consulta | Función narrativa (procesable por voz / escriba IA) | Función estructurada y visual (requiere EHR especializado) | Fuentes |
|---|---|---|---|
| **Motivo de consulta y evolución** | Sí (historia de síntomas y cambios de intervalo) | Revisión de valores previos en el historial longitudinal | `[F3][B1]` |
| **Examen narrado (lámpara de hendidura / fondo de ojo)** | Sí (requiere verificar lateralidad) | Campos estructurados del examen y dibujos anatómicos | `[F3][F5][F6][B1]` |
| **Agudeza visual, refracción, PIO** | Solo si alguien dicta cada valor en voz alta | Campos discretos ingresados por técnico o importados del equipo | `[F2][F3][F4][B1]` |
| **OCT, fotografía de fondo, campo visual** | Solo la interpretación verbal del clínico | Imagen original, reporte instrumental y comparación serial | `[F2][F3][F11][B1]` |
| **Evaluación, diagnóstico y consejería** | Sí (borrador de evaluación y códigos ICD-10 sugeridos) | Juicio clínico final exclusivo del oftalmólogo | `[F3][B1]` |
| **Plan terapéutico y medicamentos** | Sí (borrador de prescripción a partir de lo hablado) | Ordenamiento, chequeos de seguridad y emisión en el flujo clínico | `[F3][B1]` |

### 2.3 Lateralidad estricta (`OD` / `OS` / `OU`) como invariante de seguridad

En oftalmología, **ojo derecho (`OD`)** y **ojo izquierdo (`OS`)** son observaciones clínicas independientes según los estándares de datos de la AAO `[F3][P1]`. Intercambiar un valor entre ojos (por ejemplo, registrar una PIO de `18 mmHg` en OD y `28 mmHg` en OS al revés) constituye un error clínico grave aunque la redacción parezca coherente `[F3][B1]`.

Para mitigar este riesgo cuando interviene dictado o IA:
- **Dictado explícito:** Evitar ambigüedades como *"presión de 18 y 28"* y dictar explícitamente *"presión en ojo derecho 18, ojo izquierdo 28"* `[F3][B1][C1]`.
- **Verificación mecánica de 5 puntos antes de firmar** `[F3][B1]`:
  1. **Paciente:** Confirmar encuentro y hablante correctos `[F3][B1]`.
  2. **Ojo (`OD`/`OS`/`OU`):** Verificar que la lateralidad coincida con el ojo examinado `[F3][B1]`.
  3. **Medición:** Validar número y unidad frente a la hoja técnica o reporte del equipo `[F3][B1]`.
  4. **Fuente:** Confirmar que un hallazgo dictado no aparezca como importado automáticamente de un dispositivo si no lo fue `[F3][B1]`.
  5. **Plan:** Asegurar que órdenes y recetas reflejen la decisión clínica final `[F3][B1]`.

### 2.4 División del trabajo en consulta: técnico/asistente (*pre-testing*) frente a oftalmólogo

En las clínicas oftalmológicas, el flujo diario separa la captura técnica previa y operativa de la evaluación médica, interpretación y firma legal `[F2][F3][F4][F6]`:

- **Equipo técnico y de apoyo (*pre-testing* y operación):**
  - **Preparación secuencial:** en consultas complejas (como evaluaciones preoperatorias), distintos miembros del equipo completan pasos previos en orden sucesivo antes de que el paciente pase con el oftalmólogo `[F2]`.
  - **Toma de mediciones e imágenes:** el registro de `AV`, refracción y `PIO` recae habitualmente en campos ingresados por el técnico o importados directamente desde equipos diagnósticos (`autorrefractómetros`, `tonómetros`, `OCT`, `campímetros`) `[F2][F3]`.
  - **Flujo administrativo:** recepción y apoyo gestionan admisión previa, agenda mixta, autorizaciones, *recalls* y transferencia a facturación dentro del mismo registro operativo `[F2][F4][F6]`.
- **Oftalmólogo (examen, interpretación, narrativa y autenticación):**
  - **Exploración e interpretación:** realiza el examen en lámpara de hendidura y segmento anterior/posterior `[F4][F6]`, interpreta imágenes y pruebas (`OCT`, fondo de ojo, campos visuales) `[F3][F4]`, asesora al paciente y decide el plan terapéutico `[F3]`.
  - **Validación y firma:** verifica la lateralidad (`OD`/`OS`) y la exactitud numérica frente a los reportes fuente antes de autenticar el expediente con su firma (`CMS`/`AMA`) `[F3][P2][P3]`.

*(Nota de alcance: las fuentes consultadas no establecen un reparto rígido universal de qué pruebas instrumentales ejecuta exclusivamente el técnico frente al médico en cada país o centro, más allá de atribuir al equipo previo el pre-testing, los campos técnicos de AV/refracción/PIO y la preparación secuencial `[F2][F3]`.)*

### 2.5 Flujos específicos por tipo de visita principal

Las clínicas de alto volumen operan con una agenda de citas mixtas donde cada tipo de visita exige duración, salas/equipos y plantillas clínicas diferenciadas `[F2][F4][F6][F7][F9][F10][F11][F12]`:

| Tipo de visita | Requisitos operativos y de agenda | Mediciones, estudios y herramientas clave en EHR | Fuentes |
|---|---|---|---|
| **Revisión anual / examen general** | Duración y plantilla rutinaria diferenciadas de un seguimiento médico o postoperatorio | `AV` rápida con cartilla `Snellen`, refracción, `PIO` y examen segmentario de rutina | `[F2][F7]` |
| **Glaucoma** | Seguimiento crónico seriado; alta carga de cartas de derivación en casos sospechosos | Tendencia longitudinal de `PIO` y campo visual sin exportar datos, paquimetría, `RNFL`, `CDR`, bases de referencia en equipos (sin estandarización entre fabricantes) | `[F1][F2][F3][F12]` |
| **Retina / DMAE / diabético** | Alto volumen (`40–60` pacientes/día, `7–10` min/consulta); derivaciones frecuentes | Escala `ETDRS`/`logMAR` para seguimiento macular, `OCT` (capas retinianas), dibujo sobre fondo de ojo con autorrelleno, comparación lado a lado `OCT`/retinografía, atajos `.amdplan` / `.diabeticeye` y macros `ICD-10` | `[F1][F2][F4][F5][F6][F7][F8]` |
| **Preoperatorio de cataratas** | Flujo secuencial multipersonal ordenado antes de la valoración médica | Biometría óptica (longitud axial y cálculo de `LIO`) + topografía corneal, segmento anterior detallado, consentimiento informado y atajo `.cataractplan` | `[F2][F4][F6][F11]` |
| **Cirugía refractiva / córnea** | Estudio prequirúrgico en consulta dedicada; preparación estricta del paciente | Topografía/tomografía corneal (Plácido, *Slit Scanning*, Scheimpflug, `T-OCT™`), cribado de ectasia (`KPI`, `SAI`, `DSI`, `OSI`, `CSI`, `BAD-D`), mapas de diferencia; captura **antes** de gotas diagnósticas y suspensión de lentes de contacto (`7 d` blandas / `14 d` rígidas) | `[F9][F10][F11]` |
| **Lentes de contacto** | Bloque propio de agenda, sala y requisitos documentales | Refracción y topografía corneal de apoyo en córneas irregulares o queratocono (`RGP` / *Rose K*); suspensión de lentes (`48 h` consulta inicial) | `[F2][F9][F11]` |
| **Urgencia / postoperatorio** | Bloques diferenciados de agenda y plantillas específicas (no rutinarias) | Emisión rápida de resúmenes de alta, cartas de actualización a médicos remitentes y auditoría clínica de resultados y tasas de complicaciones | `[F2]` |

---

## 3. Mediciones clínicas principales y escalas estandarizadas

### Mapa rápido de mediciones oftalmológicas

| Medición | Escala / unidad habitual | Lateralidad | Equipo o fuente típica | Uso clínico principal | Fuentes |
|---|---|---|---|---|---|
| **Agudeza visual (AV)** | Snellen (`20/20`, `6/6`), `logMAR` (`0.00`), letras ETDRS (`0–100`) | `OD` / `OS` / `OU` | Cartilla física o pantalla digital (p. ej. *EyeCharts*) | Tamizaje, refracción (`BCVA`), seguimiento macular | `[F7][F8]` |
| **Refracción** | Grilla refractiva estructurada; `MRSE` (dioptrías), cilindro | `OD` / `OS` | Autorrefractómetro, foróptero / caja de pruebas | Corrección óptica, cribado prequirúrgico, `BCVA` | `[F2][F3][F9]` |
| **Presión intraocular (PIO)** | `mmHg` | `OD` / `OS` | Tonómetro | Cribado, seguimiento y respuesta terapéutica en glaucoma | `[F2][F3][F4]` |
| **Queratometría y topografía/tomografía corneal** | Dioptrías (`D`), radio (`mm`), elevación y paquimetría (micras) | `OD` / `OS` | Queratómetro, disco de Plácido, *Slit Scanning*, Scheimpflug, `T-OCT™` | Detección de ectasias (queratocono), cirugía refractiva, lentes de contacto | `[F9][F10][F11]` |
| **Biometría ocular** | Longitud axial (`mm`), curvatura corneal (`D`), profundidad cámara anterior (`mm`) | `OD` / `OS` | Biómetro óptico o ultrasónico de contacto | Cálculo de potencia dióptrica de lente intraocular (`LIO`) | `[F11][B1]` |
| **OCT retiniano / nervio óptico** | Espesor por capas (micras), `CDR`, `BMO-MRW` | `OD` / `OS` | Tomógrafo de coherencia óptica (`OCT` / `OCTA`) | Edema macular, DMAE, adelgazamiento de `RNFL` en glaucoma | `[F5][F11][F13]` |
| **Campo visual (perimetría)** | Sensibilidad periférica y mapas de desviación (`p < 5%`, `p < 1%`) | `OD` / `OS` | Campímetro automatizado (p. ej. Humphrey, Matrix FDT) | Detección y progresión funcional en glaucoma y vía visual | `[F11][F12]` |

### 3.1 Agudeza visual (AV): Snellen vs. ETDRS vs. logMAR

Las dos metodologías principales analizadas `[F7][F8]` responden a necesidades distintas entre la práctica clínica rápida y el seguimiento de precisión o ensayos clínicos:

| Criterio | Escala Snellen | Escala ETDRS / logMAR | Fuentes |
|---|---|---|---|
| **Uso predominante** | Práctica clínica rutinaria rápida, tamizaje inicial, AV sin corrección y requisitos administrativos (p. ej. exámenes físicos DOT) | Estándar de oro en ensayos clínicos (exigido por FDA) y seguimiento macular preciso (p. ej. retinopatía diabética) | `[F7][F8]` |
| **Distancia de prueba** | 20 pies (6 metros) o distancia simulada | 4 metros (13 pies) o 1 metro (3.28 pies) en baja visión | `[F7]` |
| **Estructura de filas** | Número variable de letras por fila; **no** mide entre `20/100` y `20/200` | Siempre **5 letras por fila**, espaciado logarítmico equidistante y pasos uniformes de `0.1 logMAR` | `[F7][F8]` |
| **Sistema de puntuación** | Línea más pequeña leída correctamente (fracción, p. ej. `20/20` o `6/6`) | Puntuación total de letras leídas entre las cartillas de 4 m y 1 m (escala `0–100`; 85 letras = `20/20` / `0.00 logMAR`; 35 letras = `20/200` / `1.00 logMAR`) | `[F7][F8]` |
| **Tiempo medio de lectura** | `18.67 s` en sujetos normales | `34.65 s` en sujetos normales (mayor costo espacial, iluminación estandarizada y refracción específica) | `[F7][P8]` |
| **Variabilidad test-retest (TRV)** | `0.232` (mayor variabilidad en simulación computacional) | `0.107` (más reproducible; menor TRV es mejor) | `[F7][P9]` |
| **Diferencia sistemática** | Tiende a reportar peor AV en visión baja | Promedia `-0.13 logMAR` (~6.5 letras o >1 línea mejor que Snellen), llegando a `-0.20 logMAR` (2 líneas) en AV peor a `20/200` | `[F7][P7]` |
| **Cambio clínicamente significativo** | Menos granular | La FDA considera **15 letras ETDRS** (3 líneas) como diferencia mínima clínicamente importante (`MCID`) | `[F7]` |

**Equivalencias y matices operativos documentados:**
- **Equivalencia matemática:** `logMAR 0.00` $\equiv$ Snellen `20/20` (`6/6`) $\equiv$ **85 letras ETDRS**, y `logMAR 1.00` $\equiv$ Snellen `20/200` (`6/60`) $\equiv$ **35 letras ETDRS** `[F8]`. Cada fila de 5 letras equivale a `0.1 logMAR`; por ello, `100 letras` corresponde aritméticamente a `-0.30 logMAR` (visión superior a `20/20`), aunque `[F8]` etiqueta de forma simplificada `100` como «visión normal».
- **Requisitos de protocolo ETDRS:** En entornos formales, las cartillas usadas para refracción ETDRS **no** pueden utilizarse para medir la `BCVA` y viceversa; además, exigen iluminación calibrada, sala dedicada y certificación del examinador `[F7]`.
- **Cuándo mantener Snellen y consistencia:** Snellen sigue siendo razonable cuando priman tiempo, fatiga del paciente, portabilidad o costo, siempre que los médicos de una misma clínica mantengan un método consistente `[F7]`.
- **Implicación clínica al referir pacientes:** Una clínica que solo usa Snellen puede no detectar mejoras reales de AV ocurridas entre `20/100` y `20/200` tras un tratamiento evaluado con ETDRS, o puede estimar de forma imprecisa si un paciente cumple el umbral de elegibilidad para un ensayo clínico `[F7]`.

### 3.2 Refracción

Las fuentes revisadas documentan que la refracción requiere **grillas estructuradas independientes por ojo (`OD` y `OS`)** dentro del EHR especializado `[F2][F3][F6][B1]`, diferenciando operativamente una refracción frente a un examen con pupila dilatada `[F4]`, registrando la **agudeza visual mejor corregida (`BCVA`)** `[F3][F4][F7][F9]`, la refracción manifiesta (como el equivalente esférico manifiesto preoperatorio `MRSE`, la refracción con gafas y el cilindro astigmático) `[F9]` y el contexto de consultas de lentes de contacto `[F2]`. *(Nota: la desagregación exacta de una receta óptica —esfera, cilindro, eje, adición y distancia pupilar— no se detalla como esquema de datos en las 14 fuentes y se aborda en §8 como pregunta de diseño para Nightingale.)*

### 3.3 Presión intraocular (PIO / IOP): registro y comparación longitudinal

La PIO es un dato numérico discreto crítico en el cribado y seguimiento del **glaucoma** `[F2][F4][F11][C1]`. Su manejo en EHR especializados sigue dos reglas centrales:

1. **Registro estructurado por ojo:**
   - **Captura automática:** Conexión directa desde el tonómetro al EHR para transferir la lectura sin transcripción manual `[F2][F4][C1]`.
   - **Ingreso técnico o dictado verificado:** Cuando no existe enlace directo, un técnico registra los valores en los campos discretos `OD`/`OS`, o el clínico los dicta especificando explícitamente el ojo y validando número, unidad y lateralidad contra el reporte fuente `[F3][C1]`.
2. **Comparación longitudinal en el tiempo:**
   - Al almacenarse en campos numéricos discretos (y no en texto narrativo libre), el sistema grafica y compara la **tendencia de PIO visita por visita** dentro del mismo expediente sin exportar datos a herramientas externas `[F2][F4][C1]`.
   - Se cruza longitudinalmente con **AV**, **campos visuales** e **imágenes de OCT/nervio óptico**, facilitando además auditorías clínicas de respuesta a tratamientos hipotensores `[F2][F4][C1]`.

### 3.4 Segmento anterior y córnea: queratometría, paquimetría, topografía y tomografía

La córnea central sana es asférica y prolata (curvatura central más pronunciada que la periférica), con valores queratométricos centrales normales entre **40 D y 47 D** (media **43 D**) `[F9][B1]`. La queratometría estándar mide dos puntos en una zona central de 2.25 a 4 mm mediante la relación de radio de curvatura `[F9][B1]`:

$$r = \frac{2 \cdot u \cdot I}{o}$$

donde $r$ es el radio de curvatura corneal anterior, $u$ la distancia entre la superficie reflectante y el objeto, $I$ el tamaño de la imagen reflejada y $o$ el tamaño del objeto proyectado `[F9][B1]`.

#### Diferencia técnica entre Topografía y Tomografía corneal

| Tecnología | Qué evalúa | Principio y equipos representativos | Fuentes |
|---|---|---|---|
| **Topografía (Disco de Plácido)** | Únicamente la **superficie anterior** de la córnea (estado refractivo, no forma real completa) y análisis lagrimal (tiempo no invasivo de ruptura lagrimal, `NITBUT`) | Proyecta anillos concéntricos y analiza el primer reflejo de Purkinje; calcula valores `Sim K` en los 3 mm centrales (p. ej. *TMS-4N* con 25 anillos / 6,400 puntos) | `[F9][B1]` |
| **Tomografía por hendidura de barrido (*Slit Scanning*)** | Superficies **anterior, posterior** y **mapa de espesor (paquimetría)** | Proyecta 40 hendiduras (20 derecha, 20 izquierda, 12.5 × 0.30 mm a 45°). Ej.: *Orbscan II* (añade Plácido), *Orbscan IIz* (añade aberrómetro Shack-Hartmann) | `[F9][B1]` |
| **Tomografía Scheimpflug** | Reconstrucción **3D** de elevación anterior/posterior y **paquimetría** | Cámara giratoria que captura el barrido de un haz luminoso. Ej.: *Pentacam* (1 cámara), *Galilei* (doble cámara), *Sirius* y *TMS 5* (combinan Scheimpflug + Plácido) | `[F9][B1]` |
| **Topografía por OCT (`T-OCT™`)** | Superficies anterior, posterior, espesor corneal y **potencia real** (*ray tracing*) | Módulo OCT dedicado (p. ej. *Optopol Revo*, captura ~0.3 s); genera mapas axiales, tangenciales, de potencia total, altura/elevación, espesor epitelial y paquimetría | `[F10]` |

#### Índices y rangos de referencia documentados

- **Topografía de Plácido** `[F9]`:
  - `K` central: `< 47.2 D` (`> 7.2 mm`).
  - Asimetría Inferior-Superior (`IS`): `< 1.4 D` (`> 1.4 D` sospecha de queratocono según criterios de Rabinowitz).
  - *Average Corneal Power* (`ACP`): `40.5 – 46.7 D`.
  - *Surface Asymmetry Index* (`SAI`): `0.10 – 0.42`; *Surface Irregularity Index* (`SRI`): `0 – 0.56`.
  - *Differential Sector Index* (`DSI`): `0.21 – 3.51`; *Opposite Sector Index* (`OSI`): `-0.55 – 2.09`; *Center Surround Index* (`CSI`): `-0.28 – 0.80` (integrados junto con `KPI`, *Keratoconus Prediction Index*, y `SAI` en clasificadores como *T-OCT™* `[F10]`).
- **Slit Scanning (Orbscan)** `[F9]`:
  - Relación radio BFS (*Best-Fit Sphere*) anterior/posterior: normal $\le 1.21$; sospecha de ectasia `1.22 – 1.27`.
  - Potencia BFS posterior: normal $\le 55\text{ D}$; sospecha `> 55 D`.
  - *Corneal Thickness Index* (`CTI`): normal $\le 1.16$; sospecha `> 1.16`.
  - Irregularidad zona 3 mm: $\le 1.15\text{ D}$ normal; zona 5 mm: $\le 2.5\text{ D}$ normal.
- **Tomografía Scheimpflug (Pentacam)** `[F9]`:
  - Pantalla estándar *4 Map Refractive*: curvatura axial/sagital, mapa paquimétrico, elevación anterior y elevación posterior (sobre BFS de 8 mm o *best-fit toric ellipsoid*, `BFTE`).
  - *Belin-Ambrósio Enhanced Ectasia Display* (`BAD-D`): excluye una zona de 3.5 mm centrada en el punto más delgado; valores `< 1.6 SD` normales, $\ge 2.6\text{ SD}$ patológicos.
  - Índices adicionales: *Index of Surface Variance* (`ISV`), *Keratoconus Index* (`KI`), *Central Keratoconus Index* (`CKI`), *Index of Height Decentration* (`IHD`), *Index of Vertical Asymmetry* (`IVA`), *Index of Height Asymmetry* (`IHA`), *Ambrósio Relational Thickness* (`ART`), *Pachymetric Progression Index* (`PPI`) y curvatura sagital mínima ($R_{\min}$, correlacionada con `BCVA`).
  - Clasificación clínica de gravedad del queratocono: **Amsler-Krumeich** (grados 1 a 4).

#### Indicaciones clínicas y trampas diagnósticas

- **Seis indicaciones principales** `[F9][F11][B1]`: (1) cribado prequirúrgico refractivo (`PRK`/`LASIK` y prevención de ectasia mediante el *Ectasia Risk Score System*, `ERSS` de Randleman), (2) detección y seguimiento de queratocono, (3) adaptación de lentes de contacto rígidas permeables al gas (`RGP` / *Rose K*), (4) planificación quirúrgica de segmentos de anillos intracorneales (`ICRS`) e incisiones arcuatas/relajantes limbales (`LRI`) tras queratoplastia penetrante (`PKP`) o catarata, (5) detección de edema corneal subclínico en distrofia endotelial de Fuchs (elevación posterior + paquimetría) y (6) evaluación de cambios de curvatura tras escisión de pterigión o dermoides limbales.
- **Hallazgos críticos para evitar errores de interpretación:**
  1. Los mapas de **elevación posterior** son superiores a los de elevación anterior para detectar queratocono subclínico en fases tempranas `[F9]`.
  2. **Síndrome de ápex desplazado (*Displaced Apex Syndrome*):** un ojo con astigmatismo normal puede generar un patrón asimétrico en «corbata de moño» en topografía de Plácido y ser marcado falsamente como ectásico; los mapas de elevación confirman la normalidad cuando hay `BCVA 20/20` y paquimetría normal `[F9]`.
- **Factores interferentes y preparación del paciente** `[F9][F11][B1]`:
  - **Lentes de contacto:** suspender al menos **48 h** en consulta inicial `[F11]`; en estudio prequirúrgico suspender mínimo **7 días** (blandas) y **14 días** (rígidas permeables al gas) para evitar moldeo corneal (*warpage*) `[F9][F11]`.
  - **Gotas diagnósticas:** fluoresceína o midriáticos alteran la paquimetría en el centro pupilar en `17 ± 53 micras`; realizar topografía/OCT **antes** de instilar colirios `[F9][B1]`.
  - **Película lagrimal y artefactos:** alteraciones lagrimales distorsionan los mires de Plácido `[F9]`; parpadeo, ptosis o mala postura en mentonera alteran el centrado (ángulo Kappa) `[F9][B1]`.
  - **No intercambiabilidad entre equipos:** no deben compararse directamente mapas topográficos o valores `Sim K` / `Kmax` obtenidos en dispositivos de distinto fabricante `[F9]`.

### 3.5 Biometría óptica

Mide tres parámetros estructurales críticos para calcular la potencia dióptrica de la **lente intraocular (LIO)** en cirugía de cataratas (incluidas lentes tóricas y multifocales) `[F11][B1]`:
1. **Longitud axial** del globo ocular `[F11]`.
2. **Curvatura corneal** `[F11]`.
3. **Profundidad de la cámara anterior** `[F11]`.

Un error de décimas de milímetro induce un defecto refractivo residual postoperatorio `[F11]`. Se realiza de forma óptica no invasiva y, en cataratas muy densas donde la luz no penetra, se recurre a **biometría ultrasónica de contacto** con anestesia tópica `[F11][B1]`.

### 3.6 Segmento posterior, nervio óptico y campo visual

- **OCT retiniano:** Técnica interferométrica no invasiva (luz infrarroja cercana, resolución axial de al menos 10–15 micras) `[F13]` que visualiza las capas retinianas: membrana limitante interna (`ILM`), capa de fibras nerviosas (**RNFL**), capa de células ganglionares, plexiforme/nuclear interna y externa, membrana limitante externa, fotorreceptores, epitelio pigmentario (**RPE**), membrana de Bruch, coriocapilar y estroma coroideo `[F13]`. Permite cuantificar espesor macular (edema diabético, DMAE) `[F11][F13]`, `RNFL` peripapilar `[F11][F13]`, área del anillo neurorretiniano, relación copa/disco (**CDR**) `[F5][F13]`, ancho mínimo de anillo basado en apertura de membrana de Bruch (`BMO-MRW`) `[F13]` y hemorragias de disco en glaucoma `[F13]`. Como regla general, no requiere dilatación pupilar salvo indicación clínica o solicitud del paciente (en cuyo caso la visión borrosa dura de 3 a 4 horas) `[F11]`.
- **Campo visual (Perimetría automatizada, SAP / Humphrey):** Mapa funcional de la visión periférica `[F11]`. Es una prueba subjetiva y conductual sensible a efectos de aprendizaje, fatiga del paciente y opacidad por catarata (a diferencia de la OCT, que es una imagen estructural objetiva) `[F11][F12][B1]`.

---

## 4. Apoyo visual utilizado en consulta

Los oftalmólogos dependen de representaciones gráficas de alta densidad en pantalla durante la consulta `[F1][C1]`:

1. **Cortes transversales de OCT (B-scans y mapas de espesor):** Visualización capa por capa de mácula y nervio óptico `[F11][F13]`, con códigos de color frente a la base de referencia (`p < 5%` en amarillo, `p < 1%` en rojo) `[F1][F12]`.
2. **Mapas de calor/color de topografía y tomografía corneal:** Mapas axiales/sagitales, tangenciales, de potencia total, elevación anterior/posterior, espesor epitelial y paquimetría (colores cálidos = mayor curvatura o menor espesor; colores fríos = zonas más planas o gruesas) `[F9][F10]`.
3. **Mapas de desviación en campos visuales:** Gráficos de sensibilidad retiniana y defectos campimétricos seriados `[F1][F11][F12]`.
4. **Fotografías clínicas:** Fondo de ojo (*fundus*), segmento anterior y angiografía OCT (`OCTA` *en face* y B-scans) `[F1][F13]`.
5. **Diagramas anatómicos interactivos (`OD` / `OS`):** Esquemas de ojo y fondo de ojo (segmento anterior y posterior) donde el médico marca o dibuja hallazgos directamente `[F5][F6]`.
6. **Pantallas digitales de agudeza visual:** Software optométrico (como *EyeCharts* para Smart TV) con optotipos Snellen, ETDRS y logMAR configurables `[F8]`.
7. **Comparación longitudinal lado a lado:** Visualización simultánea de exámenes actuales frente a previos del mismo ojo (`Single` / `Both` / mapas de diferencia) dentro del propio EHR sin abrir visores externos `[F2][F6][F10]`.

---

## 5. Ecosistema de soluciones actuales, flujo diario y funciones ahorradoras de tiempo

### 5.1 Mapa comparativo de soluciones en el mercado

| Categoría | Ejemplos citados | Qué resuelve mejor | Límites identificados | Fuentes |
|---|---|---|---|---|
| **EHR / EMR especializados en oftalmología** | *Acuitas 3* (Ocuco), *ModMed (EMA)*, *EMRDesk* | Campos discretos (`AV`, refracción, `PIO`), lateralidad `OD`/`OS`, dibujos anatómicos, enlace directo con equipos, cartas de derivación, *recalls* y facturación/codificación | Requiere verificar compatibilidad modelo por modelo con los dispositivos físicos de la clínica | `[F2][F5][F6][N1]` |
| **Escribas médicos con IA entrenados en oftalmología** | *Honey Health*, *Patient Square (Practice Copilot)* | Redactan en tiempo real la parte hablada (SOAP, síntomas, hallazgos dictados, evaluación, plan, borrador de receta e ICD-10); reconocen términos como `BCVA`, `PIO`, `CDR`, `RNFL`; *Honey Health* declara automatización con equipos (y reporta comercialmente `99.8%` en *Verified Outcomes* con revisión humana) | No inspeccionan el ojo ni interpretan imágenes OCT; *Patient Square* opera en paralelo sin conexión a equipos; requieren revisión y firma humana obligatoria | `[F3][F4][B1][N1]` |
| **Software diagnóstico integrado a equipos** | *Optopol T-OCT™*, *EyeCharts* | Mapas corneales avanzados, clasificadores de ectasia (`KPI`, `SAI`, `DSI`, `OSI`, `CSI`), comparación temporal de mapas, optotipos digitales | Suelen vivir en la estación del equipo o requerir integración para no fragmentar el expediente | `[F8][F10][N1]` |
| **Automatización operativa y acceso** | Módulos complementarios de *Honey Health* / *Patient Square* / *Acuitas 3* | Programación de citas mixtas, admisión previa, clasificación de faxes/documentos, recordatorios de *recall*, derivaciones y autorizaciones previas | Dependen de datos clínicos estructurados en el EHR para disparar *recalls* clínicos seguros | `[F2][F3][F4][N1]` |

### 5.2 Funciones concretas que ahorran más tiempo

- **Dibujo anatómico con autorrelleno narrativo (*ModMed EMA*):** Al dibujar un hallazgo frecuente (p. ej. drusas en mácula) sobre el esquema del fondo de ojo, el software etiqueta el gráfico y redacta automáticamente el texto clínico en la sección exacta del examen; permite copiar mediciones (como `CDR`) de un ojo al otro con un clic `[F1][F5][N1]`.
- **Atajos de texto (*dot phrases*) y macros (*EMRDesk Notes Studio*):** Comandos rápidos como `.amdplan`, `.cataractplan`, `.diabeticeye`, `.dryeye`, `.floatersplan`, `.glaucomaplan` y `.redeye`, además de plantillas de consulta (`.template.ophthalmology.new.consult`, `.template.ophthalmology.follow.up`, `.template.procedure.note`, `.template.patient.instructions`) y utilidades `.dx`, `.cpt`, `.med`, `.soap` insertan planes y estructuras clínicas en segundos `[F6]`.
- **Aprendizaje adaptativo:** Motores que priorizan en pantalla los hallazgos que cada médico dibuja o selecciona con mayor frecuencia `[F5][N1]`.
- **Plantillas por tipo de visita:** Flujos diferenciados para revisión anual, postoperatorio, urgencia, lentes de contacto, glaucoma, cataratas o retina que guían el orden del examen y reducen la carga cognitiva en jornadas saturadas `[F2][F4][N1]`.
- **Cartas de derivación automáticas:** Generación instantánea de cartas para médicos remitentes tomando historia, resultados y diagnósticos ya registrados en el expediente `[F2][N1]`.
- **Documentación en tiempo real:** Borradores generados durante la consulta para revisar y firmar entre pacientes, recuperando **1 a 2 horas diarias** de trabajo fuera de horario y agilizando facturación y autorizaciones en el mismo día `[F4][N1]`.

### 5.3 Gobernanza, marco regulatorio y evaluación piloto de IA

- **Autenticación legal (CMS / AMA):** El médico tratante autentica la historia con su firma digital final (el escriba, humano o IA, no firma ni fecha la entrada) `[F3][P2]`. La política de la AMA exige consentimiento y revisión editorial final del médico para todo contenido generado por IA `[F3][P3]`.
- **Seguridad de datos (PHI):** Procesamiento de audio en memoria volátil con descarte inmediato tras generar el borrador `[F3]`, cifrado en tránsito y en reposo `[F3]`, Acuerdos de Asociación Comercial (`BAA`) `[F2][F3][F4]`, certificaciones de seguridad (**ISO 27001** o **SOC 2 Type II** recomendadas por Ocuco `[F2]`; SOC 2 Type II declarada vigente por *Honey Health* `[F4]` y en curso en *Patient Square* `[F3]`) y compromiso de no usar datos clínicos de clientes para entrenar modelos generales `[F4]`.
- **Prueba piloto recomendada de 4 visitas (Guía AMA 2026):** Probar cualquier escriba con IA sobre cuatro casos reales desidentificados —(1) seguimiento corto, (2) primera consulta compleja, (3) revisión de pruebas diagnósticas y (4) discusión de procedimiento/consentimiento— midiendo cuantitativamente errores de lateralidad, números omitidos, hechos alucinados y minutos de edición frente a la escritura manual `[F3][P4]`.

### 5.4 Criterios clave de evaluación y adopción de software en clínicas de alto volumen

Al consolidar las guías de selección y adopción revisadas `[F2][F3][F4][F6]`, emergen nueve criterios decisivos para clínicas con alta carga asistencial:

1. **Documentación estructurada nativa:** campos discretos para `AV`, refracción, `PIO`, hallazgos segmentarios, esquemas `OD`/`OS`, plantillas por tipo de visita/subespecialidad y atajos (*dot phrases*) que reduzcan clics y carga cognitiva `[F2][F4][F6]`.
2. **Integración verificada modelo por modelo:** exigir confirmación documentada de compatibilidad activa para cada equipo diagnóstico real de la clínica, vinculando lecturas e imágenes al paciente y ojo exactos dentro de la vista del examen `[F2]`.
3. **Evaluación crítica de escribas IA:** aplicar el mapa «contenido hablado vs. estructurado» antes de contratar, priorizando vocabulario oftalmológico, integración clínica y verificación obligatoria de lateralidad (`OD`/`OS`) previa a la firma `[F3][F4]`.
4. **Agenda mixta y flujos secuenciales:** tiempos predeterminados por tipo de visita, asignación de salas/equipos, soporte para secuencias preoperatorias multipersonales y visibilidad unificada entre médicos y sedes `[F2]`.
5. **Comparación longitudinal intra-expediente:** tendencias de `PIO` y campos visuales visita a visita sin exportar datos, más comparación lado a lado de `OCT` y retinografías `[F2][F6]`.
6. **Automatización de derivaciones, *recalls* y codificación:** generación de cartas desde el expediente, recordatorios (*recalls*) disparados por datos clínicos reales y sugerencias `ICD-10` con pase ordenado a facturación `[F2][F3][F6]`.
7. **Reportes clínicos y operativos en tiempo real:** monitoreo de volumen, inasistencias (*no-shows*), tiempos de espera, ingresos por médico y auditorías de resultados o complicaciones `[F2]`.
8. **Resiliencia en picos, contingencia sin red y seguridad:** comprobar rendimiento en horas pico, comportamiento ante caídas de internet, respaldos y cumplimiento (`HIPAA`, `SOC 2 Type II` / `ISO 27001`, `BAA` y no entrenamiento con datos clínicos) `[F2][F3][F4]`.
9. **Capacitación orientada al dominio:** soporte técnico con conocimiento oftalmológico y formación práctica (como simulaciones *eLearning*) desde el primer día `[F2]`.

---

## 6. Integración con equipos diagnósticos, protocolos y estándares

### 6.1 Cómo se conectan los equipos al EHR

- **Conectores directos por dispositivo (*equipment links*):** Proveedores especializados (como *Acuitas 3*) mantienen equipos de ingeniería dedicados a desarrollar y actualizar conectores para autorrefractómetros, tonómetros, biómetros, campímetros y OCT `[F2][C1]`.
- **Verificación modelo por modelo:** Que un software anuncie «integraciones» no garantiza compatibilidad con un aparato concreto; las clínicas deben exigir confirmación escrita por modelo exacto antes de contratar `[F2][C1]`.
- **Vinculación contextual:** Cada lectura o imagen importada debe quedar asociada automáticamente al paciente, la visita y el ojo correcto (`OD`/`OS`) y abrirse dentro de la vista del examen sin cambiar a visores externos del fabricante `[F2][C1]`.

### 6.2 Estándares técnicos identificados

1. **Estándar DICOM (*Digital Imaging and Communications in Medicine*):**
   - Utilizado para almacenamiento y transmisión de imágenes oftalmológicas (OCT de retina, fotografía) `[F13][P5]`.
   - Norma específica documentada en *AI-READI*: **NEMA DICOM *Ophthalmic Tomography Image* (PS3.3 Sección A.52)**, modalidad `OPT` `[F13][P5]`.
   - Etiquetas clave verificadas en archivos OCT reales (*Heidelberg Spectralis* `496×768/1536` con 27 o 61 cuadros; *Topcon Maestro2* `885×512` con 128 cuadros; *Topcon Triton* `992×512` con 256 o 512 cuadros) `[F13]`:
     - `(0008,0060)` `Modality`: `OPT`
     - `(0008,0070)` `Manufacturer` y `(0008,1090)` `Manufacturer Model Name`
     - `(0018,1030)` `Protocol Name` (p. ej. `spectralis onh rc hr oct`, `maestro2 3d macula oct`)
     - `(0020,0062)` `Image Laterality`: `R` / `L` (mapeo directo a la lateralidad clínica `OD` / `OS` `[F3][F13]`)
     - `(0022,000D)` `Pupil Dilated` (`YES`/`NO`), `(0022,0058)` `Mydriatic Agent Sequence`, `(0022,000E)` `Degree Of Dilation`
     - `(0022,0035)` `Depth Spatial Resolution`, `(0028,0008)` `Number Of Frames`, `(0028,0010)` `Rows`, `(0028,0011)` `Columns`, `(0022,0039)` `Ophthalmic Image Orientation` (`LINEAR`)
     - Secuencias funcionales compartidas y por cuadro (`(5200,9229)`, `(5200,9230)`), `Anatomic Region Sequence` `(0008,2218)` y `Acquisition Device Type Code Sequence` `(0022,0015)` basadas en DICOM PS3.16 `[P6]` (p. ej. SNOMED CT `5665001` Retina, `392012008` Optical Coherence Tomography Scanner). *(Nota técnica: la tabla de documentación `v1.0.0` consultada en `[F13]` contiene una errata tipográfica al repetir `(0022,0015)` en la fila de región anatómica y advierte que la versión vigente del dataset es `v4.0.0`.)*
2. **Estándares de datos de la AAO (*Glaucoma Data Standards*):**
   - Definen agudeza visual, presión intraocular, paquimetría, resultados de campo visual y grosor de `RNFL` como observaciones clínicas discretas independientes que un EHR debe rastrear e intercambiar con lateralidad explícita `[F3][P1]`.

> **Brecha documental detectada en las fuentes:** Las fuentes consultadas no detallan los protocolos de comunicación de bajo nivel (como mensajería HL7/FHIR o interfaces serie/red) empleados específicamente para transferir lecturas numéricas desde equipos sin imagen como tonómetros o autorrefractómetros, más allá de señalar que dependen de conectores directos mantenidos por cada proveedor `[F1][F2][C1]`.

---

## 7. Bases de datos de referencia (normativas) vs. *datasets* públicos comparativos

### 7.1 Bases de datos de referencia en la práctica clínica

En la consulta diaria, las bases de datos de referencia integradas en equipos de **OCT** y **campimetría** sí son indispensables para distinguir hallazgos patológicos de la variación normal y separar progresión real de variabilidad test-retest `[F12][B1]`. Las fuentes prefieren el término **base de datos de referencia** frente a «normativa», ya que *normal* no equivale necesariamente a sano ni *anormal* a enfermedad `[F12]`:

- **Tamaño muestral y requisitos regulatorios:** La FDA exige habitualmente alrededor de **~300 sujetos sanos** para validar una base de referencia comercial `[F12][B1]`.
- **Criterios de elegibilidad (regla metodológica crítica):** La cohorte debe reflejar la población clínica (incluyendo comorbilidades como catarata), pero **no** puede excluir sujetos de glaucoma usando la anatomía del nervio óptico que se desea medir (se excluyen por PIO elevada o campo visual patológico para no sesgar la muestra hacia nervios «hiper-normales», aun asumiendo que esto no filtra el 100 % de los glaucomas preperimétricos de tensión normal) `[F12][B1]`.
- **Covariables, parámetros resumen y atípicos:** La **edad** es la covariable primaria (pérdida fisiológica de células ganglionares y sensibilidad campimétrica). También influyen el **error refractivo / longitud axial** (ojos miopes presentan retinas más delgadas y morfología papilar particular) y la inclinación del disco (*disc tilt*) `[F12][B1]`. Debido al tamaño de los volúmenes OCT (**50 MB a 1 GB** frente a **50–100 bytes** de una perimetría), la comparación se realiza sobre **parámetros resumen** (p. ej. espesor medio de `RNFL` por sector) y los reportes deberían advertir cuando una covariable del paciente (p. ej. edad extrema) cae fuera de la distribución de referencia `[F12]`.
- **Etnia vs. tamaño del disco óptico:** Existen diferencias estadísticas por etnia (discos ópticos más grandes en descendencia africana e hispana; `RNFL` ligeramente más gruesa en hispanos; complejo de células ganglionares más delgado en descendencia africana) `[F12][P10]`, pero los equipos OCT aprobados por la FDA **no** usan bases separadas por raza `[F12]`. Ajustar los límites por el **área del disco óptico** (medida directamente por el OCT) explica la mayor parte de la variación racial en los **parámetros de cabeza del nervio óptico (disco y copa)**; sin embargo, el tamaño del disco **no** correlaciona con el espesor de `RNFL`, por lo que los límites de `RNFL` por origen étnico siguen siendo un matiz abierto `[F12][P10]`.
- **Desajuste poblacional y envejecimiento campimétrico:** Una base de referencia puede fallar al aplicarse a otra población (p. ej. el perímetro Matrix FDT construido en EE. UU. clasificó como «anormales» al **20–25 % de sujetos sanos en Japón**) `[F12]`. Además, la sensibilidad del campo visual decae de forma no lineal con la edad (acelerándose en edades avanzadas y más en el campo superior), aunque aplicaciones como *Statpac* (Humphrey) asumen tasa lineal; exigir campos «perfectos» excluye demasiados ancianos sanos, por lo que conviene excluir solo defectos claramente patológicos `[F12]`.
- **Umbrales y riesgo de falsos positivos:** Los reportes marcan desviaciones estadísticas en `p < 5%` (amarillo) y `p < 1%` (rojo) `[F1][F12]`. Al evaluar múltiples parámetros y sectores simultáneamente (superior, inferior, nasal, temporal), la probabilidad acumulada de al menos un falso positivo en un sujeto sano supera ampliamente el 5%. Por ello, un valor en rojo indica desviación estadística respecto a la referencia, **no** un diagnóstico automático `[F12][B1]`.

### 7.2 Comparación longitudinal intra-paciente

Además de la referencia poblacional, la comparación seriada contra la **propia línea base y exámenes previos del paciente** (como el análisis de cambio topográfico o el *Topographic Change Analysis* del *Heidelberg Retina Tomograph*, `HRT`) permite detectar progresión real cuando el cambio supera la variabilidad test-retest conocida del instrumento `[F2][F10][F12]`.

### 7.3 *Datasets* públicos externos (investigación e IA)

Los grandes repositorios públicos incluidos en el cuaderno cumplen un rol **exclusivo de investigación, validación y entrenamiento de modelos de IA**, no de consulta clínica diaria `[F1][C1]`:

- **AI-READI:** Recopila volúmenes OCT estandarizados en formato NEMA DICOM (*Heidelberg Spectralis*, *Topcon Maestro2*, *Topcon Triton*) junto con metadatos clínicos para investigación en diabetes y salud ocular `[F13]`.
- **OCTAVE (Zenodo, 2025):** *Dataset* público (`OCTAVE.zip`, `1.2 GB`, licencia `CC-BY-SA 4.0`) de volúmenes 3D de OCT con anotaciones y segmentación a nivel de píxel para entrenar y validar redes neuronales convolucionales (`CNN`) autoconfigurables en detección de hallazgos retinianos `[F14][P11]`.

### 7.4 Límites, sesgos y brechas de la evidencia recopilada

Para analizar esta investigación con rigor, conviene distinguir la naturaleza heterogénea de sus 14 fuentes:
- **Literatura académica, estándares técnicos y conjuntos científicos:** `[F7]`, `[F9]`, `[F12]`, `[F13]`, `[F14]` y `[P1]`–`[P11]`.
- **Material de proveedores comerciales y blogs de producto:** `[F2]` (Ocuco), `[F3]` (Patient Square), `[F4]` (Honey Health), `[F5]` (ModMed), `[F6]` (EMRDesk), `[F8]` (EyeCharts) y `[F10]` (Optopol).
- **Divulgación clínica para pacientes:** `[F11]` (Oftalmologia Algarve).

Cinco límites concretos detectados durante la auditoría:
1. **Sesgo comercial en artículos de proveedores:** Cifras promocionales como el `99.8% accuracy` (*Verified Outcomes*) de `[F4]` carecen de publicación independiente revisada por pares y no deben tomarse como precisión clínica validada en equipos oftalmológicos.
2. **Fuente audiovisual no extraíble en texto plano:** `[F5]` (*ModMed*) es una página de video cuyo contenido entró en el cuaderno vía indexación previa (`[F1]`/`[N1]`), sin transcripción textual directa en `source_get_content`.
3. **Vacío en protocolos numéricos de bajo nivel:** Las fuentes no documentan protocolos de enlace (p. ej. HL7, FHIR, RS-232/serie o APIs de red) para tonómetros y autorrefractómetros sin imagen `[F1][F2][C1]`.
4. **Sesgo regulatorio estadounidense:** Las referencias legales (`CMS`, `AMA`, `FDA`, `HIPAA`, `DOT`) pertenecen al marco de EE. UU. y deben traducirse al contexto normativo de Venezuela / Latinoamérica en Nightingale.
5. **Erratas menores en las fuentes originales:** `[F8]` denomina «100 = visión normal» pese a fijar `85 = 20/20`; `[F13]` corresponde a la documentación `v1.0.0` (con errata en la repetición del tag `(0022,0015)` y aviso de versión vigente `v4.0.0`).

---

## 8. Cómo puede adaptarse Nightingale a las necesidades reales del oftalmólogo (análisis exploratorio)

> **Nota de alcance:** Esta sección es estrictamente exploratoria para facilitar la conversación sobre arquitectura y producto. **No** define tablas, rutas HTTP, contratos ni autoriza implementación alguna.

Al contrastar la evidencia clínica y operativa recopilada (`[F1]`–`[F14]`) con la arquitectura vigente de Nightingale ([specialty-clinical-domains.md](file:///C:/Users/Pedro/Documents/GitHub/nightingale-api/docs/specialty-clinical-domains.md), [specialty-clinical-modules.md](specialty-clinical-modules.md), [voice-and-ai-assistant.md](voice-and-ai-assistant.md), `P-20261227-01` y `P-20261227-02`), nuestro proyecto parte con una ventaja poco común frente a los EHR genéricos: casi toda la infraestructura transversal que piden las clínicas oftalmológicas **ya existe o está especificada**, por lo que la adaptación se concentra en un módulo clínico de especialidad limpio y bien acotado.

### 8.1 Ventajas estructurales que Nightingale ya posee para oftalmología

1. **Resiliencia local-first (`Tauri + Rust + SQLite + sync_outbox`):** responde directamente a la advertencia de `[F2]` sobre caídas de internet y latencia en horas pico. La captura de consulta, `AV`, refracción, `PIO` y dictado local (`whisper.cpp`) opera sin red y sincroniza de forma idempotente al reconectar.
2. **Activación modular por cuenta (`SpecialtyModule`, `UpdateAccountSpecialtyModules`, `D31`):** implementada desde Fase 1 (`P-20261211-01-specialty-core-foundation`), permite habilitar oftalmología solo en cuentas oftalmológicas (sin contaminar Medicina General, Pediatría ni Odontología) y conservar cualquier registro previo en solo lectura si el módulo se desactiva.
3. **Base clínica transversal ya construida o en curso (`P-20261227-01` y `P-20261227-02`):**
   - **Diagnósticos por consulta (`encounter_diagnoses`) con catálogo ambulatorio `CIE-10` opcional (`D59`):** cubre el registro rápido por atención sin obligar a codificación rígida.
   - **Documentos clínicos imprimibles con PDF privado y QR sin `PHI` (`D60`, `CD-O02`):** además de récipes (`REC`) y órdenes (`ORD`), Nightingale ya incorpora **cartas de derivación a especialista (`REF`, `specialist_referral`)**, constancias (`CST`) y reposos (`REP`) con credenciales legales del profesional.
   - **Flujo secuencial recepción ↔ técnico ↔ médico (`arrival_status`, `D62`):** `appointments` separa el estado operativo de sala (`not_arrived | waiting | in_consultation | checked_out`) del estado de cita, habilitando el relevo de *pre-testing* sin acoplar `appointments` con `billing`.
   - **Cierre formal de atenciones (`D62`) con adendas inmutables:** protege el expediente médico-legal sin bloquear la vinculación tardía de informes o imágenes (`OCT`, campimetría).
   - **Alternativas clínicas (`Plan A / B / C`) y fases en `care_plans`:** `alternative_group_id`, `alternative_label`, `is_selected_alternative` y `treatment_phase` permiten documentar opciones comparables (p. ej. tipos de `LIO` o alternativas terapéuticas en glaucoma/córnea) sin mezclar precios ni presupuestos.
   - **Almacenamiento privado S3 / Garage con verificación `SHA-256` en `diagnostic_results`:** junto con la carga multipart sobre blobs locales en disco (`>47 KB`, `P-20261227-02`), resuelve la persistencia privada de estudios pesados.
   - **Voz local offline (`whisper.cpp`) + IA híbrida (`ACP` / `BYOK` / `LLM` local / OpenRouter `ZDR`):** ya opera bajo **Tarjeta de Borrador Revisable**, `A02`/`D43`, prohibición de prellenar `normal` (`R17`), seudonimización de `PII` y borrado inmediato del audio ([voice-and-ai-assistant.md](voice-and-ai-assistant.md)).

### 8.2 Matriz: necesidad real del oftalmólogo $\rightarrow$ adaptación en Nightingale

| Necesidad clínica / operativa | Qué se extiende de Nightingale | Qué módulo o adaptación nueva se requiere | Modo |
|---|---|---|---|
| **1. Flujo secuencial técnico $\leftrightarrow$ oftalmólogo** `[F2][F3]` | `appointments` (`arrival_status`: `waiting` $\rightarrow$ `in_consultation`) y permisos por sección | Vista rápida de *pre-testing* para asistente/técnico autorizado antes de pasar al médico | Offline / sync |
| **2. Captura de `AV`, refracción y `PIO` con lateralidad estricta** `[F2][F3][F7][F8]` | `clinical_records` + `encounters` | **Módulo tipado nuevo:** ficha ocular estructurada con columnas obligatorias `OD` / `OS` / `OU`, escalas `Snellen`/`ETDRS`/`logMAR` y grilla refractiva | 100% offline (`SQLite` + `sync_outbox`) |
| **3. Seguimiento longitudinal de `PIO` y `AV` en consulta** `[F2][F12]` | `analytics` (`select_valid_series` en `series.py`) | Ampliar `MeasurementKind` (o serie ocular dedicada por `OD`/`OS`) y gráfico comparativo visita a visita en la ficha clínica | Offline en caché / online |
| **4. Esquemas anatómicos de segmento anterior y fondo de ojo** `[F1][F5][F6]` | Precedente visual de `odontogram` en `specialties` | **Módulo tipado nuevo:** lienzo anatómico `OD`/`OS` para hallazgos (p. ej. drusas, catarata, excavación papilar) con texto editable en la nota | 100% offline |
| **5. Agilidad en alto volumen (`7–10 min`) y plantillas por visita** `[F2][F4][F6]` | `services` (duraciones por tipo de visita) + `specialties/templates` (`TemplateSpecialty`) | Añadir `"ophthalmology"` a `TemplateSpecialty` y atajos de planes editables (*snippets*) que **nunca** prellenen hallazgos en `normal` (`R17`) | 100% offline |
| **6. Estudios diagnósticos (`OCT`, topografía, biometría, campo visual)** `[F9][F10][F11][F13]` | `diagnostic_results` (`DentalImagingModality` como precedente en `reports.py`) + blobs multipart (`P-20261227-02`) | Añadir `OphthalmicImagingModality` con lateralidad `OD`/`OS`/`OU` y **visor comparativo lado a lado** (actual vs. previo) dentro del examen | Metadatos offline; archivos online (S3/Garage) |
| **7. Cartas de derivación, recetas y consentimientos** `[F2][F4]` | `clinical_documents` (`REC`, `ORD`, `REF` ya implementado) | Plantilla estructurada de **receta óptica** (si se aprueba en producto) y consentimientos quirúrgicos específicos | Borrador offline; emisión online |
| **8. Comparación de rutas terapéuticas (`LIO`, cirugía, glaucoma)** `[F11]` | `care_plans` (`Plan A/B/C`, `alternative_group_id`) | Etiquetas clínicas oftalmológicas sobre `care_plans`, manteniendo aislamiento total respecto a `billing` | 100% offline |
| **9. *Recalls* crónicos (glaucoma, DMAE, retinopatía, post-op)** `[F2]` | `appointments` + sugerencias editables (patrón §7.4 de `specialty-clinical-domains.md`) | Regla de **sugerencia editable en Agenda** al cerrar consulta o plan (el médico o asistente confirma; nunca reserva automática) | Offline / sync |
| **10. Voz e IA sin *Structured-Data Gap* ni error `OD`/`OS`** `[F3][F4]` | `voice` (`whisper.cpp`) + `ai_assistant` (Tarjeta de Borrador `R17`/`A02`) | Enriquecer vocabulario/contexto oftalmológico del borrador y añadir **verificación explícita `OD`/`OS` (5 puntos)** en la Tarjeta antes de aplicar | Voz 100% offline; IA local u online |

### 8.3 Recorrido práctico de una consulta oftalmológica adaptada en Nightingale

1. **Agenda y recepción (`services` + `appointments`):** la clínica configura tipos de cita con duración propia (p. ej. *Control glaucoma 15 min*, *Evaluación retina 10 min*, *Preoperatorio catarata 30 min*). Al llegar el paciente, recepción marca `CheckIn` (`waiting`).
2. **Pre-testing técnico (`clinical_records` + `diagnostic_results`):** el técnico o asistente autorizado registra en los campos discretos `OD`/`OS` la `AV` inicial, refracción del autorrefractómetro, `PIO` del tonómetro y adjunta los PDF/imágenes del `OCT` o topógrafo.
3. **Exploración del oftalmólogo (`in_consultation`):** el médico abre la ficha única del paciente, revisa la tendencia longitudinal de `PIO`/`AV`, compara lado a lado el `OCT` actual frente al previo sin salir de Nightingale, anota hallazgos en lámpara de hendidura/fondo de ojo y dicta sus conclusiones por voz local (`whisper.cpp`).
4. **Control de seguridad en Tarjeta de Borrador (`A02` / `R17`):** si usó voz/IA, revisa la **Tarjeta de Borrador Revisable** verificando los 5 puntos (paciente, ojo `OD`/`OS`, medición/unidad, fuente del dato y plan) antes de confirmar la escritura en `SQLite`.
5. **Emisión, derivación y *recall* (`clinical_documents` + `care_plans` + `appointments`):** emite `REC` (farmacológica u óptica), `ORD` de nuevos estudios o carta de derivación `REF` en 1 clic; si plantea cirugía, registra `Plan A/B` en `care_plans`; y acepta o ajusta una sugerencia editable de próximo control (p. ej. *Control PIO en 3 meses*).
6. **Cierre y cobro aislado (`D62` + `billing`):** cierra la atención (`ClosePatientEncounter`; cualquier ajuste posterior queda como adenda inmutable) y recepción gestiona el cargo y cobro bimoneda `USD`/`VES` en `billing` sin ver ningún dato clínico.

### 8.4 Estrategia realista de integración con equipos diagnósticos

Dado que los conectores propietarios por marca y modelo de dispositivo son el mayor cuello de botella de soporte en EHR comerciales `[F2]`, Nightingale puede adaptarse con un enfoque escalonado y realista para consultorios independientes y clínicas de Latinoamérica:

- **Nivel 1 (MVP práctico, cero conectores propietarios):** captura rápida por teclado en campos discretos `OD`/`OS` para `AV`/`PIO`/refracción + importación manual de PDF/imágenes y lectura básica de cabecera **DICOM `OPT`** (`(0020,0062)` `R/L` $\rightarrow$ `OD`/`OS`, fabricante, protocolo) al adjuntar en `diagnostic_results` (carga multipart sobre Garage/S3) + visor comparativo lado a lado.
- **Nivel 2 (automatización local en escritorio Rust):** carpeta local monitoreada (*watch folder*) en el equipo del consultorio donde el `OCT` o topógrafo exporta reportes/DICOM; Nightingale detecta el archivo nuevo y abre una **confirmación humana obligatoria** de paciente y ojo (`OD`/`OS`) antes de vincularlo.
- **Fuera de alcance inicial:** desarrollar y mantener *drivers* propietarios por cada modelo de tonómetro o autorrefractómetro (`[F2]`).

### 8.5 Invariantes de Nightingale que protegen la adaptación y fronteras a decidir

- **Cero diagnósticos automáticos o `CDS` (`SRS §6.2`, `A02`):** Nightingale no clasificará queratocono, glaucoma ni patología retiniana automáticamente; cualquier índice calculado por un equipo externo (`BAD-D`, `KPI`, percentiles `RNFL`) se registra como dato/informe del equipo sujeto al criterio del médico (en línea con `[F12]`).
- **Cero prellenado silencioso en `normal` (`R17`):** las plantillas por tipo de visita guían el orden del examen o proponen borradores editables que exigen acción explícita del médico, jamás marcan hallazgos oculares como normales por defecto.
- **Separación estricta clínica $\leftrightarrow$ facturación (`D25`, `D27`):** los planes `Plan A/B/C` (p. ej. tipos de `LIO`) y las órdenes de estudios nunca almacenan precios, presupuestos ni cobros ([patient-billing.md](file:///C:/Users/Pedro/Documents/GitHub/nightingale-api/docs/patient-billing.md)).
- **Confidencialidad y privacidad (`D52`, `D58`):** ningún dato ocular o imagen sale hacia búsqueda administrativa, `appointment_histories` o rutas públicas de Patient Hub.

#### Fronteras abiertas a decidir antes de diseñar una Fase 1 de Oftalmología

1. **Alcance inicial:** validar si la primera entrega cubre **consulta oftalmológica ambulatoria general** (`AV`, refracción, `PIO`, biomicroscopía, fondo de ojo, receta óptica y adjuntos) antes de abordar subespecialidades (glaucoma/retina/córnea).
2. **Escalas y receta óptica:** definir si se soporta conversión/equivalencia `Snellen` $\leftrightarrow$ `logMAR` $\leftrightarrow$ `ETDRS` `[F7][F8]` y *(pregunta de producto fuera del alcance de las 14 fuentes)* un esquema estructurado de receta óptica (esfera, cilindro, eje, adición, distancia pupilar) en `clinical_documents`.
3. **Modalidades y cuota en Garage:** definir `OphthalmicImagingModality` en `diagnostic_results` (análoga a `DentalImagingModality`) y las políticas de tamaño/cuota para archivos DICOM/OCT (`50 MB–1 GB` `[F12]`).
4. **Reglas de *recall* hacia Agenda:** fijar cómo se proponen sugerencias editables de seguimiento crónico sin crear reservas automáticas.

### 8.6 Hoja de ruta exploratoria sugerida (sujeta a aprobación y al Playbook de 6 pasos)

- **Oleada A · Consulta oftalmológica ambulatoria base:** activación por cuenta (`SpecialtyModule`), ficha ocular tipada `OD`/`OS`/`OU` (`AV`, refracción, `PIO`, biomicroscopía y fondo de ojo bajo `R17`), serie longitudinal de `PIO`/`AV`, modalidades oftálmicas en `diagnostic_results` y receta óptica + `REF` en `clinical_documents`.
- **Oleada B · Productividad en alto volumen y seguimiento crónico:** comparador lado a lado de imágenes/estudios, atajos de planes editables (`R17`), verificación de 5 puntos + lateralidad `OD`/`OS` en la Tarjeta de Borrador de Voz/IA y sugerencias editables de *recall* hacia Agenda.
- **Oleada C · Subespecialidades e integración local avanzada:** lienzo anatómico interactivo `OD`/`OS`, lector local de metadatos DICOM `OPT` / carpeta monitoreada en Rust y vistas longitudinales dedicadas para glaucoma, retina y córnea/cataratas.

---

## 9. Fuentes, bibliografía completa y trazabilidad

### 9.1 Artefactos del cuaderno NotebookLM

- **Cuaderno origen:** *Innovaciones Tecnológicas en Oftalmología* — UUID: `e50b753a-be0c-4227-b9d5-b00f3a891439` — URL: https://notebook.google.com/notebook/e50b753a-be0c-4227-b9d5-b00f3a891439
- **`[B1]` Informe de síntesis (*Briefing Doc*):** *Informe de Síntesis: Tecnologías de Documentación, Diagnóstico por Imagen y Gestión de Datos en Oftalmología* — `artifact_id: 194070fc-7f1a-4eb9-bbcd-eaba6e2dc5f1` (generado el `2026-12-28T00:33:21Z`, equivalente al `2026-12-27 20:33` hora local `-04:00`, a partir de las 14 fuentes).
- **`[N1]` Nota guardada:** *Tecnología Oftalmológica* — `note_id: 0406be57-ba31-46a7-96eb-be6b2dbb60c1`.
- **`[C1]` Sesión de chat:** 4 turnos de preguntas y respuestas — `conversation_id: 8f396b7e-7fa9-402d-97d1-c32ad2c36c13` (flujos/mediciones/apoyo visual/*datasets*; soluciones y ahorro de tiempo; registro longitudinal de PIO; integración con equipos y protocolos DICOM/AAO).

### 9.2 Las 14 fuentes del cuaderno (`[F1]`–`[F14]`)

#### Tabla resumen

| ID | Título | Autor / Editorial | Fecha | Categoría | URL |
|---|---|---|---|---|---|
| `[F1]` | *Reporte de investigación: Software especializado en oftalmología* | Deep Research (NotebookLM) | 2026-12-27 | Síntesis interna | *Fuente de texto interna en NotebookLM* |
| `[F2]` | *Ophthalmology EHR Software: 9 Key Features (2027 Guide)* | Shannon Olsson / Ocuco | 2026-07-08 (mod. 2026-12-04) | EHR y flujo clínico | https://www.ocuco.com/blog/ophthalmology-ehr-software-key-features/ |
| `[F3]` | *AI Scribe for Ophthalmology: The Structured-Data Gap* | Patient Square Team | 2026-09-14 (act. 2026-12-01) | Escribas IA y gobernanza | https://patientsquare.com/us/blog/ai-scribe-for-ophthalmology/ |
| `[F4]` | *How Can AI Scribes Help Ophthalmology Practices Keep Up with High-Volume Clinical Documentation?* | Honey Health | 2026 | Escribas IA y operación | https://www.honeyhealth.ai/articles/how-can-ai-scribes-help-ophthalmology-practices-keep-up-with-high-volume-clinical-documentation |
| `[F5]` | *The Ophthalmology EHR System for Retina Specialists* | ModMed | — | EHR especializado (video) | https://www.modmed.com/resources/videos/ophthalmology-ehr-retina |
| `[F6]` | *Ophthalmology EMR Software for Eye-Care Workflows* | EMRDesk | 2026 | EHR especializado | https://emrdesk.com/specialties/ophthalmology |
| `[F7]` | *Snellen vs. ETDRS in VA Testing* | Winston Posvar, Andrew D. Pucker / *The Ophthalmologist* | 2024-02-19 | Escalas de agudeza visual | https://theophthalmologist.com/issues/2024/articles/feb/snellen-vs-etdrs-in-va-testing |
| `[F8]` | *Understanding the ETDRS Chart and Scale in Eye Examinations* | Juan Carlos / EyeCharts | 2023-01-27 | Escalas de agudeza visual | https://eyecharts.org/2023/01/27/understanding-the-etdrs-chart-and-scale-in-eye-examinations/ |
| `[F9]` | *Corneal Topography* | Uma Sridhar, Koushik Tripathy / NIH StatPearls | 2023-09-04 | Córnea y topografía | https://www.ncbi.nlm.nih.gov/books/NBK585055/ |
| `[F10]` | *T-OCT™ Topography* | Optopol Technology | s. f. (sitio © 2023–2025) | Software diagnóstico OCT | https://optopol.com/t-oct-topography/ |
| `[F11]` | *Eye tests: OCT, topography, biometry and visual fields* | Dr. André Magalhães Oliveira / Oftalmologia Algarve | 2026-10-27 | Pruebas diagnósticas | https://www.oftalmologiaalgarve.com/en/articles/eye-tests-oct-topography-biometry-visual-fields |
| `[F12]` | *Normative Databases for Imaging Instrumentation* | Realini T et al. / *J Glaucoma* (NIH PMC) | 2015-08 | Bases de referencia | https://pmc.ncbi.nlm.nih.gov/articles/PMC4699581/ |
| `[F13]` | *Retinal OCT \| Documentation for the AI-READI Dataset* | AI-READI Consortium | 2026-12-23 | Estándar DICOM y *dataset* | https://docs.aireadi.org/docs/1/dataset/retinal-oct/ |
| `[F14]` | *OCTAVE Dataset: Optical Coherence Tomography Annotated Volume Experiment* | Kermany D et al. / Zenodo (IOVS) | 2025-06-02 | *Dataset* público de IA | https://zenodo.org/records/14580071 |

#### Ficha bibliográfica detallada por fuente

- **`[F1]` Reporte de investigación: Software especializado en oftalmología.** Deep Research generado en NotebookLM (2026-12-27). *Source ID:* `c9314f90-5ca8-49ff-bb9d-170a41bfc853`. Consolida 13 fuentes externas sobre flujo clínico, mediciones, herramientas de anotación, apoyo visual y *datasets* comparativos.
- **`[F2]` Ophthalmology EHR Software: 9 Key Features (2027 Guide).** Olsson, Shannon (*Head of Solution Architecture & Product Strategy Lead, NA*). Ocuco, publicado el 2026-07-08, última modificación 2026-12-04. *Source ID:* `b2e65cdb-6d97-4157-ae89-bb1268441dae`. URL: https://www.ocuco.com/blog/ophthalmology-ehr-software-key-features/ — Documenta alto volumen (>100 pacientes/sesión), integración por *equipment links*, citas mixtas, cartas de derivación, *recalls* y flujos longitudinales de glaucoma y retina.
- **`[F3]` AI Scribe for Ophthalmology: The Structured-Data Gap.** Patient Square Team. Publicado el 2026-09-14, actualizado el 2026-12-01. *Source ID:* `8c9dafd4-40c8-4982-ae45-8345f06265f8`. URL: https://patientsquare.com/us/blog/ai-scribe-for-ophthalmology/ — Define la brecha entre narrativa y datos estructurados, lateralidad `OD`/`OS`, lista de verificación de 5 puntos, piloto de 4 visitas, reglas CMS/AMA y seguridad de audio en memoria.
- **`[F4]` How Can AI Scribes Help Ophthalmology Practices Keep Up with High-Volume Clinical Documentation?** Honey Health, 2026. *Source ID:* `ffd7e845-bb1a-4ebd-b536-e651318c865d`. URL: https://www.honeyhealth.ai/articles/how-can-ai-scribes-help-ophthalmology-practices-keep-up-with-high-volume-clinical-documentation — Documenta carga de 40–60 pacientes/día en retina, consultas de 7–10 min, 1–2 h/día fuera de horario, vocabulario (`BCVA`, `IOP`, `CDR`, `RNFL`), integración con equipos y cumplimiento HIPAA / SOC 2 Type II / BAA.
- **`[F5]` The Ophthalmology EHR System for Retina Specialists.** ModMed. *Source ID:* `c4b6a4b5-7645-4840-9b56-68d6b7201b14`. URL: https://www.modmed.com/resources/videos/ophthalmology-ehr-retina — Recurso en video (no expone texto plano directo vía `source_get_content`, indexado en `[F1]` y `[N1]`): dibujo sobre fondo de ojo con autorrelleno de texto, cálculo/copia de `CDR` y aprendizaje adaptativo.
- **`[F6]` Ophthalmology EMR Software for Eye-Care Workflows.** EMRDesk, 2026. *Source ID:* `af4b7572-6845-4de0-a4c3-6e0817a0da37`. URL: https://emrdesk.com/specialties/ophthalmology — Detalla modelos anatómicos interactivos `OD`/`OS`, comparación lado a lado de imágenes OCT/fondo de ojo y 11 *dot phrases* / plantillas en *Notes Studio* (`.amdplan`, `.cataractplan`, `.diabeticeye`, `.dryeye`, `.floatersplan`, `.glaucomaplan`, `.redeye`, etc.).
- **`[F7]` Snellen vs. ETDRS in VA Testing.** Posvar, Winston; Pucker, Andrew D. *The Ophthalmologist*, 2024-02-19. *Source ID:* `0672a370-30fc-4aed-91ea-37dbbf1ba717`. URL: https://theophthalmologist.com/issues/2024/articles/feb/snellen-vs-etdrs-in-va-testing — Compara precisión, reproducibilidad (`TRV`), tiempos de lectura, sesgo sistemático en visión baja, requisitos de protocolo y criterios FDA (`MCID` de 15 letras).
- **`[F8]` Understanding the ETDRS Chart and Scale in Eye Examinations.** Juan Carlos. *EyeCharts*, 2023-01-27. *Source ID:* `47b54979-15ce-4549-8c0e-4e5b8bceb4e7`. URL: https://eyecharts.org/2023/01/27/understanding-the-etdrs-chart-and-scale-in-eye-examinations/ — Detalla la escala ETDRS (`0–100` letras), equivalencias exactas con `logMAR` y `Snellen`, y su uso en pantallas digitales.
- **`[F9]` Corneal Topography.** Sridhar, Uma; Tripathy, Koushik. *StatPearls* [Internet], Treasure Island (FL): StatPearls Publishing; última actualización 2023-09-04. NCBI Bookshelf ID: `NBK585055`. *Source ID:* `1e1f0535-052a-416b-9bef-0000069cbb79`. URL: https://www.ncbi.nlm.nih.gov/books/NBK585055/ — Revisión clínica completa de Plácido, *Slit Scanning* y Scheimpflug, topografía vs. tomografía, índices de ectasia, clasificación Amsler-Krumeich y factores interferentes.
- **`[F10]` T-OCT™ Topography.** Optopol Technology. *Source ID:* `74c65b1f-98ef-4808-8c12-424ec173c4ae`. URL: https://optopol.com/t-oct-topography/ — Documenta mapas corneales basados en OCT (axial, tangencial, potencia total por *ray tracing*, altura, epitelio, paquimetría), clasificador de queratocono (`KPI`, `SAI`, `DSI`, `OSI`, `CSI`) y vistas comparativas *Single*/*Both*.
- **`[F11]` Eye tests: OCT, topography, biometry and visual fields.** Dr. André Magalhães Oliveira. *Oftalmologia Algarve*, 2026-10-27. *Source ID:* `bf60c73a-c166-4224-a4e4-58cf6bfe1a46`. URL: https://www.oftalmologiaalgarve.com/en/articles/eye-tests-oct-topography-biometry-visual-fields — Explica los 4 pilares instrumentales (OCT, topografía/tomografía, biometría óptica/ultrasónica para LIO y campo visual), dilatación pupilar (3–4 h) y suspensión de lentes de contacto (48 h / 7 d / 14 d).
- **`[F12]` Normative Databases for Imaging Instrumentation.** Realini T, Zangwill L, Flanagan J, Garway-Heath D, Patella VM, Johnson C, Artes P, Ben Gaddie I, Fingeret M. *J Glaucoma*. 2015 Aug;24(6):480–483. DOI: `10.1097/IJG.0000000000000152`, PMID: `25265003`, PMCID: `PMC4699581`. *Source ID:* `f4f9d7e5-46ff-41eb-92cc-379c156bbcaa`. URL: https://pmc.ncbi.nlm.nih.gov/articles/PMC4699581/ — Simposio Optometric Glaucoma Society / WGC 2013 sobre requisitos FDA (~300 sujetos), criterios de elegibilidad, covariables, falsos positivos y ajuste por tamaño del disco óptico.
- **`[F13]` Retinal OCT | Documentation for the AI-READI Dataset.** AI-READI Dataset Docs (`v1.0.0`, act. 2026-12-23). *Source ID:* `08424ad8-4355-4b67-8a0c-01df19f67cd7`. URL: https://docs.aireadi.org/docs/1/dataset/retinal-oct/ — Capas retinianas en OCT, protocolos de *Heidelberg Spectralis* / *Topcon Maestro2* / *Topcon Triton* y especificación exacta de etiquetas **NEMA DICOM** (`OPT`, `R/L`, dilatación, resolución).
- **`[F14]` OCTAVE Dataset: Optical Coherence Tomography Annotated Volume Experiment.** Kermany, D., Poon, W., Bawiskar, A., Nehra, N., Davarci, O., Das, G., Vasquez, M., Schaal, S., Raghunathan, R., & Wong, S. (2025-06-02). *Investigative Ophthalmology & Visual Science*, 66(6), 55. Zenodo (Version 1, licencia `CC-BY-SA 4.0`, `1.2 GB`). DOI: `10.5281/zenodo.14580071`. *Source ID:* `e849dc9f-bd1c-44cc-88d8-0816d67b2095`. URL: https://zenodo.org/records/14580071 (código asociado: https://github.com/Translational-Biophotonics-Laboratory/octvision3d).

### 9.3 Referencias primarias normativas, clínicas y científicas citadas en las fuentes (`[P1]`–`[P11]`)

- **`[P1]`** American Academy of Ophthalmology (AAO) EyeWiki: *Glaucoma Data Standards*. URL: https://eyewiki.aao.org/Glaucoma_Data_Standards (citado en `[F3]`).
- **`[P2]`** Centers for Medicare & Medicaid Services (CMS) MLN: *Complying with Medicare Signature Requirements* (Fact Sheet ICN 905364, abril 2024). URL: https://www.cms.gov/outreach-and-education/medicare-learning-network-mln/mlnproducts/downloads/signature_requirements_fact_sheet_icn905364.pdf (citado en `[F3]`).
- **`[P3]`** American Medical Association (AMA): *Policy H-480.931 (AI-generated medical-record content requires physician consent and final review)*. URL: https://policysearch.ama-assn.org/policyfinder/detail/cybersecurity?uri=%2FAMADoc%2FHOD.xml-H-480.931.xml (citado en `[F3]`).
- **`[P4]`** American Medical Association (AMA): *AI Specialty Collaborative AI Evaluation Guide* (2026). URL: https://www.ama-assn.org/practice-management/digital-health/ai-specialty-collaborative-ai-evaluation-guide (citado en `[F3]`).
- **`[P5]`** NEMA DICOM Standard PS3.3 Section A.52: *Ophthalmic Tomography Image IOD*. URL: https://dicom.nema.org/medical/dicom/current/output/html/part03.html#sect_A.52 (citado en `[F13]`).
- **`[P6]`** NEMA DICOM Standard PS3.16: *Content Mapping Resource — Context Groups (DCMR)*. URL: https://dicom.nema.org/medical/dicom/current/output/chtml/part16/PS3.16.html (citado en `[F13]`).
- **`[P7]`** Kaiser PK. *Prospective Evaluation of Visual Acuity Assessment: A Comparison of Snellen Versus ETDRS Charts in Clinical Practice (An AOS Thesis)*. Trans Am Ophthalmol Soc. 2009;107:311 (citado en `[F7]`).
- **`[P8]`** Lim LA et al. *Comparison of the ETDRS logMAR, 'compact reduced logMar' and Snellen charts in routine clinical practice*. Eye. 2010;24:673. URL: https://www.nature.com/articles/eye2009147 (citado en `[F7]`).
- **`[P9]`** Shamir RR et al. *Comparison of Snellen and Early Treatment Diabetic Retinopathy Study charts using a computer simulation*. Int J Ophthalmol. 2016;9:119 (citado en `[F7]`).
- **`[P10]`** Girkin CA et al. *Variation in optic nerve and macular structure with age and race with spectral-domain optical coherence tomography*. Ophthalmology. 2011;118:2403–2408 / Knight OJ et al., Arch Ophthalmol. 2012;130:312–318 (citados en `[F12]`).
- **`[P11]`** Kermany DS et al. *Identifying Retinal Features Using a Self-Configuring CNN for Clinical Intervention*. Invest Ophthalmol Vis Sci. 2025;66(6):55. DOI: `10.1167/iovs.66.6.55`, PMID: `40525921` (artículo asociado a `[F14]`).

### 9.4 Documentación interna de Nightingale consultada (para la sección exploratoria §8)

- [specialty-clinical-domains.md](file:///C:/Users/Pedro/Documents/GitHub/nightingale-api/docs/specialty-clinical-domains.md) (`nightingale-api` — Playbook de módulos de especialidad y activación modular por cuenta).
- [specialty-clinical-modules.md](specialty-clinical-modules.md) (`nightingale` — Especificación futura de módulos clínicos de especialidad en escritorio).
- [voice-and-ai-assistant.md](voice-and-ai-assistant.md) (`nightingale` — Fronteras y requisitos para voz local e IA híbrida).
- [patient-billing.md](file:///C:/Users/Pedro/Documents/GitHub/nightingale-api/docs/patient-billing.md) (`nightingale-api` — Separación estricta entre clínica y facturación).
- [P-20261227-01-general-medicine-core-api](file:///C:/Users/Pedro/Documents/GitHub/nightingale-api/tasks/P-20261227-01-general-medicine-core-api/plan.md) (`nightingale-api` — Base clínica transversal: `CIE-10`, `encounter_diagnoses`, `REF`/`REP`/`CST`, `arrival_status` y cierre `D62` con adendas).
- [P-20261227-02-ux-automation-ai-desktop](../../tasks/P-20261227-02-ux-automation-ai-desktop/plan.md) (`nightingale` — Blobs locales multipart `>47 KB`, `whisper.cpp`, IA híbrida y Tarjeta de Borrador `A02`/`R17`).

---

## 10. Glosario de siglas y abreviaturas

| Sigla | Significado |
|---|---|
| `AAO` | *American Academy of Ophthalmology* (Academia Americana de Oftalmología) |
| `ACP` | *Average Corneal Power* (potencia corneal promedio, §3.4) / *Agent Client Protocol* (protocolo de agente IA en Nightingale, §8) |
| `AMA` | *American Medical Association* (Asociación Médica Estadounidense) |
| `ART` | *Ambrósio Relational Thickness* (grosor relacional de Ambrósio) |
| `AV` | Agudeza visual |
| `BAA` | *Business Associate Agreement* (Acuerdo de Asociación Comercial bajo HIPAA) |
| `BAD-D` | *Belin-Ambrósio Enhanced Ectasia Display* (desviación total de ectasia) |
| `BCVA` | *Best-Corrected Visual Acuity* (agudeza visual mejor corregida) |
| `BFS` / `BFTE` | *Best-Fit Sphere* / *Best-Fit Toric Ellipsoid* (superficies de referencia en elevación corneal) |
| `BMO-MRW` | *Bruch's Membrane Opening – Minimum Rim Width* (ancho mínimo de anillo en cabeza del nervio óptico) |
| `BYOK` | *Bring Your Own Key* (uso de clave API propia del profesional en Nightingale) |
| `CDR` | *Cup-to-Disc Ratio* (relación copa/disco óptico) |
| `CDS` | *Clinical Decision Support* (soporte a decisiones clínicas) |
| `CKI` | *Central Keratoconus Index* (índice central de queratocono) |
| `CIE-10` | Clasificación Internacional de Enfermedades, 10.ª revisión (`ICD-10` en inglés) |
| `CMS` | *Centers for Medicare & Medicaid Services* |
| `CNN` | *Convolutional Neural Network* (red neuronal convolucional) |
| `CPT` / `E/M` | *Current Procedural Terminology* / *Evaluation and Management* (codificación médica EE. UU.) |
| `CSI` | *Center Surround Index* (índice centro-periferia corneal) |
| `CTI` | *Corneal Thickness Index* (índice de espesor corneal) |
| `DICOM` | *Digital Imaging and Communications in Medicine* |
| `DMAE` | Degeneración macular asociada a la edad (*AMD* en inglés) |
| `DOT` | *Department of Transportation* (EE. UU.) |
| `DSI` | *Differential Sector Index* (índice de sector diferencial corneal) |
| `EHR` / `EMR` | *Electronic Health Record* / *Electronic Medical Record* (historia clínica electrónica) |
| `ERSS` | *Ectasia Risk Score System* (escala de riesgo de ectasia poscirugía refractiva) |
| `ETDRS` | *Early Treatment Diabetic Retinopathy Study* (cartilla y escala de agudeza visual) |
| `FDA` | *U.S. Food and Drug Administration* |
| `FDT` | *Frequency-Doubling Technology* (perimetría de duplicación de frecuencia) |
| `HIPAA` | *Health Insurance Portability and Accountability Act* (ley de privacidad sanitaria de EE. UU.) |
| `HL7` / `FHIR` | *Health Level Seven* / *Fast Healthcare Interoperability Resources* (estándares de interoperabilidad clínica) |
| `HRT` | *Heidelberg Retina Tomograph* |
| `ICD-10` | *International Classification of Diseases, 10th Revision* (CIE-10) |
| `ICRS` | *Intracorneal Ring Segments* (segmentos de anillos intracorneales) |
| `IHA` / `IHD` | *Index of Height Asymmetry* / *Index of Height Decentration* |
| `ILM` | *Internal Limiting Membrane* (membrana limitante interna) |
| `IOD` | *Information Object Definition* (DICOM) |
| `IOP` / `PIO` | *Intraocular Pressure* / Presión intraocular |
| `IS` | *Inferior-Superior Asymmetry* (asimetría inferior-superior corneal) |
| `ISV` | *Index of Surface Variance* (índice de varianza superficial) |
| `IVA` | *Index of Vertical Asymmetry* (índice de asimetría vertical) |
| `KI` / `KPI` | *Keratoconus Index* / *Keratoconus Prediction Index* |
| `Kmax` | *Maximum Keratometry* (queratometría corneal máxima) |
| `LASIK` | *Laser-Assisted in Situ Keratomileusis* (cirugía refractiva láser corneal) |
| `LIO` | Lente intraocular (*IOL* en inglés) |
| `logMAR` | *Logarithm of the Minimum Angle of Resolution* |
| `LRI` | *Limbal Relaxing Incisions* (incisiones relajantes limbales) |
| `MCID` | *Minimal Clinically Important Difference* (diferencia mínima clínicamente importante) |
| `MRSE` | *Manifest Refraction Spherical Equivalent* (equivalente esférico de refracción manifiesta) |
| `MVP` | *Minimum Viable Product* (producto mínimo viable) |
| `NITBUT` | *Non-Invasive Tear Film Break-Up Time* (tiempo no invasivo de ruptura lagrimal) |
| `OCT` / `OCTA` | *Optical Coherence Tomography* / *OCT Angiography* |
| `OD` / `OS` / `OU` | *Oculus Dexter* (ojo derecho) / *Oculus Sinister* (ojo izquierdo) / *Oculus Uterque* (ambos ojos) |
| `ONH` | *Optic Nerve Head* (cabeza del nervio óptico) |
| `OPT` | Código de modalidad DICOM para *Ophthalmic Tomography* |
| `OSI` | *Opposite Sector Index* (índice de sector opuesto corneal) |
| `PHI` | *Protected Health Information* (información de salud protegida) |
| `PKP` | *Penetrating Keratoplasty* (queratoplastia penetrante) |
| `PPI` | *Pachymetric Progression Index* (índice de progresión paquimétrica) |
| `PRK` | *Photorefractive Keratectomy* (queratectomía fotorrefractiva) |
| `RGP` | *Rigid Gas Permeable* (lentes de contacto rígidas permeables al gas) |
| `RNFL` | *Retinal Nerve Fiber Layer* (capa de fibras nerviosas de la retina) |
| `RPE` | *Retinal Pigment Epithelium* (epitelio pigmentario de la retina) |
| `SAI` / `SRI` | *Surface Asymmetry Index* / *Surface Irregularity Index* |
| `SAP` | *Standard Automated Perimetry* (perimetría automatizada estándar) |
| `SD` | *Standard Deviation* (desviación estándar) |
| `Sim K` | *Simulated Keratometry* (queratometría simulada) |
| `SOAP` | *Subjective, Objective, Assessment, Plan* (estructura estándar de nota clínica) |
| `TRV` | *Test-Retest Variability* (variabilidad test-retest) |
| `ZDR` | *Zero Data Retention* (cero retención de datos) |
