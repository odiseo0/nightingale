'use strict';

const dentalDentitions={permanente:{label:'Permanente',size:8,quadrants:[1,2,4,3]},temporal:{label:'Temporal',size:5,quadrants:[5,6,8,7]}};
const dentalQuadrantLabels=['Superior derecha','Superior izquierda','Inferior derecha','Inferior izquierda'];
const dentalKinds={healthy:'Sana',caries:'Caries',missing:'Ausente',filling:'Restauración',crown:'Corona',fracture:'Fractura',other:'Otro'};
const dentalSurfaces={vestibular:'Vestibular',palatina:'Palatina',lingual:'Lingual',mesial:'Mesial',distal:'Distal',oclusal:'Oclusal',incisal:'Incisal',cervical:'Cervical'};
const dentalFindingStatuses={active:'Activo',resolved:'Resuelto'};
const dentalChartLabels={empty:'Sin hallazgos visibles',active:'Con hallazgo activo',resolved:'Con hallazgos resueltos'};
const dentalTreatmentKinds={cleaning:'Limpieza',filling:'Restauración',crown:'Corona',extraction:'Extracción',other:'Otra'};
const dentalTreatmentStatuses={planned:'Prevista',performed:'Realizada'};

for(const finding of [
  {id:'dental-1',toothFdi:16,findingKind:'filling',findingStatus:'active',surface:'oclusal',recordedDate:'2026-10',note:'Dato ficticio registrado durante una consulta.'},
  {id:'dental-2',toothFdi:61,findingKind:'other',findingStatus:'resolved',surface:null,recordedDate:'2025-06'}
]){
  const seed={...finding,name:dentalKinds[finding.findingKind],patientId:'p1',section:specialtySection,dentalPart:'hallazgos',date:finding.recordedDate,version:1,invalid:false,local:false};
  clinicalRecords.push({...seed,history:[seed]});
}
const dentalTreatmentExample={id:'treatment-1',patientId:'p1',section:specialtySection,dentalPart:'actuaciones',findingId:'dental-1',name:'Restauración',treatmentKind:'filling',treatmentStatus:'planned',date:'2026-10',version:1,invalid:false,local:false};
clinicalRecords.push({...dentalTreatmentExample,history:[dentalTreatmentExample]});

