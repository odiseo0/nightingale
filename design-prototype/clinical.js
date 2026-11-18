'use strict';

// Visual prototype only. These records never enter Tauri, API, Hub or messaging.
const clinicalSections = [
  ['clinicalProfile','perfil','Perfil clínico','people','Datos de referencia'],
  ['conditions','condiciones','Condiciones','grid','Datos de referencia'],
  ['allergies','alergias','Alergias e intolerancias','shield','Datos de referencia'],
  ['encounters','atenciones','Atenciones','calendar','Atención y seguimiento'],
  ['notes','notas','Notas','edit','Atención y seguimiento'],
  ['antecedents','antecedentes','Antecedentes','inbox','Datos de referencia'],
  ['measurements','mediciones','Mediciones','chart','Atención y seguimiento'],
  ['immunizations','vacunas','Vacunas','check','Datos de referencia'],
  ['declaredMedications','medicacion','Medicación declarada','inbox','Atención y seguimiento'],
  ['carePlans','cuidados','Planes de cuidados','check','Atención y seguimiento'],
  ['diagnosticReports','informes','Informes diagnósticos','inbox','Atención y seguimiento'],
  ['specialtyTemplates','especialidad','Registros de especialidad','grid','Atención y seguimiento']
];
const clinicalPermissionSections = clinicalSections.map(([key,slug,label,ico])=>[key,slug,key==='specialtyTemplates'?'Especialidad y odontología':label,ico]);
const clinicalAccessLevels = {none:'Sin acceso',read:'Solo lectura',read_write:'Consultar y editar'};
const medicationSources = {patient:'Paciente',caregiver:'Persona cuidadora',other_professional:'Otro profesional',document:'Documento'};
const medicationReviewLabels = {declared:'Declarado',reviewed:'Revisado'};
const clinicalSources = {unknown:'No indicada',patient:'Paciente',related_person:'Persona relacionada',professional:'Profesional',external_document:'Documento externo'};
const clinicalLabels = {active:'Activa',inactive:'Inactiva',resolved:'Resuelta',recurrence:'Recurrencia',relapse:'Recaída',remission:'Remisión',unknown:'Desconocido',unconfirmed:'Sin confirmar',confirmed:'Confirmada',provisional:'Provisional',differential:'Diferencial',presumed:'Presunta',refuted:'Descartada',allergy:'Alergia',intolerance:'Intolerancia',personal:'Personal',family:'Familiar',other:'Otro',administered_here:'Administrada aquí',reported:'Declarada',male:'Masculino',female:'Femenino',not_recorded:'Sin registrar',not_asked:'No preguntado',none_known:'Ninguna conocida',has_entries:'Con registros'};
const clinicalMeasures = {weight:['Peso','kg',0.01,1000],temperature:['Temperatura','°C',20,45],oxygen_saturation:['Saturación de oxígeno','%',0,100],heart_rate:['Frecuencia cardíaca','lpm',1,300],blood_pressure:['Presión arterial','mmHg',20,300]};
const clinicalAssistant = 'staff-lucia';
const clinicalSaveError='No pudimos guardar los cambios. Tus campos se conservan.';
const clinicalConflictError='Otro cambio necesita tu revisión. Conservamos tu propuesta junto al registro actual.';
const clinicalState = {mode:'ready',query:'',showInvalid:false,historySection:'',limit:12,permissionMember:clinicalAssistant,permissions:{[clinicalAssistant]:Object.fromEntries(clinicalPermissionSections.map(([key])=>[key,'read_write']))},reviews:{},pending:null,conflicts:[]};
const clinicalRecords = [
  {id:'profile-p1',patientId:'p1',section:'clinicalProfile',sexAtBirth:'female',source:'patient',date:'2026-10-01'},
  {id:'profile-p13',patientId:'p13',section:'clinicalProfile',sexAtBirth:'male',source:'related_person',date:'2026-05-15'},
  {id:'condition-1',patientId:'p1',section:'conditions',name:'Hipertensión arterial',clinicalStatus:'active',verificationStatus:'confirmed',source:'professional',date:'2022-06'},
  {id:'allergy-1',patientId:'p1',section:'allergies',name:'Penicilina',type:'allergy',reaction:'Erupción cutánea referida',clinicalStatus:'active',verificationStatus:'unconfirmed',source:'patient',date:'2018'},
  {id:'encounter-1',patientId:'p1',section:'encounters',name:'Consulta de seguimiento',professionalId:'elena',appointmentId:'',date:'2026-10-15T09:00',endedAt:'2026-10-15T09:30',reason:'Seguimiento de la consulta anterior',findings:'Registro de ejemplo del examen de hoy.',assessment:'Evolución referida por la paciente.',indications:'Seguimiento acordado en consulta.',source:'patient'},
  {id:'note-1',patientId:'p1',section:'notes',name:'Nota clínica',body:'La paciente aporta información sobre sus controles previos. Se registra el relato para la próxima consulta.',encounterId:'encounter-1',date:'2026-10-15T09:20'},
  {id:'antecedent-1',patientId:'p1',section:'antecedents',name:'Antecedente familiar',category:'family',content:'Hipertensión arterial referida en familiar.',relatedPerson:'Madre',source:'patient',date:'2020'},
  {id:'measurement-1',patientId:'p1',section:'measurements',kind:'weight',value:'68.4',date:'2026-10-15T09:05',encounterId:'encounter-1'},
  {id:'measurement-2',patientId:'p1',section:'measurements',kind:'weight',value:'68.8',date:'2026-09-17T09:10',encounterId:''},
  {id:'measurement-3',patientId:'p1',section:'measurements',kind:'blood_pressure',systolic:'124',diastolic:'78',date:'2026-10-15T09:06',encounterId:'encounter-1'},
  {id:'measurement-5',patientId:'p1',section:'measurements',kind:'blood_pressure',systolic:'120',date:'2026-08-13T08:55'},
  {id:'measurement-6',patientId:'p1',section:'measurements',kind:'blood_pressure',diastolic:'76',date:'2026-09-17T09:11'},
  {id:'measurement-4',patientId:'p1',section:'measurements',kind:'heart_rate',value:'72',date:'2026-10-15T09:07',encounterId:'encounter-1'},
  {id:'growth-weight-1',patientId:'p13',section:'measurements',kind:'weight',value:'3.3464',date:'2026-05-15T11:20'},
  {id:'growth-weight-2',patientId:'p13',section:'measurements',kind:'weight',value:'6.2',date:'2026-08-16T09:20'},
  {id:'growth-weight-3',patientId:'p13',section:'measurements',kind:'weight',value:'7.5105',date:'2026-10-16T09:10'},
  {id:'immunization-1',patientId:'p1',section:'immunizations',name:'Influenza',recordKind:'reported',source:'patient',date:'2025-10',productName:'',dose:'',lot:'',route:'',site:'',location:'',administrator:'',encounterId:''},
  {id:'medication-1',patientId:'p1',section:'declaredMedications',name:'Losartán',sourceType:'patient',startDate:'2024-05',encounterId:'encounter-1',reviewStatus:'declared',date:'2026-10-15T09:15'},
  {id:'medication-2',patientId:'p1',section:'declaredMedications',name:'Loratadina',sourceType:'document',startDate:'2025',endDate:'2025-08',reviewStatus:'reviewed',reviewedBy:'Elena Arias',reviewedAt:'2026-10-15T09:25',date:'2026-10-15T09:10'}
].map(record=>({...record,version:1,invalid:false,local:false,history:[]}));
clinicalRecords.forEach(record=>record.history.push(structuredClone({...record,history:undefined})));
clinicalState.reviews.p1={conditions:{state:'has_entries',source:'professional'},allergies:{state:'has_entries',source:'patient'}};

