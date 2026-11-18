'use strict';

const reportKinds={laboratory:'Laboratorio',imaging:'Imagen',pathology:'Anatomía patológica',other:'Otro'};
const reportStatuses={preliminary:'Preliminar',final:'Final'};
const reportResultKinds={numeric:'Numérico',text:'Textual'};
const reportSection='diagnosticReports';
const reportSampleFile={fileName:'informe-de-ejemplo.txt',contentType:'text/plain',byteSize:49,sha256:'b9428542bdeb05e2ef2150002b0aa2d4e20691d4398cff3fda281e6a619229ff'};

for(const report of [
  {id:'report-1',reportKind:'laboratory',reportStatus:'preliminary',sourceType:'external_document',sourceName:'Laboratorio de ejemplo',sampleDate:'2026-10',issuedDate:'2026-10-15',encounterId:'encounter-1'},
  {id:'report-2',reportKind:'imaging',reportStatus:'final',sourceType:'external_document',sourceName:'Centro de imágenes de ejemplo',issuedDate:'2025-06',attachmentId:'attachment-1'}
]){
  const seed={...report,name:reportKinds[report.reportKind]+' · '+report.sourceName,patientId:'p1',section:reportSection,date:report.issuedDate,version:1,invalid:false,local:false};
  clinicalRecords.push({...seed,history:[seed]});
}
const reportAttachmentSeed={...reportSampleFile,id:'attachment-1',name:reportSampleFile.fileName,reportId:'report-2',reportPart:'adjuntos',patientId:'p1',section:reportSection,date:'2026-10-15',version:1,invalid:false,local:false};
clinicalRecords.push({...reportAttachmentSeed,history:[reportAttachmentSeed]});
const reportUnlinkedSeed={...reportAttachmentSeed,id:'attachment-2',reportId:'report-1'};
clinicalRecords.push({...reportUnlinkedSeed,history:[reportUnlinkedSeed]});
for(const result of [
  {id:'result-1',name:'Resultado A',resultKind:'numeric',value:'5.2',unit:'mmol/L',referenceLow:'3',referenceHigh:'7'},
  {id:'result-2',name:'Observación del informe',resultKind:'text',textValue:'Muestra recibida para el informe de ejemplo.'}
]){
  const seed={...result,patientId:'p1',section:reportSection,reportId:'report-1',reportPart:'resultados',date:'2026-10-15',version:1,invalid:false,local:false};
  clinicalRecords.push({...seed,history:[seed]});
}

