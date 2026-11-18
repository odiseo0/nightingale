'use strict';

const careStatuses={active:'Activo',suspended:'Suspendido',closed:'Cerrado',cancelled:'Cancelado'};
const careGoalKinds={narrative:'Narrativo',measurable:'Medible'};
const careEvaluations={pending:'Pendiente de evaluar',achieved:'Alcanzado',not_achieved:'No alcanzado'};
const careCompletions={not_completed:'Pendiente',completed:'Completada'};
const careTerminal=plan=>plan.planStatus==='closed'||plan.planStatus==='cancelled';

for(const plan of [
  {id:'care-1',name:'Seguimiento de hábitos acordados',purpose:'Revisar en consulta el registro que aporta la paciente.',planStatus:'active',startDate:'2026-10'},
  {id:'care-2',name:'Seguimiento previo',planStatus:'closed',statusReason:'Seguimiento concluido en el ejemplo.',startDate:'2026-06',expectedEndDate:'2026-09'}
]){
  const seed={...plan,patientId:'p1',section:'carePlans',date:plan.startDate,version:1,invalid:false,local:false};
  clinicalRecords.push({...seed,history:[seed]});
}
const careGoalSeed={id:'goal-1',planId:'care-1',patientId:'p1',section:'carePlans',name:'Revisar el registro de mediciones aportado',goalKind:'measurable',measurementKind:'weight',expectedResult:'Tener mediciones comparables para la próxima revisión.',dueDate:'2026-11',evaluationStatus:'pending',date:'2026-10-15',version:1,invalid:false,local:false};
clinicalRecords.push({...careGoalSeed,history:[careGoalSeed]});
const careActionSeed={id:'care-action-1',planId:'care-1',collection:'acciones',patientId:'p1',section:'carePlans',name:'Reunir el registro aportado para la próxima consulta',goalId:'goal-1',dueDate:'2026-11',completionStatus:'not_completed',date:'2026-10-15',version:1,invalid:false,local:false};
clinicalRecords.push({...careActionSeed,history:[careActionSeed]});
const careReviewSeed={id:'care-review-1',planId:'care-1',collection:'revisiones',patientId:'p1',section:'carePlans',name:'La paciente aportó su registro y acordó revisarlo en la próxima consulta.',reviewedAt:'2026-10-15T09:15',nextReviewDate:'2026-11',date:'2026-10-15T09:15',version:1,invalid:false,local:false};
clinicalRecords.push({...careReviewSeed,history:[careReviewSeed]});

