import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';
import { webcrypto } from 'node:crypto';

function prototype() {
  const nodes = new Map();
  const handlers = new Map();
  const context = createContext({
    structuredClone, Intl, Date, URLSearchParams, crypto: webcrypto, HTMLElement: class {},
    location: { hash: '#/agenda' },
    setTimeout() { return 1; }, clearTimeout() {},
    FormData: class extends Map { constructor(form) { super(Object.entries(form.values || {})); } },
    dispatch(type, event) {
      for (const handler of handlers.get(type) || []) {
        handler(event);
        if (event.stopped) break;
      }
    },
    window: { addEventListener() {}, scrollTo() {} },
    document: {
      activeElement: null,
      addEventListener(type, handler) {
        if (!handlers.has(type)) handlers.set(type, []);
        handlers.get(type).push(handler);
      },
      querySelector() { return null; },
      querySelectorAll() { return []; },
      getElementById(id) {
        if (!nodes.has(id)) nodes.set(id, {
          innerHTML: '', textContent: '', value: '', open: false, addEventListener() {}, focus() {},
          classList: { add() {}, remove() {} }, setAttribute() {}, scrollIntoView() {},
          close() { this.open = false; }, showModal() { this.open = true; },
          querySelectorAll() { return []; },
          insertAdjacentHTML(_position, html) { this.innerHTML += html; },
        });
        return nodes.get(id);
      },
    },
  });
  runInContext(readFileSync('design-prototype/clinical.js', 'utf8'), context);
  runInContext(readFileSync('design-prototype/clinical-care.js', 'utf8'), context);
  runInContext(readFileSync('design-prototype/clinical-reports.js', 'utf8'), context);
  runInContext(readFileSync('design-prototype/clinical-specialty.js', 'utf8'), context);
  runInContext(readFileSync('design-prototype/clinical-dental.js', 'utf8'), context);
  runInContext(readFileSync('design-prototype/clinical-analytics.js', 'utf8'), context);
  const app = readFileSync('design-prototype/app.js', 'utf8').replace(/render\(\);\s*$/, '');
  runInContext(app, context);
  return source => runInContext(source, context);
}

test('La ficha clínica conserva identidad, navegación y rutas por paciente', () => {
  const run = prototype();
  const html = run("clinicalPage('paciente/p1/clinica/resumen')");
  assert.match(html, /Ana María Rodríguez/);
  assert.match(html, /Registro clínico/);
  assert.match(html, /paciente\/p1\/clinica\/mediciones/);
  assert.match(html, /124 \/ 78/);
  assert.match(run("patientRecord('p1')"), /paciente\/p1\/clinica\/resumen/);
});

test('La navegación clínica agrupa enlaces legibles y mantiene activa la sección del detalle', () => {
  const run = prototype();
  run("state.viewerRole='assistant'; clinicalState.permissions[clinicalState.permissionMember].allergies='none'");
  const html = run("clinicalNavigation('p1','notas')");
  assert.match(html, /Resumen.*Historial/s);
  assert.match(html, /Datos de referencia.*Perfil clínico.*Atención y seguimiento/s);
  assert.match(html, /href="#\/paciente\/p1\/clinica\/notas" aria-current="page"/);
  assert.doesNotMatch(html, /alergias/i);
});

test('Un permiso none oculta datos, conteos y accesos directos de la sección', () => {
  const run = prototype();
  run("state.viewerRole='assistant'; clinicalState.permissions[clinicalState.permissionMember]={allergies:'none'}");
  assert.equal(run("clinicalRows('p1','allergies').length"), 0);
  assert.equal(run("clinicalRecordById('p1','allergies','allergy-1')"), null);
  assert.doesNotMatch(run("clinicalPage('paciente/p1/clinica/resumen')"), /Penicilina/);
  assert.doesNotMatch(run("clinicalPage('paciente/p1/clinica/alergias/allergy-1')"), /Penicilina/);
  assert.match(run("clinicalPage('paciente/p1/clinica/alergias/allergy-1')"), /No tienes acceso/);
});

test('Solo lectura bloquea el editor y la escritura, también offline', () => {
  const run = prototype();
  run("state.viewerRole='assistant'; state.scenario='offline'; clinicalState.permissions[clinicalState.permissionMember]={notes:'read'}");
  assert.match(run("clinicalPage('paciente/p1/clinica/notas/nuevo')"), /solo lectura/);
  assert.match(run("clinicalSave('p1','notes','',{body:'Texto'},0)"), /No tienes permiso/);
});

test('Fechas parciales conservan precisión y rechazan días imposibles', () => {
  const run = prototype();
  for (const date of ['2022','2022-06','2024-02-29']) assert.equal(run(`clinicalValidDate('${date}')`), true);
  for (const date of ['2023-02-29','2026-13','2026-04-31','22/10/2026']) assert.equal(run(`clinicalValidDate('${date}')`), false);
});

test('Una lista vacía no declara ninguna alergia conocida', () => {
  const run = prototype();
  const html = run("clinicalPage('paciente/p9/clinica/alergias')");
  assert.match(html, /Revisión: Sin registrar/);
  assert.doesNotMatch(html, /Revisión: Ninguna conocida/);
});

test('Crear y corregir una condición conserva una sola entidad y sus versiones', () => {
  const run = prototype();
  const payload = "{name:'Condición de ejemplo',clinicalStatus:'active',verificationStatus:'unconfirmed',source:'patient',date:'2020'}";
  assert.equal(run(`clinicalSave('p9','conditions','',${payload},0)`), '');
  run("globalThis.record=clinicalRows('p9','conditions')[0]");
  assert.equal(run("clinicalSave('p9','conditions',record.id,{name:'Nombre corregido',clinicalStatus:'active',verificationStatus:'confirmed',source:'patient',date:'2020'},1)"), '');
  assert.equal(run("clinicalRows('p9','conditions').length"), 1);
  assert.equal(run("clinicalRows('p9','conditions')[0].history.length"), 2);
  assert.equal(run("clinicalState.reviews.p9.conditions.state"), 'has_entries');
});

test('La última visita y las atenciones no se deducen de citas ni notas', () => {
  const run = prototype();
  const before = run("state.appointments.find(a=>a.id==='a1').status");
  assert.equal(run("clinicalSave('p1','encounters','',{professionalId:'elena',appointmentId:'a1',date:'2026-10-22T09:00',endedAt:'',reason:'Consulta',source:'patient'},0)"), '');
  assert.equal(run("state.appointments.find(a=>a.id==='a1').status"), before);
  assert.equal(run("clinicalSave('p9','notes','',{body:'Nota sin atención',encounterId:''},0)"), '');
  assert.equal(run("clinicalRows('p9','encounters').length"), 0);
});

test('Un antecedente familiar exige persona relacionada y no crea condiciones', () => {
  const run = prototype();
  assert.match(run("clinicalValidate('p9','antecedents',{category:'family',content:'Relato',relatedPerson:''})"), /persona relacionada/);
  assert.equal(run("clinicalSave('p9','antecedents','',{category:'family',content:'Relato',relatedPerson:'Padre',source:'patient',date:'2020',encounterId:''},0)"), '');
  assert.equal(run("clinicalRows('p9','conditions').length"), 0);
});

test('Las mediciones aceptan presión parcial y saturación cero, sin inventar valores', () => {
  const run = prototype();
  assert.equal(run("clinicalValidate('p1','measurements',{kind:'blood_pressure',systolic:'120',diastolic:'',date:'2026-10-22T09:00'})"), '');
  assert.equal(run("clinicalValidate('p1','measurements',{kind:'oxygen_saturation',value:'0',date:'2026-10-22T09:00'})"), '');
  assert.match(run("clinicalValidate('p1','measurements',{kind:'blood_pressure',systolic:'',diastolic:'',date:'2026-10-22T09:00'})"), /al menos un valor/);
  assert.match(run("clinicalValidate('p1','measurements',{kind:'temperature',value:'99',date:'2026-10-22T09:00'})"), /límite de captura/);
});

test('Corregir una toma no añade otro punto vigente', () => {
  const run = prototype();
  assert.equal(run("clinicalSave('p1','measurements','measurement-1',{kind:'weight',value:'68.2',date:'2026-10-15T09:05',encounterId:'encounter-1'},1)"), '');
  assert.equal(run("clinicalRows('p1','measurements').filter(r=>r.kind==='weight').length"), 2);
  assert.equal(run("clinicalRecordById('p1','measurements','measurement-1').history[0].value"), '68.4');
});

test('Administrada aquí exige una atención válida del mismo paciente', () => {
  const run = prototype();
  assert.match(run("clinicalValidate('p1','immunizations',{name:'Vacuna',date:'2026',recordKind:'administered_here'})"), /atención válida/);
  assert.match(run("clinicalValidate('p9','immunizations',{name:'Vacuna',date:'2026',recordKind:'administered_here',encounterId:'encounter-1'})"), /mismo paciente|este paciente/);
  assert.equal(run("clinicalValidate('p1','immunizations',{name:'Vacuna',date:'2025',recordKind:'reported',encounterId:''})"), '');
});

test('Los errores conservan el estado y un resultado desconocido no duplica', () => {
  const run = prototype();
  run("clinicalState.mode='save-error'");
  assert.match(run("clinicalSave('p9','notes','',{body:'No perder'},0)"), /campos se conservan/);
  assert.equal(run("clinicalRows('p9','notes').length"), 0);
  run("clinicalState.mode='unknown'");
  assert.equal(run("clinicalSave('p9','notes','',{body:'No duplicar'},0)"), '');
  const id = run('clinicalState.pending.operationId');
  assert.match(run("clinicalSave('p9','notes','',{body:'No duplicar'},0)"), /resultado por comprobar/);
  assert.equal(run('clinicalState.pending.operationId'), id);
});

test('El conflicto conserva propuesta y registro actual por separado', () => {
  const run = prototype();
  assert.match(run("clinicalSave('p1','conditions','condition-1',{name:'Mi propuesta',clinicalStatus:'active',verificationStatus:'confirmed',source:'patient',date:'2022'},0)"), /revisión/);
  assert.equal(run("clinicalRecordById('p1','conditions','condition-1').name"), 'Hipertensión arterial');
  assert.equal(run('clinicalState.conflicts[0].draft.name'), 'Mi propuesta');
});

test('Una anulación terminal no permite editar ni cuenta en el resumen', () => {
  const run = prototype();
  run("const r=clinicalRecords.find(r=>r.id==='allergy-1');clinicalCommit({...r,invalid:true,version:2,history:structuredClone(r.history)})");
  assert.equal(run("clinicalRows('p1','allergies').length"), 0);
  assert.equal(run('clinicalState.reviews.p1.allergies.state'), 'unknown');
  assert.match(run("clinicalSave('p1','allergies','allergy-1',{name:'Otra sustancia'},2)"), /anulado/);
});

test('El resumen clínico conserva su alcance sin recetas ni alertas', () => {
  const run = prototype();
  const html = run("clinicalPage('paciente/p1/clinica/resumen')");
  assert.doesNotMatch(html, /receta|percentil|diagnóstico automatizado/i);
  assert.match(run("appointmentDetail(state.appointments[0])"), /Marcar cita atendida/);
});