function clinicalPermission(section){
  if(!clinicalPermissionSections.some(s=>s[0]===section))return 'none';
  if(clinicalState.mode==='revoked')return 'none';
  if(state.viewerRole==='owner')return 'read_write';
  if(!teamMembers.some(m=>m.id===clinicalAssistant&&m.active))return 'none';
  return clinicalState.permissions[clinicalAssistant]?.[section]??'none';
}
function clinicalCanRead(section){return clinicalPermission(section)!=='none';}
function clinicalCanWrite(section){return clinicalPermission(section)==='read_write';}
function clinicalPath(patientId,part='resumen'){return `paciente/${patientId}/clinica/${part}`;}
function clinicalButton(text,action,style='',extra=''){return `<button type="button" class="${style}" data-clinical="${action}" ${extra}>${text}</button>`;}
function clinicalRows(patientId,section,includeInvalid=false){
  if(!clinicalCanRead(section))return [];
  return clinicalRecords.filter(r=>r.patientId===patientId&&r.section===section&&(includeInvalid||!r.invalid)).sort((a,b)=>b.date.localeCompare(a.date));
}
function clinicalRecordById(patientId,section,id){
  if(!clinicalCanRead(section))return null;
  return clinicalRecords.find(r=>r.patientId===patientId&&r.section===section&&r.id===id)||null;
}
function clinicalDate(date){
  if(!date)return 'Fecha no indicada';
  if(date.length===4)return date;
  if(date.length===7)return new Intl.DateTimeFormat('es-VE',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(`${date}-15T12:00:00Z`));
  return longDate(date.slice(0,10))+(date.includes('T')?' · '+date.slice(11,16):'');
}
function clinicalTitle(record){return record.section==='measurements'?clinicalMeasures[record.kind][0]:record.section==='clinicalProfile'?'Perfil clínico':record.name;}
function clinicalValue(record){
  if(record.kind==='blood_pressure')return `${record.systolic||'—'} / ${record.diastolic||'—'}`;
  return record.value??'—';
}
function clinicalPatientTabs(patientId,active){return `<nav class="tabs clinical-patient-tabs" aria-label="Ficha del paciente"><a href="#/paciente/${patientId}" ${active==='administrative'?'aria-current="page"':''}>Datos y citas</a><a href="#/${clinicalPath(patientId)}" ${active==='clinical'?'aria-current="page"':''}>Registro clínico</a></nav>`;}
function clinicalNavigation(patientId,active){
  const navLink=(slug,label,ico)=>`<a href="${href(clinicalPath(patientId,slug))}" ${active===slug?'aria-current="page"':''}>${icon(ico)}<span>${label}</span></a>`;
  const groups=new Map();
  const sections=[...clinicalSections,['specialtyTemplates','odontologia','Odontograma','grid','Atención y seguimiento']];
  for(const [section,slug,label,ico,group] of sections){
    if(!clinicalCanRead(section))continue;
    if(!groups.has(group))groups.set(group,[]);
    groups.get(group).push(navLink(slug,label,ico));
  }
  return `<nav class="clinical-nav" aria-label="Secciones del registro clínico">
    <div class="clinical-nav-group">${navLink('resumen','Resumen','grid')}${navLink('historial','Historial','clock')}</div>
    ${Array.from(groups,([label,links])=>`<div class="clinical-nav-group"><p>${label}</p>${links.join('')}</div>`).join('')}
  </nav>`;
}
function clinicalIdentity(patientId){
  const patient=getPatient(patientId);
  return `<div class="clinical-identity">${avatar(patient.name,patient.id)}<div><h1>${esc(patient.name)}</h1><p>${esc(identifierText(patient))}${patient.birthDate?' · '+esc(longDate(patient.birthDate)):''}</p></div>${link('Ver datos y citas',`paciente/${patientId}`,'button quiet')}</div>`;
}
function clinicalSummary(patientId){
  const reference=['conditions','allergies'].filter(clinicalCanRead).map(section=>{
    const definition=clinicalSections.find(s=>s[0]===section),rows=clinicalRows(patientId,section);
    const review=clinicalState.reviews[patientId]?.[section]?.state||'not_recorded';
    return `<section class="clinical-reference"><div class="clinical-section-head"><h2>${definition[2]}</h2>${link('Ver sección '+icon('right'),clinicalPath(patientId,definition[1]),'small')}</div>${rows.length?rows.slice(0,3).map(r=>`<div class="clinical-reference-line"><strong>${esc(r.name)}</strong><span>${esc(clinicalLabels[r.verificationStatus])}</span></div>`).join(''):`<p class="muted">${esc(clinicalLabels[review])}</p>`}</section>`;
  }).join('');
  const visits=clinicalRows(patientId,'encounters'),last=visits.find(r=>!r.local);
  const measures=clinicalRows(patientId,'measurements');
  const latest=Object.keys(clinicalMeasures).map(kind=>measures.find(r=>r.kind===kind)).filter(Boolean);
  return `<div class="clinical-section-head"><div><h2>Resumen clínico</h2><p class="muted">Información disponible para esta consulta.</p></div></div>${reference?`<div class="clinical-reference-grid">${reference}</div>`:''}${clinicalCanRead('encounters')?`<section class="clinical-section"><div class="clinical-section-head"><h2>Última visita conocida</h2>${link('Ver atenciones',clinicalPath(patientId,'atenciones'),'small')}</div>${last?`<p class="clinical-last-date">${esc(clinicalDate(last.date))}</p><p>${esc(last.name)}</p>`:'<p class="muted">Sin atenciones previas en este equipo.</p>'}${visits.some(r=>r.local)?'<p class="small muted">Hay una atención guardada en este equipo. La última visita compartida aún no se ha comprobado.</p>':''}</section>`:''}${clinicalCanRead('measurements')?`<section class="clinical-section"><div class="clinical-section-head"><h2>Últimas mediciones</h2>${link('Ver mediciones',clinicalPath(patientId,'mediciones'),'small')}</div>${latest.length?`<div class="clinical-vitals">${latest.map(r=>`<div><span>${clinicalMeasures[r.kind][0]}</span><strong>${esc(clinicalValue(r))} <small>${clinicalMeasures[r.kind][1]}</small></strong><span>${esc(clinicalDate(r.date))}</span></div>`).join('')}</div>`:'<p class="muted">Sin mediciones registradas en los datos disponibles.</p>'}</section>`:''}${reportSummary(patientId)}<p class="clinical-footnote">Cada sección muestra solo la información que puedes consultar.</p>`;
}
function clinicalPage(path){
  const [,patientId,,slug='resumen',id,operation]=path.split('/');
  if(!state.patients.some(p=>p.id===patientId))return shell(head('Paciente no disponible')+empty('No encontramos esta ficha','Elige un paciente de los datos disponibles.',link('Volver a Pacientes','pacientes','button')),'Pacientes','pacientes');
  const definition=clinicalSections.find(s=>s[1]===slug);
  const permissionSlug=slug==='odontologia'?'especialidad':slug;
  const section=clinicalPermissionSections.find(s=>s[1]===permissionSlug)?.[0];
  const context=patientId+':'+slug;
  if(clinicalState.context!==context){clinicalState.query='';clinicalState.showInvalid=false;clinicalState.limit=12;clinicalState.context=context;}
  let content='';
  if(section&&!clinicalCanRead(section))content=empty('No tienes acceso a esta sección','Puedes consultar las otras secciones que tengas autorizadas.',link('Volver al resumen',clinicalPath(patientId),'button'),'shield');
  else if(clinicalState.mode==='loading')content='<div class="clinical-loading" role="status"><div></div><div></div><div></div><p>Cargando el registro clínico…</p></div>';
  else if(clinicalState.mode==='not-downloaded')content=empty('Esta información aún no está en el equipo','Necesitas conexión para obtenerla. Esto no significa que no existan registros.',clinicalButton('Obtener datos','load','primary'),'device');
  else if(clinicalState.mode==='error')content=empty('No pudimos leer el registro clínico','Tus cambios se conservan. Vuelve a cargar los datos para continuar.',clinicalButton('Volver a cargar','retry','primary'),'info');
  else if(clinicalState.mode==='revoked')content=empty('El acceso clínico cambió','El contenido anterior ya no está disponible con este acceso.',link('Volver a datos y citas',`paciente/${patientId}`,'button'),'shield');
  else if(slug==='resumen')content=clinicalSections.some(s=>clinicalCanRead(s[0]))?clinicalSummary(patientId):empty('Sin acceso al registro clínico','Puedes seguir trabajando con los datos administrativos autorizados.',link('Ver datos y citas',`paciente/${patientId}`,'button'),'shield');
  else if(slug==='historial')content=clinicalHistory(patientId);
  else if(section==='carePlans')content=carePage(patientId,path.split('/').slice(4));
  else if(section==='diagnosticReports')content=reportPage(patientId,path.split('/').slice(4));
  else if(section==='specialtyTemplates'&&slug==='especialidad')content=specialtyRecordPage(patientId,path.split('/').slice(4));
  else if(section==='specialtyTemplates'&&slug==='odontologia')content=dentalPage(patientId,path.split('/').slice(4));
  else if(definition)content=clinicalSectionPage(patientId,definition,id,operation);
  else content=empty('Sección no disponible','Vuelve al resumen para continuar.',link('Volver al resumen',clinicalPath(patientId),'button'));
  return shell(clinicalIdentity(patientId)+clinicalPatientTabs(patientId,'clinical')+`<div class="clinical-layout">${clinicalNavigation(patientId,slug)}<section class="clinical-content">${content}</section></div>`,'Pacientes','pacientes','Registro clínico');
}
function clinicalSectionPage(patientId,definition,id,operation){
  const [section,slug,label]=definition;
  const record=id&&id!=='nuevo'?clinicalRecordById(patientId,section,id):null;
  if(section==='measurements'&&Object.hasOwn(clinicalAnalysisViews,id))return clinicalAnalysisPage(patientId,id,operation);
  if(id==='revision'&&['conditions','allergies'].includes(section))return clinicalReviewForm(patientId,definition);
  if(id==='nuevo'||(record&&operation==='editar'))return clinicalForm(patientId,definition,record);
  if(id&&!record)return empty('Registro no disponible','No está en los datos disponibles o no puedes consultarlo.',link('Volver a la sección',clinicalPath(patientId,slug),'button'));
  if(record)return operation==='historia'?clinicalVersionHistory(record):clinicalDetail(record,definition);
  if(section==='clinicalProfile')return clinicalProfilePage(patientId,definition);
  const rows=clinicalRows(patientId,section,clinicalState.showInvalid).filter(r=>(clinicalTitle(r)+' '+(r.category||'')).toLocaleLowerCase('es').includes(clinicalState.query.toLocaleLowerCase('es')));
  return clinicalPendingNotice(patientId,section)+`<div class="clinical-section-head"><div><h2>${label}</h2><p>${clinicalSectionHint(section)}</p></div>${clinicalCanWrite(section)?link(icon('plus')+' '+clinicalNewLabel(section),clinicalPath(patientId,slug+'/nuevo'),'button primary'):badge('Solo lectura')}</div>${['conditions','allergies'].includes(section)?clinicalReviewBar(patientId,section):''}${section==='measurements'?clinicalMeasurementTabs(patientId)+clinicalMeasurementSummary(patientId):''}<div class="clinical-toolbar"><label class="clinical-search">${icon('search')}<input type="search" id="clinical-search" placeholder="Buscar en esta sección…" aria-label="Buscar en esta sección" value="${esc(clinicalState.query)}"></label><label class="check-line"><input type="checkbox" id="clinical-invalid" ${clinicalState.showInvalid?'checked':''}> Incluir anulados</label><span class="small subtle">${rows.length} ${rows.length===1?'registro':'registros'}</span></div>${rows.length?`<div class="clinical-list">${rows.map(r=>clinicalListRow(r,slug)).join('')}</div>`:empty(clinicalState.query?'Sin coincidencias':'Sin registros disponibles',clinicalState.query?'Prueba con otro texto o limpia la búsqueda.':'No hay entradas en los datos disponibles de esta sección.',clinicalState.query?clinicalButton('Limpiar búsqueda','clear-search','button'):'','edit')}`;
}
function clinicalHistory(patientId){
  const sections=clinicalSections.filter(s=>clinicalCanRead(s[0]));
  if(clinicalState.historySection&&!sections.some(s=>s[0]===clinicalState.historySection))clinicalState.historySection='';
  const records=sections.flatMap(([section])=>clinicalRows(patientId,section,true)).filter(r=>!r.planId&&!r.reportId&&!r.dentalPart&&(!clinicalState.historySection||r.section===clinicalState.historySection)).sort((a,b)=>b.date.localeCompare(a.date));
  const visible=records.slice(0,clinicalState.limit);
  return `<div class="clinical-section-head"><div><h2>Historial clínico</h2><p>Hechos disponibles, ordenados por su fecha. Hora de Caracas.</p></div></div>${['offline','unavailable'].includes(state.scenario)?notice('Historial disponible en este equipo','Las historias completas de versiones necesitan conexión. Puedes consultar el estado actual descargado.'):''}<div class="clinical-history-filter">${clinicalSelect('Sección','historySection',{'':'Todas las secciones permitidas',...Object.fromEntries(sections.map(([key,,label])=>[key,label]))},clinicalState.historySection,'id="clinical-history-section"')}<span class="small subtle">${records.length} ${records.length===1?'registro disponible':'registros disponibles'}</span></div>${visible.length?`<ol class="clinical-timeline">${visible.map(r=>{const [,slug,label,ico]=clinicalSections.find(s=>s[0]===r.section);return `<li><span class="clinical-row-icon">${icon(ico)}</span><div><p class="small subtle">${esc(clinicalDate(r.date))}</p><strong>${label}</strong><p class="small muted">Versión ${r.version}${r.invalid?' · Anulado por error':''}</p></div>${link('Ver registro '+icon('right'),clinicalPath(patientId,slug+'/'+r.id),'button quiet')}</li>`;}).join('')}</ol>${visible.length<records.length?clinicalButton('Cargar más','more-history','button'):''}`:empty('Sin hechos disponibles','El historial incluye solo las secciones que puedes leer y los datos disponibles en este equipo.','','clock')}<p class="clinical-footnote">La historia de citas se conserva en «Datos y citas». Una nota o una cita atendida no crea otro hecho clínico.</p>`;
}