function carePath(patientId,tail=''){return clinicalPath(patientId,'cuidados'+(tail?'/'+tail:''));}
function careRecordPath(record){return carePath(record.patientId,record.planId?`${record.planId}/${record.collection||'objetivos'}/${record.id}`:record.id);}
function carePlan(patientId,id){
  const record=clinicalRecordById(patientId,'carePlans',id);
  return record&&!record.planId?record:null;
}
function careFacts(entries){
  return entries.filter(([,value])=>value!=null&&value!=='').map(([label,value])=>`<div><dt>${label}</dt><dd>${esc(value)}</dd></div>`).join('');
}
function careVersionFields(plan){
  if(plan.collection==='acciones')return careActionFields(plan);
  if(plan.collection==='revisiones')return careReviewFields(plan);
  if(plan.planId)return careGoalFields(plan);
  return careFacts([
    ['Nombre del plan',plan.name],['Propósito',plan.purpose],['Estado',careStatuses[plan.planStatus]],
    ['Inicio',plan.startDate&&clinicalDate(plan.startDate)],['Fin previsto',plan.expectedEndDate&&clinicalDate(plan.expectedEndDate)],
    ['Motivo del estado',plan.statusReason],['Motivo de la corrección',plan.correctionReason],['Motivo de anulación',plan.invalidationReason]
  ]);
}
function carePage(patientId,parts){
  const [id,operation]=parts;
  if(!id)return carePlanList(patientId);
  const list=carePath(patientId);
  const plan=id==='nuevo'?null:carePlan(patientId,id);
  if(!plan&&(id!=='nuevo'||operation))return empty('Plan no disponible','Vuelve a los planes de este paciente.',link('Ver planes',list,'button'),'info');
  const path=plan?carePath(patientId,id):list;
  if(plan&&operation==='objetivos')return careGoalPage(plan,parts.slice(2));
  if(plan&&operation==='acciones')return careActionPage(plan,parts.slice(2));
  if(plan&&operation==='revisiones')return careReviewPage(plan,parts.slice(2));
  if(operation==='historia')return clinicalVersionHistory(plan,path);
  if(!plan||operation==='editar'||operation==='estado'||operation==='anular'){
    if(!clinicalCanWrite('carePlans')||plan?.invalid)return empty('Edición no disponible','Puedes volver a consultar la información disponible.',link('Volver',path,'button'),'shield');
    if(operation==='estado'&&careTerminal(plan))return empty('El estado del plan es definitivo','Puedes consultar el plan y sus versiones.',link('Volver al plan',path,'button'),'info');
    if(clinicalState.pending?.patientId===patientId&&clinicalState.pending.section==='carePlans')return clinicalPendingNotice(patientId,'carePlans');
    return carePlanForm(patientId,plan,operation);
  }
  return carePlanDetail(plan);
}
function carePlanList(patientId){
  const search=clinicalState.query.toLocaleLowerCase('es');
  const plans=clinicalRows(patientId,'carePlans',clinicalState.showInvalid).filter(plan=>!plan.planId&&plan.name.toLocaleLowerCase('es').includes(search));
  const rows=plans.map(plan=>`<a class="clinical-list-row" href="${href(carePath(patientId,plan.id))}"><div><strong>${esc(plan.name)}</strong>${plan.purpose?`<p>${esc(plan.purpose)}</p>`:''}</div><div class="clinical-row-status">${badge(plan.invalid?'Anulado por error':careStatuses[plan.planStatus])}</div>${icon('right')}</a>`).join('');
  return `${clinicalPendingNotice(patientId,'carePlans')}<div class="clinical-section-head"><div><h2>Planes de cuidados</h2><p>Acuerdos de seguimiento de este paciente.</p></div>${clinicalCanWrite('carePlans')?link(icon('plus')+' Crear plan',carePath(patientId,'nuevo'),'button primary'):badge('Solo lectura')}</div>
    <div class="clinical-toolbar"><label class="clinical-search">${icon('search')}<input type="search" id="clinical-search" aria-label="Buscar planes" placeholder="Buscar por nombre…" value="${esc(clinicalState.query)}"></label><label class="check-line"><input type="checkbox" id="clinical-invalid" ${clinicalState.showInvalid?'checked':''}> Incluir anulados</label></div>
    ${rows?`<div class="clinical-list">${rows}</div>`:empty(search?'Sin coincidencias':'Sin planes disponibles',search?'Prueba otro nombre o limpia la búsqueda.':'En los datos disponibles de este paciente aún no hay un plan.',search?clinicalButton('Limpiar búsqueda','clear-search','button'):'','check')}`;
}
function carePlanDetail(plan){
  const {patientId,id}=plan;
  const path=carePath(patientId,id);
  const canWrite=clinicalCanWrite('carePlans')&&!plan.invalid;
  const condition=plan.conditionId&&clinicalRecordById(patientId,'conditions',plan.conditionId);
  const encounter=plan.encounterId&&clinicalRecordById(patientId,'encounters',plan.encounterId);
  return `${clinicalPendingNotice(patientId,'carePlans')}<div class="clinical-section-head"><div><p class="clinical-eyebrow">Planes de cuidados</p><h2>${esc(plan.name)}</h2></div>
    <div class="head-actions">${plan.invalid?badge('Anulado por error'):badge(careStatuses[plan.planStatus])}${canWrite?link('Editar plan',path+'/editar','button'):badge('Solo lectura')}${canWrite&&!careTerminal(plan)?link('Cambiar estado',path+'/estado','button'):''}</div></div>
    <dl class="clinical-facts">${careVersionFields(plan)}${condition?`<div><dt>Condición asociada</dt><dd>${link(esc(condition.name),clinicalPath(patientId,'condiciones/'+condition.id))}</dd></div>`:''}${encounter?`<div><dt>Atención vinculada</dt><dd>${link('Ver atención',clinicalPath(patientId,'atenciones/'+encounter.id))}</dd></div>`:''}</dl>
    <section class="clinical-section"><h3>Seguimiento del plan</h3><div class="detail-actions">${link('Ver objetivos',path+'/objetivos','button')}${link('Ver acciones',path+'/acciones','button')}${link('Ver revisiones',path+'/revisiones','button')}</div></section>
    <div class="detail-actions">${link('Volver a planes',carePath(patientId),'button quiet')}${link('Ver versiones',path+'/historia','button quiet')}${canWrite?link('Anular por error',path+'/anular','button quiet'):''}</div>`;
}
function careForm({record,action,fields,back,title,submit,patientId,planId=''}){
  return `<div class="clinical-section-head"><div><p class="clinical-eyebrow">Planes de cuidados</p><h2>${title}</h2>${record?`<p>${esc(record.name)}</p>`:''}</div></div>
    <form id="care-form" class="clinical-form" data-patient="${patientId}" data-plan="${planId}" data-record="${record?.id||''}" data-version="${record?.version||0}" data-care-action="${action}">
      <div class="fields">${fields}</div><div id="form-error" class="error" role="alert"></div>
      <div class="form-actions"><button type="submit" class="primary">${submit}</button>${link('Cancelar',back,'button quiet')}</div>
    </form>`;
}
function carePlanForm(patientId,plan,operation){
  const path=carePath(patientId,plan?.id);
  if(operation==='estado'){
    const choices={'':'Selecciona el estado',...Object.fromEntries(Object.entries(careStatuses).filter(([state])=>state!==plan.planStatus))};
    const fields=clinicalSelect('Nuevo estado','planStatus',choices,'','required')+clinicalText('Motivo del cambio','statusReason')+'<p class="field-help">Indica un motivo para suspender, cerrar o cancelar. Cerrar y cancelar fijan el estado definitivo.</p>';
    return careForm({record:plan,action:'plan-status',fields,back:path,title:'Cambiar estado del plan',submit:'Guardar estado',patientId});
  }
  if(operation==='anular'){
    const fields='<p>El plan saldrá de la lista habitual. Sus versiones seguirán disponibles.</p>'+clinicalText('Motivo de anulación · opcional','invalidationReason');
    return careForm({record:plan,action:'plan-invalidate',fields,back:path,title:'Anular plan por error',submit:'Anular por error',patientId});
  }
  const proposal=clinicalState.conflicts.find(c=>c.id===clinicalState.revising&&c.originalId===plan?.id&&c.patientId===patientId);
  const values=proposal?.draft||plan||{};
  const fields=clinicalInput('Nombre del plan','name',values.name,'text','required')+clinicalText('Propósito · opcional','purpose',values.purpose||'')+
    `<div class="two-fields">${clinicalDateInput('Inicio · opcional','startDate',values.startDate||'')}${clinicalDateInput('Fin previsto · opcional','expectedEndDate',values.expectedEndDate||'')}</div><p id="clinical-date-help" class="field-help">Puedes escribir un año, año y mes, o una fecha completa.</p>`+
    (plan?clinicalInput('Motivo de la corrección · opcional','correctionReason',values.correctionReason||''):
      `<p class="field-help">Para un plan preventivo, puedes dejar la condición sin asociar.</p>${clinicalCanRead('conditions')?clinicalSelect('Condición asociada · opcional','conditionId',{'':'Sin condición asociada',...Object.fromEntries(clinicalRows(patientId,'conditions').map(r=>[r.id,r.name]))},''):''}${clinicalCanRead('encounters')?clinicalEncounterField(patientId):''}`);
  return careForm({record:plan,action:'plan-edit',fields,back:path,title:plan?'Editar plan':'Crear plan de cuidados',submit:plan?'Guardar cambios':'Crear plan',patientId});
}
function carePersist(patientId,current,fields,version,action){
  if(!clinicalCanWrite('carePlans')||current?.invalid)return {error:'No puedes cambiar este registro de cuidados.'};
  if(!['ready','unknown','conflict'].includes(clinicalState.mode))return {error:clinicalSaveError};
  if(clinicalState.pending?.patientId===patientId&&clinicalState.pending.section==='carePlans')return {error:'Ya hay un resultado por comprobar. Se conserva la misma intención.'};
  if(current&&Object.entries(fields).every(([key,value])=>(current[key]??null)===value))return {error:'No hay cambios que guardar.'};
  const changes={...current,...fields};
  const date=(changes.planId?current?.date:changes.startDate)||state.exampleNow;
  const draft={...changes,id:current?.id||'clinical-'+crypto.randomUUID(),patientId,section:'carePlans',date,changedAt:state.exampleNow,version:(current?.version||0)+1,local:true,history:current?structuredClone(current.history):[]};
  const error=clinicalStageDraft(draft,current,version,action);
  return {error,draft};
}
function careSavePlan(patientId,id,action,values,version){
  const plan=id?carePlan(patientId,id):null;
  if(!state.patients.some(patient=>patient.id===patientId)||(id&&!plan)||(!plan&&action!=='plan-edit'))return {error:'El plan no está disponible para este paciente.'};
  const read=key=>values[key]?.trim()||null;
  if(action==='plan-invalidate')return carePersist(patientId,plan,{invalid:true,invalidationReason:read('invalidationReason')},version,'invalidate');
  if(action==='plan-status'){
    const status=read('planStatus'),reason=read('statusReason');
    if(careTerminal(plan))return {error:'El estado del plan es definitivo.'};
    if(!Object.hasOwn(careStatuses,status)||status===plan.planStatus)return {error:'Elige un estado distinto.'};
    if(status!=='active'&&!reason)return {error:'Indica el motivo del cambio de estado.'};
    return carePersist(patientId,plan,{planStatus:status,statusReason:reason},version,'status');
  }
  const name=read('name'),startDate=read('startDate'),expectedEndDate=read('expectedEndDate');
  if(!name)return {error:'Escribe el nombre del plan.'};
  if(![startDate,expectedEndDate].every(date=>!date||clinicalValidDate(date))||(startDate&&expectedEndDate&&expectedEndDate<startDate))return {error:'Revisa las fechas. El fin previsto debe ser igual o posterior al inicio.'};
  const fields={name,purpose:read('purpose'),startDate,expectedEndDate};
  if(plan)fields.correctionReason=read('correctionReason');
  else {
    const conditionId=read('conditionId'),encounterId=read('encounterId');
    if(conditionId&&!clinicalRows(patientId,'conditions').some(r=>r.id===conditionId))return {error:'Selecciona una condición disponible de este paciente.'};
    if(encounterId&&!clinicalRows(patientId,'encounters').some(r=>r.id===encounterId))return {error:'Selecciona una atención disponible de este paciente.'};
    Object.assign(fields,{conditionId,encounterId,planStatus:'active',invalid:false});
  }
  return carePersist(patientId,plan,fields,version,'edit');
}