test('Los ocho editores contienen sus campos y una acción de guardar', () => {
  const run = prototype();
  const expected = {
    perfil: 'name="sexAtBirth"', condiciones: 'name="verificationStatus"',
    alergias: 'name="reaction"', atenciones: 'name="professionalId"',
    notas: 'name="body"', antecedentes: 'name="relatedPerson"',
    mediciones: 'name="kind"', vacunas: 'name="recordKind"',
  };
  for (const [slug, field] of Object.entries(expected)) {
    const html = run(`clinicalPage('paciente/p1/clinica/${slug}/nuevo')`);
    assert.ok(html.includes(field), slug);
    assert.match(html, /id="clinical-form"/);
    assert.match(html, /type="submit"/);
  }
});

test('La dueña administra los doce permisos publicados y la asistente ve su acceso efectivo', () => {
  const run = prototype();
  const openapi = JSON.parse(readFileSync('docs/contracts/api-v1/openapi.json', 'utf8'));
  const fields = Object.keys(openapi.components.schemas.ClinicalPermissions.properties).sort();
  const names = [...run('clinicalPermissionsPage()').matchAll(/<select name="(\w+)"/g)].map(([, key]) => key).sort();
  assert.deepEqual(names, fields);
  run("globalThis.levels=Object.fromEntries(clinicalPermissionSections.map(([s])=>[s,'read'])); levels.specialtyTemplates='none';state.scenario='offline'");
  assert.match(run("clinicalSavePermissions('staff-lucia',levels)"), /conexión/);
  assert.equal(run("clinicalState.permissions['staff-lucia'].measurements"), 'read_write');
  run("state.scenario='normal'");
  assert.equal(run("clinicalSavePermissions('staff-lucia',levels)"), '');
  run("state.viewerRole='assistant';state.scenario='offline'");
  assert.match(run("clinicalSavePermissions('staff-lucia',levels)"), /Solo la dueña/);
  assert.equal(run("clinicalPermission('measurements')"), 'read');
  assert.equal(run("clinicalPermission('declaredMedications')"), 'read');
  assert.match(run("clinicalPage('paciente/p1/clinica/odontologia')"), /No tienes acceso/);
  const ownAccess = run('clinicalPermissionsPage()');
  assert.match(ownAccess, /Lucía Torres/);
  assert.match(ownAccess, /Especialidad y odontología.*Sin acceso/);
  assert.doesNotMatch(ownAccess, /<select|Guardar permisos/);
});

test('Un acceso retirado y una sección desconocida no heredan permiso clínico', () => {
  const run = prototype();
  assert.equal(run("clinicalPermission('unknownSection')"), 'none');
  run("state.viewerRole='assistant';teamMembers.find(m=>m.id==='staff-lucia').active=false");
  assert.equal(run("clinicalPermission('conditions')"), 'none');
});

test('Historia y centro de revisión filtran secciones antes de mostrar referencias', () => {
  const run = prototype();
  run("clinicalSave('p1','conditions','condition-1',{name:'Propuesta',clinicalStatus:'active',verificationStatus:'confirmed',source:'patient',date:'2022'},0)");
  assert.equal(run('clinicalReviewItems().length'), 1);
  run("state.viewerRole='assistant';clinicalState.permissions['staff-lucia']={conditions:'none',allergies:'none'}");
  assert.equal(run('clinicalReviewItems().length'), 0);
  const history = run("clinicalHistory('p1')");
  assert.doesNotMatch(history, /condition-1|allergy-1|Hipertensión|Penicilina/);
});

test('Sin conexión, la historia completa no se confunde con la vista actual local', () => {
  const run = prototype();
  run("state.scenario='offline'");
  assert.match(run("clinicalVersionHistory(clinicalRecords.find(r=>r.id==='note-1'))"), /historia completa necesita conexión/);
  assert.match(run("clinicalPage('paciente/p1/clinica/notas/note-1')"), /La paciente aporta información/);
});

test('La información no descargada no se presenta como una lista clínica vacía', () => {
  const run = prototype();
  run("clinicalState.mode='not-downloaded'");
  const html = run("clinicalPage('paciente/p1/clinica/condiciones')");
  assert.match(html, /aún no está en el equipo/);
  assert.doesNotMatch(html, /Hipertensión|Sin registros disponibles/);
});

test('Una corrección que cambia el tipo no conserva componentes de presión ajenos', () => {
  const run = prototype();
  assert.equal(run("clinicalSave('p1','measurements','measurement-3',{kind:'weight',value:'69',date:'2026-10-15T09:06',encounterId:'encounter-1'},1)"), '');
  assert.equal(run("clinicalRecordById('p1','measurements','measurement-3').systolic"), '');
  assert.equal(run("clinicalRecordById('p1','measurements','measurement-3').diastolic"), '');
});

test('Un perfil por paciente y una serie ordenada por fecha real de toma', () => {
  const run = prototype();
  assert.match(run("clinicalSave('p1','clinicalProfile','',{sexAtBirth:'unknown',source:'unknown'},0)"), /ya existe/);
  assert.equal(run("clinicalSave('p1','measurements','',{kind:'weight',value:'67',date:'2020-01-15T09:00',encounterId:''},0)"), '');
  assert.equal(run("clinicalRows('p1','measurements').find(r=>r.kind==='weight').date"), '2026-10-15T09:05');
});

test('Cambiar de sección limpia la búsqueda anterior y un valor vacío no se vuelve cero', () => {
  const run = prototype();
  run("clinicalPage('paciente/p1/clinica/condiciones');clinicalState.query='Hipertensión'");
  assert.match(run("clinicalPage('paciente/p1/clinica/vacunas')"), /Influenza/);
  assert.equal(run('clinicalState.query'), '');
  assert.match(run("clinicalSave('p1','measurements','',{kind:'oxygen_saturation',value:' ',date:'2026-10-22T09:00'},0)"), /al menos un valor/);
});

test('Ningún texto clínico se inyecta como HTML', () => {
  const run = prototype();
  assert.equal(run("clinicalSave('p9','notes','',{body:'<img src=x onerror=alert(1)>',encounterId:''},0)"), '');
  const html = run("clinicalPage('paciente/p9/clinica/notas')");
  assert.match(html, /&lt;img/);
  assert.doesNotMatch(html, /<img src=x/);
});

test('La relación con una cita se precarga solo para el paciente correcto', () => {
  const run = prototype();
  run("location.hash='#/paciente/p1/clinica/atenciones/nuevo?cita=a1'");
  assert.match(run("clinicalPage('paciente/p1/clinica/atenciones/nuevo')"), /value="a1" selected/);
  assert.doesNotMatch(run("clinicalPage('paciente/p9/clinica/atenciones/nuevo')"), /value="a1"/);
});

test('El despachador construye todas las rutas del catálogo, incluidas las anteriores', () => {
  const run = prototype();
  const paths = Array.from(run('screens.flatMap(([,items])=>items.map(([path])=>path))'));
  assert.equal(paths.filter(path => !path.includes('/medicacion')&&!path.includes('/cuidados')&&!path.includes('/informes')&&!path.includes('/plantillas-especialidad')&&!path.includes('/clinica/especialidad')&&!path.includes('/odontologia')&&!path.includes('/mediciones/series')&&!path.includes('/mediciones/crecimiento')).length, 83);
  assert.equal(paths.filter(path => path.includes('/medicacion')).length, 6);
  assert.equal(paths.filter(path => path.includes('/cuidados')).length, 27);
  assert.equal(paths.filter(path => path.includes('/informes')).length, 20);
  assert.equal(paths.filter(path => path.includes('/plantillas-especialidad')).length, 6);
  assert.equal(paths.filter(path => path.includes('/clinica/especialidad')).length, 7);
  assert.equal(paths.filter(path => path.includes('/odontologia')).length, 18);
  assert.equal(paths.filter(path => path.includes('/mediciones/series')).length, 3);
  assert.equal(paths.filter(path => path.includes('/mediciones/crecimiento')).length, 3);
  assert.equal(new Set(paths).size, paths.length);
  for (const path of paths) {
    run(`location.hash=${JSON.stringify('#/'+path)}; render()`);
    assert.ok(run("document.getElementById('app').innerHTML.length") > 100, path);
  }
});

test('La revocación clínica también oculta los conflictos fuera de la ficha', () => {
  const run = prototype();
  run("clinicalSave('p1','conditions','condition-1',{name:'Propuesta',clinicalStatus:'active',verificationStatus:'confirmed',source:'patient',date:'2022'},0);clinicalState.mode='revoked'");
  assert.equal(run('clinicalReviewItems().length'), 0);
  assert.equal(run("clinicalRows('p1','conditions').length"), 0);
});

test('El envío real del formulario guarda la nota y limpia la marca de edición', () => {
  const run = prototype();
  run(`globalThis.form={id:'clinical-form',dataset:{patient:'p9',section:'notes',record:'',version:'0',dirty:'true'},values:{body:'Nota guardada desde submit',encounterId:''},removeAttribute(name){if(name==='data-dirty')delete this.dataset.dirty;}};
    dispatch('submit',{target:form,preventDefault(){},stopImmediatePropagation(){this.stopped=true;}});`);
  assert.equal(run("clinicalRows('p9','notes')[0].body"), 'Nota guardada desde submit');
  assert.equal(run('form.dataset.dirty'), undefined);
  assert.equal(run('location.hash'), '#/paciente/p9/clinica/notas');
});

test('Un fallo al enviar conserva los campos y permite volver a intentar en el mismo editor', () => {
  const run = prototype();
  run(`clinicalState.mode='save-error';globalThis.form={id:'clinical-form',dataset:{patient:'p9',section:'notes',record:'',version:'0',dirty:'true'},values:{body:'Conservar mi texto'},
    querySelector(){return document.getElementById('form-error');},removeAttribute(){delete this.dataset.dirty;},
    requestSubmit(){dispatch('submit',{target:this,preventDefault(){},stopImmediatePropagation(){this.stopped=true;}});}};form.requestSubmit();`);
  assert.equal(run('form.values.body'), 'Conservar mi texto');
  assert.equal(run('form.dataset.dirty'), 'true');
  assert.match(run("document.getElementById('form-error').textContent"), /campos se conservan/);
  assert.match(run("document.getElementById('form-error').innerHTML"), /Volver a intentar/);
  assert.equal(run("clinicalRows('p9','notes').length"), 0);
  run(`dispatch('click',{target:{closest(selector){return selector==='[data-clinical]'?{dataset:{clinical:'retry-save'},closest(){return form;}}:null;}}});`);
  assert.equal(run("clinicalRows('p9','notes')[0].body"), 'Conservar mi texto');
  assert.equal(run('form.dataset.dirty'), undefined);
});