function reportPath(patientId,tail=''){return clinicalPath(patientId,'informes'+(tail?'/'+tail:''));}
function reportRecordPath(record){return reportPath(record.patientId,record.reportId?`${record.reportId}/${record.reportPart}/${record.id}`:record.id);}
function reportById(patientId,id){
  const record=clinicalRecordById(patientId,reportSection,id);
  return record&&!record.reportId?record:null;
}
function reportRows(patientId){return clinicalRows(patientId,reportSection).filter(r=>!r.reportId);}
function reportChildren(report,part,includeInvalid=false){return clinicalRows(report.patientId,reportSection,includeInvalid).filter(r=>r.reportId===report.id&&r.reportPart===part);}
function reportFacts(entries){
  return entries.filter(([,value])=>value!=null&&value!=='').map(([label,value])=>`<div><dt>${label}</dt><dd>${esc(value)}</dd></div>`).join('');
}
function reportVersionFields(report){
  if(report.reportPart==='resultados')return reportResultFacts(report);
  if(report.reportPart==='adjuntos')return reportAttachmentFacts(report);
  return reportFacts([
    ['Tipo',reportKinds[report.reportKind]],['Estado del informe',reportStatuses[report.reportStatus]],
    ['Nombre de la fuente',report.sourceName],['Origen de la información',clinicalSources[report.sourceType]],
    ['Fecha de toma',report.sampleDate&&clinicalDate(report.sampleDate)],['Fecha de emisión',report.issuedDate&&clinicalDate(report.issuedDate)],
    ['Resumen registrado',report.clinicalSummary],['Motivo de la corrección',report.correctionReason],['Cambios en resultados',report.correctionImpact]
  ]);
}
function reportSummary(patientId){
  const reports=reportRows(patientId).slice(0,3);
  if(!reports.length)return '';
  return `<section class="clinical-section"><div class="clinical-section-head"><h2>Informes recientes</h2>${link('Ver informes',reportPath(patientId),'small')}</div>${reports.map(report=>`<div class="clinical-reference-line"><strong>${link(esc(report.name),reportRecordPath(report))}</strong><span>${reportStatuses[report.reportStatus]}${report.issuedDate?' · '+esc(clinicalDate(report.issuedDate)):''}</span></div>`).join('')}</section>`;
}
function reportMatchesFilter(report){
  return (report.name+' '+reportStatuses[report.reportStatus]).toLocaleLowerCase('es').includes(clinicalState.query.toLocaleLowerCase('es'));
}
function reportPage(patientId,parts){
  const [id,operation]=parts;
  if(!id)return reportList(patientId);
  const report=id==='nuevo'?null:reportById(patientId,id);
  if(!report&&(id!=='nuevo'||operation))return empty('Informe no disponible','Consulta los informes de este paciente.',link('Volver a informes',reportPath(patientId),'button'),'info');
  const path=report?reportRecordPath(report):reportPath(patientId);
  if(report&&operation==='resultados')return reportResultPage(report,parts.slice(2));
  if(report&&operation==='adjuntos')return reportAttachmentPage(report,parts.slice(2));
  if(report&&operation==='historia')return clinicalVersionHistory(report,path);
  if(!report||operation==='editar'||operation==='corregir'){
    if(!clinicalCanWrite(reportSection)||report?.invalid)return reportReadOnly(path);
    if(clinicalState.pending?.patientId===patientId&&clinicalState.pending.section===reportSection)return clinicalPendingNotice(patientId,reportSection);
    return operation==='corregir'?reportCorrection(report):reportEditor(patientId,report,path);
  }
  return reportDetail(report);
}
function reportReadOnly(path){return empty('Edición no disponible','Puedes consultar los datos autorizados.',link('Volver',path,'button'),'shield');}
function reportList(patientId){
  const records=reportRows(patientId).filter(reportMatchesFilter);
  const rows=records.map(report=>`<a class="clinical-list-row" href="${href(reportRecordPath(report))}"><div><strong>${esc(report.name)}</strong>${report.issuedDate?`<span class="small subtle">Emitido: ${esc(clinicalDate(report.issuedDate))}</span>`:''}</div><div class="clinical-row-status">${badge(reportStatuses[report.reportStatus])}</div>${icon('right')}</a>`).join('');
  return `${clinicalPendingNotice(patientId,reportSection)}<div class="clinical-section-head"><h2>Informes diagnósticos</h2>${clinicalCanWrite(reportSection)?link(icon('plus')+' Registrar informe',reportPath(patientId,'nuevo'),'button primary'):badge('Solo lectura')}</div>
    <div class="clinical-toolbar"><label class="clinical-search">${icon('search')}<input type="search" id="clinical-search" aria-label="Buscar informes" placeholder="Buscar por tipo, fuente o estado…" value="${esc(clinicalState.query)}"></label></div>
    ${rows?`<div class="clinical-list">${rows}</div>`:empty(clinicalState.query?'Sin coincidencias':'Sin informes disponibles',clinicalState.query?'Prueba otro texto o limpia la búsqueda.':'',clinicalState.query?clinicalButton('Limpiar búsqueda','clear-search','button'):'','inbox')}`;
}
function reportDetail(report){
  const path=reportRecordPath(report),canEdit=clinicalCanWrite(reportSection)&&!report.invalid;
  const encounter=report.encounterId&&clinicalRecordById(report.patientId,'encounters',report.encounterId);
  return `${clinicalPendingNotice(report.patientId,reportSection)}<div class="clinical-section-head"><div><p class="clinical-eyebrow">Informes diagnósticos</p><h2>${esc(report.name)}</h2></div><div class="head-actions">${badge(reportStatuses[report.reportStatus])}${canEdit?link('Editar informe',path+'/editar','button'):badge('Solo lectura')}</div></div>
    <dl class="clinical-facts">${reportVersionFields(report)}${encounter?`<div><dt>Atención vinculada</dt><dd>${link('Ver atención',clinicalPath(report.patientId,'atenciones/'+encounter.id))}</dd></div>`:''}</dl>
    <section class="clinical-section"><h3>Resultados y adjuntos</h3><div class="detail-actions">${link('Ver resultados',path+'/resultados','button')}${link('Ver adjuntos privados',path+'/adjuntos','button')}</div></section>
    <div class="detail-actions">${link('Volver a informes',reportPath(report.patientId),'button quiet')}${link('Ver versiones',path+'/historia','button quiet')}${canEdit?link('Corregir informe',path+'/corregir','button quiet'):''}</div>`;
}
function reportForm({patientId,record,reportId='',action,title,fields,back,submit}){
  return `<div class="clinical-section-head"><div><p class="clinical-eyebrow">Informes diagnósticos</p><h2>${title}</h2>${record?`<p>${esc(record.name)}</p>`:''}</div></div>
    <form id="report-form" class="clinical-form" data-patient="${patientId}" data-report="${reportId}" data-record="${record?.id||''}" data-version="${record?.version||0}" data-report-action="${action}">
      <div class="fields">${fields}</div><div id="form-error" class="error" role="alert"></div>
      <div class="form-actions"><button type="submit" class="primary">${submit}</button>${link('Cancelar',back,'button quiet')}</div>
    </form>`;
}
function reportEditor(patientId,report,path){
  const proposal=clinicalState.conflicts.find(c=>c.id===clinicalState.revising&&c.originalId===report?.id&&c.patientId===patientId);
  const value=proposal?.draft||report||{};
  const fields=`<div class="two-fields">${clinicalSelect('Tipo de informe','reportKind',{'':'Selecciona el tipo',...reportKinds},value.reportKind||'','required')}${clinicalSelect('Estado','reportStatus',reportStatuses,value.reportStatus||'preliminary')}</div>`+
    clinicalInput('Nombre de la fuente','sourceName',value.sourceName||'','text','required')+clinicalSelect('Origen de la información','sourceType',clinicalSources,value.sourceType||'unknown')+
    `<div class="two-fields">${clinicalDateInput('Fecha de toma · opcional','sampleDate',value.sampleDate||'')}${clinicalDateInput('Fecha de emisión · opcional','issuedDate',value.issuedDate||'')}</div><p id="clinical-date-help" class="field-help">Puedes escribir un año, año y mes, o una fecha completa.</p>`+
    clinicalText('Resumen registrado · opcional','clinicalSummary',value.clinicalSummary||'')+
    (!report&&clinicalCanRead('encounters')?clinicalEncounterField(patientId):'');
  return reportForm({patientId,record:report,action:'report-edit',title:report?'Editar informe':'Registrar informe diagnóstico',fields,back:path,submit:'Guardar informe'});
}
function reportDraft(patientId,current,fields){
  const record={...current,...fields};
  return {...record,id:current?.id||'clinical-'+crypto.randomUUID(),patientId,section:reportSection,date:record.issuedDate||record.sampleDate||current?.date||state.exampleNow,changedAt:state.exampleNow,version:(current?.version||0)+1,local:true,invalid:record.invalid??false,history:current?structuredClone(current.history):[]};
}
function reportWriteError(patientId,record){
  if(!clinicalCanWrite(reportSection)||record?.invalid)return 'No puedes cambiar este registro con el acceso actual.';
  if(!['ready','unknown','conflict'].includes(clinicalState.mode))return clinicalSaveError;
  if(clinicalState.pending?.patientId===patientId&&clinicalState.pending.section===reportSection)return 'Ya hay un resultado por comprobar. Se conserva la misma intención.';
  return '';
}
function reportSave(patientId,id,values,version){
  const report=id?reportById(patientId,id):null;
  if((id&&!report)||!state.patients.some(p=>p.id===patientId))return {error:'El informe no está disponible para este paciente.'};
  const blocked=reportWriteError(patientId,report);
  if(blocked)return {error:blocked};
  const {reportKind,reportStatus}=values;
  const sourceName=values.sourceName?.trim(),sourceType=values.sourceType||'unknown';
  if(!sourceName||!Object.hasOwn(reportKinds,reportKind)||!Object.hasOwn(reportStatuses,reportStatus)||!Object.hasOwn(clinicalSources,sourceType))return {error:'Revisa el tipo, el estado y la fuente del informe.'};
  const sampleDate=values.sampleDate?.trim()||null,issuedDate=values.issuedDate?.trim()||null;
  if([sampleDate,issuedDate].some(date=>date&&!clinicalValidDate(date)))return {error:'Revisa las fechas. Usa un año, año y mes, o una fecha válida.'};
  const fields={name:reportKinds[reportKind]+' · '+sourceName,reportKind,reportStatus,sourceName,sourceType,sampleDate,issuedDate,clinicalSummary:values.clinicalSummary?.trim()||null};
  if(!report){
    const encounterId=values.encounterId||null;
    if(encounterId&&!clinicalRows(patientId,'encounters').some(row=>row.id===encounterId))return {error:'Selecciona una atención disponible de este paciente.'};
    fields.encounterId=encounterId;
  }
  if(report&&Object.entries(fields).every(([key,value])=>(report[key]??null)===value))return {error:'No hay cambios que guardar.'};
  const draft=reportDraft(patientId,report,fields);
  return {draft,error:clinicalStageDraft(draft,report,version)};
}

