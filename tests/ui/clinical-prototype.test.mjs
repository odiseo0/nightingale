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
        });
        return nodes.get(id);
      },
    },
  });
  runInContext(readFileSync('design-prototype/clinical.js', 'utf8'), context);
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

test('El catálogo clínico no introduce recetas, alertas o especialidades', () => {
  const run = prototype();
  const html = run("clinicalPage('paciente/p1/clinica/resumen')");
  assert.doesNotMatch(html, /receta|odontograma|percentil|diagnóstico automatizado/i);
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

test('Solo la dueña con conexión puede cambiar permisos de las ocho secciones', () => {
  const run = prototype();
  run("globalThis.levels=Object.fromEntries(clinicalSections.map(([s])=>[s,'read']));state.scenario='offline'");
  assert.match(run("clinicalSavePermissions('staff-lucia',levels)"), /conexión/);
  assert.equal(run('Object.keys(clinicalState.permissions).length'), 0);
  run("state.scenario='normal'");
  assert.equal(run("clinicalSavePermissions('staff-lucia',levels)"), '');
  run("state.viewerRole='assistant'");
  assert.match(run("clinicalSavePermissions('staff-lucia',levels)"), /Solo la dueña/);
  assert.equal(run("clinicalPermission('measurements')"), 'read');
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
  assert.equal(paths.length, 83);
  assert.equal(new Set(paths).size, 83);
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

test('Un fallo al enviar conserva los campos y la marca de edición', () => {
  const run = prototype();
  run(`clinicalState.mode='save-error';globalThis.form={id:'clinical-form',dataset:{patient:'p9',section:'notes',record:'',version:'0',dirty:'true'},values:{body:'Conservar mi texto'},removeAttribute(){}};
    dispatch('submit',{target:form,preventDefault(){},stopImmediatePropagation(){this.stopped=true;}});`);
  assert.equal(run('form.values.body'), 'Conservar mi texto');
  assert.equal(run('form.dataset.dirty'), 'true');
  assert.match(run("document.getElementById('form-error').textContent"), /campos se conservan/);
  assert.equal(run("clinicalRows('p9','notes').length"), 0);
});

test('Comprobar el resultado usa la intención conservada una sola vez', () => {
  const run = prototype();
  run(`clinicalState.mode='unknown';clinicalSave('p9','notes','',{body:'Un solo registro'},0);globalThis.pendingId=clinicalState.pending.draft.id;
    globalThis.click={target:{closest(selector){return selector==='[data-clinical]'?{dataset:{clinical:'check-result'}}:null;}}};dispatch('click',click);dispatch('click',click);`);
  assert.equal(run("clinicalRows('p9','notes').length"), 1);
  assert.equal(run("clinicalRows('p9','notes')[0].id===pendingId"), true);
  assert.equal(run('clinicalState.pending'), null);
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