test('Comprobar el resultado usa la intención conservada una sola vez', () => {
  const run = prototype();
  run(`clinicalState.mode='unknown';clinicalSave('p9','notes','',{body:'Un solo registro'},0);globalThis.pendingId=clinicalState.pending.draft.id;
    globalThis.firstCheck='check-result:'+clinicalState.pending.operationId;
    globalThis.check=(clinical)=>dispatch('click',{target:{closest(selector){return selector==='[data-clinical]'?{dataset:{clinical}}:null;}}});
    state.scenario='offline';check(firstCheck);`);
  assert.equal(run("clinicalRows('p9','notes').length"), 0);
  assert.equal(run("'check-result:'+clinicalState.pending.operationId"), run('firstCheck'));
  run("state.scenario='normal';check(firstCheck);check(firstCheck)");
  assert.equal(run("clinicalRows('p9','notes').length"), 1);
  assert.equal(run("clinicalRows('p9','notes')[0].id===pendingId"), true);
  assert.equal(run("clinicalRows('p9','notes')[0].local"), false);
  assert.equal(run('clinicalState.pending'), null);
  run("clinicalState.mode='unknown';clinicalSave('p9','notes','',{body:'Segunda intención'},0);check(firstCheck)");
  assert.equal(run("clinicalRows('p9','notes').length"), 1);
  assert.equal(run("clinicalState.pending.draft.body"), 'Segunda intención');
});

test('La confirmación de anulación conserva la historia y retira la entrada vigente', () => {
  const run = prototype();
  run(`location.hash='#/paciente/p1/clinica/alergias/allergy-1';
    dispatch('click',{target:{closest(selector){return selector==='[data-clinical]'?{dataset:{clinical:'invalidate:allergy-1'}}:null;}}});
    document.getElementById('clinical-invalidation-reason').value='Registro de ejemplo duplicado';
    dispatch('click',{target:{closest(selector){return selector==='[data-clinical]'?{dataset:{clinical:'confirm-invalidate:allergy-1'}}:null;}}});`);
  assert.equal(run("clinicalRows('p1','allergies').length"), 0);
  assert.equal(run("clinicalRecordById('p1','allergies','allergy-1').history.length"), 2);
  assert.equal(run("clinicalRecordById('p1','allergies','allergy-1').invalidationReason"), 'Registro de ejemplo duplicado');
});

test('Medicación admite fechas parciales, conserva los campos ausentes y rechaza periodos invertidos', () => {
  const run = prototype();
  const editor = run("clinicalPage('paciente/p9/clinica/medicacion/nuevo')");
  assert.match(editor, /<select name="sourceType" required/);
  assert.match(editor, /Persona cuidadora/);
  assert.match(run("clinicalSave('p9','declaredMedications','',{name:'Ejemplo',sourceType:'unknown'},0)"), /selecciona la fuente/);
  assert.match(run("clinicalSave('p9','declaredMedications','',{name:'Ejemplo',sourceType:'patient',startDate:'2024-02',endDate:'2023'},0)"), /anterior al inicio/);
  assert.equal(run("clinicalSave('p9','declaredMedications','',{name:'Ejemplo',sourceType:'patient',startDate:'2024-02-29',endDate:'2024-02',doseDescription:''},0)"), '');
  const record = run("clinicalRows('p9','declaredMedications')[0]");
  assert.equal(record.endDate, '2024-02');
  assert.equal(record.doseDescription, undefined);
  assert.equal(record.reviewStatus, 'declared');
  assert.doesNotMatch(run(`clinicalPage('paciente/p9/clinica/medicacion/${record.id}')`), /Dosis declarada/);
});

test('Editar medicación conserva el filtro, la atención de origen y la versión anterior', () => {
  const run = prototype();
  run(`location.hash='#/paciente/p1/clinica/medicacion';render();clinicalState.query='losartán';state.scenario='offline';
    globalThis.form={id:'clinical-form',dataset:{patient:'p1',section:'declaredMedications',record:'medication-1',version:'1',dirty:'true'},values:{name:'Losartán (según paciente)',sourceType:'patient',startDate:'2024-05',doseDescription:'Dato referido'},removeAttribute(){delete this.dataset.dirty;}};
    dispatch('submit',{target:form,preventDefault(){},stopImmediatePropagation(){this.stopped=true;}});`);
  assert.equal(run('form.dataset.dirty'), undefined);
  assert.equal(run('clinicalState.query'), 'losartán');
  assert.equal(run("clinicalRecordById('p1','declaredMedications','medication-1').encounterId"), 'encounter-1');
  assert.equal(run("clinicalRecordById('p1','declaredMedications','medication-1').history[0].name"), 'Losartán');
  assert.match(run("clinicalPage('paciente/p1/clinica/medicacion')"), /Losartán \(según paciente\)/);
  assert.doesNotMatch(run("clinicalPage('paciente/p1/clinica/medicacion')"), /Loratadina/);
});

test('Revisión y anulación de un medicamento registran eventos distintos y conservan su fuente', () => {
  const run = prototype();
  run(`globalThis.clinicalClick=(clinical)=>dispatch('click',{target:{closest(selector){return selector==='[data-clinical]'?{dataset:{clinical}}:null;}}});
    location.hash='#/paciente/p1/clinica/medicacion/medication-1';render();state.scenario='offline';
    clinicalClick('review-medication:medication-1');`);
  assert.match(run("document.getElementById('dialog').innerHTML"), /Fuente registrada: Paciente/);
  run("clinicalClick('confirm-medication-review:medication-1:1')");
  assert.equal(run("clinicalRecordById('p1','declaredMedications','medication-1').sourceType"), 'patient');
  assert.match(run("clinicalPage('paciente/p1/clinica/medicacion/medication-1')"), /Revisó.*Elena Arias/s);
  assert.doesNotMatch(run("clinicalPage('paciente/p1/clinica/medicacion/medication-1')"), /Marcar como revisado/);
  run("clinicalClick('invalidate:medication-1');clinicalClick('confirm-invalidate:medication-1:2')");
  assert.match(run("document.getElementById('dialog-error').textContent"), /motivo de la anulación/);
  run("document.getElementById('clinical-invalidation-reason').value='Registro duplicado';clinicalClick('confirm-invalidate:medication-1:2')");
  assert.equal(run("clinicalRows('p1','declaredMedications').some(r=>r.id==='medication-1')"), false);
  assert.match(run("clinicalPage('paciente/p1/clinica/medicacion/medication-1/historia')"), /historia completa necesita conexión/);
  run("state.scenario='normal'");
  const history = run("clinicalPage('paciente/p1/clinica/medicacion/medication-1/historia')");
  assert.match(history, /Versión 1.*Declarado.*Ediciones en este equipo.*Versión 3.*Registro duplicado.*Versión 2.*Revisado/s);
});

test('Una revisión de medicamento por comprobar conserva una sola intención', () => {
  const run = prototype();
  run("clinicalState.mode='unknown';globalThis.medication=clinicalRecordById('p1','declaredMedications','medication-1')");
  assert.equal(run("clinicalChangeMedication(medication,1,'review')"), '');
  const intention = run('clinicalState.pending.operationId');
  assert.match(run("clinicalChangeMedication(medication,1,'review')"), /misma intención/);
  assert.equal(run('clinicalState.pending.operationId'), intention);
  assert.equal(run("clinicalRecordById('p1','declaredMedications','medication-1').reviewStatus"), 'declared');
  run(`dispatch('click',{target:{closest(selector){return selector==='[data-clinical]'?{dataset:{clinical:'check-result:'+clinicalState.pending.operationId}}:null;}}});`);
  assert.equal(run("clinicalRecordById('p1','declaredMedications','medication-1').history.length"), 2);
});

test('Medicación vuelve a comprobar acceso al abrir detalle, editor e historia', () => {
  const run = prototype();
  run("state.viewerRole='assistant';clinicalState.permissions['staff-lucia'].declaredMedications='read'");
  const path = 'paciente/p1/clinica/medicacion/medication-1';
  assert.match(run(`clinicalPage('${path}')`), /Losartán.*Solo lectura/s);
  assert.doesNotMatch(run(`clinicalPage('${path}')`), /Marcar como revisado|Anular por error/);
  assert.match(run(`clinicalPage('${path}/editar')`), /solo lectura/);
  assert.match(run(`clinicalPage('${path}/historia')`), /Versión 1/);
  run("clinicalState.permissions['staff-lucia'].declaredMedications='none'");
  assert.match(run(`clinicalPage('${path}/historia')`), /No tienes acceso/);
  assert.doesNotMatch(run(`clinicalPage('${path}/historia')`), /Losartán|Versión 1|medication-1/);
});

test('Un plan preventivo se crea sin condición ni atención y exige un periodo válido', () => {
  const run = prototype();
  assert.match(run("careSavePlan('p9','','plan-edit',{name:'Preventivo',conditionId:'condition-1'},0).error"), /condición disponible/);
  assert.match(run("careSavePlan('p9','','plan-edit',{name:'Preventivo',encounterId:'encounter-1'},0).error"), /atención disponible/);
  assert.match(run("careSavePlan('p9','','plan-edit',{name:'Preventivo',startDate:'2026-10',expectedEndDate:'2026-02'},0).error"), /fin previsto/);
  run("state.scenario='offline'; globalThis.plan=careSavePlan('p9','','plan-edit',{name:'Preventivo',startDate:'2026-10'},0).draft");
  assert.equal(run('plan.conditionId'), null);
  assert.equal(run('plan.encounterId'), null);
  assert.equal(run('plan.planStatus'), 'active');
  assert.match(run("clinicalPage('paciente/p9/clinica/cuidados/'+plan.id)"), /Preventivo/);
  assert.match(run("clinicalPage('paciente/p9/clinica/cuidados/'+plan.id+'/historia')"), /historia completa necesita conexión/);
});

test('El cambio de estado exige motivo al suspender o cerrar, conserva versiones y deja el estado terminal fijo', () => {
  const run = prototype();
  const change = (status, reason, v) => run(`careSavePlan('p1','care-1','plan-status',{planStatus:${JSON.stringify(status)},statusReason:${JSON.stringify(reason)}},${v})`);
  assert.match(change('suspended', '', 1).error, /motivo/);
  assert.equal(change('suspended', 'Seguimiento en pausa', 1).error, '');
  assert.equal(change('active', '', 2).error, '');
  assert.equal(change('closed', 'Seguimiento concluido', 3).error, '');
  assert.match(change('active', '', 4).error, /definitivo/);
  assert.doesNotMatch(run("clinicalPage('paciente/p1/clinica/cuidados/care-1')"), /Cambiar estado/);
  const history = run("clinicalPage('paciente/p1/clinica/cuidados/care-1/historia')");
  assert.match(history, /Versión 4.*Seguimiento concluido.*Versión 2.*Seguimiento en pausa/s);
  run("globalThis.other=careSavePlan('p9','','plan-edit',{name:'Otro seguimiento'},0).draft");
  assert.equal(run("careSavePlan('p9',other.id,'plan-status',{planStatus:'cancelled',statusReason:'Cancelación de prueba'},1).error"), '');
  assert.match(run("careSavePlan('p9',other.id,'plan-status',{planStatus:'active'},2).error"), /definitivo/);
});