function reportResultValue(result){return result.resultKind==='numeric'?`${result.value} ${result.unit}`:result.textValue;}
function reportResultFacts(result){
  return reportFacts([
    ['Resultado',result.name],['Tipo',reportResultKinds[result.resultKind]],['Valor registrado',reportResultValue(result)],
    ['Límite inferior',result.referenceLow],['Límite superior',result.referenceHigh],['Referencia textual',result.referenceText],
    ['Motivo de la corrección',result.correctionReason],['Motivo de anulación',result.invalidationReason]
  ]);
}
function reportResultPage(report,parts){
  const [id,operation]=parts,base=reportRecordPath(report)+'/resultados';
  const {patientId}=report;
  if(!id){
    const rows=reportChildren(report,'resultados',clinicalState.showInvalid).map(result=>`<a class="clinical-list-row" href="${href(reportRecordPath(result))}"><div><strong>${esc(result.name)}</strong><p>${esc(reportResultValue(result))}</p></div><div class="clinical-row-status">${badge(result.invalid?'Anulado por error':reportResultKinds[result.resultKind])}</div>${icon('right')}</a>`).join('');
    return `${clinicalPendingNotice(patientId,reportSection)}<div class="clinical-section-head"><div><p class="clinical-eyebrow">${esc(report.name)}</p><h2>Resultados</h2></div>${clinicalCanWrite(reportSection)&&!report.invalid?link(icon('plus')+' Añadir resultado',base+'/nuevo','button primary'):badge('Solo lectura')}</div>
      <div class="clinical-toolbar"><label class="check-line"><input type="checkbox" id="clinical-invalid" ${clinicalState.showInvalid?'checked':''}> Incluir anulados</label></div>
      ${rows?`<div class="clinical-list">${rows}</div>`:empty('Sin resultados disponibles','','','inbox')}
      <div class="detail-actions">${link('Volver al informe',reportRecordPath(report),'button quiet')}</div>`;
  }
  const result=id==='nuevo'?null:reportChildren(report,'resultados',true).find(r=>r.id===id);
  if(!result&&(id!=='nuevo'||operation))return empty('Resultado no disponible','Consulta los resultados de este informe.',link('Volver a resultados',base,'button'),'info');
  const path=result?reportRecordPath(result):base;
  if(result&&operation==='historia')return clinicalVersionHistory(result,path,true);
  const canEdit=clinicalCanWrite(reportSection)&&!report.invalid&&!result?.invalid;
  if(!result||operation==='editar'||operation==='anular'){
    if(!canEdit)return reportReadOnly(path);
    if(clinicalState.pending?.patientId===patientId&&clinicalState.pending.section===reportSection)return clinicalPendingNotice(patientId,reportSection);
    const invalidating=operation==='anular';
    const proposal=clinicalState.conflicts.find(c=>c.id===clinicalState.revising&&c.originalId===result?.id&&c.patientId===patientId);
    const fields=invalidating?'<p>El resultado saldrá de la lista habitual. Sus versiones seguirán disponibles.</p>'+clinicalText('Motivo de anulación · opcional','invalidationReason'):
      reportResultInputs(proposal?.draft||result||{})+(result?clinicalInput('Motivo de la corrección · opcional','correctionReason',result.correctionReason||''):'');
    return reportForm({patientId,record:result,reportId:report.id,action:invalidating?'result-invalidate':'result-edit',title:invalidating?'Anular resultado por error':result?'Editar resultado':'Añadir resultado',fields,back:path,submit:invalidating?'Anular por error':'Guardar resultado'});
  }
  return `${clinicalPendingNotice(patientId,reportSection)}<div class="clinical-section-head"><div><p class="clinical-eyebrow">${esc(report.name)} · Resultado</p><h2>${esc(result.name)}</h2></div><div class="head-actions">${result.invalid?badge('Anulado por error'):canEdit?link('Editar resultado',path+'/editar','button'):badge('Solo lectura')}</div></div>
    <dl class="clinical-facts">${reportResultFacts(result)}</dl><div class="detail-actions">${link('Volver a resultados',base,'button quiet')}${link('Ver versiones',path+'/historia','button quiet')}${canEdit?link('Anular por error',path+'/anular','button quiet'):''}</div>`;
}
function reportResultInputs(result,prefix=''){
  const kind=result.resultKind||'numeric';
  const decimal=(label,key)=>clinicalInput(label,prefix+key,result[key]??'','text','inputmode="decimal"');
  return `<div class="fields" data-result-fields>${clinicalInput('Nombre del resultado',prefix+'name',result.name||'','text','required')}
    ${clinicalSelect('Tipo de resultado',prefix+'resultKind',reportResultKinds,kind,'data-result-type')}
    <div class="two-fields" data-result-kind="numeric" ${kind==='numeric'?'':'hidden'}>${decimal('Valor','value')}${clinicalInput('Unidad',prefix+'unit',result.unit||'')}</div>
    <div data-result-kind="text" ${kind==='text'?'':'hidden'}>${clinicalText('Resultado textual',prefix+'textValue',result.textValue||'')}</div>
    <div class="two-fields">${decimal('Límite inferior · opcional','referenceLow')}${decimal('Límite superior · opcional','referenceHigh')}</div>
    ${clinicalInput('Referencia textual · opcional',prefix+'referenceText',result.referenceText||'')}<p class="field-help">Transcribe la referencia del informe como límites o como texto.</p></div>`;
}
function reportResultValues(values,prefix=''){
  const read=key=>values[prefix+key]?.trim()||null;
  const decimal=key=>read(key)?.replace(',','.')||null;
  const name=read('name'),resultKind=read('resultKind'),numeric=resultKind==='numeric';
  if(!name||!Object.hasOwn(reportResultKinds,resultKind))return {error:'Escribe el nombre y el tipo de resultado.'};
  const value=numeric?decimal('value'):null,unit=numeric?read('unit'):null,textValue=numeric?null:read('textValue');
  if(numeric&&(!value||!unit))return {error:'El resultado numérico requiere valor y unidad.'};
  if(!numeric&&!textValue)return {error:'Escribe el resultado textual.'};
  const referenceLow=decimal('referenceLow'),referenceHigh=decimal('referenceHigh'),referenceText=read('referenceText');
  if([value,referenceLow,referenceHigh].some(n=>n&&(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(n)||!Number.isFinite(Number(n)))))return {error:'Revisa los valores numéricos.'};
  if(referenceText&&(referenceLow||referenceHigh))return {error:'Usa límites o referencia textual para este resultado.'};
  if(referenceLow&&referenceHigh&&Number(referenceHigh)<Number(referenceLow))return {error:'El límite superior debe ser igual o mayor al inferior.'};
  return {fields:{name,resultKind,value,unit,textValue,referenceLow,referenceHigh,referenceText}};
}
function reportSaveResult(patientId,reportId,id,action,values,version){
  const report=reportById(patientId,reportId);
  const result=report&&id?reportChildren(report,'resultados',true).find(r=>r.id===id):null;
  if(!report||report.invalid||(id&&!result)||(!result&&action!=='result-edit'))return {error:'El resultado no está disponible en este informe.'};
  const blocked=reportWriteError(patientId,result);
  if(blocked)return {error:blocked};
  let fields;
  if(action==='result-invalidate')fields={invalid:true,invalidationReason:values.invalidationReason?.trim()||null};
  else {
    const validated=reportResultValues(values);
    if(validated.error)return validated;
    fields={...validated.fields,correctionReason:values.correctionReason?.trim()||null};
    if(result&&Object.entries(fields).every(([key,value])=>(result[key]??null)===value))return {error:'No hay cambios que guardar.'};
  }
  const draft=reportDraft(patientId,result,{...fields,reportId,reportPart:'resultados'});
  return {draft,error:clinicalStageDraft(draft,result,version,action==='result-invalidate'?'invalidate':'edit')};
}