function careChildRecord(plan,id,collection){
  const entry=clinicalRecordById(plan.patientId,'carePlans',id);
  return entry?.planId===plan.id&&(entry.collection||'objetivos')===collection?entry:null;
}
function careChildRows(plan,collection,includeInvalid=clinicalState.showInvalid){
  return clinicalRows(plan.patientId,'carePlans',includeInvalid).filter(r=>r.planId===plan.id&&(r.collection||'objetivos')===collection);
}
function careGoalFields(goal){
  return careFacts([
    ['Descripción',goal.name],['Tipo',careGoalKinds[goal.goalKind]],['Referencia',goal.referenceDescription],
    ['Resultado esperado',goal.expectedResult],['Meta',goal.targetValue],['Unidad',goal.unit],
    ['Tipo de medición',clinicalMeasures[goal.measurementKind]?.[0]],['Plazo',goal.dueDate&&clinicalDate(goal.dueDate)],
    ['Evaluación',careEvaluations[goal.evaluationStatus]],['Evaluó',goal.evaluatedBy],['Fecha de evaluación',goal.evaluatedAt&&clinicalDate(goal.evaluatedAt)],
    ['Motivo de la corrección',goal.correctionReason],['Motivo de anulación',goal.invalidationReason]
  ]);
}
function careGoalPage(plan,parts){
  const [id,operation]=parts;
  const base=carePath(plan.patientId,plan.id+'/objetivos');
  if(!id)return careGoalList(plan,base);
  const goal=id==='nuevo'?null:careChildRecord(plan,id,'objetivos');
  if(!goal&&(id!=='nuevo'||operation))return empty('Objetivo no disponible','Revisa los objetivos de este plan.',link('Ver objetivos',base,'button'),'info');
  const path=goal?careRecordPath(goal):base;
  if(goal&&operation==='historia')return clinicalVersionHistory(goal,path);
  const writable=clinicalCanWrite('carePlans')&&!plan.invalid&&!goal?.invalid;
  if(!goal||['editar','evaluar','anular'].includes(operation)){
    if(!writable)return empty('Edición no disponible','Puedes consultar la información disponible de este plan.',link('Volver',path,'button'),'shield');
    if(clinicalState.pending?.patientId===plan.patientId&&clinicalState.pending.section==='carePlans')return clinicalPendingNotice(plan.patientId,'carePlans');
    return careGoalForm(plan,goal,operation,path);
  }
  return `${clinicalPendingNotice(plan.patientId,'carePlans')}<div class="clinical-section-head"><div><p class="clinical-eyebrow">${esc(plan.name)} · Objetivo</p><h2>${esc(goal.name)}</h2></div><div class="head-actions">${badge(goal.invalid?'Anulado por error':careEvaluations[goal.evaluationStatus])}${writable?link('Evaluar objetivo',path+'/evaluar','button primary'):badge('Solo lectura')}</div></div>
    <dl class="clinical-facts">${careGoalFields(goal)}</dl>
    <div class="detail-actions">${link('Volver a objetivos',base,'button quiet')}${link('Ver versiones',path+'/historia','button quiet')}${goal.measurementKind&&clinicalCanRead('measurements')?link('Ver mediciones del paciente',clinicalPath(goal.patientId,'mediciones'),'button quiet'):''}${writable?link('Editar objetivo',path+'/editar','button quiet')+link('Anular por error',path+'/anular','button quiet'):''}</div>`;
}
function careGoalList(plan,path){
  const goals=careChildRows(plan,'objetivos');
  const rows=goals.map(goal=>`<a class="clinical-list-row" href="${href(careRecordPath(goal))}"><div><strong>${esc(goal.name)}</strong><span class="small subtle">${careGoalKinds[goal.goalKind]}${goal.dueDate?' · Plazo: '+esc(clinicalDate(goal.dueDate)):''}</span></div><div class="clinical-row-status">${badge(goal.invalid?'Anulado por error':careEvaluations[goal.evaluationStatus])}</div>${icon('right')}</a>`).join('');
  return careChildList(plan,path,'Objetivos','Añadir objetivo',rows,'Sin objetivos disponibles');
}
function careChildList(plan,path,title,add,rows,emptyTitle){
  return `${clinicalPendingNotice(plan.patientId,'carePlans')}<div class="clinical-section-head"><div><p class="clinical-eyebrow">${esc(plan.name)}</p><h2>${title}</h2></div>${clinicalCanWrite('carePlans')&&!plan.invalid?link(icon('plus')+' '+add,path+'/nuevo','button primary'):badge('Solo lectura')}</div>
    <div class="clinical-toolbar"><label class="check-line"><input type="checkbox" id="clinical-invalid" ${clinicalState.showInvalid?'checked':''}> Incluir anulados</label></div>
    ${rows?`<div class="clinical-list">${rows}</div>`:empty(emptyTitle,'Consulta otro plan o registra una entrada si tienes permiso.','','check')}
    <div class="detail-actions">${link('Volver al plan',careRecordPath(plan),'button quiet')}</div>`;
}
function careGoalForm(plan,goal,operation,back){
  const args={record:goal,back,patientId:plan.patientId,planId:plan.id};
  if(operation==='evaluar'){
    const fields=clinicalSelect('Resultado de la evaluación','evaluationStatus',{'':'Selecciona el resultado',achieved:careEvaluations.achieved,not_achieved:careEvaluations.not_achieved},'','required')+'<p class="field-help">El resultado se guarda en la historia del objetivo junto con la fecha y la persona que lo evaluó.</p>';
    return careForm({...args,action:'goal-evaluate',fields,title:'Evaluar objetivo',submit:'Registrar evaluación'});
  }
  if(operation==='anular'){
    const fields='<p>El objetivo saldrá de la lista habitual. Sus versiones seguirán disponibles.</p>'+clinicalText('Motivo de anulación · opcional','invalidationReason');
    return careForm({...args,action:'goal-invalidate',fields,title:'Anular objetivo por error',submit:'Anular por error'});
  }
  const proposal=clinicalState.conflicts.find(c=>c.id===clinicalState.revising&&c.originalId===goal?.id&&c.patientId===plan.patientId);
  const value=proposal?.draft||goal||{};
  const measurementKinds={'':'Sin tipo asociado',...Object.fromEntries(Object.entries(clinicalMeasures).map(([kind,[label]])=>[kind,label]))};
  const fields=clinicalText('Descripción','name',value.name||'','required')+
    clinicalSelect('Tipo de objetivo','goalKind',careGoalKinds,value.goalKind||'narrative')+
    clinicalInput('Referencia · opcional','referenceDescription',value.referenceDescription||'')+
    clinicalText('Resultado esperado · opcional','expectedResult',value.expectedResult||'')+
    `<div class="two-fields">${clinicalInput('Valor objetivo · opcional','targetValue',value.targetValue||'','text','inputmode="decimal"')}${clinicalInput('Unidad · opcional','unit',value.unit||'')}</div>`+
    clinicalSelect('Tipo de medición · opcional','measurementKind',measurementKinds,value.measurementKind||'')+
    '<p class="field-help">Un objetivo medible requiere un valor objetivo, una unidad o un tipo de medición.</p>'+
    clinicalDateInput('Plazo · opcional','dueDate',value.dueDate||'')+'<p id="clinical-date-help" class="field-help">Puedes escribir un año, año y mes, o una fecha completa.</p>'+
    (goal?clinicalInput('Motivo de la corrección · opcional','correctionReason',value.correctionReason||''):'');
  return careForm({...args,action:'goal-edit',fields,title:goal?'Editar objetivo':'Añadir objetivo',submit:'Guardar objetivo'});
}
function careSaveGoal(patientId,planId,id,action,values,version){
  const plan=carePlan(patientId,planId);
  const goal=plan&&id?careChildRecord(plan,id,'objetivos'):null;
  if(!plan||plan.invalid||(id&&!goal)||(!goal&&action!=='goal-edit'))return {error:'El objetivo no está disponible para este plan.'};
  const read=key=>values[key]?.trim()||null;
  if(action==='goal-invalidate')return carePersist(patientId,goal,{invalid:true,invalidationReason:read('invalidationReason')},version,'invalidate');
  if(action==='goal-evaluate'){
    const evaluationStatus=read('evaluationStatus');
    if(!['achieved','not_achieved'].includes(evaluationStatus))return {error:'Selecciona el resultado de la evaluación.'};
    if(goal.evaluationStatus===evaluationStatus)return {error:'El objetivo ya tiene ese resultado.'};
    return carePersist(patientId,goal,{evaluationStatus,evaluatedAt:state.exampleNow,evaluatedBy:staffName()},version,'evaluation');
  }
  const name=read('name'),goalKind=read('goalKind'),measurementKind=read('measurementKind'),dueDate=read('dueDate');
  const targetValue=read('targetValue')?.replace(',','.')||null,unit=read('unit');
  if(!name||!Object.hasOwn(careGoalKinds,goalKind))return {error:'Escribe la descripción y elige el tipo de objetivo.'};
  if(measurementKind&&!Object.hasOwn(clinicalMeasures,measurementKind))return {error:'Elige un tipo de medición válido.'};
  if(targetValue&&!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(targetValue))return {error:'Revisa el valor objetivo. Escribe un número.'};
  if(goalKind==='measurable'&&!targetValue&&!unit&&!measurementKind)return {error:'Indica un valor objetivo, una unidad o un tipo de medición.'};
  if(dueDate&&!clinicalValidDate(dueDate))return {error:'Revisa el plazo. Usa un año, año y mes, o una fecha válida.'};
  const fields={name,goalKind,measurementKind,referenceDescription:read('referenceDescription'),expectedResult:read('expectedResult'),targetValue,unit,dueDate};
  if(goal)fields.correctionReason=read('correctionReason');
  else Object.assign(fields,{planId,evaluationStatus:'pending',invalid:false});
  return carePersist(patientId,goal,fields,version,'edit');
}