test('Un plan vinculado valida las referencias y su detalle e historia ocultan vínculos sin lectura', () => {
  const run = prototype();
  run("globalThis.linked=careSavePlan('p1','','plan-edit',{name:'Ejemplo',conditionId:'condition-1',encounterId:'encounter-1'},0).draft");
  assert.match(run("clinicalPage('paciente/p1/clinica/cuidados/'+linked.id)"), /Hipertensión arterial/);
  run("state.viewerRole='assistant';Object.assign(clinicalState.permissions['staff-lucia'],{conditions:'none',encounters:'none',carePlans:'read'})");
  const path = "'paciente/p1/clinica/cuidados/'+linked.id";
  assert.match(run(`clinicalPage(${path})`), /Ejemplo.*Solo lectura/s);
  assert.doesNotMatch(run(`clinicalPage(${path})`), /Hipertensión|encounter-1|Editar plan/);
  assert.doesNotMatch(run(`clinicalPage(${path}+'/historia')`), /condition-1|encounter-1/);
  assert.match(run("careSavePlan('p1',linked.id,'plan-edit',{name:'Otro nombre'},1).error"), /No puedes/);
});

test('Anular un plan conserva su versión y permite consultar el registro anulado', () => {
  const run = prototype();
  assert.equal(run("careSavePlan('p1','care-1','plan-invalidate',{invalidationReason:'Duplicado ficticio'},1).error"), '');
  assert.doesNotMatch(run("clinicalPage('paciente/p1/clinica/cuidados')"), /Seguimiento de hábitos acordados/);
  assert.match(run("clinicalPage('paciente/p1/clinica/cuidados/care-1/historia')"), /Versión 2.*Duplicado ficticio/s);
  assert.match(run("clinicalPage('paciente/p1/clinica/cuidados/care-1/editar')"), /Edición no disponible/);
});

test('Un plan admite objetivos narrativos y medibles con datos del contrato', () => {
  const run = prototype();
  const add = values => run(`careSaveGoal('p1','care-1','','goal-edit',${JSON.stringify(values)},0)`);
  const narrative = add({name:'Compilar el registro de la consulta',goalKind:'narrative'});
  assert.equal(narrative.error, '');
  assert.equal(narrative.draft.evaluationStatus, 'pending');
  assert.match(add({name:'Ejemplo',goalKind:'measurable'}).error, /valor objetivo, una unidad o un tipo/);
  assert.match(add({name:'Ejemplo',goalKind:'measurable',targetValue:'texto',unit:'kg'}).error, /Escribe un número/);
  assert.match(add({name:'Ejemplo',goalKind:'measurable',measurementKind:'weight',dueDate:'2026-02-30'}).error, /Revisa el plazo/);
  const measurable = add({name:'Objetivo de ejemplo',goalKind:'measurable',measurementKind:'weight',targetValue:'7,10',unit:'kg',dueDate:'2026-11'});
  assert.equal(measurable.error, '');
  assert.equal(measurable.draft.targetValue, '7.10');
  assert.equal(measurable.draft.dueDate, '2026-11');
  assert.match(run("clinicalPage('paciente/p1/clinica/cuidados/care-1/objetivos')"), /Objetivo de ejemplo.*Medible.*noviembre de 2026/s);
  assert.doesNotMatch(run("clinicalPage('paciente/p1/clinica/cuidados')"), /Objetivo de ejemplo/);
});

test('Evaluar un objetivo y editar su descripción crean versiones independientes del plan', () => {
  const run = prototype();
  const path = 'paciente/p1/clinica/cuidados/care-1/objetivos/goal-1';
  const form = run(`clinicalPage('${path}/evaluar')`);
  assert.match(form, /<select name="evaluationStatus" required/);
  assert.doesNotMatch(form, /name="name"|Pendiente de evaluar/);
  run(`state.scenario='offline';globalThis.form={id:'care-form',dataset:{patient:'p1',plan:'care-1',record:'goal-1',version:'1',careAction:'goal-evaluate',dirty:'true'},values:{evaluationStatus:'achieved'},removeAttribute(){delete this.dataset.dirty;}};
    dispatch('submit',{target:form,preventDefault(){},stopImmediatePropagation(){this.stopped=true;}});`);
  assert.equal(run('form.dataset.dirty'), undefined);
  assert.equal(run('location.hash'), '#/'+path);
  assert.equal(run("carePlan('p1','care-1').version"), 1);
  assert.match(run(`clinicalPage('${path}')`), /Alcanzado.*Evaluó.*Elena Arias/s);
  const edit = run("careSaveGoal('p1','care-1','goal-1','goal-edit',{name:'Registro ajustado',goalKind:'measurable',measurementKind:'weight'},2)");
  assert.equal(edit.error, '');
  assert.equal(edit.draft.evaluationStatus, 'achieved');
  assert.match(run(`clinicalPage('${path}/historia')`), /historia completa necesita conexión/);
  run("state.scenario='normal'");
  assert.match(run(`clinicalPage('${path}/historia')`), /Versión 1.*Pendiente de evaluar.*Versión 3.*Registro ajustado.*Alcanzado/s);
});

test('El objetivo oculta mediciones protegidas y solo se abre dentro de su plan y paciente', () => {
  const run = prototype();
  const p = 'paciente/p1/clinica/cuidados/care-1/objetivos/goal-1';
  assert.match(run(`clinicalPage('${p}')`), /Ver mediciones del paciente/);
  assert.match(run("clinicalPage('paciente/p1/clinica/cuidados/care-2/objetivos/goal-1')"), /Objetivo no disponible/);
  assert.match(run("clinicalPage('paciente/p9/clinica/cuidados/care-1/objetivos/goal-1')"), /Plan no disponible/);
  run("state.viewerRole='assistant';Object.assign(clinicalState.permissions['staff-lucia'],{measurements:'none',carePlans:'read'})");
  const goal = run(`clinicalPage('${p}')`);
  assert.match(goal, /Solo lectura.*Tipo de medición.*Peso/s);
  assert.doesNotMatch(goal, /Ver mediciones del paciente|68\.4|Editar objetivo|Evaluar objetivo/);
  assert.match(run(`clinicalPage('${p}/evaluar')`), /Edición no disponible/);
  assert.match(run("clinicalPage('paciente/p1/clinica/mediciones/measurement-1')"), /No tienes acceso/);
  run("clinicalState.permissions['staff-lucia'].carePlans='none'");
  assert.match(run(`clinicalPage('${p}/historia')`), /No tienes acceso/);
  assert.doesNotMatch(run(`clinicalPage('${p}/historia')`), /mediciones aportado|Versión 1/);
});

test('La anulación de objetivos conserva versiones y un plan anulado queda en consulta', () => {
  const run = prototype();
  const p = 'paciente/p1/clinica/cuidados/care-1/objetivos';
  assert.equal(run("careSaveGoal('p1','care-1','goal-1','goal-invalidate',{invalidationReason:'Duplicado'},1).error"), '');
  assert.match(run(`clinicalPage('${p}')`), /Sin objetivos disponibles/);
  assert.match(run(`clinicalPage('${p}/goal-1/historia')`), /Versión 2.*Duplicado/s);
  assert.equal(run("careSavePlan('p1','care-1','plan-invalidate',{},1).error"), '');
  assert.match(run(`clinicalPage('${p}/nuevo')`), /Edición no disponible/);
  assert.match(run("careSaveGoal('p1','care-1','','goal-edit',{name:'Prueba',goalKind:'narrative'},0).error"), /no está disponible/);
});

test('Una acción admite un objetivo opcional del mismo plan y conserva el vínculo al editar', () => {
  const run = prototype();
  assert.match(run("careSaveAction('p1','care-2','','action-edit',{name:'Otra acción',goalId:'goal-1'},0).error"), /objetivo vigente de este plan/);
  assert.equal(run("careSaveAction('p1','care-1','','action-edit',{name:'Acción sin objetivo'},0).draft.goalId"), null);
  const linked = run("careSaveAction('p1','care-1','','action-edit',{name:'Acción de ejemplo',goalId:'goal-1',responsibleUserId:'staff-lucia',dueDate:'2026-11'},0)");
  assert.equal(linked.error, '');
  assert.equal(linked.draft.completionStatus, 'not_completed');
  const path = `paciente/p1/clinica/cuidados/care-1/acciones/${linked.draft.id}`;
  assert.match(run(`clinicalPage('${path}')`), /Lucía Torres.*noviembre de 2026.*Objetivo vinculado/s);
  assert.doesNotMatch(run(`clinicalPage('${path}/editar')`), /name="goalId"/);
  const edit = run(`careSaveAction('p1','care-1','${linked.draft.id}','action-edit',{name:'Acción revisada',goalId:'falso'},1)`);
  assert.equal(edit.error, '');
  assert.equal(edit.draft.goalId, 'goal-1');
});

test('Completar una acción conserva el plan y la evaluación del objetivo y solo se registra una vez', () => {
  const run = prototype();
  const path = 'paciente/p1/clinica/cuidados/care-1/acciones/care-action-1';
  run("careSaveGoal('p1','care-1','goal-1','goal-evaluate',{evaluationStatus:'not_achieved'},1);state.scenario='offline'");
  assert.match(run("careSaveAction('p1','care-1','care-action-1','action-complete',{completedAt:'2026-02-30T10:20'},1).error"), /fecha y hora/);
  const outcome = run("careSaveAction('p1','care-1','care-action-1','action-complete',{completionNote:'Recibido en consulta'},1)");
  assert.equal(outcome.error, '');
  assert.equal(outcome.draft.completionStatus, 'completed');
  assert.equal(run("careChildRecord(carePlan('p1','care-1'),'goal-1','objetivos').evaluationStatus"), 'not_achieved');
  assert.equal(run("carePlan('p1','care-1').version"), 1);
  assert.match(run("careSaveAction('p1','care-1','care-action-1','action-complete',{},2).error"), /ya está completada/);
  assert.doesNotMatch(run(`clinicalPage('${path}')`), /Completar acción/);
  run("state.scenario='normal'");
  assert.match(run(`clinicalPage('${path}/historia')`), /Versión 1.*Pendiente.*Versión 2.*Completada.*Recibido en consulta/s);
});

test('Anular una acción requiere motivo y respeta los permisos y el plan de la ruta', () => {
  const run = prototype();
  const path = 'paciente/p1/clinica/cuidados/care-1/acciones/care-action-1';
  assert.match(run("clinicalPage('paciente/p1/clinica/cuidados/care-2/acciones/care-action-1')"), /Acción no disponible/);
  assert.match(run("clinicalPage('paciente/p1/clinica/cuidados/care-1/objetivos/care-action-1')"), /Objetivo no disponible/);
  assert.match(run("careSaveAction('p1','care-1','care-action-1','action-invalidate',{},1).error"), /motivo/);
  run("state.viewerRole='assistant';clinicalState.permissions['staff-lucia'].carePlans='read'");
  assert.match(run(`clinicalPage('${path}')`), /Solo lectura/);
  assert.match(run(`clinicalPage('${path}/completar')`), /Edición no disponible/);
  assert.match(run("careSaveAction('p1','care-1','care-action-1','action-complete',{},1).error"), /No puedes/);
  run("state.viewerRole='owner';careSavePlan('p1','care-1','plan-status',{planStatus:'closed',statusReason:'Cierre de ejemplo'},1)");
  assert.equal(run("careSaveAction('p1','care-1','care-action-1','action-invalidate',{invalidationReason:'Duplicado'},1).error"), '');
  assert.equal(run("carePlan('p1','care-1').planStatus"), 'closed');
  assert.match(run(`clinicalPage('${path}/historia')`), /Versión 2.*Duplicado/s);
  assert.match(run("clinicalPage('paciente/p1/clinica/cuidados/care-1/acciones')"), /Sin acciones disponibles/);
});