function reportCorrectionRow(index,result){
  const prefix=`r${index}_`;
  return `<fieldset class="clinical-field-group" data-correction-row="${index}" data-result="${result?.id||''}" data-version="${result?.version||0}">
    <legend>${result?esc(result.name):'Nuevo resultado'}</legend>
    ${result?`<p class="muted small">Versión ${result.version} · ${esc(reportResultValue(result))}</p>${clinicalSelect('Qué hacer con este resultado',prefix+'decision',{keep:'Conservar',edit:'Editar en esta corrección',remove:'Omitir y anular'},'keep','data-correction-choice')}`:''}
    <fieldset class="clinical-field-group fields" data-correction-editor ${result?'hidden disabled':''}>${reportResultInputs(result||{},prefix)}</fieldset>
    ${result?'':`<button type="button" class="quiet" data-report-correction="remove">Quitar resultado nuevo</button>`}
  </fieldset>`;
}
function reportCorrection(report){
  const results=reportChildren(report,'resultados');
  const fields=clinicalText('Motivo de la corrección','correctionReason','','required')+
    '<p class="field-help">Revisa la lista completa. Conservar mantiene la versión actual, editar guarda otra versión y omitir anula el resultado. Puedes añadir resultados de la corrección.</p>'+
    `<div class="fields" id="report-correction-rows" data-next-index="${results.length}">${results.map((result,index)=>reportCorrectionRow(index,result)).join('')}</div>`+
    '<div><button type="button" data-report-correction="add">Añadir resultado a la corrección</button></div>';
  return reportForm({patientId:report.patientId,record:report,action:'report-correct',title:'Corregir informe',fields,back:reportRecordPath(report),submit:'Confirmar corrección'});
}
function reportCorrect(patientId,id,reason,rows,version){
  const report=reportById(patientId,id);
  if(!report)return {error:'El informe no está disponible.'};
  const blocked=reportWriteError(patientId,report);
  if(blocked)return {error:blocked};
  const correctionReason=reason?.trim();
  if(!correctionReason)return {error:'Escribe el motivo de la corrección.'};
  const active=new Map(reportChildren(report,'resultados').map(result=>[result.id,result]));
  const seen=new Set(),related=[];
  const counts={keep:0,edit:0,remove:0,add:0};
  for(const row of rows){
    const current=active.get(row.id);
    if(row.id&&(!current||seen.has(row.id)||current.version!==row.version))return {error:'Cambió la lista de resultados. Abre la corrección de nuevo para revisarla.'};
    if(row.id)seen.add(row.id);
    if(current&&row.decision==='keep'){counts.keep++;continue;}
    if(current&&row.decision==='remove'){
      related.push(reportDraft(patientId,current,{invalid:true,invalidationReason:correctionReason}));
      counts.remove++;
      continue;
    }
    if(row.decision!==(current?'edit':'add'))return {error:'Revisa la decisión para cada resultado.'};
    const validated=reportResultValues(row.values,row.prefix);
    if(validated.error)return {error:(current?current.name:'Resultado nuevo')+' · '+validated.error};
    if(current&&Object.entries(validated.fields).every(([key,value])=>(current[key]??null)===value)){counts.keep++;continue;}
    related.push(reportDraft(patientId,current,{...validated.fields,correctionReason,reportId:id,reportPart:'resultados'}));
    counts[current?'edit':'add']++;
  }
  if(seen.size!==active.size)return {error:'Revisa todos los resultados vigentes antes de corregir el informe.'};
  const correctionImpact=`Conservados: ${counts.keep} · Editados: ${counts.edit} · Anulados: ${counts.remove} · Añadidos: ${counts.add}`;
  const draft=reportDraft(patientId,report,{correctionReason,correctionImpact});
  return {draft,error:clinicalStageDraft(draft,report,version,'correction',related)};
}