function dentalMode(tooth){
  if(!Number.isInteger(tooth))return '';
  const quadrant=Math.floor(tooth/10),position=tooth%10;
  return Object.keys(dentalDentitions).find(key=>dentalDentitions[key].quadrants.includes(quadrant)&&position>=1&&position<=dentalDentitions[key].size)||'';
}
function dentalQuadrants(mode){
  const {size,quadrants}=dentalDentitions[mode];
  return quadrants.map((quadrant,index)=>Array.from({length:size},(_,position)=>quadrant*10+(index%2?position+1:size-position)));
}
function dentalPath(patientId,mode='permanente',tooth,tail=''){
  return clinicalPath(patientId,'odontologia/'+mode+(tooth?'/pieza/'+tooth:'')+(tail?'/'+tail:''));
}
function dentalRecordPath(record){
  if(record.dentalPart==='actuaciones'){
    const finding=dentalFinding(record.patientId,record.findingId);
    return dentalRecordPath(finding)+'/actuaciones/'+record.id;
  }
  return dentalPath(record.patientId,dentalMode(record.toothFdi),record.toothFdi,'hallazgos/'+record.id);
}
function dentalFindings(patientId,includeInvalid=false){return clinicalRows(patientId,specialtySection,includeInvalid).filter(record=>record.dentalPart==='hallazgos');}
function dentalFinding(patientId,id){
  const record=clinicalRecordById(patientId,specialtySection,id);
  return record?.dentalPart==='hallazgos'?record:null;
}
function dentalPage(patientId,parts){
  const [mode='permanente',piece,rawTooth,kind,id,operation,...rest]=parts;
  const tooth=Number(rawTooth);
  if(!Object.hasOwn(dentalDentitions,mode)||(piece&&(piece!=='pieza'||!/^\d{2}$/.test(rawTooth)||dentalMode(tooth)!==mode))){
    return empty('Pieza no disponible','Elige una de las piezas del odontograma.',link('Volver al odontograma',dentalPath(patientId),'button'),'grid');
  }
  if(!piece||!kind)return dentalChart(patientId,mode,piece?tooth:null);
  const base=dentalPath(patientId,mode,tooth);
  const finding=id==='nuevo'?null:dentalFinding(patientId,id);
  if(kind!=='hallazgos'||(!finding&&(id!=='nuevo'||operation))||(finding&&finding.toothFdi!==tooth))return empty('Hallazgo no disponible','Consulta los registros de esta pieza.',link('Volver a la pieza',base,'button'),'info');
  const path=finding?dentalRecordPath(finding):base;
  if(finding&&operation==='actuaciones')return dentalTreatmentPage(finding,rest);
  if(finding&&operation==='historia')return clinicalVersionHistory(finding,path);
  if(!finding||['editar','resolver','anular'].includes(operation)){
    if(!clinicalCanWrite(specialtySection)||finding?.invalid||(operation==='resolver'&&finding.findingStatus==='resolved'))return specialtyRecordReadOnly(path);
    if(clinicalState.pending?.patientId===patientId&&clinicalState.pending.section===specialtySection)return clinicalPendingNotice(patientId,specialtySection);
    return dentalFindingEditor(patientId,tooth,finding,operation,path);
  }
  return dentalFindingDetail(finding);
}
function dentalChart(patientId,mode,selected){
  const findings=dentalFindings(patientId),quadrants=dentalQuadrants(mode);
  const charts=[quadrants.slice(0,2),quadrants.slice(2)];
  const statusFor=tooth=>{
    const rows=findings.filter(finding=>finding.toothFdi===tooth);
    if(rows.some(finding=>finding.findingStatus==='active'))return 'active';
    return rows.length?'resolved':'empty';
  };
  const tile=tooth=>{
    const status=statusFor(tooth);
    return `<a href="${href(dentalPath(patientId,mode,tooth))}" class="dental-tooth dental-${status}" aria-label="Pieza ${tooth}. ${dentalChartLabels[status]}" ${tooth===selected?'aria-current="page"':''}><strong>${tooth}</strong><span class="dental-marker" aria-hidden="true"></span></a>`;
  };
  const chart=charts.map((arch,archIndex)=>`<div class="dental-arch">${arch.map((teeth,index)=>`<section aria-label="${dentalQuadrantLabels[archIndex*2+index]}"><h3>${dentalQuadrantLabels[archIndex*2+index]}</h3><div class="dental-quadrant dental-${mode}">${teeth.map(tile).join('')}</div></section>`).join('')}</div>`).join('');
  const options=quadrants.flat().map(tooth=>`<li><a href="${href(dentalPath(patientId,mode,tooth))}" ${tooth===selected?'aria-current="page"':''}><strong>Pieza ${tooth}</strong><span>${dentalChartLabels[statusFor(tooth)]}</span></a></li>`).join('');
  const views=Object.entries(dentalDentitions).map(([key,value])=>[value.label,dentalPath(patientId,key)]);
  return `${clinicalPendingNotice(patientId,specialtySection)}<div class="clinical-section-head"><div><h2>Odontograma</h2><p>Numeración FDI</p></div></div>
    ${tabs(views,dentalPath(patientId,mode))}<div class="dental-chart">${chart}<ul class="dental-legend">${Object.entries(dentalChartLabels).map(([status,label])=>`<li class="dental-${status}"><span class="dental-marker" aria-hidden="true"></span>${label}</li>`).join('')}</ul></div>
    <details class="dental-list"><summary>Lista de piezas</summary><ul>${options}</ul></details>
    ${selected?dentalPiece(patientId,mode,selected):''}`;
}
function dentalPiece(patientId,mode,tooth){
  const root=dentalPath(patientId,mode,tooth);
  const records=dentalFindings(patientId,clinicalState.showInvalid).filter(finding=>finding.toothFdi===tooth);
  const rows=records.map(finding=>`<a class="clinical-list-row" href="${href(dentalRecordPath(finding))}"><div><strong>${esc(finding.name)}</strong><span class="small subtle">${finding.surface?dentalSurfaces[finding.surface]:'Pieza completa'}${finding.recordedDate?' · '+esc(clinicalDate(finding.recordedDate)):''}</span></div><div class="clinical-row-status">${badge(finding.invalid?'Anulado por error':dentalFindingStatuses[finding.findingStatus])}</div>${icon('right')}</a>`).join('');
  return `<section class="clinical-section dental-piece"><div class="clinical-section-head"><h3 data-clinical-focus>Pieza ${tooth} · ${dentalDentitions[mode].label}</h3>${clinicalCanWrite(specialtySection)?link(icon('plus')+' Registrar hallazgo',root+'/hallazgos/nuevo','button primary'):badge('Solo lectura')}</div>
    <label class="check-line"><input id="clinical-invalid" type="checkbox" ${clinicalState.showInvalid?'checked':''}> Incluir anulados</label>
    ${rows?`<div class="clinical-list">${rows}</div>`:empty('Sin hallazgos visibles','','','grid')}
    <div class="detail-actions">${link('Volver al odontograma',dentalPath(patientId,mode),'button quiet')}</div></section>`;
}
function dentalRecordFacts(finding){
  if(finding.dentalPart==='actuaciones')return dentalTreatmentFacts(finding);
  return specialtyFact('Pieza FDI',finding.toothFdi)+specialtyFact('Superficie',finding.surface?dentalSurfaces[finding.surface]:'Pieza completa')+
    specialtyFact('Hallazgo',dentalKinds[finding.findingKind])+specialtyFact('Estado',dentalFindingStatuses[finding.findingStatus])+
    (finding.recordedDate?specialtyFact('Fecha del hallazgo',clinicalDate(finding.recordedDate)):'')+(finding.note?specialtyFact('Nota',finding.note):'')+
    (finding.correctionReason?specialtyFact('Motivo de corrección',finding.correctionReason):'')+(finding.invalidationReason?specialtyFact('Motivo de anulación',finding.invalidationReason):'');
}
function dentalFindingDetail(finding){
  const path=dentalRecordPath(finding),base=dentalPath(finding.patientId,dentalMode(finding.toothFdi),finding.toothFdi);
  const writable=clinicalCanWrite(specialtySection)&&!finding.invalid;
  const encounter=finding.encounterId&&clinicalRecordById(finding.patientId,'encounters',finding.encounterId);
  return `${clinicalPendingNotice(finding.patientId,specialtySection)}<div class="clinical-section-head"><div><p class="clinical-eyebrow">Pieza ${finding.toothFdi} · Hallazgo</p><h2>${esc(finding.name)}</h2></div><div class="head-actions">${badge(finding.invalid?'Anulado por error':dentalFindingStatuses[finding.findingStatus])}${writable?link('Editar hallazgo',path+'/editar','button'):badge('Solo lectura')}</div></div>
    <dl class="clinical-facts">${dentalRecordFacts(finding)}${encounter?`<div><dt>Atención vinculada</dt><dd>${link('Ver atención',clinicalPath(finding.patientId,'atenciones/'+encounter.id))}</dd></div>`:''}</dl>
    <section class="clinical-section"><div class="clinical-section-head"><h3>Actuaciones</h3>${link('Ver actuaciones',path+'/actuaciones','button')}</div></section>
    <div class="detail-actions">${link('Volver a la pieza',base,'button quiet')}${link('Ver versiones',path+'/historia','button quiet')}${writable&&finding.findingStatus==='active'?link('Resolver hallazgo',path+'/resolver','button'):''}${writable?link('Anular por error',path+'/anular','button quiet'):''}</div>`;
}
function dentalFindingEditor(patientId,tooth,finding,operation,back){
  const action=operation==='resolver'?'finding-resolve':operation==='anular'?'finding-invalidate':'finding-save';
  const resolve=action==='finding-resolve',invalidate=action==='finding-invalidate';
  const proposal=clinicalState.conflicts.find(c=>c.id===clinicalState.revising&&c.originalId===finding?.id&&c.patientId===patientId);
  const value=proposal?.draft||finding||{};
  const pieces=Object.fromEntries(Object.keys(dentalDentitions).flatMap(mode=>dentalQuadrants(mode).flat().map(piece=>[piece,`${piece} · ${dentalDentitions[mode].label}`])));
  const fields=resolve?'<p>El hallazgo quedará resuelto y conservará su historia.</p>':invalidate?'<p>El hallazgo saldrá del listado habitual. Sus versiones seguirán disponibles.</p>'+clinicalText('Motivo de anulación · opcional','invalidationReason'):
    clinicalSelect('Pieza FDI','toothFdi',pieces,String(value.toothFdi||tooth))+
    clinicalSelect('Tipo de hallazgo','findingKind',{'':'Selecciona el tipo',...dentalKinds},value.findingKind||'','required')+
    clinicalSelect('Superficie','surface',{'':'Pieza completa',...dentalSurfaces},value.surface||'')+
    clinicalDateInput('Fecha del hallazgo · opcional','recordedDate',value.recordedDate||'')+'<p id="clinical-date-help" class="field-help">Puedes escribir un año, año y mes, o una fecha completa.</p>'+
    clinicalText('Nota · opcional','note',value.note||'')+(!finding&&clinicalCanRead('encounters')?clinicalEncounterField(patientId):'')+
    (finding?clinicalInput('Motivo de corrección · opcional','correctionReason',value.correctionReason||''):'');
  const attributes=`data-patient="${patientId}" data-record="${finding?.id||''}" data-version="${finding?.version||0}" data-dental-action="${action}" data-tooth="${tooth}"`;
  return specialtyForm({id:'dental-form',attributes,title:resolve?'Resolver hallazgo':invalidate?'Anular hallazgo por error':finding?'Editar hallazgo':'Registrar hallazgo',fields,submit:resolve?'Resolver hallazgo':invalidate?'Anular por error':'Guardar hallazgo',back});
}
function dentalWriteError(patientId,record){
  if(!clinicalCanWrite(specialtySection)||record?.invalid)return 'No puedes cambiar este registro.';
  if(!['ready','unknown','conflict'].includes(clinicalState.mode))return clinicalSaveError;
  if(clinicalState.pending?.patientId===patientId&&clinicalState.pending.section===specialtySection)return 'Ya hay un resultado por comprobar.';
  return '';
}
function dentalPersist(patientId,current,fields,expected,action){
  const record={...current,...fields};
  const draft={...record,id:current?.id||'dental-'+crypto.randomUUID(),patientId,section:specialtySection,date:record.recordedDate||current?.date||state.exampleNow,changedAt:state.exampleNow,version:(current?.version||0)+1,local:true,invalid:record.invalid??false,history:current?structuredClone(current.history):[]};
  return {draft,error:clinicalStageDraft(draft,current,expected,action)};
}
function dentalSaveFinding(patientId,id,action,form,expected){
  const current=id?dentalFinding(patientId,id):null;
  if(!state.patients.some(p=>p.id===patientId)||(id&&!current)||(!current&&action!=='finding-save'))return {error:'El hallazgo no está disponible para este paciente.'};
  const blocked=dentalWriteError(patientId,current);
  if(blocked)return {error:blocked};
  if(action==='finding-invalidate')return dentalPersist(patientId,current,{invalid:true,invalidationReason:form.invalidationReason?.trim()||null},expected,'invalidate');
  if(action==='finding-resolve'){
    if(current.findingStatus==='resolved')return {error:'El hallazgo ya está resuelto.'};
    return dentalPersist(patientId,current,{findingStatus:'resolved'},expected,'resolve');
  }
  const toothFdi=Number(form.toothFdi),findingKind=form.findingKind,surface=form.surface||null,recordedDate=form.recordedDate?.trim()||null;
  if(!dentalMode(toothFdi)||!Object.hasOwn(dentalKinds,findingKind)||(surface&&!Object.hasOwn(dentalSurfaces,surface)))return {error:'Revisa la pieza FDI, el hallazgo y la superficie.'};
  if(recordedDate&&!clinicalValidDate(recordedDate))return {error:'Revisa la fecha del hallazgo.'};
  const moved=!current||current.toothFdi!==toothFdi||current.findingKind!==findingKind||(current.surface||null)!==surface;
  if(moved&&dentalFindings(patientId).some(item=>item.id!==id&&item.toothFdi===toothFdi&&item.findingKind===findingKind&&(item.surface||null)===surface&&item.findingStatus==='active'))return {error:'Ya hay un hallazgo activo de este tipo en la pieza y superficie elegidas.'};
  const fields={toothFdi,name:dentalKinds[findingKind],findingKind,surface,recordedDate,note:form.note?.trim()||null};
  if(current)fields.correctionReason=form.correctionReason?.trim()||null;
  else {
    const encounterId=form.encounterId||null;
    if(encounterId&&!clinicalRows(patientId,'encounters').some(entry=>entry.id===encounterId))return {error:'Selecciona una atención disponible de este paciente.'};
    Object.assign(fields,{encounterId,dentalPart:'hallazgos',findingStatus:'active'});
  }
  if(current&&Object.entries(fields).every(([key,value])=>(current[key]??null)===value))return {error:'No hay cambios que guardar.'};
  return dentalPersist(patientId,current,fields,expected,'edit');
}