function clinicalSectionHint(section){return {conditions:'Condiciones declaradas y su revisión.',allergies:'Sustancias, reacciones y fuente de la información.',encounters:'Hechos de atención, con o sin una cita.',notes:'Notas independientes o vinculadas a una atención.',antecedents:'Información personal, familiar y otros antecedentes.',measurements:'Tomas registradas, con fecha y unidad.',immunizations:'Vacunas administradas o declaradas.',declaredMedications:'Medicamentos informados, con su fuente y periodo conocido.'}[section]||'';}
function clinicalNewLabel(section){return {conditions:'Añadir condición',allergies:'Añadir alergia',encounters:'Registrar atención clínica',notes:'Escribir nota',antecedents:'Añadir antecedente',measurements:'Registrar medición',immunizations:'Registrar vacuna',clinicalProfile:'Editar perfil',declaredMedications:'Registrar medicamento declarado'}[section];}
function clinicalListRow(record,slug){
  const medication=record.section==='declaredMedications';
  const info=medication?[record.startDate&&'Inicio: '+clinicalDate(record.startDate),record.endDate&&'Fin: '+clinicalDate(record.endDate)].filter(Boolean).join(' · '):record.section==='measurements'?clinicalValue(record)+' '+clinicalMeasures[record.kind][1]:record.section==='antecedents'?clinicalLabels[record.category]+(record.relatedPerson?' · '+record.relatedPerson:''):record.section==='immunizations'?clinicalLabels[record.recordKind]:record.reaction||record.body||record.reason||'';
  const source=medication?medicationSources[record.sourceType]:clinicalSources[record.source];
  const status=record.invalid?'Anulado por error':medication?medicationReviewLabels[record.reviewStatus]:clinicalLabels[record.verificationStatus]||'Registrado';
  return `<a class="clinical-list-row" href="#/${clinicalPath(record.patientId,slug+'/'+record.id)}"><span class="clinical-row-icon">${icon(clinicalSections.find(s=>s[0]===record.section)[3])}</span><div><strong>${esc(clinicalTitle(record))}</strong>${info?`<p>${esc(info)}</p>`:''}<span class="small subtle">${esc(clinicalDate(record.date))}${source?' · '+esc(source):''}</span></div><div class="clinical-row-status">${badge(status)}${record.clinicalStatus&&!record.invalid?`<span class="small muted">${esc(clinicalLabels[record.clinicalStatus])}</span>`:''}</div>${icon('right')}</a>`;
}
function clinicalProfilePage(patientId,definition){
  const record=clinicalRows(patientId,'clinicalProfile')[0],patient=getPatient(patientId);
  return clinicalPendingNotice(patientId,'clinicalProfile')+`<div class="clinical-section-head"><div><h2>Perfil clínico</h2><p>Datos de referencia del paciente.</p></div>${clinicalCanWrite('clinicalProfile')?link(icon('edit')+' Editar perfil',clinicalPath(patientId,'perfil/'+(record?record.id+'/editar':'nuevo')),'button'):badge('Solo lectura')}</div><dl class="clinical-facts"><div><dt>Sexo al nacer</dt><dd>${record?.sexAtBirth?esc(clinicalLabels[record.sexAtBirth]):'No registrado'}</dd></div><div><dt>Fuente</dt><dd>${record?esc(clinicalSources[record.source]):'No indicada'}</dd></div><div><dt>Fecha de nacimiento</dt><dd>${patient.birthDate?esc(clinicalDate(patient.birthDate)):'No registrada'}</dd></div>${patient.birthDate?`<div><dt>Edad al ${esc(clinicalDate(TODAY))}</dt><dd>${clinicalAge(patient.birthDate,TODAY)} años</dd></div>`:''}</dl><p class="clinical-footnote">El sexo al nacer no se deduce del nombre ni del documento. La edad se calcula desde el nacimiento y la fecha indicada.</p><div class="detail-actions">${record?link('Ver versiones',clinicalPath(patientId,'perfil/'+record.id+'/historia'),'button quiet'):''}${clinicalButton('Cambios de nacimiento','birth-history:'+patientId,'quiet')}</div>`;
}
function clinicalAge(birthDate,asOf){return Number(asOf.slice(0,4))-Number(birthDate.slice(0,4))-(asOf.slice(5)<birthDate.slice(5)?1:0);}
function clinicalReviewBar(patientId,section){
  const review=clinicalState.reviews[patientId]?.[section]||{state:'not_recorded',source:'unknown'};
  return `<div class="clinical-review"><div>${icon('shield')}<span><strong>Revisión: ${esc(clinicalLabels[review.state])}</strong><span class="block small subtle">Fuente: ${esc(clinicalSources[review.source])}. Una lista vacía no equivale a ninguna conocida.</span></span></div>${clinicalCanWrite(section)?clinicalButton('Actualizar revisión',`review:${patientId}:${section}`,'quiet'):''}</div>`;
}
function clinicalInput(label,name,value='',type='text',extra=''){return `<label>${label}<input name="${name}" type="${type}" value="${esc(value)}" ${extra}></label>`;}
function clinicalSelect(label,name,values,selected,extra=''){return `<label>${label}<select name="${name}" ${extra}>${Object.entries(values).map(([value,text])=>`<option value="${value}" ${value===selected?'selected':''}>${esc(text)}</option>`).join('')}</select></label>`;}
function clinicalText(label,name,value='',extra=''){return `<label>${label}<textarea name="${name}" rows="4" ${extra}>${esc(value)}</textarea></label>`;}
function clinicalDateInput(label,name,value='',required=false){return clinicalInput(label,name,value,'text',`${required?'required':''} placeholder="AAAA, AAAA-MM o AAAA-MM-DD" aria-describedby="clinical-date-help"`);}
function clinicalForm(patientId,definition,record){
  const [section,slug,label]=definition;
  if(section==='clinicalProfile'&&!record)record=clinicalRows(patientId,section)[0]||null;
  if(!clinicalCanWrite(section))return empty('Esta sección es de solo lectura','Puedes consultar los registros existentes.',link('Volver a la sección',clinicalPath(patientId,slug),'button'),'shield');
  if(record?.invalid)return empty('Este registro está anulado','La anulación por error es definitiva. Puedes consultar sus versiones.',link('Ver el registro',clinicalPath(patientId,slug+'/'+record.id),'button'),'info');
  if(clinicalState.pending?.patientId===patientId&&clinicalState.pending.section===section)return clinicalPendingNotice(patientId,section);
  const proposal=clinicalState.conflicts.find(c=>c.id===clinicalState.revising&&c.originalId===record?.id&&c.patientId===patientId&&c.section===section);
  const r={...record,...proposal?.draft};
  const originId=new URLSearchParams(location.hash.split('?')[1]||'').get('cita');
  const origin=originId&&state.appointments.find(a=>a.id===originId&&a.patient===patientId);
  if(!record&&section==='encounters'&&origin){r.appointmentId=origin.id;r.professionalId=origin.professionalId;r.date=origin.date+'T'+origin.start;}
  let fields='';
  if(section==='clinicalProfile')fields=clinicalSelect('Sexo al nacer','sexAtBirth',{'':'No registrado',female:'Femenino',male:'Masculino',other:'Otro',unknown:'Desconocido'},r.sexAtBirth||'')+clinicalSelect('Fuente de la información','source',clinicalSources,r.source||'unknown');
  if(['conditions','allergies'].includes(section)){
    const condition=section==='conditions';
    fields=clinicalInput(condition?'Nombre de la condición':'Sustancia','name',r.name||'','text','required maxlength="500"')+(condition?'':clinicalSelect('Tipo','type',{allergy:'Alergia',intolerance:'Intolerancia',unknown:'Desconocido'},r.type||'unknown')+clinicalText('Reacción descrita','reaction',r.reaction||''))+`<div class="two-fields">${clinicalSelect('Estado clínico','clinicalStatus',condition?{active:'Activa',recurrence:'Recurrencia',relapse:'Recaída',inactive:'Inactiva',remission:'Remisión',resolved:'Resuelta',unknown:'Desconocido'}:{active:'Activa',inactive:'Inactiva',resolved:'Resuelta'},r.clinicalStatus||'active')}${clinicalSelect('Verificación','verificationStatus',condition?{unconfirmed:'Sin confirmar',provisional:'Provisional',differential:'Diferencial',confirmed:'Confirmada',refuted:'Descartada'}:{unconfirmed:'Sin confirmar',presumed:'Presunta',confirmed:'Confirmada',refuted:'Descartada'},r.verificationStatus||'unconfirmed')}</div>${clinicalDateInput('Inicio conocido','date',r.date||'')}${condition?clinicalDateInput('Fin conocido','endDate',r.endDate||''):clinicalDateInput('Última reacción conocida','lastOccurrenceDate',r.lastOccurrenceDate||'')}`+clinicalSelect('Fuente de la información','source',clinicalSources,r.source||'unknown');
  }
  if(section==='encounters'){
    const appointmentOptions={'':'Sin cita vinculada',...Object.fromEntries(state.appointments.filter(a=>a.patient===patientId).map(a=>[a.id,`${fmt(a.date)} · ${a.start} · ${a.service}`]))};
    fields=`<fieldset class="clinical-field-group"><legend>Datos de la atención</legend><div class="fields">${clinicalSelect('Profesional que atendió','professionalId',Object.fromEntries(professionals.slice(0,state.professionalCount).map(p=>[p.id,p.name])),r.professionalId||'elena')}${clinicalSelect('Cita relacionada · opcional','appointmentId',appointmentOptions,r.appointmentId||'')}<div class="two-fields">${clinicalInput('Fecha y hora de la atención','date',r.date||state.exampleNow,'datetime-local','required')}${clinicalInput('Fin de la atención · opcional','endedAt',r.endedAt||'','datetime-local')}</div></div><p class="field-help">Registrar afirma que esta atención ocurrió. No marca la cita como atendida.</p></fieldset><fieldset class="clinical-field-group"><legend>Registro de la atención</legend><div class="fields">${clinicalText('Motivo en palabras del paciente · opcional','reason',r.reason||'')}${clinicalSelect('Fuente del motivo','source',clinicalSources,r.source||'unknown')}${clinicalText('Historia actual · opcional','historyPresentIllness',r.historyPresentIllness||'')}${clinicalText('Hallazgos · opcional','findings',r.findings||'')}${clinicalText('Valoración · opcional','assessment',r.assessment||'')}${clinicalText('Indicaciones · opcional','indications',r.indications||'')}</div></fieldset>`;
  }
  if(section==='notes')fields=clinicalText('Texto de la nota','body',r.body||'','required')+clinicalEncounterField(patientId,r.encounterId)+`<p class="field-help">La nota no crea una atención, condición ni diagnóstico.</p>`;
  if(section==='antecedents')fields=clinicalSelect('Categoría','category',{personal:'Personal',family:'Familiar',other:'Otro'},r.category||'personal')+clinicalText('Relato del antecedente','content',r.content||'','required')+`<div id="clinical-related-person" ${r.category==='family'?'':'hidden'}>${clinicalInput('Persona relacionada','relatedPerson',r.relatedPerson||'')}</div>`+clinicalDateInput('Fecha conocida','date',r.date||'')+clinicalSelect('Fuente de la información','source',clinicalSources,r.source||'unknown')+clinicalEncounterField(patientId,r.encounterId);
  if(section==='measurements')fields=clinicalSelect('Tipo de medición','kind',Object.fromEntries(Object.entries(clinicalMeasures).map(([key,value])=>[key,value[0]])),r.kind||'weight')+clinicalInput('Fecha y hora de la toma','date',r.date||state.exampleNow,'datetime-local','required')+`<div id="clinical-measurement-fields">${clinicalMeasurementFields(r.kind||'weight',r)}</div>`+clinicalEncounterField(patientId,r.encounterId)+`<p class="field-help">Las unidades son fijas. Los límites de captura no indican si un valor es normal ni generan alertas clínicas.</p>`;
  if(section==='immunizations')fields=clinicalInput('Nombre de la vacuna','name',r.name||'','text','required')+clinicalDateInput('Fecha conocida','date',r.date||'',true)+clinicalSelect('Tipo de registro','recordKind',{unknown:'Desconocido',reported:'Declarada',administered_here:'Administrada aquí'},r.recordKind||'unknown')+clinicalEncounterField(patientId,r.encounterId)+`<p class="field-help">«Administrada aquí» requiere una atención válida de este paciente. Una declaración histórica no acredita administración actual.</p>`+clinicalSelect('Fuente de la información','source',clinicalSources,r.source||'unknown')+`<details class="clinical-optional"><summary>Datos adicionales · opcionales</summary><div class="fields">${clinicalInput('Producto','productName',r.productName||'')}${clinicalInput('Descripción de la dosis','dose',r.dose||'')}<div class="two-fields">${clinicalInput('Lote','lot',r.lot||'')}${clinicalInput('Vía','route',r.route||'')}</div>${clinicalInput('Sitio de administración','site',r.site||'')}${clinicalInput('Lugar','location',r.location||'')}${clinicalInput('Nombre de quien administró','administrator',r.administrator||'')}</div></details>`;
  if(section==='declaredMedications')fields=`${clinicalInput('Nombre del medicamento','name',r.name||'','text','required')}
    ${clinicalSelect('Fuente de la información','sourceType',{'':'Selecciona la fuente',...medicationSources},r.sourceType||'','required')}
    <div class="two-fields">${clinicalDateInput('Inicio conocido · opcional','startDate',r.startDate||'')}${clinicalDateInput('Fin conocido · opcional','endDate',r.endDate||'')}</div>
    ${record?'':clinicalEncounterField(patientId,r.encounterId)}
    <details class="clinical-optional"><summary>Datos declarados adicionales</summary><div class="fields">
      ${clinicalInput('Descripción de la dosis','doseDescription',r.doseDescription||'')}
      ${clinicalInput('Frecuencia','frequencyDescription',r.frequencyDescription||'')}
      ${clinicalInput('Vía','routeDescription',r.routeDescription||'')}
      ${clinicalInput('Prescriptor informado','prescriberName',r.prescriberName||'')}
    </div></details>
    ${record?clinicalInput('Motivo de la corrección · opcional','correctionReason',r.correctionReason||''):''}`;
  const dateHelp=['conditions','allergies','antecedents','immunizations','declaredMedications'].includes(section)?'Conserva la precisión que conoces. Si solo sabes el año, escribe solo el año.':['encounters','measurements'].includes(section)?'Las horas corresponden a Caracas.':'';
  const measurementOrigin=section==='measurements'&&record?clinicalAnalysisOrigin(patientId):null;
  return `<div class="clinical-section-head"><div><p class="clinical-eyebrow">${label}</p><h2>${record?(section==='measurements'?'Corregir medición':'Editar registro'):clinicalNewLabel(section)}</h2></div></div>${proposal?notice('Propuesta recuperada','Revisa los campos frente al registro actual antes de guardar esta nueva edición.'):''}<form id="clinical-form" data-patient="${patientId}" data-section="${section}" data-record="${record?.id||''}" data-version="${record?.version||0}" class="clinical-form"><div class="fields">${fields}</div>${dateHelp?`<p id="clinical-date-help" class="field-help">${dateHelp}</p>`:''}<div id="form-error" class="error" role="alert"></div><div class="form-actions"><button type="submit" class="primary">${record&&section==='measurements'?'Guardar corrección':'Guardar registro'}</button>${link('Cancelar',!record&&origin?'cita/'+origin.id:clinicalPath(patientId,slug+(record?'/'+record.id:''))+(measurementOrigin?.query||''),'button quiet')}</div></form>`;
}
function clinicalDetail(record,definition){
  const [section,slug]=definition;
  const medication=section==='declaredMedications';
  const fields={...record};
  const labels={name:'Nombre',source:'Fuente',date:'Fecha',sexAtBirth:'Sexo al nacer',clinicalStatus:'Estado clínico',verificationStatus:'Verificación',reaction:'Reacción descrita',type:'Tipo',endDate:'Fin conocido',lastOccurrenceDate:'Última reacción',body:'Texto de la nota',reason:'Motivo',historyPresentIllness:'Historia actual',findings:'Hallazgos',assessment:'Valoración',indications:'Indicaciones',endedAt:'Fin de la atención',category:'Categoría',content:'Relato',relatedPerson:'Persona relacionada',recordKind:'Tipo de registro',productName:'Producto',dose:'Dosis',lot:'Lote',route:'Vía',site:'Sitio',location:'Lugar',administrator:'Administrador',invalidationReason:'Motivo de anulación'};
  const displayed=medication?['sourceType','reviewStatus','reviewedBy','reviewedAt','startDate','endDate','doseDescription','frequencyDescription','routeDescription','prescriberName','correctionReason','invalidationReason'].map(key=>[key,clinicalFieldLabel(key)]):Object.entries(labels);
  const facts=displayed.filter(([key])=>fields[key]!=null&&fields[key]!=='').map(([key,label])=>`<div><dt>${label}</dt><dd>${esc(clinicalFieldValue(key,fields[key]))}</dd></div>`).join('');
  const canEdit=!record.invalid&&clinicalCanWrite(section);
  const measurementOrigin=section==='measurements'?clinicalAnalysisOrigin(record.patientId):null;
  const edit=canEdit?link(icon('edit')+' '+(section==='measurements'?'Corregir':'Editar'),clinicalPath(record.patientId,slug+'/'+record.id+'/editar')+(measurementOrigin?.query||''),'button'):'';
  const review=medication&&canEdit&&record.reviewStatus==='declared'?clinicalButton('Marcar como revisado','review-medication:'+record.id,'primary'):'';
  const encounter=record.encounterId&&clinicalRecordById(record.patientId,'encounters',record.encounterId);
  return `${clinicalPendingNotice(record.patientId,section)}<div class="clinical-section-head"><div><p class="clinical-eyebrow">${definition[2]}</p><h2>${esc(clinicalTitle(record))}</h2></div><div class="head-actions">${record.invalid?badge('Anulado por error'):canEdit?edit+review:badge('Solo lectura')}</div></div>${record.invalid?notice('Registro anulado por error','No se incluye en las listas habituales. Su historia se conserva.'):''}${section==='measurements'?`<p class="clinical-measurement-value">${esc(clinicalValue(record))} <span>${clinicalMeasures[record.kind][1]}</span></p>`:''}<dl class="clinical-facts">${facts}${record.professionalId?`<div><dt>Profesional</dt><dd>${esc(professionalName(record.professionalId))}</dd></div>`:''}${encounter?`<div><dt>Atención vinculada</dt><dd>${link('Ver atención',clinicalPath(record.patientId,'atenciones/'+encounter.id))}</dd></div>`:''}${record.appointmentId?`<div><dt>Cita relacionada</dt><dd>${link('Ver cita','cita/'+record.appointmentId)}</dd></div>`:''}</dl><div class="detail-actions">${link(measurementOrigin?'Volver a la consulta':'Volver a '+definition[2].toLocaleLowerCase('es'),measurementOrigin?.path||clinicalPath(record.patientId,slug),'button quiet')}${link('Ver versiones',clinicalPath(record.patientId,slug+'/'+record.id+'/historia'),'button quiet')}${canEdit&&section!=='clinicalProfile'?clinicalButton('Anular por error','invalidate:'+record.id,'quiet'):''}</div><p class="clinical-footnote">${medication?'El registro recoge lo informado sobre el medicamento.':'Las correcciones conservan las versiones anteriores.'} ${section==='encounters'?'Esta atención existe por separado del estado de la cita.':''}</p>`;
}
function clinicalValidDate(value,required=false){
  if(!value)return !required;
  if(!/^\d{4}(-\d{2}){0,2}$/.test(value))return false;
  const [year,month='01',day='01']=value.split('-');
  const date=new Date(`${year}-${month}-${day}T12:00:00Z`);
  return !Number.isNaN(date.valueOf())&&date.toISOString().slice(0,10)===`${year}-${month}-${day}`;
}
function clinicalValidate(patientId,section,values,current=null){
  if(['conditions','allergies'].includes(section)&&!values.name?.trim())return 'Escribe el nombre o la sustancia. Tus campos se conservan.';
  for(const key of ['date','endDate','lastOccurrenceDate'])if(values[key]&&!values[key].includes('T')&&!clinicalValidDate(values[key]))return 'Revisa la fecha: usa un año, año y mes, o una fecha válida completa.';
  if(values.source&&!Object.hasOwn(clinicalSources,values.source))return 'Selecciona una fuente válida.';
  if(section==='declaredMedications'){
    if(!values.name?.trim()||!Object.hasOwn(medicationSources,values.sourceType))return 'Escribe el nombre del medicamento y selecciona la fuente.';
    const {startDate,endDate}=values;
    if([startDate,endDate].some(date=>date&&(!clinicalValidDate(date)||date.startsWith('0000'))))return 'Revisa el periodo. Usa un año, año y mes, o una fecha completa válida.';
    if(startDate&&endDate){
      const precision=Math.min(startDate.length,endDate.length);
      if(endDate.slice(0,precision)<startDate.slice(0,precision))return 'El fin conocido no puede ser anterior al inicio.';
    }
  }
  if(section==='clinicalProfile'&&!['','male','female','other','unknown'].includes(values.sexAtBirth))return 'Selecciona un valor de sexo al nacer válido.';
  if(['conditions','allergies'].includes(section)){
    const condition=section==='conditions';
    const statuses=condition?['active','recurrence','relapse','inactive','remission','resolved','unknown']:['active','inactive','resolved'];
    const verifications=condition?['unconfirmed','provisional','differential','confirmed','refuted']:['unconfirmed','presumed','confirmed','refuted'];
    if(!statuses.includes(values.clinicalStatus)||!verifications.includes(values.verificationStatus))return 'Revisa el estado clínico y la verificación.';
    if(values.endDate?.length===10&&values.date?.length===10&&values.endDate<values.date)return 'El fin conocido no puede ser anterior al inicio conocido.';
  }
  if(['encounters','measurements'].includes(section)&&!clinicalValidMoment(values.date))return 'Indica una fecha y hora válidas. Hora de Caracas.';
  if(section==='encounters'){
    if(!professionals.some(p=>p.id===values.professionalId))return 'Selecciona el profesional que atendió.';
    if(values.appointmentId&&!state.appointments.some(a=>a.id===values.appointmentId&&a.patient===patientId))return 'La cita debe pertenecer a este paciente.';
    if(values.endedAt&&(!clinicalValidMoment(values.endedAt)||values.endedAt<values.date))return 'El fin de la atención debe ser igual o posterior a su inicio.';
  }
  if(section==='notes'&&!values.body?.trim())return 'Escribe el texto de la nota.';
  if(section==='antecedents'){
    if(!['personal','family','other'].includes(values.category)||!values.content?.trim())return 'Selecciona la categoría y escribe el relato.';
    if(values.category==='family'&&!values.relatedPerson?.trim())return 'Indica la persona relacionada con este antecedente familiar.';
  }
  if(values.encounterId&&!clinicalRows(patientId,'encounters').some(r=>r.id===values.encounterId))return 'La atención vinculada debe estar vigente y pertenecer a este paciente.';
  if(section==='measurements'){
    const measure=clinicalMeasures[values.kind];
    if(!measure)return 'Selecciona un tipo de medición válido.';
    const keys=values.kind==='blood_pressure'?['systolic','diastolic']:['value'];
    if(!keys.some(key=>values[key]!==undefined&&values[key]!==''))return 'Escribe al menos un valor de la medición.';
    for(const key of keys){
      if(values[key]===undefined||values[key]==='')continue;
      const number=Number(values[key]);
      if(!Number.isFinite(number)||number<measure[2]||number>measure[3])return `Revisa el valor: el límite de captura es ${measure[2]}–${measure[3]} ${measure[1]}. No es un rango clínico.`;
    }
    if(values.kind==='blood_pressure'&&values.value)return 'La presión arterial usa componentes, no un valor único.';
    if(values.kind!=='blood_pressure'&&(values.systolic||values.diastolic))return 'Esta medición usa un valor único.';
  }
  if(section==='immunizations'){
    if(!values.name?.trim()||!clinicalValidDate(values.date,true))return 'Escribe el nombre y una fecha válida de la vacuna.';
    if(!['administered_here','reported','unknown'].includes(values.recordKind))return 'Selecciona un tipo de registro válido.';
    if(values.recordKind==='administered_here'&&!(values.encounterId??current?.encounterId))return 'Para registrar una vacuna administrada aquí, selecciona una atención válida de este paciente.';
  }
  return '';
}
function clinicalValidMoment(value){return typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)&&clinicalValidDate(value.slice(0,10),true)&&Number(value.slice(11,13))<24&&Number(value.slice(14,16))<60;}
function clinicalEncounterField(patientId,selected=''){
  if(!clinicalCanRead('encounters'))return '<p class="field-help">Elegir una atención requiere permiso de consulta.</p>';
  const choices={'':'Sin atención vinculada',...Object.fromEntries(clinicalRows(patientId,'encounters').map(r=>[r.id,`${clinicalDate(r.date)} · ${r.name}`]))};
  return clinicalSelect('Atención vinculada · opcional','encounterId',choices,selected||'');
}
function clinicalMeasurementFields(kind,record={}){
  const measure=clinicalMeasures[kind];
  const attrs=`step="any" min="${measure[2]}" max="${measure[3]}" inputmode="decimal"`;
  return kind==='blood_pressure'?`<div class="two-fields">${clinicalInput('Sistólica · mmHg','systolic',record.systolic||'','number',attrs)}${clinicalInput('Diastólica · mmHg','diastolic',record.diastolic||'','number',attrs)}</div><p class="field-help">Al menos un componente. Deja vacío el que no conozcas.</p>`:clinicalInput(measure[0]+' · '+measure[1],'value',record.value??'','number','required '+attrs);
}
function clinicalSave(patientId,section,id,values,expectedVersion){
  if(!clinicalCanWrite(section))return 'No tienes permiso para guardar en esta sección. Tus campos se conservan.';
  if(['not-downloaded','revoked','loading','error'].includes(clinicalState.mode))return 'El registro no está disponible para editar. Tus campos se conservan.';
  if(clinicalState.pending?.patientId===patientId&&clinicalState.pending.section===section)return 'Hay un resultado por comprobar en esta sección. No repitas la operación.';
  const current=id?clinicalRecordById(patientId,section,id):null;
  if(section==='clinicalProfile'&&!id&&clinicalRows(patientId,section).length)return 'El perfil ya existe. Usa su editor para cambiarlo.';
  if(id&&!current)return 'Este registro ya no está disponible.';
  if(current?.invalid)return 'No se puede editar un registro anulado por error.';
  const normalized=Object.fromEntries(Object.entries(values).map(([key,value])=>[key,typeof value==='string'?value.trim():value]));
  const error=clinicalValidate(patientId,section,normalized,current);
  if(error)return error;
  if(clinicalState.mode==='save-error')return clinicalSaveError;
  if(section==='encounters')normalized.name=normalized.reason||'Atención clínica';
  if(section==='notes'){normalized.name='Nota clínica';normalized.date=current?.date||state.exampleNow;}
  if(section==='antecedents'){normalized.name='Antecedente '+clinicalLabels[normalized.category].toLocaleLowerCase('es');if(normalized.category!=='family')normalized.relatedPerson='';}
  if(section==='measurements'){
    if(normalized.kind==='blood_pressure')normalized.value='';
    else {normalized.systolic='';normalized.diastolic='';}
  }
  if(section==='declaredMedications'){
    if(current)delete normalized.encounterId;
    if(!current)normalized.reviewStatus='declared';
    for(const key of ['startDate','endDate','doseDescription','frequencyDescription','routeDescription','prescriberName','correctionReason','encounterId']){
      if(normalized[key]!=='')continue;
      if(current)normalized[key]=null;
      else delete normalized[key];
    }
  }
  if(current&&Object.entries(normalized).every(([key,value])=>(current[key]??'')===(value??'')))return 'No hay cambios que guardar.';
  const draft={...current,...normalized,id:current?.id||'clinical-'+crypto.randomUUID(),patientId,section,version:(current?.version||0)+1,date:normalized.date??current?.date??(section==='declaredMedications'?state.exampleNow:TODAY),invalid:false,local:true,history:current?structuredClone(current.history):[]};
  return clinicalStageDraft(draft,current,expectedVersion);
}
function clinicalStageDraft(draft,current,expectedVersion,action='edit',related=[]){
  if(current&&(expectedVersion!==current.version||clinicalState.mode==='conflict')){
    if(!clinicalState.conflicts.some(c=>c.originalId===current.id))clinicalState.conflicts.push({id:'conflict-'+draft.id,originalId:current.id,patientId:draft.patientId,section:draft.section,draft,action,related});
    return clinicalConflictError;
  }
  if(clinicalState.mode==='unknown'){
    if(clinicalState.pending)return 'Ya hay un resultado por comprobar. Conservamos la intención anterior.';
    clinicalState.pending={patientId:draft.patientId,section:draft.section,draft,related,operationId:crypto.randomUUID()};
    return '';
  }
  clinicalCommit(draft,related);
  clinicalState.conflicts=clinicalState.conflicts.filter(c=>c.originalId!==draft.id);
  return '';
}
function clinicalChangeMedication(record,expectedVersion,action,reason=''){
  if(record?.section!=='declaredMedications'||!clinicalCanWrite(record.section)||record.invalid)return 'El registro ya no está disponible para esta acción.';
  if(!['ready','unknown','conflict'].includes(clinicalState.mode))return 'No se pudo guardar en este escenario. El registro se conserva.';
  if(clinicalState.pending?.patientId===record.patientId&&clinicalState.pending.section===record.section)return 'Hay un resultado por comprobar. Conservamos la misma intención.';
  if(action==='review'&&record.reviewStatus==='reviewed')return 'El medicamento ya está marcado como revisado.';
  if(action==='invalidate'&&!reason)return 'Escribe el motivo de la anulación.';
  const fields=action==='review'?{reviewStatus:'reviewed',reviewedBy:staffName(),reviewedAt:state.exampleNow}:{invalid:true,invalidationReason:reason};
  const draft={...record,...fields,version:record.version+1,local:true,history:structuredClone(record.history)};
  return clinicalStageDraft(draft,record,expectedVersion,action);
}
function clinicalFormError(form,error){
  errorMessage(error);
  const conflict=error===clinicalConflictError&&clinicalState.conflicts.find(c=>c.originalId===form.dataset.record&&c.patientId===form.dataset.patient&&clinicalCanRead(c.section));
  const action=error===clinicalSaveError&&clinicalState.mode==='save-error'
    ?clinicalButton('Volver a intentar','retry-save','button')
    :conflict?clinicalButton('Comparar propuesta','compare:'+conflict.id,'button'):'';
  if(action)form.querySelector('#form-error').insertAdjacentHTML('beforeend',`<div class="clinical-error-action">${action}</div>`);
}
function focusClinicalHeading(){
  const target=document.querySelector('.clinical-content h2,.specialty-content h2');
  if(target){target.setAttribute('tabindex','-1');target.focus();}
}
function clinicalFinishMedicationChange(message){
  closeDialog();render();focusClinicalHeading();toast(message);
  toast(message);
}
function clinicalCommit(draft,related=[]){
  for(const record of [draft,...related]){
    record.history.push(structuredClone({...record,history:undefined}));
    const index=clinicalRecords.findIndex(r=>r.id===record.id);
    if(index<0)clinicalRecords.push(record);else clinicalRecords[index]=record;
  }
  if(['conditions','allergies'].includes(draft.section)){
    clinicalState.reviews[draft.patientId]||={};
    clinicalState.reviews[draft.patientId][draft.section]={state:clinicalRows(draft.patientId,draft.section).some(r=>r.verificationStatus!=='refuted')?'has_entries':'unknown',source:draft.source||'unknown'};
  }
}
function clinicalPendingNotice(patientId,section){
  const pending=clinicalState.pending;
  const awaiting=pending?.patientId===patientId&&pending.section===section&&clinicalCanWrite(section)?notice('Resultado por comprobar','Tu registro se conserva. Comprueba el resultado antes de repetir la acción.',clinicalButton('Comprobar resultado','check-result:'+pending.operationId,'button')):'';
  const conflicts=clinicalState.conflicts.filter(c=>c.patientId===patientId&&c.section===section&&clinicalCanRead(c.section));
  return awaiting+conflicts.map(c=>notice('Un cambio necesita revisión','Tu propuesta y el registro actual se conservan por separado.',clinicalButton('Comparar','compare:'+c.id,'button'))).join('');
}
function clinicalVersionHistory(record,recordPath,localOnly=false){
  if(!clinicalCanRead(record.section))return empty('No tienes acceso a estas versiones','El permiso de la sección también protege su historia.','','shield');
  const slug=clinicalSections.find(s=>s[0]===record.section)[1];
  const back=link('Volver al registro',recordPath||clinicalPath(record.patientId,slug+'/'+record.id),'button quiet');
  if(!localOnly&&['offline','unavailable'].includes(state.scenario))return `<h2>Versiones del registro</h2>${empty('La historia completa necesita conexión','El registro actual sigue disponible en este equipo. No se ha descargado aquí una historia completa.',back,'wifi')}`;
  const shared=record.history.filter(v=>!v.local),local=record.history.filter(v=>v.local);
  const entry=version=>`<details class="clinical-version"><summary><strong>Versión ${version.version}</strong><span>${esc(clinicalDate(version.changedAt||version.date))}${version.invalid?' · Anulada':''}</span></summary><dl class="clinical-facts">${clinicalVersionFields(version)}</dl></details>`;
  if(localOnly)return `<div class="clinical-section-head"><div><h2>Versiones en este equipo</h2><p>${esc(clinicalTitle(record))}</p></div>${back}</div>${record.history.slice().reverse().map(entry).join('')}`;
  return `<div class="clinical-section-head"><div><h2>Versiones del registro</h2><p>${esc(clinicalTitle(record))} · ${esc(getPatient(record.patientId).name)}</p></div>${back}</div><p class="field-help">Historia compartida simulada. Las ediciones guardadas en este equipo se muestran por separado.</p>${shared.length?shared.slice().reverse().map(entry).join(''):'<p class="muted">No hay versiones compartidas en este ejemplo.</p>'}${local.length?`<h3 class="space-top">Ediciones en este equipo</h3>${local.slice().reverse().map(entry).join('')}`:''}`;
}
function clinicalVersionFields(record){
  if(record.section==='carePlans')return careVersionFields(record);
  if(record.section==='diagnosticReports')return reportVersionFields(record);
  if(record.section==='specialtyTemplates')return record.dentalPart?dentalRecordFacts(record):specialtyRecordFacts(record);
  const hidden=['id','patientId','section','version','history','local','invalid'];
  if(record.encounterId&&!clinicalRecordById(record.patientId,'encounters',record.encounterId))hidden.push('encounterId');
  return Object.entries(record).filter(([key,value])=>!hidden.includes(key)&&value!=null&&value!=='').map(([key,value])=>`<div><dt>${esc(clinicalFieldLabel(key))}</dt><dd>${esc(clinicalFieldValue(key,value))}</dd></div>`).join('');
}
function clinicalFieldLabel(key){return {name:'Nombre',source:'Fuente',date:'Fecha',sexAtBirth:'Sexo al nacer',clinicalStatus:'Estado clínico',verificationStatus:'Verificación',reaction:'Reacción',type:'Tipo',body:'Nota',reason:'Motivo',findings:'Hallazgos',assessment:'Valoración',indications:'Indicaciones',category:'Categoría',content:'Relato',relatedPerson:'Persona relacionada',recordKind:'Registro de vacuna',kind:'Medición',value:'Valor',systolic:'Sistólica',diastolic:'Diastólica',encounterId:'Referencia de atención',appointmentId:'Referencia de cita',professionalId:'Referencia de profesional',invalidationReason:'Motivo de anulación',sourceType:'Fuente de la información',reviewStatus:'Revisión',reviewedBy:'Revisó',reviewedAt:'Fecha de revisión',startDate:'Inicio conocido',endDate:'Fin conocido',doseDescription:'Dosis declarada',frequencyDescription:'Frecuencia declarada',routeDescription:'Vía declarada',prescriberName:'Prescriptor informado',correctionReason:'Motivo de la corrección'}[key]||key;}
function clinicalFieldValue(key,value){
  if(key==='source')return clinicalSources[value];
  if(key==='sourceType')return medicationSources[value];
  if(key==='reviewStatus')return medicationReviewLabels[value];
  if(['date','startDate','endDate','lastOccurrenceDate','endedAt','reviewedAt'].includes(key))return clinicalDate(value);
  return clinicalLabels[value]||value;
}
function clinicalPermissionsPage(){
  const owner=state.viewerRole==='owner';
  const member=teamMembers.find(m=>m.id===(owner?clinicalState.permissionMember:clinicalAssistant)&&m.role==='Asistente');
  if(!member?.active)return empty('No hay un asistente activo seleccionado','Revisa el acceso de las personas de la consulta.',link('Ver equipo','configuracion/equipo','button'),'people');
  const permissions=clinicalState.permissions[member.id]||{};
  const rows=clinicalPermissionSections.map(([section,,label,ico])=>{
    const level=owner?(permissions[section]??'none'):clinicalPermission(section);
    const access=owner
      ?`<select name="${section}" aria-label="Acceso a ${label.toLocaleLowerCase('es')}">${Object.entries(clinicalAccessLevels).map(([value,text])=>`<option value="${value}" ${level===value?'selected':''}>${text}</option>`).join('')}</select>`
      :`<span class="clinical-permission-level">${clinicalAccessLevels[level]}</span>`;
    return `<div class="clinical-permission-row"><span>${icon(ico)}<strong>${label}</strong></span>${access}</div>`;
  }).join('');
  const back=link('Volver al equipo','configuracion/equipo','button quiet');
  const content=`<div class="clinical-permission-list">${rows}</div>`;
  return `<div class="clinical-section-head"><div><h2>Permisos clínicos</h2><p>${owner?'Define qué información puede consultar o editar cada asistente.':'Consulta tu acceso por sección. La dueña de la consulta puede cambiarlo.'}</p></div></div>
    <div class="clinical-member">${avatar(member.name,member.id)}<div><strong>${esc(member.name)}</strong><span class="block small subtle">${esc(member.email)} · ${esc(member.role)}</span></div></div>
    ${owner?`<form id="clinical-permissions-form" data-member="${member.id}" class="clinical-permissions-form">${content}<p class="clinical-footnote">Guardar requiere conexión. Los equipos sin red reciben el cambio al reconectarse. La dueña conserva acceso completo.</p><div id="form-error" class="error" role="alert"></div><div class="form-actions"><button type="submit" class="primary">Guardar permisos</button>${back}</div></form>`:content+back}`;
}
function clinicalSavePermissions(memberId,values){
  if(state.viewerRole!=='owner')return 'Solo la dueña puede cambiar los permisos clínicos.';
  if(['offline','unavailable'].includes(state.scenario))return 'Necesitas conexión y acceso al servicio. Los permisos actuales se conservan.';
  if(!teamMembers.some(m=>m.id===memberId&&m.active&&m.role==='Asistente'))return 'Selecciona un asistente con acceso activo.';
  if(clinicalPermissionSections.some(([section])=>!Object.hasOwn(clinicalAccessLevels,values[section])))return 'Revisa el nivel de acceso de las doce secciones.';
  clinicalState.permissions[memberId]=Object.fromEntries(clinicalPermissionSections.map(([section])=>[section,values[section]]));
  return '';
}
function clinicalScenarioControls(){
  return `<label>Estado del registro clínico<select id="clinical-mode">${Object.entries({ready:'Datos disponibles',loading:'Carga inicial', 'not-downloaded':'Información no descargada',error:'Error de lectura',revoked:'Acceso retirado','save-error':'Error al guardar',unknown:'Resultado por comprobar al guardar',conflict:'Conflicto al editar'}).map(([value,label])=>`<option value="${value}" ${value===clinicalState.mode?'selected':''}>${label}</option>`).join('')}</select></label>${clinicalSelect('Estado de la consulta en línea','clinicalAnalyticsMode',{ready:'Datos disponibles',loading:'Carga de series y crecimiento',error:'Error de consulta'},clinicalAnalyticsMode,'id="clinical-analytics-mode"')}<p class="field-help">Los permisos por sección se cambian como dueña en Configuración → Permisos clínicos y se prueban con la vista de asistente.</p>`;
}
function applyClinicalScenario(){
  clinicalState.mode=document.getElementById('clinical-mode').value;
  clinicalAnalyticsMode=document.getElementById('clinical-analytics-mode').value;
}
function clinicalAppointmentActions(appointment){
  if(!clinicalCanRead('encounters'))return '';
  const records=clinicalRows(appointment.patient,'encounters').filter(r=>r.appointmentId===appointment.id);
  return `<section class="section-line"><div class="clinical-section-head"><div><h3>Registro clínico</h3><p>La atención clínica se registra por separado de la cita.</p></div>${link('Abrir registro clínico',clinicalPath(appointment.patient),'button quiet')}</div>${records.map(r=>`<p>${link(esc(r.name),clinicalPath(r.patientId,'atenciones/'+r.id))} <span class="small subtle">${esc(clinicalDate(r.date))}</span></p>`).join('')}${clinicalCanWrite('encounters')&&appointment.date+'T'+appointment.start<=state.exampleNow?clinicalButton(icon('plus')+' Registrar atención clínica','new-encounter:'+appointment.id,'button'):''}</section>`;
}
function clinicalReviewItems(){
  return clinicalState.conflicts.filter(c=>clinicalCanRead(c.section)).map(c=>({id:c.id,title:'Un cambio clínico necesita revisión',text:clinicalComparisonContext(c),action:clinicalButton('Comparar datos','compare:'+c.id,'button')}));
}
function clinicalComparisonContext(conflict){
  const label=conflict.draft.dentalPart?'Odontograma':clinicalSections.find(s=>s[0]===conflict.section)[2];
  return getPatient(conflict.patientId).name+' · '+label;
}
function clinicalCompareChange(conflict){
  const read=id=>clinicalRecordById(conflict.patientId,conflict.section,id);
  const facts=record=>record?`<dl class="clinical-facts">${record.invalid?'<div><dt>Registro</dt><dd>Anulado por error</dd></div>':''}${clinicalVersionFields(record)}</dl>`:'<p>Sin registro vigente para esta propuesta.</p>';
  const current=read(conflict.originalId);
  const changed=conflict.related.map(record=>`<details class="clinical-version"><summary>${esc(clinicalTitle(record))}</summary>${facts(record)}</details>`).join('');
  const accepted=conflict.related.map(record=>{
    const existing=read(record.id);
    return `<details class="clinical-version"><summary>${existing?esc(clinicalTitle(existing)):'Resultado nuevo'}</summary>${facts(existing)}</details>`;
  }).join('');
  const next=conflict.action==='edit'?'Abrir propuesta en el editor':'Volver al registro vigente';
  dialog('Revisar cambio clínico',`<p>${esc(clinicalComparisonContext(conflict))}</p><div class="clinical-comparison">
    <section><h3>Tu propuesta conservada</h3>${facts(conflict.draft)}${changed}</section>
    <section><h3>Registro vigente</h3>${current?`<p class="small subtle">Versión ${current.version}</p>`:''}${facts(current)}${accepted}</section>
    </div>`,clinicalCanWrite(conflict.section)?clinicalButton(next,'revise:'+conflict.id,'primary'):'');
}
function clinicalMeasurementSummary(patientId){
  const rows=clinicalRows(patientId,'measurements');
  const latest=Object.keys(clinicalMeasures).map(key=>rows.find(r=>r.kind===key)).filter(Boolean);
  if(!latest.length)return '';
  return `<section class="clinical-measurement-summary" aria-label="Últimas tomas"><div class="clinical-vitals">${latest.map(r=>`<div><span>${clinicalMeasures[r.kind][0]}</span><strong>${esc(clinicalValue(r))} <small>${clinicalMeasures[r.kind][1]}</small></strong><span>${esc(clinicalDate(r.date))}</span></div>`).join('')}</div></section>`;
}
function clinicalReviewForm(patientId,definition){
  const [section,slug,label]=definition;
  if(!clinicalCanWrite(section))return empty('Sección de solo lectura','No puedes cambiar esta revisión.',link('Volver',clinicalPath(patientId,slug),'button'),'shield');
  const review=clinicalState.reviews[patientId]?.[section]||{state:'not_recorded',source:'unknown'};
  return `<h2>Revisar ${label.toLocaleLowerCase('es')}</h2><form id="clinical-review-form" class="clinical-form" data-patient="${patientId}" data-section="${section}"><div class="fields">${clinicalSelect('Información conocida','reviewState',{not_recorded:'Sin registrar',not_asked:'No preguntado',unknown:'Desconocido',none_known:'Ninguna conocida',has_entries:'Con registros'},review.state)}${clinicalSelect('Fuente de la información','source',clinicalSources,review.source)}</div><p class="field-help">«Ninguna conocida» requiere una revisión expresa. Una lista sin entradas no permite deducirlo.</p><div id="form-error" class="error" role="alert"></div><div class="form-actions"><button type="submit" class="primary">Guardar revisión</button>${link('Cancelar',clinicalPath(patientId,slug),'button quiet')}</div></form>`;
}