function reportFileText(){return 'Nightingale\nArchivo de ejemplo. Datos ficticios.\n';}
function reportAttachmentFacts(file){
  return reportFacts([
    ['Archivo',file.fileName],['Tipo',file.contentType],['Tamaño',`${file.byteSize} bytes`],['Huella SHA-256',file.sha256],['Motivo de anulación',file.invalidationReason]
  ]);
}
function reportAttachmentState(report,file){
  if(!clinicalCanRead(reportSection)||!report||!file||file.invalid||file.reportId!==report.id||file.patientId!==report.patientId)return 'denied';
  if(state.scenario==='offline')return 'offline';
  if(state.scenario==='unavailable')return 'unavailable';
  return 'available';
}
function reportAttachmentPage(report,parts){
  const [id,operation]=parts,base=reportRecordPath(report)+'/adjuntos';
  const {patientId}=report;
  if(!id){
    const files=reportChildren(report,'adjuntos',true).filter(file=>!file.invalid||clinicalState.showInvalid||file.id===report.attachmentId);
    const rows=files.map(file=>`<a class="clinical-list-row" href="${href(reportRecordPath(file))}"><div><strong>${esc(file.fileName)}</strong><span class="small subtle">${file.byteSize} bytes · ${esc(file.contentType)}</span></div><div class="clinical-row-status">${badge(file.invalid?'Anulado por error':file.id===report.attachmentId?'Vinculado':'Guardado · por vincular')}</div>${icon('right')}</a>`).join('');
    return `${clinicalPendingNotice(patientId,reportSection)}<div class="clinical-section-head"><div><p class="clinical-eyebrow">${esc(report.name)}</p><h2>Adjuntos privados</h2></div>${clinicalCanWrite(reportSection)&&!report.invalid?link(icon('plus')+' Guardar adjunto de ejemplo',base+'/nuevo','button primary'):badge('Solo lectura')}</div>
      <div class="clinical-toolbar"><label class="check-line"><input type="checkbox" id="clinical-invalid" ${clinicalState.showInvalid?'checked':''}> Incluir anulados</label></div>
      ${rows?`<div class="clinical-list">${rows}</div>`:empty('Sin adjuntos disponibles','','','inbox')}
      <div class="detail-actions">${link('Volver al informe',reportRecordPath(report),'button quiet')}</div>`;
  }
  const file=id==='nuevo'?null:reportChildren(report,'adjuntos',true).find(f=>f.id===id);
  if(!file&&(id!=='nuevo'||operation))return empty('Adjunto no disponible','Consulta los adjuntos de este informe.',link('Volver a adjuntos',base,'button'),'info');
  const path=file?reportRecordPath(file):base;
  if(file&&operation==='historia')return clinicalVersionHistory(file,path,true);
  if(file&&operation==='contenido')return reportAttachmentContent(report,file,path);
  const writable=clinicalCanWrite(reportSection)&&!report.invalid&&!file?.invalid;
  const linked=file?.id===report.attachmentId;
  if(!file||operation==='vincular'||operation==='anular'){
    if(!writable||(operation==='vincular'&&linked))return reportReadOnly(path);
    if(clinicalState.pending?.patientId===patientId&&clinicalState.pending.section===reportSection)return clinicalPendingNotice(patientId,reportSection);
    return reportAttachmentForm(report,file,operation,path);
  }
  return `${clinicalPendingNotice(patientId,reportSection)}<div class="clinical-section-head"><div><p class="clinical-eyebrow">${esc(report.name)} · Adjuntos privados</p><h2>${esc(file.fileName)}</h2></div><div class="head-actions">${badge(file.invalid?'Anulado por error':linked?'Vinculado':'Guardado · por vincular')}${!file.invalid?link('Abrir archivo',path+'/contenido','button primary'):''}</div></div>
    <dl class="clinical-facts">${reportAttachmentFacts(file)}</dl>
    <div class="detail-actions">${link('Volver a adjuntos',base,'button quiet')}${link('Ver versiones',path+'/historia','button quiet')}${writable&&!linked?link('Vincular al informe',path+'/vincular','button'):''}${writable?link('Anular por error',path+'/anular','button quiet'):''}</div>`;
}
function reportAttachmentForm(report,file,operation,back){
  const args={patientId:report.patientId,reportId:report.id,back};
  if(operation==='anular'){
    const fields='<p>El contenido del archivo dejará de estar disponible. Se conservarán sus datos de registro.</p>'+clinicalText('Motivo de anulación','invalidationReason','','required');
    return reportForm({...args,record:file,action:'attachment-invalidate',title:'Anular adjunto por error',fields,submit:'Anular por error'});
  }
  if(operation==='vincular'){
    const consequence=report.attachmentId?'El vínculo nuevo sustituye al adjunto actual. El archivo anterior conserva su historia.':'El informe mostrará este archivo como su adjunto vinculado.';
    const fields=`<p>${consequence}</p><input type="hidden" name="attachmentId" value="${esc(file.id)}"><dl class="clinical-facts">${reportAttachmentFacts(file)}</dl>`;
    return reportForm({...args,record:report,action:'attachment-link',title:'Vincular adjunto al informe',fields,submit:'Vincular archivo'});
  }
  const fields=`<dl class="clinical-facts">${reportAttachmentFacts(reportSampleFile)}</dl>`+
    clinicalSelect('Validación de ejemplo','fileScenario',{valid:'Archivo válido',size:'Tamaño distinto al declarado',hash:'Huella distinta a la declarada'},'valid')+
    '<p class="field-help">La muestra usa un archivo ficticio incluido en el prototipo. Después de guardarlo puedes vincularlo al informe.</p>';
  return reportForm({...args,action:'attachment-upload',title:'Guardar adjunto de ejemplo',fields,submit:'Guardar archivo'});
}
function reportAttachmentContent(report,file,path){
  const back=link('Volver al adjunto',path,'button quiet');
  const access=reportAttachmentState(report,file);
  if(access==='offline')return empty('Abrir el archivo requiere conexión','Puedes seguir consultando los datos del adjunto en este equipo.',back,'wifi');
  if(access==='unavailable')return empty('El archivo no está disponible ahora','Puedes volver al adjunto e intentarlo cuando se restablezca el servicio de ejemplo.',back,'inbox');
  if(access!=='available')return empty('Archivo no disponible','Consulta el informe con el acceso vigente.',back,'shield');
  return `<div class="clinical-section-head"><div><p class="clinical-eyebrow">Contenido privado de ejemplo</p><h2>${esc(file.fileName)}</h2></div><button type="button" class="primary" data-report-download="${file.id}" data-report-id="${report.id}" data-patient="${report.patientId}">Descargar ejemplo</button></div><pre class="report-file-preview">${esc(reportFileText())}</pre><div class="detail-actions">${back}</div>`;
}
async function reportSaveAttachment(patientId,reportId,id,action,values,version,form){
  const report=reportById(patientId,reportId);
  if(!report||report.invalid)return {error:'El informe no está disponible.'};
  const blocked=reportWriteError(patientId,report);
  if(blocked)return {error:blocked};
  if(action==='attachment-link'){
    const file=reportChildren(report,'adjuntos').find(f=>f.id===values.attachmentId);
    if(!file)return {error:'El adjunto no está disponible en este informe.'};
    if(report.attachmentId===file.id)return {error:'El archivo ya está vinculado.'};
    const draft=reportDraft(patientId,report,{attachmentId:file.id});
    return {draft,error:clinicalStageDraft(draft,report,version,'attachment-link'),destination:reportRecordPath(file)};
  }
  if(action==='attachment-invalidate'){
    const file=reportChildren(report,'adjuntos',true).find(f=>f.id===id);
    const invalidationReason=values.invalidationReason?.trim();
    if(!file||file.invalid)return {error:'El adjunto no está disponible para anular.'};
    if(!invalidationReason)return {error:'Escribe el motivo de la anulación.'};
    const draft=reportDraft(patientId,file,{invalid:true,invalidationReason});
    return {draft,error:clinicalStageDraft(draft,file,version,'invalidate')};
  }
  if(action!=='attachment-upload'||!['valid','size','hash'].includes(values.fileScenario))return {error:'Selecciona un archivo de ejemplo.'};
  const bytes=Uint8Array.from(reportFileText(),character=>character.charCodeAt(0));
  const metadata={...reportSampleFile};
  if(values.fileScenario==='size')metadata.byteSize++;
  if(values.fileScenario==='hash')metadata.sha256='0'.repeat(64);
  if(metadata.byteSize!==bytes.length)return {error:'El tamaño del archivo no coincide con el declarado.'};
  const digest=await crypto.subtle.digest('SHA-256',bytes);
  const hash=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
  if(hash!==metadata.sha256)return {error:'La huella del archivo no coincide con la declarada.'};
  if(form&&!form.isConnected)return {error:'La edición del adjunto se cerró.'};
  const current=reportById(patientId,reportId);
  if(!current)return {error:'El informe no está disponible.'};
  const currentError=reportWriteError(patientId,current);
  if(currentError)return {error:currentError};
  const draft=reportDraft(patientId,null,{...metadata,name:metadata.fileName,reportId,reportPart:'adjuntos'});
  return {draft,error:clinicalStageDraft(draft,null,0,'upload')};
}