function dentalTreatment(finding,id){
  const record=clinicalRecordById(finding.patientId,specialtySection,id);
  return record?.dentalPart==='actuaciones'&&record.findingId===finding.id?record:null;
}
function dentalTreatmentFacts(record){
  return specialtyFact('Tipo de actuación',dentalTreatmentKinds[record.treatmentKind])+specialtyFact('Estado',dentalTreatmentStatuses[record.treatmentStatus])+
    (record.performedDate?specialtyFact('Fecha de realización',clinicalDate(record.performedDate)):'')+(record.note?specialtyFact('Nota',record.note):'')+
    (record.correctionReason?specialtyFact('Motivo de corrección',record.correctionReason):'')+(record.invalidationReason?specialtyFact('Motivo de anulación',record.invalidationReason):'');
}
function dentalTreatmentPage(finding,parts){
  const [id,operation]=parts;
  const parent=dentalRecordPath(finding),base=parent+'/actuaciones';
  const writable=clinicalCanWrite(specialtySection);
  const pending=clinicalPendingNotice(finding.patientId,specialtySection);
  if(!id){
    const rows=clinicalRows(finding.patientId,specialtySection,clinicalState.showInvalid).filter(record=>record.dentalPart==='actuaciones'&&record.findingId===finding.id);
    const list=rows.map(record=>`<a class="clinical-list-row" href="${href(dentalRecordPath(record))}"><div><strong>${esc(record.name)}</strong>${record.performedDate?`<span class="small subtle">${esc(clinicalDate(record.performedDate))}</span>`:''}</div><div class="clinical-row-status">${badge(record.invalid?'Anulada por error':dentalTreatmentStatuses[record.treatmentStatus])}</div>${icon('right')}</a>`).join('');
    const action=!writable?badge('Solo lectura'):finding.invalid?badge('Hallazgo anulado'):link(icon('plus')+' Registrar actuación',base+'/nuevo','button primary');
    return `${pending}<div class="clinical-section-head"><div><p class="clinical-eyebrow">Pieza ${finding.toothFdi} · ${esc(finding.name)}</p><h2>Actuaciones</h2></div>${action}</div>
      <label class="check-line"><input id="clinical-invalid" type="checkbox" ${clinicalState.showInvalid?'checked':''}> Incluir anuladas</label>
      ${list?`<div class="clinical-list">${list}</div>`:empty('Sin actuaciones visibles','','','grid')}
      <div class="detail-actions">${link('Volver al hallazgo',parent,'button quiet')}</div>`;
  }
  const record=id==='nuevo'?null:dentalTreatment(finding,id);
  if(!record&&(id!=='nuevo'||operation))return empty('Actuación no disponible','Consulta las actuaciones de este hallazgo.',link('Volver a actuaciones',base,'button'),'info');
  const path=record?dentalRecordPath(record):base;
  if(record&&operation==='historia')return clinicalVersionHistory(record,path);
  if(!record||['editar','realizar','anular'].includes(operation)){
    if(!writable||record?.invalid||(!record&&finding.invalid)||(operation==='realizar'&&record.treatmentStatus==='performed'))return specialtyRecordReadOnly(path);
    if(clinicalState.pending?.patientId===finding.patientId&&clinicalState.pending.section===specialtySection)return pending;
    return dentalTreatmentEditor(finding,record,operation,path);
  }
  const canEdit=writable&&!record.invalid;
  return `${pending}<div class="clinical-section-head"><div><p class="clinical-eyebrow">Pieza ${finding.toothFdi} · Actuación</p><h2>${esc(record.name)}</h2></div><div class="head-actions">${badge(record.invalid?'Anulada por error':dentalTreatmentStatuses[record.treatmentStatus])}${canEdit?link('Editar actuación',path+'/editar','button'):badge('Solo lectura')}</div></div>
    <dl class="clinical-facts">${dentalTreatmentFacts(record)}</dl>
    <div class="detail-actions">${link('Volver a actuaciones',base,'button quiet')}${link('Ver versiones',path+'/historia','button quiet')}${canEdit&&record.treatmentStatus==='planned'?link('Registrar como realizada',path+'/realizar','button primary'):''}${canEdit?link('Anular por error',path+'/anular','button quiet'):''}</div>`;
}
function dentalTreatmentEditor(finding,record,operation,back){
  const perform=operation==='realizar',invalidate=operation==='anular';
  const proposal=record&&clinicalState.conflicts.find(conflict=>conflict.id===clinicalState.revising&&conflict.originalId===record.id&&conflict.patientId===finding.patientId);
  const value=proposal?.draft||record||{};
  const action=invalidate?'treatment-invalidate':perform?'treatment-perform':'treatment-save';
  const type=clinicalSelect('Tipo de actuación','treatmentKind',{'':'Selecciona el tipo',...dentalTreatmentKinds},value.treatmentKind||'','required');
  const status=record?clinicalSelect('Estado','treatmentStatus',dentalTreatmentStatuses,value.treatmentStatus):'<p class="field-help">Estado inicial: Prevista.</p>';
  const date=clinicalDateInput(perform?'Fecha de realización':'Fecha de realización · obligatoria si está realizada','performedDate',value.performedDate||'',perform)+
    '<p id="clinical-date-help" class="field-help">Puedes escribir un año, año y mes, o una fecha completa.</p>';
  const note=clinicalText('Nota · opcional','note',value.note||'');
  const inputs=invalidate?'<p>La actuación saldrá del listado habitual. Sus versiones seguirán disponibles.</p>'+clinicalText('Motivo de anulación','invalidationReason','','required'):
    perform?date+note:type+status+(record?date:'')+note+(record?clinicalInput('Motivo de corrección · opcional','correctionReason',value.correctionReason||''):'');
  const fields=`<p class="clinical-eyebrow">Pieza ${finding.toothFdi} · Hallazgo: ${esc(finding.name)}</p>`+inputs;
  const attributes=`data-patient="${finding.patientId}" data-finding="${finding.id}" data-record="${record?.id||''}" data-version="${record?.version||0}" data-dental-action="${action}"`;
  return specialtyForm({id:'dental-form',attributes,title:invalidate?'Anular actuación por error':perform?'Registrar como realizada':record?'Editar actuación':'Registrar actuación',fields,submit:invalidate?'Anular por error':perform?'Guardar como realizada':'Guardar actuación',back});
}
function dentalSaveTreatment(patientId,findingId,id,action,form,expected){
  const finding=dentalFinding(patientId,findingId);
  const current=finding&&id?dentalTreatment(finding,id):null;
  if(!finding||(id&&!current)||(!current&&(finding.invalid||action!=='treatment-save')))return {error:'La actuación no está disponible para este hallazgo.'};
  const blocked=dentalWriteError(patientId,current);
  if(blocked)return {error:blocked};
  if(action==='treatment-invalidate'){
    const reason=form.invalidationReason?.trim();
    if(!reason)return {error:'Escribe el motivo de la anulación.'};
    return dentalPersist(patientId,current,{invalid:true,invalidationReason:reason},expected,'invalidate');
  }
  const perform=action==='treatment-perform';
  const treatmentKind=perform?current.treatmentKind:form.treatmentKind;
  const treatmentStatus=perform?'performed':current?form.treatmentStatus:'planned';
  const performedDate=form.performedDate?.trim()||null;
  if(!Object.hasOwn(dentalTreatmentKinds,treatmentKind)||!Object.hasOwn(dentalTreatmentStatuses,treatmentStatus))return {error:'Revisa el tipo y el estado de la actuación.'};
  if(treatmentStatus==='performed'&&!performedDate)return {error:'Indica la fecha de realización.'};
  if(performedDate&&!clinicalValidDate(performedDate))return {error:'Revisa la fecha de realización.'};
  const fields={name:dentalTreatmentKinds[treatmentKind],treatmentKind,treatmentStatus,performedDate,note:form.note?.trim()||null};
  if(!current)Object.assign(fields,{findingId,dentalPart:'actuaciones'});
  if(current&&!perform)fields.correctionReason=form.correctionReason?.trim()||null;
  if(current&&Object.entries(fields).every(([key,value])=>(current[key]??null)===value))return {error:'No hay cambios que guardar.'};
  return dentalPersist(patientId,current,fields,expected,'edit');
}

document.addEventListener('input',event=>{
  const form=event.target.closest('#dental-form');
  if(form)form.dataset.dirty='true';
});
document.addEventListener('submit',event=>{
  const form=event.target;
  if(form.id!=='dental-form')return;
  event.preventDefault();event.stopImmediatePropagation();
  const {patient:patientId,record,version,dentalAction,tooth,finding}=form.dataset;
  const values=formValues(form),expected=Number(version);
  const outcome=finding?dentalSaveTreatment(patientId,finding,record,dentalAction,values,expected):dentalSaveFinding(patientId,record,dentalAction,values,expected);
  if(outcome.error)return clinicalFormError(form,outcome.error);
  form.removeAttribute('data-dirty');
  const pending=clinicalState.pending?.draft.id===outcome.draft.id;
  if(pending&&!record){
    const parent=finding?dentalRecordPath(dentalFinding(patientId,finding))+'/actuaciones':dentalPath(patientId,dentalMode(Number(tooth)),Number(tooth));
    go(parent);
  }else go(dentalRecordPath(pending?clinicalRecordById(patientId,specialtySection,record):outcome.draft));
  toast(pending?'Resultado por comprobar. Se conserva la misma intención.':'Cambios guardados en el ejemplo.');
});