document.addEventListener('click',event=>{
  const control=event.target.closest('[data-clinical]');
  if(!control)return;
  const [action,id,sectionArg]=control.dataset.clinical.split(':');
  if(action==='retry'){clinicalState.mode='ready';render();}
  if(action==='retry-save'){
    const form=control.closest('form');
    if(!form||clinicalState.mode!=='save-error')return;
    clinicalState.mode='ready';
    form.requestSubmit();
  }
  if(action==='load'){
    if(['offline','unavailable'].includes(state.scenario))return toast('Necesitas conexión y acceso al servicio para obtener esta información.');
    clinicalState.mode='ready';render();
  }
  if(action==='clear-search'){clinicalState.query='';render();}
  if(action==='more-history'){clinicalState.limit+=12;render();}
  if(action==='permissions'){clinicalState.permissionMember=id;go('configuracion/permisos-clinicos');}
  if(action==='new-encounter'){
    const appointment=state.appointments.find(a=>a.id===id);
    if(!appointment||!clinicalCanWrite('encounters'))return toast('No puedes registrar una atención clínica.');
    go(clinicalPath(appointment.patient,'atenciones/nuevo')+'?cita='+appointment.id);
  }
  if(action==='check-result'){
    const pending=clinicalState.pending;
    if(!pending||pending.operationId!==id)return;
    if(!clinicalCanWrite(pending.section))return toast('No tienes permiso para comprobar el resultado de escritura de esta sección.');
    if(['offline','unavailable'].includes(state.scenario))return toast('El resultado sigue sin conocerse. Conservamos el mismo registro; no lo repitas.');
    clinicalCommit({...pending.draft,local:false},pending.related.map(record=>({...record,local:false})));
    clinicalState.conflicts=clinicalState.conflicts.filter(c=>c.originalId!==pending.draft.id);
    clinicalState.pending=null;clinicalState.mode='ready';
    render();focusClinicalHeading();toast('Resultado comprobado en el ejemplo. Se conservó una sola intención.');
  }
  if(action==='compare'){
    const conflict=clinicalState.conflicts.find(c=>c.id===id);
    if(!conflict||!clinicalCanRead(conflict.section))return toast('No tienes acceso a este cambio.');
    clinicalCompareChange(conflict);
  }
  if(action==='revise'){
    const conflict=clinicalState.conflicts.find(c=>c.id===id);
    if(!conflict||!clinicalCanWrite(conflict.section))return toast('No puedes editar esta sección.');
    clinicalState.mode='ready';
    if(conflict.action==='edit')clinicalState.revising=id;
    closeDialog();
    const current=clinicalRecordById(conflict.patientId,conflict.section,conflict.originalId)||conflict.draft;
    let recordPath=clinicalPath(current.patientId,clinicalSections.find(s=>s[0]===current.section)[1]+'/'+conflict.originalId);
    if(current.section==='carePlans')recordPath=careRecordPath(current);
    if(current.section==='diagnosticReports')recordPath=reportRecordPath(current);
    if(current.dentalPart)recordPath=dentalRecordPath(current);
    const path=recordPath+(conflict.action==='edit'?'/editar':'');
    if(location.hash===href(path)){render();focusClinicalHeading();}else go(path);
  }
  if(action==='review')go(clinicalPath(id,clinicalSections.find(s=>s[0]===sectionArg)[1]+'/revision'));
  if(action==='birth-history'){
    if(!clinicalCanRead('clinicalProfile'))return toast('No tienes acceso al perfil clínico.');
    if(['offline','unavailable'].includes(state.scenario))return dialog('Cambios de nacimiento','<p>La historia completa requiere conexión. La fecha actual disponible en este equipo se conserva.</p>');
    const patient=getPatient(id);
    dialog('Cambios de nacimiento',`<p class="small muted">Historia de ejemplo de ${esc(patient.name)}.</p>${patient.birthDate?`<dl class="clinical-facts"><div><dt>Versión actual</dt><dd>${esc(clinicalDate(patient.birthDate))}</dd></div></dl><p class="field-help">Sin cambios de nacimiento posteriores en este ejemplo.</p>`:'<p>Sin fecha de nacimiento registrada.</p>'}`);
  }
  if(action==='review-medication'){
    const record=clinicalRecords.find(r=>r.id===id);
    if(record?.section!=='declaredMedications'||!clinicalCanWrite(record.section)||record.invalid||record.reviewStatus!=='declared')return toast('No puedes revisar este medicamento.');
    dialog('Marcar medicamento como revisado',`<p><strong>${esc(record.name)}</strong> · ${esc(getPatient(record.patientId).name)}</p><p>Fuente registrada: ${medicationSources[record.sourceType]}. Confirma que revisaste la información declarada.</p><div id="dialog-error" class="error" role="alert"></div>`,clinicalButton('Confirmar revisión',`confirm-medication-review:${id}:${record.version}`,'primary'));
  }
  if(action==='confirm-medication-review'){
    const record=clinicalRecords.find(r=>r.id===id);
    const error=clinicalChangeMedication(record,Number(sectionArg),'review');
    if(error)return dialogError(error);
    clinicalFinishMedicationChange(clinicalState.pending?'Revisión por comprobar.':'Revisión guardada en el ejemplo.');
  }
  if(action==='invalidate'){
    const record=clinicalRecords.find(r=>r.id===id);
    if(!record||!clinicalCanWrite(record.section)||record.invalid)return toast('No puedes anular este registro.');
    const medication=record.section==='declaredMedications';
    dialog('Anular registro por error',`<p><strong>${esc(clinicalTitle(record))}</strong> · ${esc(getPatient(record.patientId).name)}</p><p>Dejará de aparecer entre los registros vigentes. La anulación es definitiva y sus versiones se conservan.</p>${clinicalText(medication?'Motivo de la anulación':'Motivo · opcional','invalidationReason','','id="clinical-invalidation-reason"'+(medication?' required':''))}<div id="dialog-error" class="error" role="alert"></div>`,clinicalButton('Anular por error',`confirm-invalidate:${id}:${record.version}`,'primary'));
  }
  if(action==='confirm-invalidate'){
    const record=clinicalRecords.find(r=>r.id===id);
    if(!record||!clinicalCanWrite(record.section)||record.invalid)return dialogError('No puedes anular este registro con el acceso actual.');
    if(record.section==='declaredMedications'){
      const error=clinicalChangeMedication(record,Number(sectionArg),'invalidate',document.getElementById('clinical-invalidation-reason').value.trim());
      if(error)return dialogError(error);
      clinicalFinishMedicationChange(clinicalState.pending?'Anulación por comprobar.':'Registro anulado por error en el ejemplo.');return;
    }
    if(clinicalState.pending?.draft.id===id||clinicalState.conflicts.some(c=>c.originalId===id))return dialogError('Primero revisa el resultado o cambio pendiente de este registro.');
    if(clinicalState.mode!=='ready')return dialogError('No se pudo completar la anulación en este escenario. El registro se conserva.');
    clinicalCommit({...record,invalid:true,version:record.version+1,local:true,invalidationReason:document.getElementById('clinical-invalidation-reason').value.trim(),history:structuredClone(record.history)});
    closeDialog();render();toast('Registro anulado por error en el ejemplo.');
  }
});