document.addEventListener('change',event=>{
  const target=event.target;
  const resultFields=target.closest('[data-result-type]')?.closest('[data-result-fields]');
  if(resultFields)for(const group of resultFields.querySelectorAll('[data-result-kind]'))group.hidden=group.dataset.resultKind!==target.value;
  const correctionChoice=target.closest('[data-correction-choice]');
  if(correctionChoice){
    const editor=correctionChoice.closest('[data-correction-row]').querySelector('[data-correction-editor]');
    editor.hidden=editor.disabled=target.value!=='edit';
  }
});
document.addEventListener('click',event=>{
  const download=event.target.closest('[data-report-download]');
  if(download){
    const {patient:patientId,reportId,reportDownload:id}=download.dataset;
    const report=reportById(patientId,reportId);
    const file=report&&reportChildren(report,'adjuntos').find(record=>record.id===id);
    if(reportAttachmentState(report,file)!=='available')return toast('El archivo ya no está disponible con el acceso actual.');
    const url=URL.createObjectURL(new Blob([reportFileText()],{type:file.contentType}));
    const anchor=document.createElement('a');
    anchor.href=url;anchor.download=file.fileName;anchor.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
    return;
  }
  const control=event.target.closest('[data-report-correction]');
  if(!control)return;
  const form=control.closest('#report-form');
  if(!form)return;
  form.dataset.dirty='true';
  if(control.dataset.reportCorrection==='remove'){
    control.closest('[data-correction-row]').remove();
    form.querySelector('[data-report-correction="add"]').focus();
    return;
  }
  const rows=form.querySelector('#report-correction-rows');
  const index=Number(rows.dataset.nextIndex);
  rows.dataset.nextIndex=String(index+1);
  rows.insertAdjacentHTML('beforeend',reportCorrectionRow(index));
  rows.lastElementChild.querySelector('input').focus();
});