function careActionFields(action){
  const responsible=teamMembers.find(member=>member.id===action.responsibleUserId);
  return careFacts([
    ['Descripción',action.name],['Estado',careCompletions[action.completionStatus]],['Responsable',responsible?.name],
    ['Plazo',action.dueDate&&clinicalDate(action.dueDate)],['Fecha de finalización',action.completedAt&&clinicalDate(action.completedAt)],
    ['Nota de finalización',action.completionNote],['Motivo de la corrección',action.correctionReason],['Motivo de anulación',action.invalidationReason]
  ]);
}
function careActionPage(plan,parts){
  const [id,operation]=parts;
  const base=carePath(plan.patientId,plan.id+'/acciones');
  if(!id){
    const rows=careChildRows(plan,'acciones').map(action=>`<a class="clinical-list-row" href="${href(careRecordPath(action))}"><div><strong>${esc(action.name)}</strong>${action.dueDate?`<span class="small subtle">Plazo: ${esc(clinicalDate(action.dueDate))}</span>`:''}</div><div class="clinical-row-status">${badge(action.invalid?'Anulada por error':careCompletions[action.completionStatus])}</div>${icon('right')}</a>`).join('');
    return careChildList(plan,base,'Acciones','Añadir acción',rows,'Sin acciones disponibles');
  }
  const action=id==='nuevo'?null:careChildRecord(plan,id,'acciones');
  if(!action&&(id!=='nuevo'||operation))return empty('Acción no disponible','Revisa las acciones de este plan.',link('Ver acciones',base,'button'),'info');
  const path=action?careRecordPath(action):base;
  if(action&&operation==='historia')return clinicalVersionHistory(action,path);
  const writable=clinicalCanWrite('carePlans')&&!plan.invalid&&!action?.invalid;
  const canComplete=writable&&action?.completionStatus==='not_completed';
  if(!action||['editar','completar','anular'].includes(operation)){
    if(!writable||(operation==='completar'&&!canComplete))return empty('Edición no disponible','Puedes consultar la información disponible de esta acción.',link('Volver',path,'button'),'shield');
    if(clinicalState.pending?.patientId===plan.patientId&&clinicalState.pending.section==='carePlans')return clinicalPendingNotice(plan.patientId,'carePlans');
    return careActionForm(plan,action,operation,path);
  }
  const goal=action.goalId&&careChildRecord(plan,action.goalId,'objetivos');
  return `${clinicalPendingNotice(plan.patientId,'carePlans')}<div class="clinical-section-head"><div><p class="clinical-eyebrow">${esc(plan.name)} · Acción</p><h2>${esc(action.name)}</h2></div><div class="head-actions">${badge(action.invalid?'Anulada por error':careCompletions[action.completionStatus])}${canComplete?link('Completar acción',path+'/completar','button primary'):''}${!writable?badge('Solo lectura'):''}</div></div>
    <dl class="clinical-facts">${careActionFields(action)}${goal?`<div><dt>Objetivo vinculado</dt><dd>${link(esc(goal.name),careRecordPath(goal))}${goal.invalid?' · Anulado por error':''}</dd></div>`:''}</dl>
    <div class="detail-actions">${link('Volver a acciones',base,'button quiet')}${link('Ver versiones',path+'/historia','button quiet')}${writable?link('Editar acción',path+'/editar','button quiet')+link('Anular por error',path+'/anular','button quiet'):''}</div>`;
}
function careActionForm(plan,action,operation,back){
  const args={record:action,back,patientId:plan.patientId,planId:plan.id};
  if(operation==='completar'){
    const fields=clinicalInput('Fecha y hora de finalización · opcional','completedAt',state.exampleNow,'datetime-local')+
      '<p class="field-help">Hora de Caracas. Completar la acción conserva la evaluación del objetivo.</p>'+clinicalText('Nota de finalización · opcional','completionNote');
    return careForm({...args,action:'action-complete',fields,title:'Completar acción',submit:'Marcar como completada'});
  }
  if(operation==='anular'){
    const fields='<p>La acción saldrá de la lista habitual. Sus versiones seguirán disponibles.</p>'+clinicalText('Motivo de anulación','invalidationReason','','required');
    return careForm({...args,action:'action-invalidate',fields,title:'Anular acción por error',submit:'Anular por error'});
  }
  const proposal=clinicalState.conflicts.find(c=>c.id===clinicalState.revising&&c.originalId===action?.id&&c.patientId===plan.patientId);
  const value=proposal?.draft||action||{};
  const staff={'':'Sin responsable asignado',...Object.fromEntries(teamMembers.filter(m=>m.active||m.id===value.responsibleUserId).map(m=>[m.id,m.name]))};
  const fields=clinicalText('Descripción','name',value.name||'','required')+
    (!action?clinicalSelect('Objetivo vinculado · opcional','goalId',{'':'Sin objetivo vinculado',...Object.fromEntries(careChildRows(plan,'objetivos',false).map(goal=>[goal.id,goal.name]))},''):'')+
    clinicalSelect('Responsable · opcional','responsibleUserId',staff,value.responsibleUserId||'')+
    clinicalDateInput('Plazo · opcional','dueDate',value.dueDate||'')+'<p id="clinical-date-help" class="field-help">Puedes escribir un año, año y mes, o una fecha completa.</p>'+
    (action?clinicalInput('Motivo de la corrección · opcional','correctionReason',value.correctionReason||''):'');
  return careForm({...args,action:'action-edit',fields,title:action?'Editar acción':'Añadir acción',submit:'Guardar acción'});
}
function careSaveAction(patientId,planId,id,operation,values,version){
  const plan=carePlan(patientId,planId);
  const action=plan&&id?careChildRecord(plan,id,'acciones'):null;
  if(!plan||plan.invalid||(id&&!action)||(!action&&operation!=='action-edit'))return {error:'La acción no está disponible para este plan.'};
  const read=key=>values[key]?.trim()||null;
  if(operation==='action-invalidate'){
    const reason=read('invalidationReason');
    if(!reason)return {error:'Escribe el motivo de la anulación.'};
    return carePersist(patientId,action,{invalid:true,invalidationReason:reason},version,'invalidate');
  }
  if(operation==='action-complete'){
    const completedAt=read('completedAt')||state.exampleNow;
    if(action.completionStatus==='completed')return {error:'La acción ya está completada.'};
    if(!clinicalValidMoment(completedAt))return {error:'Revisa la fecha y hora de finalización. Hora de Caracas.'};
    return carePersist(patientId,action,{completionStatus:'completed',completedAt,completionNote:read('completionNote')},version,'completion');
  }
  const name=read('name'),dueDate=read('dueDate'),responsibleUserId=read('responsibleUserId');
  if(!name)return {error:'Escribe la descripción de la acción.'};
  if(dueDate&&!clinicalValidDate(dueDate))return {error:'Revisa el plazo. Usa un año, año y mes, o una fecha válida.'};
  if(responsibleUserId&&!teamMembers.some(m=>m.id===responsibleUserId&&(m.active||action?.responsibleUserId===m.id)))return {error:'Selecciona una persona disponible del equipo.'};
  const fields={name,dueDate,responsibleUserId};
  if(action)fields.correctionReason=read('correctionReason');
  else {
    const goalId=read('goalId');
    if(goalId&&!careChildRows(plan,'objetivos',false).some(goal=>goal.id===goalId))return {error:'Selecciona un objetivo vigente de este plan.'};
    Object.assign(fields,{planId,goalId,collection:'acciones',completionStatus:'not_completed',invalid:false});
  }
  return carePersist(patientId,action,fields,version,'edit');
}