document.addEventListener('input',event=>{
  const form=event.target.closest('#clinical-form,#clinical-permissions-form,#clinical-review-form');
  if(form)form.dataset.dirty='true';
  if(event.target.id==='clinical-search'){
    const selection=event.target.selectionStart;clinicalState.query=event.target.value;render();
    const input=document.getElementById('clinical-search');input.focus();input.setSelectionRange(selection,selection);
  }
});
document.addEventListener('change',event=>{
  if(event.target.closest('#clinical-form,#clinical-permissions-form,#clinical-review-form'))event.target.closest('form').dataset.dirty='true';
  if(event.target.id==='clinical-invalid'){clinicalState.showInvalid=event.target.checked;render();}
  if(event.target.id==='clinical-history-section'){clinicalState.historySection=event.target.value;clinicalState.limit=12;render();document.getElementById('clinical-history-section').focus();}
  if(event.target.name==='category'&&event.target.closest('#clinical-form'))document.getElementById('clinical-related-person').hidden=event.target.value!=='family';
  if(event.target.name==='kind'&&event.target.closest('#clinical-form'))document.getElementById('clinical-measurement-fields').innerHTML=clinicalMeasurementFields(event.target.value);
});
document.addEventListener('submit',event=>{
  const form=event.target;
  if(form.id==='clinical-permissions-form'){
    event.preventDefault();event.stopImmediatePropagation();
    const error=clinicalSavePermissions(form.dataset.member,formValues(form));
    if(error)return errorMessage(error);
    form.removeAttribute('data-dirty');render();toast('Permisos actualizados en el ejemplo. Puedes probar la vista de asistente.');return;
  }
  if(form.id==='clinical-review-form'){
    event.preventDefault();event.stopImmediatePropagation();
    const {patient:patientId,section}=form.dataset,values=formValues(form);
    if(!clinicalCanWrite(section))return errorMessage('No tienes permiso para cambiar esta revisión.');
    const hasEntries=clinicalRows(patientId,section).some(r=>r.verificationStatus!=='refuted');
    if(hasEntries&&values.reviewState!=='has_entries')return errorMessage('Hay registros vigentes. La revisión debe conservar «Con registros». Revisa las entradas antes de cambiarla.');
    if(!hasEntries&&values.reviewState==='has_entries')return errorMessage('Añade una entrada antes de marcar «Con registros».');
    if(clinicalState.mode!=='ready')return clinicalFormError(form,clinicalSaveError);
    clinicalState.reviews[patientId]||={};clinicalState.reviews[patientId][section]={state:values.reviewState,source:values.source};
    form.removeAttribute('data-dirty');go(clinicalPath(patientId,clinicalSections.find(s=>s[0]===section)[1]));toast('Revisión guardada en el ejemplo.');return;
  }
  if(form.id!=='clinical-form')return;
  event.preventDefault();event.stopImmediatePropagation();
  const patientId=form.dataset.patient,section=form.dataset.section;
  const error=clinicalSave(patientId,section,form.dataset.record,formValues(form),Number(form.dataset.version));
  if(error)return clinicalFormError(form,error);
  form.removeAttribute('data-dirty');
  if(section!=='declaredMedications')clinicalState.query='';
  const awaiting=clinicalState.pending?.patientId===patientId&&clinicalState.pending.section===section;
  const measurementOrigin=section==='measurements'&&!awaiting?clinicalAnalysisOrigin(patientId):null;
  go(measurementOrigin?.path||clinicalPath(patientId,clinicalSections.find(s=>s[0]===section)[1]));
  toast(awaiting?'Registro conservado. Comprueba el resultado antes de repetirlo.':'Registro guardado en el ejemplo.');
});