document.addEventListener('input',event=>{
  const form=event.target.closest('#report-form');
  if(form)form.dataset.dirty='true';
});
document.addEventListener('submit',async event=>{
  const form=event.target;
  if(form.id!=='report-form')return;
  event.preventDefault();event.stopImmediatePropagation();
  const {patient:patientId,report:reportId,record,version,reportAction}=form.dataset;
  const values=formValues(form),expected=Number(version);
  let outcome;
  if(reportAction==='report-correct'){
    const rows=Array.from(form.querySelectorAll('[data-correction-row]'),row=>{
      const prefix=`r${row.dataset.correctionRow}_`;
      return {id:row.dataset.result,version:Number(row.dataset.version),decision:values[prefix+'decision']||'add',values,prefix};
    });
    outcome=reportCorrect(patientId,record,values.correctionReason,rows,expected);
  }else if(reportAction.startsWith('attachment-')){
    if(form.dataset.busy)return;
    form.dataset.busy='true';
    form.dataset.dirty='true';
    try{outcome=await reportSaveAttachment(patientId,reportId,record,reportAction,values,expected,form);}
    catch{outcome={error:'No pudimos verificar el archivo en este navegador.'};}
    finally{delete form.dataset.busy;}
    if(!form.isConnected)return;
  }else if(reportId)outcome=reportSaveResult(patientId,reportId,record,reportAction,values,expected);
  else outcome=reportSave(patientId,record,values,expected);
  if(outcome.error)return clinicalFormError(form,outcome.error);
  form.removeAttribute('data-dirty');
  const pending=clinicalState.pending?.draft.id===outcome.draft.id;
  let destination=reportPath(patientId);
  if(reportId)destination=outcome.destination||(pending&&!record?reportPath(patientId,reportId+'/'+outcome.draft.reportPart):reportRecordPath(outcome.draft));
  else if(reportAction==='report-correct'||(!pending&&!reportMatchesFilter(outcome.draft)))destination=reportRecordPath(outcome.draft);
  go(destination);
  toast(pending?'Resultado por comprobar. Se conserva la misma intención.':reportAction==='attachment-upload'?'Archivo guardado en el ejemplo. Falta vincularlo.':'Cambios guardados en el ejemplo.');
});