function careReviewFields(review){
  return careFacts([
    ['Fecha de revisión',clinicalDate(review.reviewedAt)],['Resumen',review.name],['Hallazgos comunicados',review.findings],
    ['Próxima revisión',review.nextReviewDate&&clinicalDate(review.nextReviewDate)],['Motivo de anulación',review.invalidationReason]
  ]);
}
function careReviewPage(plan,parts){
  const [id,operation]=parts;
  const base=carePath(plan.patientId,plan.id+'/revisiones');
  if(!id){
    const reviews=careChildRows(plan,'revisiones').sort((a,b)=>b.reviewedAt.localeCompare(a.reviewedAt));
    const rows=reviews.map(review=>`<a class="clinical-list-row" href="${href(careRecordPath(review))}"><div><strong>${esc(clinicalDate(review.reviewedAt))}</strong><p>${esc(review.name)}</p></div><div class="clinical-row-status">${badge(review.invalid?'Anulada por error':'Registrada')}</div>${icon('right')}</a>`).join('');
    return careChildList(plan,base,'Revisiones','Registrar revisión',rows,'Sin revisiones disponibles');
  }
  const review=id==='nuevo'?null:careChildRecord(plan,id,'revisiones');
  if(!review&&(id!=='nuevo'||operation))return empty('Revisión no disponible','Consulta las revisiones de este plan.',link('Ver revisiones',base,'button'),'info');
  const path=review?careRecordPath(review):base;
  if(review&&operation==='historia')return clinicalVersionHistory(review,path);
  const writable=clinicalCanWrite('carePlans')&&!plan.invalid&&!review?.invalid;
  if(!review||operation){
    if(!writable||(operation&&operation!=='anular'))return empty('Edición no disponible','El historial conserva la revisión. Una anulación requiere permiso y motivo.',link('Volver',path,'button'),'shield');
    if(clinicalState.pending?.patientId===plan.patientId&&clinicalState.pending.section==='carePlans')return clinicalPendingNotice(plan.patientId,'carePlans');
    const fields=review?'<p>La revisión saldrá de la lista habitual. Su historia seguirá disponible.</p>'+clinicalText('Motivo de anulación','invalidationReason','','required'):
      clinicalInput('Fecha y hora de revisión · opcional','reviewedAt',state.exampleNow,'datetime-local')+'<p class="field-help">Hora de Caracas.</p>'+
      clinicalText('Resumen de lo comunicado','name','','required')+clinicalText('Hallazgos comunicados · opcional','findings')+
      clinicalDateInput('Próxima revisión · opcional','nextReviewDate')+'<p id="clinical-date-help" class="field-help">Puedes escribir un año, año y mes, o una fecha completa.</p>';
    return careForm({record:review,patientId:plan.patientId,planId:plan.id,action:review?'review-invalidate':'review-add',fields,back:path,title:review?'Anular revisión por error':'Registrar revisión del plan',submit:review?'Anular por error':'Guardar revisión'});
  }
  return `${clinicalPendingNotice(plan.patientId,'carePlans')}<div class="clinical-section-head"><div><p class="clinical-eyebrow">${esc(plan.name)} · Revisión</p><h2>Revisión del ${esc(clinicalDate(review.reviewedAt))}</h2></div>${badge(review.invalid?'Anulada por error':'Registrada')}</div>
    <dl class="clinical-facts">${careReviewFields(review)}</dl>
    <div class="detail-actions">${link('Volver a revisiones',base,'button quiet')}${link('Ver versiones',path+'/historia','button quiet')}${writable?link('Anular por error',path+'/anular','button quiet'):''}</div>`;
}
function careSaveReview(patientId,planId,id,operation,values,version){
  const plan=carePlan(patientId,planId);
  const review=plan&&id?careChildRecord(plan,id,'revisiones'):null;
  const read=key=>values[key]?.trim()||null;
  if(!plan||plan.invalid)return {error:'El plan no está disponible para registrar cambios.'};
  if(review&&operation==='review-invalidate'){
    const reason=read('invalidationReason');
    if(!reason)return {error:'Escribe el motivo de la anulación.'};
    return carePersist(patientId,review,{invalid:true,invalidationReason:reason},version,'invalidate');
  }
  if(id||operation!=='review-add')return {error:'La revisión no admite esta operación.'};
  const reviewedAt=read('reviewedAt')||state.exampleNow;
  const name=read('name'),nextReviewDate=read('nextReviewDate');
  if(!name)return {error:'Escribe un resumen de lo comunicado.'};
  if(!clinicalValidMoment(reviewedAt))return {error:'Revisa la fecha y hora de revisión. Hora de Caracas.'};
  if(nextReviewDate&&!clinicalValidDate(nextReviewDate))return {error:'Revisa la fecha de la próxima revisión.'};
  return carePersist(patientId,null,{planId,collection:'revisiones',name,reviewedAt,findings:read('findings'),nextReviewDate,invalid:false},version,'add');
}

document.addEventListener('input',event=>{
  const form=event.target.closest('#care-form');
  if(form)form.dataset.dirty='true';
});
document.addEventListener('submit',event=>{
  const form=event.target;
  if(form.id!=='care-form')return;
  event.preventDefault();event.stopImmediatePropagation();
  const {patient:patientId,plan:planId,record,version,careAction}=form.dataset;
  const values=formValues(form);
  const operation=careAction.split('-')[0];
  const saveChild={action:careSaveAction,review:careSaveReview,goal:careSaveGoal};
  const result=Object.hasOwn(saveChild,operation)
    ?saveChild[operation](patientId,planId,record,careAction,values,Number(version))
    :careSavePlan(patientId,record,careAction,values,Number(version));
  if(result.error)return clinicalFormError(form,result.error);
  form.removeAttribute('data-dirty');
  const pending=clinicalState.pending?.draft.id===result.draft.id;
  const list=carePath(patientId,planId?planId+'/'+(result.draft.collection||'objetivos'):'');
  go(pending&&!record?list:careRecordPath(result.draft));
  toast(pending?'Resultado por comprobar. Se conserva la misma intención.':'Cambios guardados en el ejemplo.');
});