test('Registrar una revisión conserva plan, objetivo y acción, y usa la fecha comunicada', () => {
  const run = prototype();
  run("careSaveGoal('p1','care-1','goal-1','goal-evaluate',{evaluationStatus:'achieved'},1);careSaveAction('p1','care-1','care-action-1','action-complete',{},1)");
  const before = run("JSON.stringify(clinicalRecords.filter(r=>['care-1','goal-1','care-action-1'].includes(r.id)))");
  assert.match(run("careSaveReview('p1','care-1','','review-add',{name:' '},0).error"), /resumen/);
  assert.match(run("careSaveReview('p1','care-1','','review-add',{name:'Ejemplo',reviewedAt:'2026-10-31T25:00'},0).error"), /fecha y hora/);
  assert.match(run("careSaveReview('p1','care-1','','review-add',{name:'Ejemplo',nextReviewDate:'2026-13'},0).error"), /próxima revisión/);
  run(`globalThis.form={id:'care-form',dataset:{patient:'p1',plan:'care-1',record:'',version:'0',careAction:'review-add',dirty:'true'},values:{name:'Resumen de una revisión anterior',reviewedAt:'2026-08-10T09:30',findings:'Hechos comunicados',nextReviewDate:'2026-11'},removeAttribute(){delete this.dataset.dirty;}};
    dispatch('submit',{target:form,preventDefault(){},stopImmediatePropagation(){this.stopped=true;}});`);
  assert.equal(run('form.dataset.dirty'), undefined);
  assert.equal(run("JSON.stringify(clinicalRecords.filter(r=>['care-1','goal-1','care-action-1'].includes(r.id)))"), before);
  const path = 'paciente/p1/clinica/cuidados/care-1/revisiones';
  assert.match(run('location.hash'), /^#\/paciente\/p1\/clinica\/cuidados\/care-1\/revisiones\/clinical-/);
  assert.match(run("clinicalPage(location.hash.slice(2))"), /10 de agosto de 2026.*Resumen de una revisión anterior.*Hechos comunicados.*noviembre de 2026/s);
  const list = run(`clinicalPage('${path}')`);
  assert.ok(list.indexOf('La paciente aportó su registro') < list.indexOf('Resumen de una revisión anterior'));
});

test('Una revisión permite anular con motivo e historia y protege las rutas directas', () => {
  const run = prototype();
  const path = 'paciente/p1/clinica/cuidados/care-1/revisiones/care-review-1';
  assert.match(run(`clinicalPage('${path}/editar')`), /Edición no disponible/);
  assert.match(run("clinicalPage('paciente/p1/clinica/cuidados/care-2/revisiones/care-review-1')"), /Revisión no disponible/);
  assert.match(run("careSaveReview('p1','care-1','care-review-1','review-edit',{name:'Texto'},1).error"), /no admite/);
  assert.match(run("careSaveReview('p1','care-1','care-review-1','review-invalidate',{},1).error"), /motivo/);
  assert.equal(run("careSaveReview('p1','care-1','care-review-1','review-invalidate',{invalidationReason:'Duplicado'},1).error"), '');
  assert.match(run(`clinicalPage('${path}/historia')`), /Versión 1.*La paciente aportó.*Versión 2.*Duplicado/s);
  assert.match(run("clinicalPage('paciente/p1/clinica/cuidados/care-1/revisiones')"), /Sin revisiones disponibles/);
  run("state.viewerRole='assistant';clinicalState.permissions['staff-lucia'].carePlans='none'");
  assert.match(run(`clinicalPage('${path}/historia')`), /No tienes acceso/);
  assert.doesNotMatch(run(`clinicalPage('${path}/historia')`), /La paciente aportó|Duplicado/);
});

test('Un informe conserva tipo, fuente, fechas parciales y el vínculo permitido de alta', () => {
  const run = prototype();
  assert.match(run("reportSave('p9','',{reportKind:'laboratory',reportStatus:'preliminary',sourceName:'Ejemplo',encounterId:'encounter-1'},0).error"), /atención disponible/);
  assert.match(run("reportSave('p1','',{reportKind:'imaging',reportStatus:'final',sourceName:'Ejemplo',issuedDate:'2026-13'},0).error"), /Revisa las fechas/);
  const saved = run("reportSave('p1','',{reportKind:'pathology',reportStatus:'final',sourceName:'Fuente ficticia',sourceType:'external_document',sampleDate:'2026',issuedDate:'2026-10',encounterId:'encounter-1'},0)");
  assert.equal(saved.error, '');
  assert.equal(saved.draft.sampleDate, '2026');
  assert.equal(saved.draft.issuedDate, '2026-10');
  assert.equal(saved.draft.encounterId, 'encounter-1');
  assert.match(run(`clinicalPage('paciente/p1/clinica/informes/${saved.draft.id}')`), /Anatomía patológica.*Final.*Documento externo.*octubre de 2026/s);
  assert.doesNotMatch(run(`clinicalPage('paciente/p1/clinica/informes/${saved.draft.id}/editar')`), /name="encounterId"/);
});

test('Editar un informe conserva su historia y devuelve al listado con el filtro activo', () => {
  const run = prototype();
  run(`location.hash='#/paciente/p1/clinica/informes/report-1/editar';render();clinicalState.query='laboratorio';state.scenario='offline';
    globalThis.form={id:'report-form',dataset:{patient:'p1',record:'report-1',version:'1',reportAction:'report-edit',dirty:'true'},values:{reportKind:'laboratory',reportStatus:'final',sourceName:'Laboratorio de ejemplo',sourceType:'external_document',issuedDate:'2026-10-15',sampleDate:'2026-10'},removeAttribute(){delete this.dataset.dirty;}};
    dispatch('submit',{target:form,preventDefault(){},stopImmediatePropagation(){this.stopped=true;}});`);
  assert.equal(run('form.dataset.dirty'), undefined);
  assert.equal(run('location.hash'), '#/paciente/p1/clinica/informes');
  assert.equal(run('clinicalState.query'), 'laboratorio');
  assert.equal(run("reportById('p1','report-1').history[0].reportStatus"), 'preliminary');
  assert.match(run("clinicalPage('paciente/p1/clinica/informes/report-1/historia')"), /historia completa necesita conexión/);
});

test('Informes aplica lectura o denegación a ficha, editor, detalle e historia', () => {
  const run = prototype();
  const path = 'paciente/p1/clinica/informes/report-1';
  assert.match(run("clinicalSummary('p1')"), /Informes recientes.*Laboratorio de ejemplo/s);
  run("state.viewerRole='assistant';Object.assign(clinicalState.permissions['staff-lucia'],{diagnosticReports:'read',encounters:'none'})");
  assert.match(run(`clinicalPage('${path}')`), /Laboratorio de ejemplo.*Solo lectura/s);
  assert.doesNotMatch(run(`clinicalPage('${path}')`), /Ver atención|Editar informe/);
  assert.match(run(`clinicalPage('${path}/editar')`), /Edición no disponible/);
  run("clinicalState.permissions['staff-lucia'].diagnosticReports='none'");
  assert.match(run(`clinicalPage('${path}/historia')`), /No tienes acceso/);
  assert.doesNotMatch(run("clinicalSummary('p1')"), /Informes recientes|Laboratorio de ejemplo/);
});

test('Un resultado numérico conserva cero, exige unidad y admite una sola referencia', () => {
  const run = prototype();
  const save = values => run(`reportSaveResult('p1','report-1','','result-edit',${JSON.stringify(values)},0)`);
  assert.match(save({name:'Resultado',resultKind:'numeric',value:'0'}).error, /valor y unidad/);
  assert.match(save({name:'Resultado',resultKind:'numeric',value:'0',unit:'u',referenceLow:'0',referenceText:'Referencia'}).error, /límites o referencia textual/);
  assert.match(save({name:'Resultado',resultKind:'numeric',value:'0',unit:'u',referenceLow:'0',referenceHigh:'-1'}).error, /límite superior/);
  const result = save({name:'Resultado ficticio',resultKind:'numeric',value:'0',unit:'u',referenceLow:'0'});
  assert.equal(result.error, '');
  assert.equal(result.draft.referenceHigh, null);
  assert.match(run(`clinicalPage(reportRecordPath(clinicalRecords.find(r=>r.id==='${result.draft.id}')))`), /0 u.*Límite inferior.*>0</s);
  assert.doesNotMatch(run(`clinicalPage(reportRecordPath(clinicalRecords.find(r=>r.id==='${result.draft.id}')))`), /Límite superior|Normal|Alto|Bajo/);
  const textual = save({name:'Resultado textual',resultKind:'text',textValue:'Observación consignada',value:'1',unit:'u'});
  assert.equal(textual.draft.value, null);
  assert.equal(textual.draft.unit, null);
});

test('Editar un resultado conserva identidad y anular retira solo esa fila vigente', () => {
  const run = prototype();
  const path = 'paciente/p1/clinica/informes/report-1/resultados/result-1';
  const changed = run("reportSaveResult('p1','report-1','result-1','result-edit',{name:'Resultado A',resultKind:'numeric',value:'6',unit:'mmol/L'},1)");
  assert.equal(changed.draft.id, 'result-1');
  assert.equal(changed.draft.version, 2);
  assert.equal(run("reportChildren(reportById('p1','report-1'),'resultados').length"), 2);
  assert.match(run("reportSaveResult('p1','report-2','result-1','result-invalidate',{},2).error"), /no está disponible/);
  assert.equal(run("reportSaveResult('p1','report-1','result-1','result-invalidate',{},2).error"), '');
  assert.equal(run("reportChildren(reportById('p1','report-1'),'resultados').length"), 1);
  run("state.scenario='offline'");
  assert.match(run(`clinicalPage('${path}/historia')`), /Versiones en este equipo.*Versión 3.*Versión 2.*Versión 1/s);
});

test('Corregir un informe exige revisar todos los resultados y aplica cambios en conjunto', () => {
  const run = prototype();
  const correct = (reason, rows) => run(`reportCorrect('p1','report-1',${JSON.stringify(reason)},${JSON.stringify(rows)},1)`);
  const keep = {id:'result-1',version:1,decision:'keep'};
  const remove = {id:'result-2',version:1,decision:'remove'};
  assert.match(correct('', [keep, remove]).error, /motivo/);
  assert.match(correct('Motivo', [keep]).error, /todos los resultados/);
  assert.match(correct('Motivo', [keep,keep,remove]).error, /Cambió la lista/);
  const invalid = {decision:'add',values:{name:'Nuevo',resultKind:'numeric',value:'7'}};
  assert.match(correct('Motivo', [keep,remove,invalid]).error, /valor y unidad/);
  assert.equal(run("reportById('p1','report-1').version"), 1);
  assert.equal(run("reportChildren(reportById('p1','report-1'),'resultados').length"), 2);
  assert.equal(correct('Rectificación ficticia',[keep,remove,{decision:'add',values:{name:'Resultado adicional',resultKind:'text',textValue:'Dato consignado'}}]).error, '');
  assert.equal(run("reportById('p1','report-1').version"), 2);
  assert.equal(run("clinicalRecordById('p1',reportSection,'result-1').version"), 1);
  assert.equal(run("clinicalRecordById('p1',reportSection,'result-2').invalid"), true);
  assert.match(run("clinicalPage('paciente/p1/clinica/informes/report-1/historia')"), /Rectificación ficticia.*Conservados: 1.*Anulados: 1.*Añadidos: 1/s);
});

test('La corrección en espera conserva una sola intención para informe y resultados', () => {
  const run = prototype();
  run("clinicalState.mode='unknown';globalThis.correctionRows=[{id:'result-1',version:1,decision:'edit',values:{name:'Resultado A',resultKind:'numeric',value:'8',unit:'mmol/L'}},{id:'result-2',version:1,decision:'keep'}]");
  assert.equal(run("reportCorrect('p1','report-1','Motivo',correctionRows,1).error"), '');
  assert.match(run("reportCorrect('p1','report-1','Motivo',correctionRows,1).error"), /misma intención/);
  assert.equal(run("reportById('p1','report-1').version"), 1);
  assert.equal(run("clinicalRecordById('p1',reportSection,'result-1').value"), '5.2');
  run(`dispatch('click',{target:{closest(selector){return selector==='[data-clinical]'?{dataset:{clinical:'check-result:'+clinicalState.pending.operationId}}:null;}}});`);
  assert.equal(run("reportById('p1','report-1').version"), 2);
  assert.equal(run("clinicalRecordById('p1',reportSection,'result-1').value"), '8');
  assert.equal(run("clinicalRecordById('p1',reportSection,'result-2').version"), 1);
});

test('Un adjunto de ejemplo valida tamaño y huella y guarda el archivo separado del vínculo', async () => {
  const run = prototype();
  const upload = scenario => run(`reportSaveAttachment('p1','report-1','','attachment-upload',{fileScenario:'${scenario}'},0)`);
  assert.match((await upload('size')).error, /tamaño/);
  assert.match((await upload('hash')).error, /huella/);
  assert.equal(run("reportChildren(reportById('p1','report-1'),'adjuntos').length"), 1);
  run("state.scenario='offline'");
  const saved = await upload('valid');
  assert.equal(saved.error, '');
  assert.equal(saved.draft.byteSize, 49);
  assert.equal(run("reportById('p1','report-1').attachmentId"), undefined);
  assert.match(run(`clinicalPage('paciente/p1/clinica/informes/report-1/adjuntos/${saved.draft.id}')`), /Guardado · por vincular/);
  assert.match((await run("reportSaveAttachment('p1','report-1','report-1','attachment-link',{attachmentId:'attachment-1'},1)")).error, /no está disponible/);
  assert.equal((await run(`reportSaveAttachment('p1','report-1','report-1','attachment-link',{attachmentId:'${saved.draft.id}'},1)`)).error, '');
  assert.equal(run("reportById('p1','report-1').attachmentId"), saved.draft.id);
});

test('El contenido de un adjunto necesita conexión y acceso vigente; la anulación conserva metadatos', async () => {
  const run = prototype();
  const base = 'paciente/p1/clinica/informes/report-2/adjuntos/attachment-1';
  run("state.viewerRole='assistant';clinicalState.permissions['staff-lucia'].diagnosticReports='read'");
  assert.match(run(`clinicalPage('${base}/contenido')`), /Archivo de ejemplo\. Datos ficticios/);
  assert.doesNotMatch(run(`clinicalPage('${base}')`), /Anular por error|Vincular al informe/);
  run("state.scenario='offline'");
  assert.match(run(`clinicalPage('${base}/contenido')`), /requiere conexión/);
  assert.doesNotMatch(run(`clinicalPage('${base}/contenido')`), /Descargar ejemplo|Archivo de ejemplo\. Datos ficticios/);
  assert.match(run(`clinicalPage('${base}')`), /49 bytes.*SHA-256/s);
  run("state.scenario='unavailable'");
  assert.match(run(`clinicalPage('${base}/contenido')`), /no está disponible ahora/);
  run("state.scenario='normal';clinicalState.permissions['staff-lucia'].diagnosticReports='none'");
  assert.match(run(`clinicalPage('${base}/contenido')`), /No tienes acceso/);
  run("state.viewerRole='owner'");
  assert.match((await run("reportSaveAttachment('p1','report-2','attachment-1','attachment-invalidate',{},1)")).error, /motivo/);
  assert.equal((await run("reportSaveAttachment('p1','report-2','attachment-1','attachment-invalidate',{invalidationReason:'Duplicado'},1)")).error, '');
  assert.match(run(`clinicalPage('${base}/contenido')`), /Archivo no disponible/);
  assert.match(run(`clinicalPage('${base}/historia')`), /Versión 2.*Duplicado.*Versión 1/s);
});

test('La plantilla valida campos, orden, tipos y opciones y muestra una vista previa tipada', () => {
  const run = prototype();
  const fields = [{fieldKey:'n',label:'Cantidad',fieldKind:'number',displayOrder:2,required:true,options:'0|7'},
    {fieldKey:'f',label:'Fecha conocida',fieldKind:'date_partial',displayOrder:1,required:false,options:null}];
  const validate = value => run(`specialtyFieldsError(${JSON.stringify(value)})`);
  assert.match(validate([]), /al menos un campo/);
  assert.match(validate([fields[0],{...fields[1],fieldKey:'n'}]), /claves.*únicas/);
  assert.match(validate([fields[0],{...fields[1],displayOrder:2}]), /orden.*único/);
  assert.match(validate([{...fields[0],options:'0|Texto'}]), /opciones válidas/);
  assert.equal(validate(fields), '');
  const preview = run(`specialtyPreview(${JSON.stringify(fields)})`);
  assert.match(preview, /disabled><legend>Campos en el registro.*Fecha conocida.*AAAA-MM-DD.*Cantidad<select.*required.*value="0"/s);
});

test('La asistente con escritura publica plantillas y conserva todas las versiones al retirarlas', () => {
  const run = prototype();
  run("state.viewerRole='assistant';globalThis.fields=structuredClone(specialtyTemplateSeed.fields)");
  assert.match(run('specialtyTemplatePage([])'), /Nueva plantilla/);
  assert.equal(run("specialtyTemplateSave('template-1','publish',{name:'Registro odontológico ampliado'},fields,1).draft.version"), 2);
  assert.match(run("specialtyTemplatePage(['template-1','historia'])"), /Versión 2.*Versión 1/s);
  assert.equal(run("specialtyTemplateSave('template-1','retire',{},[],2).draft.version"), 3);
  assert.equal(run("specialtyTemplateVersion('template-1',1).name"), 'Registro odontológico inicial');
  assert.equal(run("specialtyTemplateById('template-1').templateStatus"), 'retired');
  assert.match(run("specialtyTemplateSave('template-1','retire',{},[],3).error"), /ya no se puede/);
  run("clinicalState.permissions['staff-lucia'].specialtyTemplates='read'");
  assert.match(run("specialtyTemplatePage(['template-1'])"), /Solo lectura/);
  assert.doesNotMatch(run("specialtyTemplatePage(['template-1'])"), /Editar plantilla|Retirar plantilla/);
  assert.match(run("specialtyTemplateSave('template-1','publish',{name:'Ejemplo'},fields,3).error"), /No tienes permiso/);
  run("clinicalState.permissions['staff-lucia'].specialtyTemplates='none'");
  assert.match(run("specialtyTemplatePage(['template-1','historia'])"), /No tienes acceso/);
  assert.doesNotMatch(run("settings('cuenta')"), /\/plantillas-especialidad/);
});

test('Capturar con plantilla valida tipo, opciones y atención, y conserva cero y falso', () => {
  const run = prototype();
  const save = values => run(`specialtyRecordSave('p1','','save',${JSON.stringify(values)},0,'template-1',1)`);
  assert.match(save({}).error, /Motivo registrado/);
  assert.match(save({value0:'Registro ficticio',value1:'Opción desconocida'}).error, /opción válida/);
  assert.match(save({value0:'Registro ficticio',value3:'2026-13'}).error, /tipo de dato/);
  assert.match(run("specialtyRecordSave('p9','','save',{value0:'Registro',encounterId:'encounter-1'},0,'template-1',1).error"), /atención disponible/);
  const result = save({value0:'Registro ficticio',value2:'false',value3:'2026-10',value4:'0',encounterId:'encounter-1'});
  assert.equal(result.error, '');
  assert.equal(result.draft.values.find(v=>v.fieldKey==='seguimiento').valueBoolean, false);
  assert.equal(result.draft.values.find(v=>v.fieldKey==='conteo').valueNumber, '0');
  assert.match(run(`clinicalPage('paciente/p1/clinica/especialidad/${result.draft.id}')`), /Seguimiento acordado<\/dt><dd>No.*Cantidad registrada<\/dt><dd>0/s);
  assert.doesNotMatch(run(`clinicalPage('paciente/p1/clinica/especialidad/${result.draft.id}')`), /Material comunicado/);
});

test('Un registro de plantilla v1 conserva su esquema aunque se publique v2 o se retire la plantilla', () => {
  const run = prototype();
  run(`globalThis.next=[...specialtyTemplateSeed.fields,{fieldKey:'observacion',label:'Observación de versión 2',fieldKind:'text',required:false,options:null,displayOrder:6}];
    specialtyTemplateSave('template-1','publish',{name:'Plantilla ampliada'},next,1);`);
  const old = 'paciente/p1/clinica/especialidad/specialty-1';
  assert.doesNotMatch(run(`clinicalPage('${old}/editar')`), /Observación de versión 2/);
  assert.match(run("clinicalPage('paciente/p1/clinica/especialidad/nuevo/plantilla/template-1')"), /Versión 2.*Observación de versión 2/s);
  assert.match(run("specialtyRecordSave('p1','','save',{value0:'Informe'},0,'template-1',1).error"), /plantilla cambió/);
  assert.equal(run("specialtyRecordSave('p1','','save',{value0:'Informe',value5:'Dato nuevo'},0,'template-1',2).draft.templateVersion"), 2);
  run("specialtyTemplateSave('template-1','retire',{},[],2)");
  assert.match(run("clinicalPage('paciente/p1/clinica/especialidad/nuevo')"), /Sin plantillas activas/);
  assert.match(run(`clinicalPage('${old}')`), /Versión de la plantilla<\/dt><dd>1/);
  const edited=run("specialtyRecordSave('p1','specialty-1','save',{value0:'Texto corregido',value3:'2025',value4:'0'},1,'template-1',3)");
  assert.equal(edited.draft.templateVersion, 1);
  assert.equal(edited.draft.encounterId, 'encounter-1');
  assert.match(run(`clinicalPage('${old}/historia')`), /Versión 1.*aportado en consulta.*Versión 2.*Texto corregido/s);
});

test('Anular un registro de especialidad pide motivo y el acceso directo protege ficha e historia', () => {
  const run = prototype();
  const old = 'paciente/p1/clinica/especialidad/specialty-1';
  assert.match(run("clinicalPage('paciente/p9/clinica/especialidad/specialty-1')"), /Registro no disponible/);
  assert.match(run("specialtyRecordSave('p1','specialty-1','invalidate',{},1).error"), /motivo/);
  assert.equal(run("specialtyRecordSave('p1','specialty-1','invalidate',{invalidationReason:'Duplicado'},1).error"), '');
  assert.match(run(`clinicalPage('${old}/historia')`), /Versión 2.*Duplicado/s);
  run("state.viewerRole='assistant';clinicalState.permissions['staff-lucia'].specialtyTemplates='none'");
  assert.match(run(`clinicalPage('${old}/historia')`), /No tienes acceso/);
  assert.doesNotMatch(run(`clinicalPage('${old}/historia')`), /Duplicado|odontológico inicial/);
});

test('El odontograma muestra las dos denticiones FDI con lista y estados equivalentes', () => {
  const run = prototype();
  const permanent = run("clinicalPage('paciente/p1/clinica/odontologia/permanente/pieza/16')");
  const temporary = run("clinicalPage('paciente/p1/clinica/odontologia/temporal/pieza/61')");
  assert.equal([...permanent.matchAll(/class="dental-tooth /g)].length, 32);
  assert.equal([...temporary.matchAll(/class="dental-tooth /g)].length, 20);
  assert.match(permanent, /aria-label="Pieza 16\. Con hallazgo activo" aria-current="page"/);
  assert.match(temporary, /aria-label="Pieza 61\. Con hallazgos resueltos" aria-current="page"/);
  assert.match(permanent, /Lista de piezas.*Pieza 16<\/strong><span>Con hallazgo activo/s);
  assert.match(permanent, /Pieza 17\. Sin hallazgos visibles/);
  assert.match(run("clinicalPage('paciente/p1/clinica/odontologia/permanente/pieza/61')"), /Pieza no disponible/);
  assert.match(run("clinicalPage('paciente/p1/clinica/odontologia/temporal/pieza/66')"), /Pieza no disponible/);
});

test('El hallazgo valida pieza, superficie, fecha y alcance de referencia y evita un duplicado activo', () => {
  const run = prototype();
  const save = data => run(`dentalSaveFinding('p1','','finding-save',${JSON.stringify(data)},0)`);
  assert.match(save({toothFdi:'29',findingKind:'caries'}).error, /pieza FDI/);
  assert.match(save({toothFdi:'16',findingKind:'caries',surface:'incorrecta'}).error, /superficie/);
  assert.match(save({toothFdi:'16',findingKind:'caries',recordedDate:'2026-02-30'}).error, /fecha/);
  assert.match(save({toothFdi:'16',findingKind:'filling',surface:'oclusal'}).error, /hallazgo activo/);
  assert.match(run("dentalSaveFinding('p9','','finding-save',{toothFdi:'16',findingKind:'caries',encounterId:'encounter-1'},0).error"), /atención disponible/);
  const outcome = save({toothFdi:'16',findingKind:'filling',surface:'mesial',recordedDate:'2026',note:'Dato de ejemplo'});
  assert.equal(outcome.error, '');
  const html = run(`clinicalPage('paciente/p1/clinica/odontologia/permanente/pieza/16/hallazgos/${outcome.draft.id}')`);
  assert.match(html, /Pieza FDI<\/dt><dd>16.*Superficie<\/dt><dd>Mesial.*Fecha del hallazgo<\/dt><dd>2026/s);
});

test('Resolver conserva el hallazgo y su historia, y anular lo retira sin aportar un estado clínico', () => {
  const run = prototype();
  const root = 'paciente/p1/clinica/odontologia/permanente/pieza/16';
  assert.equal(run("dentalSaveFinding('p1','dental-1','finding-resolve',{},1).error"), '');
  assert.match(run(`clinicalPage('${root}')`), /Pieza 16\. Con hallazgos resueltos/);
  const history = run(`clinicalPage('${root}/hallazgos/dental-1/historia')`);
  assert.match(history, /Versión 1.*Activo.*Versión 2.*Resuelto/s);
  assert.equal(run("dentalSaveFinding('p1','dental-1','finding-invalidate',{invalidationReason:'Registro de prueba'},2).error"), '');
  assert.match(run(`clinicalPage('${root}')`), /Pieza 16\. Sin hallazgos visibles/);
  assert.match(run(`clinicalPage('${root}/hallazgos/dental-1/historia')`), /Versión 3.*Registro de prueba/s);
  run("state.viewerRole='assistant';clinicalState.permissions['staff-lucia'].specialtyTemplates='none'");
  assert.match(run(`clinicalPage('${root}/hallazgos/dental-1/historia')`), /No tienes acceso/);
  assert.doesNotMatch(run("clinicalPage('paciente/p1/clinica/resumen')"), /odontograma/i);
});

test('Una actuación nace prevista y solo aparece bajo su hallazgo y paciente', () => {
  const run = prototype();
  const permanent = 'paciente/p1/clinica/odontologia/permanente/pieza/16/hallazgos/dental-1/actuaciones';
  const temporary = 'paciente/p1/clinica/odontologia/temporal/pieza/61/hallazgos/dental-2/actuaciones';
  assert.match(run(`clinicalPage('${permanent}/nuevo')`), /Tipo de actuación.*Estado inicial: Prevista/s);
  assert.match(run("dentalSaveTreatment('p1','dental-1','','treatment-save',{treatmentKind:'otro'},0).error"), /tipo y el estado/);
  const outcome = run("dentalSaveTreatment('p1','dental-1','','treatment-save',{treatmentKind:'crown',treatmentStatus:'performed'},0)");
  assert.equal(outcome.error, '');
  assert.equal(outcome.draft.findingId, 'dental-1');
  assert.equal(outcome.draft.treatmentStatus, 'planned');
  assert.match(run(`clinicalPage('${permanent}')`), /Corona.*Prevista/s);
  assert.match(run(`clinicalPage('${temporary}/${outcome.draft.id}')`), /Actuación no disponible/);
  assert.match(run("dentalSaveTreatment('p9','dental-1','treatment-1','treatment-perform',{performedDate:'2026'},1).error"), /no está disponible/);
  assert.match(run("dentalSaveTreatment('p1','dental-2','treatment-1','treatment-perform',{performedDate:'2026'},1).error"), /no está disponible/);
  run("dentalSaveFinding('p1','dental-1','finding-invalidate',{},1)");
  assert.match(run(`clinicalPage('${permanent}')`), /Hallazgo anulado/);
  assert.match(run("dentalSaveTreatment('p1','dental-1','','treatment-save',{treatmentKind:'crown'},0).error"), /no está disponible/);
  assert.equal(run("dentalSaveTreatment('p1','dental-1','treatment-1','treatment-invalidate',{invalidationReason:'Duplicada'},1).error"), '');
});

test('Marcar una actuación realizada exige fecha válida y conserva la versión y estado del hallazgo', () => {
  const run = prototype();
  const finding = 'paciente/p1/clinica/odontologia/permanente/pieza/16/hallazgos/dental-1';
  const detail = finding + '/actuaciones/treatment-1';
  assert.match(run(`clinicalPage('${detail}/realizar')`), /name="performedDate"[^>]*required/);
  assert.match(run("dentalSaveTreatment('p1','dental-1','treatment-1','treatment-perform',{},1).error"), /Indica la fecha/);
  assert.match(run("dentalSaveTreatment('p1','dental-1','treatment-1','treatment-perform',{performedDate:'2026-02-30'},1).error"), /Revisa la fecha/);
  assert.match(run("dentalSaveTreatment('p1','dental-1','treatment-1','treatment-save',{treatmentKind:'filling',treatmentStatus:'performed'},1).error"), /Indica la fecha/);
  const done=run("dentalSaveTreatment('p1','dental-1','treatment-1','treatment-perform',{performedDate:'2026-10',note:'Actuación de práctica'},1)");
  assert.equal(done.error, '');
  assert.equal(done.draft.findingId, 'dental-1');
  assert.match(run(`clinicalPage('${detail}/historia')`), /Versión 1.*Prevista.*Versión 2.*Realizada.*octubre de 2026/s);
  assert.equal(run("dentalFinding('p1','dental-1').version"), 1);
  assert.match(run(`clinicalPage('${finding}')`), /Estado<\/dt><dd>Activo/);
});

test('Anular exige motivo, conserva el vínculo y deja las versiones disponibles con permiso de lectura', () => {
  const run = prototype();
  const list = 'paciente/p1/clinica/odontologia/permanente/pieza/16/hallazgos/dental-1/actuaciones';
  const detail = list + '/treatment-1';
  assert.match(run("dentalSaveTreatment('p1','dental-1','treatment-1','treatment-invalidate',{invalidationReason:'  '},1).error"), /motivo/);
  const invalid = run("dentalSaveTreatment('p1','dental-1','treatment-1','treatment-invalidate',{invalidationReason:'Duplicada'},1)");
  assert.equal(invalid.draft.findingId, 'dental-1');
  assert.match(run(`clinicalPage('${list}')`), /Sin actuaciones visibles/);
  run('clinicalState.showInvalid=true');
  assert.match(run(`clinicalPage('${list}')`), /Anulada por error/);
  assert.match(run(`clinicalPage('${detail}/historia')`), /Versión 2.*Duplicada/s);
  run("state.viewerRole='assistant';clinicalState.permissions['staff-lucia'].specialtyTemplates='read'");
  assert.match(run(`clinicalPage('${detail}/historia')`), /Duplicada/);
  assert.doesNotMatch(run(`clinicalPage('${detail}/editar')`), /id="dental-form"/);
  run("clinicalState.permissions['staff-lucia'].specialtyTemplates='none'");
  assert.doesNotMatch(run(`clinicalPage('${detail}/historia')`), /Duplicada/);
});

test('Un conflicto al realizar una actuación permite revisar los campos sin cambiar el hallazgo', () => {
  const run = prototype();
  const detail = 'paciente/p1/clinica/odontologia/permanente/pieza/16/hallazgos/dental-1/actuaciones/treatment-1';
  run("clinicalState.mode='conflict'");
  assert.match(run("dentalSaveTreatment('p1','dental-1','treatment-1','treatment-perform',{performedDate:'2026-11'},1).error"), /revisión/);
  assert.match(run(`clinicalPage('${detail}')`), /Un cambio necesita revisión.*Prevista/s);
  run("clinicalState.mode='ready';clinicalState.revising='conflict-treatment-1'");
  const edit=run(`clinicalPage('${detail}/editar')`);
  assert.match(edit, /value="performed" selected/);
  assert.match(edit, /name="performedDate"[^>]*value="2026-11"/);
  assert.equal(run("dentalFinding('p1','dental-1').version"), 1);
});

test('Una serie ordena por fecha, usa el punto vigente y enlaza la versión de la toma', () => {
  const run = prototype();
  const path = 'paciente/p1/clinica/mediciones/series/weight';
  const first = run(`clinicalPage('${path}')`);
  assert.match(first, /data-track="value".*<circle.*<circle/s);
  assert.match(first, /Peso · kg.*68\.8.*Versión 1.*68\.4.*Versión 1/s);
  assert.equal(run("clinicalSave('p1','measurements','measurement-1',{kind:'weight',value:'68.2',date:'2026-08-11T09:05',encounterId:'encounter-1'},1)"), '');
  const updated = run(`clinicalPage('${path}')`);
  assert.match(updated, /68\.2.*measurement-1\?consulta=series\/weight.*Versión 2.*68\.8/s);
  assert.doesNotMatch(updated, /<td>68\.4<\/td>/);
  assert.equal(run("clinicalSeriesPoints('p1','weight').length"), 2);
  run("location.hash='#/paciente/p1/clinica/mediciones/measurement-1?consulta=series/weight'");
  assert.match(run("clinicalPage('paciente/p1/clinica/mediciones/measurement-1')"), /measurement-1\/editar\?consulta=series\/weight/);
});

test('La serie de presión arterial deja huecos y una medición con valor cero conserva su punto', () => {
  const run = prototype();
  const pressure = run("clinicalPage('paciente/p1/clinica/mediciones/series/blood_pressure')");
  assert.match(pressure, /Sistólica · mmHg.*Diastólica · mmHg/s);
  assert.match(pressure, /<td>120<\/td><td>Sin dato<\/td>.*<td>Sin dato<\/td><td>76<\/td>.*<td>124<\/td><td>78<\/td>/s);
  const systolic = pressure.match(/data-track="systolicValue">(.*?)<\/g>/s)[1];
  assert.equal((systolic.match(/<circle/g) || []).length, 2);
  assert.doesNotMatch(systolic, /analysis-trace/);
  assert.match(pressure, /data-track="diastolicValue"><rect.*analysis-trace.*<rect/s);
  assert.equal(run("clinicalSave('p1','measurements','',{kind:'oxygen_saturation',value:0,date:'2026-10-01T08:00'},0)"), '');
  assert.match(run("clinicalPage('paciente/p1/clinica/mediciones/series/oxygen_saturation')"), /data-track="value"><circle.*<td>0<\/td>/s);
});

test('Los estados de consulta en línea dejan accesibles las tomas locales cuando hay permiso', () => {
  const run = prototype();
  const local = 'paciente/p1/clinica/mediciones';
  const series = local + '/series/weight';
  assert.match(run(`clinicalPage('${local}/series/temperature')`), /Sin tomas para este tipo/);
  for (const [mode, label] of [['loading', 'Cargando la serie'], ['error', 'No pudimos consultar la serie']]) {
    run(`clinicalAnalyticsMode='${mode}'`);
    assert.match(run(`clinicalPage('${series}')`), new RegExp(label));
    assert.doesNotMatch(run(`clinicalPage('${series}')`), /<td>68\.4<\/td>/);
    assert.match(run(`clinicalPage('${local}')`), /68\.4/);
  }
  run("clinicalAnalyticsMode='ready';state.scenario='offline'");
  assert.match(run(`clinicalPage('${series}')`), /Conéctate para consultar la serie/);
  assert.match(run(`clinicalPage('${local}/measurement-1')`), /68\.4/);
  run("state.scenario='normal';state.viewerRole='assistant';clinicalState.permissions['staff-lucia'].measurements='none'");
  assert.match(run(`clinicalPage('${series}')`), /No tienes acceso/);
  assert.doesNotMatch(run(`clinicalPage('${series}')`), /clinical-analysis-chart|68\.4/);
});

test('Crecimiento muestra los cuatro indicadores y conserva tomas con referencia y con límite', () => {
  const run = prototype();
  const base = 'paciente/p13/clinica/mediciones/crecimiento/';
  const html = run(`clinicalPage('${base}weight_for_age')`);
  for (const indicator of ['weight_for_age','length_height_for_age','weight_for_length','bmi_for_age']) assert.ok(html.includes(`value="${indicator}"`));
  assert.match(html, /Versión de referencia.*who2006-lms-fixture-20261118.*Puntuación z/s);
  assert.match(html, /<td>0<\/td><td>3\.3464<\/td><td>0<\/td>.*<td>3<\/td><td>6\.2<\/td><td>Sin referencia<\/td>.*no cubre esta edad.*<td>5<\/td><td>7\.5105<\/td><td>0<\/td>/s);
  assert.equal((html.match(/class="analysis-point"/g) || []).length, 3);
  assert.doesNotMatch(html, /percentil|<polygon/i);
  for (const indicator of ['length_height_for_age','weight_for_length','bmi_for_age']) {
    assert.match(run(`clinicalPage('${base}${indicator}')`), /Sin datos para este indicador/);
    assert.doesNotMatch(run(`clinicalPage('${base}${indicator}')`), /class="clinical-analysis-chart"/);
  }
  assert.match(run("clinicalPage('paciente/p9/clinica/mediciones/crecimiento/weight_for_age')"), /La consulta no devolvió tomas de peso/);
});

test('Volver a consultar crecimiento incorpora la toma corregida y el nacimiento vigente', () => {
  const run = prototype();
  const points = "clinicalGrowthExampleResponse('p13','weight_for_age').points";
  assert.equal(run(`${points}.at(-1).zScore`), '0');
  assert.equal(run("clinicalSave('p13','measurements','growth-weight-3',{kind:'weight',value:'7.8',date:'2026-10-16T09:10'},1)"), '');
  assert.equal(run(`${points}.length`), 3);
  assert.equal(run(`${points}.at(-1).sourceVersion`), 2);
  assert.equal(run(`${points}.at(-1).value`), '7.8');
  assert.ok(run(`Number(${points}.at(-1).zScore) > 0`));
  run("getPatient('p13').birthDate='2026-06-01'");
  assert.equal(run(`${points}.at(-1).ageMonths`), 4);
  assert.equal(run(`${points}.at(-1).zScore`), null);
  assert.match(run(`${points}.at(-1).limitExplanation`), /no cubre esta edad/);
  assert.equal(run("clinicalGrowthExampleResponse('p13','weight_for_age').referenceVersion"), null);
});

test('Crecimiento separa edad desconocida, falta de referencia y falta de acceso', () => {
  const run = prototype();
  const limited = "clinicalPage('paciente/p1/clinica/mediciones/crecimiento/weight_for_age')";
  const example = "clinicalPage('paciente/p13/clinica/mediciones/crecimiento/weight_for_age')";
  assert.match(run(limited), /Referencia no disponible.*<td>Sin dato<\/td><td>68\.8<\/td><td>Sin referencia<\/td>.*Falta un dato válido/s);
  run("state.viewerRole='assistant';clinicalState.permissions['staff-lucia'].clinicalProfile='none';clinicalState.permissions['staff-lucia'].measurements='read'");
  assert.match(run(example), /who2006-lms-fixture-20261118/);
  assert.doesNotMatch(run(example), /Masculino|Editar perfil/);
  run("state.scenario='offline'");
  assert.match(run(example), /Conéctate para consultar el crecimiento/);
  assert.doesNotMatch(run(example), /7\.5105|clinical-analysis-table/);
  run("state.scenario='normal';clinicalState.permissions['staff-lucia'].measurements='none'");
  assert.match(run(example), /No tienes acceso/);
  assert.doesNotMatch(run(example), /7\.5105|who2006|Puntuación z/);
});

test('Retirar acceso a Atenciones oculta sus referencias y conserva el vínculo al editar', () => {
  const run = prototype();
  const note = 'paciente/p1/clinica/notas/note-1';
  assert.match(run(`clinicalPage('${note}')`), /atenciones\/encounter-1/);
  run("state.viewerRole='assistant';clinicalState.permissions['staff-lucia'].encounters='none'");
  for (const suffix of ['', '/editar', '/historia']) assert.doesNotMatch(run(`clinicalPage('${note}${suffix}')`), /encounter-1|Consulta de seguimiento/);
  assert.equal(run("clinicalSave('p1','notes','note-1',{body:'Nota corregida con permiso propio'},1)"), '');
  assert.equal(run("clinicalRecordById('p1','notes','note-1').encounterId"), 'encounter-1');
  assert.match(run("clinicalSave('p1','notes','',{body:'Nota',encounterId:'encounter-1'},0)"), /atención vinculada debe estar vigente/);
});

test('La comparación abre la propuesta autorizada y la revocación retira la fila y el conteo', () => {
  const run = prototype();
  const path = 'paciente/p1/clinica/cuidados/care-1';
  run(`globalThis.reviewCount=reviewItems().length;
    clinicalState.mode='conflict';careSavePlan('p1','care-1','plan-edit',{name:'Propuesta de recuperación'},1);
    globalThis.clinicalClick=clinical=>dispatch('click',{target:{closest(selector){return selector==='[data-clinical]'?{dataset:{clinical}}:null;}}});`);
  assert.equal(run('reviewItems().length'), run('reviewCount+1'));
  run("clinicalClick('compare:conflict-care-1')");
  assert.match(run("document.getElementById('dialog').innerHTML"), /Tu propuesta conservada.*Propuesta de recuperación.*Registro vigente.*Versión 1/s);
  run("clinicalClick('revise:conflict-care-1')");
  assert.equal(run('location.hash'), '#/'+path+'/editar');
  assert.match(run(`clinicalPage('${path}/editar')`), /value="Propuesta de recuperación"/);
  run("state.viewerRole='assistant';clinicalState.permissions['staff-lucia'].carePlans='none'");
  assert.match(run(`clinicalPage('${path}')`), /No tienes acceso/);
  assert.doesNotMatch(run("clinicalPage('paciente/p1/clinica/historial')"), /cuidados\/care-1/);
  assert.doesNotMatch(run('activity()'), /conflict-care-1|Comparar datos/);
  assert.equal(run('reviewItems().length'), run('reviewCount'));
  assert.equal(run('clinicalState.conflicts.length'), 1);
  run("state.viewerRole='owner'");
  assert.equal(run('reviewItems().length'), run('reviewCount+1'));
});

test('Una nota clínica se mantiene fuera de la búsqueda general, Hub, Comunicaciones, Indicadores y Diagnóstico', () => {
  const run = prototype();
  const marker = 'Muestra clinica QVXR921';
  assert.equal(run(`clinicalSave('p1','notes','note-1',{body:'${marker}'},1)`), '');
  assert.match(run("clinicalPage('paciente/p1/clinica/notas/note-1')"), new RegExp(marker));
  assert.doesNotMatch(run(`searchResults('${marker}')`), /note-1|QVXR921/);
  for (const path of ['hub/cita', 'comunicaciones', 'indicadores', 'diagnostico']) {
    run(`location.hash='#/${path}';render()`);
    const html = run("document.getElementById('app').innerHTML");
    assert.doesNotMatch(html, /note-1|QVXR921/, path);
  }
});
