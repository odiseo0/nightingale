'use strict';

const specialtySection='specialtyTemplates';
const specialtyTemplateRoot='configuracion/plantillas-especialidad';
const specialtyKinds={text:'Texto',number:'Número',boolean:'Sí o no',date_partial:'Fecha parcial'};
const specialtyValueKeys={text:'valueText',number:'valueNumber',boolean:'valueBoolean',date_partial:'valueDate'};
const specialtyTemplateSeed={
  id:'template-1',name:'Registro odontológico inicial',specialty:'dentistry',templateStatus:'active',version:1,changedAt:'2026-10-15T09:00',
  changeNote:'Versión de ejemplo para la consulta.',fields:[
    {fieldKey:'motivo',label:'Motivo registrado',fieldKind:'text',required:true,options:null,displayOrder:1},
    {fieldKey:'material',label:'Material comunicado',fieldKind:'text',required:false,options:'Resina|Otro',displayOrder:2},
    {fieldKey:'seguimiento',label:'Seguimiento acordado',fieldKind:'boolean',required:false,options:null,displayOrder:3},
    {fieldKey:'fecha',label:'Fecha conocida',fieldKind:'date_partial',required:false,options:null,displayOrder:4},
    {fieldKey:'conteo',label:'Cantidad registrada',fieldKind:'number',required:false,options:null,displayOrder:5}
  ]
};
const specialtyTemplates=[{...specialtyTemplateSeed,history:[specialtyTemplateSeed]}];
let specialtyTemplateIntent=null;
const specialtyTemplateConflictError='Cambió la versión de la plantilla. Tus campos se conservan.';

const specialtyRecordSeed={id:'specialty-1',name:specialtyTemplateSeed.name,templateId:'template-1',templateVersion:1,patientId:'p1',encounterId:'encounter-1',section:specialtySection,
  date:'2026-10-15T09:10',recordedAt:'2026-10-15T09:10',version:1,local:false,invalid:false,values:[
    {fieldKey:'motivo',valueText:'Registro de ejemplo aportado en consulta.'},{fieldKey:'material',valueText:'Resina'},
    {fieldKey:'seguimiento',valueBoolean:false},{fieldKey:'fecha',valueDate:'2026-10'},{fieldKey:'conteo',valueNumber:'0'}
  ]};
clinicalRecords.push({...specialtyRecordSeed,history:[specialtyRecordSeed]});

function specialtyTemplatePath(id='',operation=''){
  return specialtyTemplateRoot+(id?'/'+id:'')+(operation?'/'+operation:'');
}
function specialtyTemplateById(id){return specialtyTemplates.find(template=>template.id===id);}
function specialtyTemplateVersion(id,version){return specialtyTemplateById(id)?.history.find(item=>item.version===version);}
function specialtyStatus(template){return template.templateStatus==='retired'?'Retirada':'Activa';}
function specialtyFact(label,value){return `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`;}
function specialtyTemplatePage(parts){
  const [id,operation]=parts;
  if(!clinicalCanRead(specialtySection))return empty('No tienes acceso a las plantillas','Puedes volver a la configuración autorizada.',link('Volver a Configuración','configuracion/cuenta','button'),'shield');
  if(clinicalState.mode==='loading')return '<p role="status">Cargando plantillas…</p>';
  if(clinicalState.mode==='not-downloaded'||clinicalState.mode==='error'){
    const missing=clinicalState.mode==='not-downloaded';
    return empty(missing?'Plantillas aún no descargadas':'No pudimos leer las plantillas',missing?'Conéctate para obtener los datos de ejemplo.':'Puedes volver a intentar la consulta.',clinicalButton(missing?'Obtener datos':'Volver a cargar',missing?'load':'retry','button'),'inbox');
  }
  if(!id)return specialtyTemplateList();
  const template=id==='nueva'?null:specialtyTemplateById(id);
  if(!template&&(id!=='nueva'||operation))return empty('Plantilla no disponible','Consulta las plantillas de esta cuenta.',link('Volver a plantillas',specialtyTemplateRoot,'button'),'info');
  const path=template?specialtyTemplatePath(id):specialtyTemplateRoot;
  if(template&&operation==='historia')return specialtyTemplateHistory(template);
  if(!template||operation==='editar'||operation==='retirar'){
    if(!clinicalCanWrite(specialtySection)||(operation==='retirar'&&template.templateStatus==='retired'))return empty('Edición no disponible','Puedes consultar la información autorizada.',link('Volver',path,'button'),'shield');
    if(specialtyTemplateIntent)return specialtyTemplateNotice();
    return specialtyTemplateEditor(template,operation);
  }
  return specialtyTemplateDetail(template);
}
function specialtyTemplateNotice(){
  if(!specialtyTemplateIntent||!clinicalCanWrite(specialtySection))return '';
  return notice('Publicación por comprobar','Se conserva el mismo cambio.',`<button type="button" data-specialty-template="check" data-operation="${specialtyTemplateIntent.operationId}">Comprobar resultado</button>`);
}
function specialtyTemplateList(){
  const rows=specialtyTemplates.map(template=>`<a class="clinical-list-row" href="${href(specialtyTemplatePath(template.id))}"><div><strong>${esc(template.name)}</strong><span class="small subtle">Odontología · Versión ${template.version}</span></div><div class="clinical-row-status">${badge(specialtyStatus(template))}</div>${icon('right')}</a>`).join('');
  return `${specialtyTemplateNotice()}<div class="clinical-section-head"><h2>Plantillas de especialidad</h2>${clinicalCanWrite(specialtySection)?link(icon('plus')+' Nueva plantilla',specialtyTemplatePath('nueva'),'button primary'):badge('Solo lectura')}</div><div class="clinical-list">${rows}</div>`;
}
function specialtyTemplateDetail(template){
  const path=specialtyTemplatePath(template.id),writable=clinicalCanWrite(specialtySection);
  return `${specialtyTemplateNotice()}<div class="clinical-section-head"><div><p class="clinical-eyebrow">Odontología · Versión ${template.version}</p><h2>${esc(template.name)}</h2></div><div class="head-actions">${badge(specialtyStatus(template))}${writable?link('Editar plantilla',path+'/editar','button primary'):badge('Solo lectura')}</div></div>
    ${template.changeNote?`<p class="muted">${esc(template.changeNote)}</p>`:''}${specialtyFieldList(template.fields)}
    <details class="clinical-version"><summary>Vista previa del formulario</summary>${specialtyPreview(template.fields)}</details>
    <div class="detail-actions">${link('Volver a plantillas',specialtyTemplateRoot,'button quiet')}${link('Ver versiones',path+'/historia','button quiet')}${writable&&template.templateStatus==='active'?link('Retirar plantilla',path+'/retirar','button quiet'):''}</div>`;
}
function specialtyFieldList(fields){
  return `<dl class="clinical-facts">${fields.map(field=>specialtyFact(field.displayOrder+'. '+field.label,`${specialtyKinds[field.fieldKind]} · ${field.required?'Obligatorio':'Opcional'}${field.options?' · '+field.options.split('|').join(', '):''}`)).join('')}</dl>`;
}
function specialtyTemplateHistory(template){
  const back=link('Volver a la plantilla',specialtyTemplatePath(template.id),'button quiet');
  if(['offline','unavailable'].includes(state.scenario))return empty('La historia completa necesita conexión','La plantilla disponible en este equipo sigue accesible.',back,'wifi');
  return `<div class="clinical-section-head"><div><h2>Versiones de la plantilla</h2><p>${esc(template.name)}</p></div>${back}</div>${template.history.slice().reverse().map(version=>`<details class="clinical-version"><summary><strong>Versión ${version.version}</strong><span>${specialtyStatus(version)} · ${esc(clinicalDate(version.changedAt))}</span></summary>${version.changeNote?`<p>${esc(version.changeNote)}</p>`:''}${specialtyFieldList(version.fields)}</details>`).join('')}`;
}
function specialtyForm({id,attributes,title,fields,submit,back}){
  return `<div class="clinical-section-head"><h2>${title}</h2></div><form id="${id}" class="clinical-form" ${attributes}><div class="fields">${fields}</div><div id="form-error" class="error" role="alert"></div><div class="form-actions"><button type="submit" class="primary">${submit}</button>${link('Cancelar',back,'button quiet')}</div></form>`;
}
function specialtyTemplateEditor(template,operation){
  const retiring=operation==='retirar';
  const fields=template?.fields||[{displayOrder:1,fieldKind:'text'}];
  const attributes=`data-record="${template?.id||''}" data-version="${template?.version||0}" data-specialty-action="${retiring?'retire':'publish'}"`;
  const edit=clinicalInput('Nombre de la plantilla','name',template?.name||'','text','required')+'<p class="field-help">Especialidad: Odontología.</p>'+
    (template?.templateStatus==='retired'?'<p class="field-help">La nueva versión conserva el estado Retirada.</p>':'')+
    clinicalText('Nota de cambios · opcional','changeNote',template?.changeNote||'')+
    `<div id="specialty-field-rows" class="fields" data-next-index="${fields.length}">${fields.map((field,index)=>specialtyFieldEditor(field,index)).join('')}</div>`+
    '<div><button type="button" data-specialty-template="add">Añadir campo</button></div><details class="clinical-version"><summary>Vista previa del formulario</summary><div id="specialty-template-preview">'+specialtyPreview(fields)+'</div></details>';
  return specialtyForm({id:'specialty-template-form',attributes,title:retiring?'Retirar plantilla':template?'Publicar nueva versión':'Nueva plantilla de especialidad',fields:retiring?'<p>La plantilla dejará de aparecer al crear registros. Los registros existentes conservarán sus campos y su versión.</p>':edit,submit:retiring?'Retirar plantilla':'Publicar plantilla',back:specialtyTemplatePath(template?.id)});
}
function specialtyFieldEditor(field,index){
  const prefix=`f${index}_`;
  return `<fieldset class="clinical-field-group" data-specialty-field="${index}"><legend>${esc(field.label||'Campo')}</legend><div class="fields">
    <div class="two-fields">${clinicalInput('Etiqueta',prefix+'label',field.label||'','text','required')}${clinicalInput('Clave',prefix+'fieldKey',field.fieldKey||'','text','required')}</div>
    <div class="two-fields">${clinicalSelect('Tipo de campo',prefix+'fieldKind',specialtyKinds,field.fieldKind)}${clinicalInput('Orden',prefix+'displayOrder',field.displayOrder,'number','required min="1" step="1"')}</div>
    ${clinicalInput('Opciones · separadas por |',prefix+'options',field.options||'')}<p class="field-help">En campos de sí o no, escribe true o false como valores.</p>
    <label class="check-line"><input type="checkbox" name="${prefix}required" value="true" ${field.required?'checked':''}> Obligatorio</label>
    <div><button type="button" class="quiet" data-specialty-template="remove">Quitar campo</button></div></div></fieldset>`;
}
function specialtyFieldsFromForm(form){
  const values=formValues(form);
  return Array.from(form.querySelectorAll('[data-specialty-field]'),row=>{
    const prefix=`f${row.dataset.specialtyField}_`;
    const field={};
    for(const key of ['fieldKey','label','fieldKind','options'])field[key]=values[prefix+key]?.trim()||null;
    return {...field,required:values[prefix+'required']==='true',displayOrder:Number(values[prefix+'displayOrder'])};
  });
}
function specialtyTyped(kind,raw){
  if(kind==='text')return raw;
  if(kind==='boolean')return raw==='true'?true:raw==='false'?false:null;
  if(kind==='date_partial')return clinicalValidDate(raw,true)?raw:null;
  const normalized=raw.replace(',','.');
  return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(normalized)&&Number.isFinite(Number(normalized))?normalized:null;
}
function specialtyFieldsError(fields){
  if(!fields.length)return 'Añade al menos un campo.';
  if(new Set(fields.map(f=>f.fieldKey)).size!==fields.length)return 'Las claves de campo deben ser únicas.';
  if(new Set(fields.map(f=>f.displayOrder)).size!==fields.length)return 'El orden de campos debe ser único.';
  for(const field of fields){
    if(!field.fieldKey||field.fieldKey.includes('|')||!field.label||!Object.hasOwn(specialtyKinds,field.fieldKind)||!Number.isSafeInteger(field.displayOrder)||field.displayOrder<1)return 'Revisa etiqueta, clave, tipo y orden de cada campo.';
    if(field.options){
      const choices=field.options.split('|').map(value=>value.trim());
      if(choices.length<2||choices.some(value=>!value||specialtyTyped(field.fieldKind,value)===null))return 'Indica al menos dos opciones válidas para el tipo de campo.';
    }
  }
  return '';
}
function specialtyCaptureFields(fields,values=[]){
  return fields.map((field,index)=>{
    const saved=values.find(item=>item.fieldKey===field.fieldKey),value=saved?String(saved[specialtyValueKeys[field.fieldKind]]??''):'';
    const label=(field.label||'Campo sin etiqueta')+(field.required?'':' · opcional');
    const name=`value${index}`,required=field.required?'required':'';
    if(field.options||field.fieldKind==='boolean'){
      const options=field.options?Object.fromEntries(field.options.split('|').map(option=>{
        const key=option.trim();
        return [key,field.fieldKind==='boolean'?({true:'Sí',false:'No'}[key]||key):key];
      })):{true:'Sí',false:'No'};
      return `<label>${esc(label)}<select name="${name}" ${required}><option value="">${field.required?'Selecciona':'Sin registrar'}</option>${Object.entries(options).map(([key,text])=>`<option value="${esc(key)}" ${String(specialtyTyped(field.fieldKind,key))===value?'selected':''}>${esc(text)}</option>`).join('')}</select></label>`;
    }
    const attrs=field.fieldKind==='number'?' inputmode="decimal"':field.fieldKind==='date_partial'?' placeholder="AAAA, AAAA-MM o AAAA-MM-DD"':'';
    return clinicalInput(esc(label),name,value,'text',required+attrs);
  }).join('');
}
function specialtyPreview(fields){
  return `<fieldset class="clinical-field-group fields specialty-template-preview" disabled><legend>Campos en el registro</legend>${specialtyCaptureFields(fields.slice().sort((a,b)=>a.displayOrder-b.displayOrder))}</fieldset>`;
}
function specialtyTemplateSave(id,action,values,fields,expected){
  if(!clinicalCanWrite(specialtySection))return {error:'No tienes permiso para publicar esta plantilla.'};
  if(!['ready','conflict','unknown'].includes(clinicalState.mode))return {error:clinicalSaveError};
  if(specialtyTemplateIntent)return {error:'Comprueba el resultado de la publicación pendiente.'};
  const current=id?specialtyTemplateById(id):null;
  if(id&&!current)return {error:'La plantilla ya no está disponible.'};
  if(current&&(expected!==current.version||clinicalState.mode==='conflict'))return {error:specialtyTemplateConflictError};
  const retiring=action==='retire';
  if(retiring&&(!current||current.templateStatus==='retired'))return {error:'La plantilla ya no se puede retirar.'};
  const name=retiring?current.name:values.name?.trim();
  const error=retiring?'':specialtyFieldsError(fields);
  if(!name||error)return {error:error||'Escribe el nombre de la plantilla.'};
  const snapshot={id:current?.id||'template-'+crypto.randomUUID(),name,specialty:'dentistry',templateStatus:retiring?'retired':current?.templateStatus||'active',
    changeNote:retiring?current.changeNote:values.changeNote?.trim()||null,fields:structuredClone(retiring?current.fields:fields.slice().sort((a,b)=>a.displayOrder-b.displayOrder)),version:(current?.version||0)+1,changedAt:state.exampleNow};
  const draft={...snapshot,history:[...(current?.history||[]),snapshot]};
  if(clinicalState.mode==='unknown')specialtyTemplateIntent={draft,operationId:crypto.randomUUID()};
  else specialtyCommitTemplate(draft);
  return {draft};
}
function specialtyCommitTemplate(draft){
  const index=specialtyTemplates.findIndex(item=>item.id===draft.id);
  if(index<0)specialtyTemplates.push(draft);else specialtyTemplates[index]=draft;
}
function specialtyCompareTemplate(form,current){
  const retiring=form.dataset.specialtyAction==='retire';
  const name=retiring?current.name:formValues(form).name;
  const fields=retiring?current.fields:specialtyFieldsFromForm(form);
  dialog('Revisar cambio de plantilla',`<div class="clinical-comparison">
    <section><h3>Tu propuesta</h3><p>${esc(name)}${retiring?' · Retirada':''}</p>${specialtyFieldList(fields)}</section>
    <section><h3>Plantilla vigente</h3><p>${esc(current.name)} · Versión ${current.version}</p>${specialtyFieldList(current.fields)}</section></div>`,
    `<button type="button" class="primary" data-specialty-template="revise" data-version="${current.version}">Volver al editor</button>`);
}

function specialtyRecordPath(patientId,tail=''){return clinicalPath(patientId,'especialidad'+(tail?'/'+tail:''));}
function specialtyRecordFacts(record){
  const template=specialtyTemplateVersion(record.templateId,record.templateVersion);
  const typed=template?.fields.map(field=>{
    const value=record.values.find(item=>item.fieldKey===field.fieldKey)?.[specialtyValueKeys[field.fieldKind]];
    if(value==null)return '';
    const display=field.fieldKind==='boolean'?(value?'Sí':'No'):field.fieldKind==='date_partial'?clinicalDate(value):value;
    return specialtyFact(field.label,display);
  }).join('')||'';
  return specialtyFact('Versión de la plantilla',record.templateVersion)+specialtyFact('Fecha de registro',clinicalDate(record.recordedAt))+typed+
    (record.correctionReason?specialtyFact('Motivo de la corrección',record.correctionReason):'')+(record.invalidationReason?specialtyFact('Motivo de anulación',record.invalidationReason):'');
}
function specialtyRecordPage(patientId,parts){
  const [id,operation,templateId]=parts,base=specialtyRecordPath(patientId);
  if(!id)return specialtyRecordList(patientId);
  if(id==='nuevo'){
    if(!clinicalCanWrite(specialtySection))return specialtyRecordReadOnly(base);
    if(clinicalState.pending?.patientId===patientId&&clinicalState.pending.section===specialtySection)return clinicalPendingNotice(patientId,specialtySection);
    if(!operation)return specialtyChooseTemplate(patientId);
    const template=operation==='plantilla'&&specialtyTemplateById(templateId);
    if(!template||template.templateStatus!=='active')return empty('Plantilla no disponible','Elige una plantilla activa de la consulta.',link('Volver a plantillas',base+'/nuevo','button'),'info');
    return specialtyRecordEditor(patientId,null,template);
  }
  const record=clinicalRecordById(patientId,specialtySection,id),path=base+'/'+id;
  if(!record?.templateId)return empty('Registro no disponible','Consulta los registros de este paciente.',link('Volver a registros',base,'button'),'info');
  if(operation==='historia')return clinicalVersionHistory(record,path);
  if(operation==='editar'||operation==='anular'){
    if(!clinicalCanWrite(specialtySection)||record.invalid)return specialtyRecordReadOnly(path);
    if(clinicalState.pending?.patientId===patientId&&clinicalState.pending.section===specialtySection)return clinicalPendingNotice(patientId,specialtySection);
    const template=specialtyTemplateVersion(record.templateId,record.templateVersion);
    if(!template&&operation==='editar')return empty('Versión de plantilla no disponible','Vuelve al registro para consultar los datos disponibles.',link('Volver al registro',path,'button'),'info');
    return specialtyRecordEditor(patientId,record,template,operation==='anular');
  }
  return specialtyRecordDetail(record);
}
function specialtyRecordReadOnly(path){return empty('Edición no disponible','Puedes consultar los registros autorizados.',link('Volver',path,'button'),'shield');}
function specialtyRecordList(patientId){
  const records=clinicalRows(patientId,specialtySection,clinicalState.showInvalid).filter(record=>record.templateId&&record.name.toLocaleLowerCase('es').includes(clinicalState.query.toLocaleLowerCase('es')));
  const rows=records.map(record=>`<a class="clinical-list-row" href="${href(specialtyRecordPath(patientId,record.id))}"><div><strong>${esc(record.name)}</strong><span class="small subtle">${esc(clinicalDate(record.recordedAt))} · Odontología</span></div><div class="clinical-row-status">${badge(record.invalid?'Anulado por error':'Plantilla v'+record.templateVersion)}</div>${icon('right')}</a>`).join('');
  return `${clinicalPendingNotice(patientId,specialtySection)}<div class="clinical-section-head"><h2>Registros de especialidad</h2>${clinicalCanWrite(specialtySection)?link(icon('plus')+' Nuevo registro',specialtyRecordPath(patientId,'nuevo'),'button primary'):badge('Solo lectura')}</div>
    <div class="clinical-toolbar"><label class="clinical-search">${icon('search')}<input type="search" id="clinical-search" aria-label="Buscar registros" placeholder="Buscar por plantilla…" value="${esc(clinicalState.query)}"></label><label class="check-line"><input id="clinical-invalid" type="checkbox" ${clinicalState.showInvalid?'checked':''}> Incluir anulados</label></div>
    ${rows?`<div class="clinical-list">${rows}</div>`:empty(clinicalState.query?'Sin coincidencias':'Sin registros de especialidad','','','grid')}`;
}
function specialtyChooseTemplate(patientId){
  const base=specialtyRecordPath(patientId);
  const templates=specialtyTemplates.filter(template=>template.templateStatus==='active');
  const rows=templates.map(template=>`<a class="clinical-list-row" href="${href(base+'/nuevo/plantilla/'+template.id)}"><div><strong>${esc(template.name)}</strong><span class="small subtle">Odontología · Versión ${template.version}</span></div>${icon('right')}</a>`).join('');
  return `<div class="clinical-section-head"><h2>Elige una plantilla</h2>${link('Volver a registros',base,'button quiet')}</div>${rows?`<div class="clinical-list">${rows}</div>`:empty('Sin plantillas activas','La consulta necesita una plantilla activa para registrar datos.',link('Ver plantillas',specialtyTemplateRoot,'button'),'grid')}`;
}
function specialtyRecordDetail(record){
  const base=specialtyRecordPath(record.patientId),path=base+'/'+record.id;
  const writable=clinicalCanWrite(specialtySection)&&!record.invalid;
  const encounter=record.encounterId&&clinicalRecordById(record.patientId,'encounters',record.encounterId);
  return `${clinicalPendingNotice(record.patientId,specialtySection)}<div class="clinical-section-head"><div><p class="clinical-eyebrow">Odontología</p><h2>${esc(record.name)}</h2></div><div class="head-actions">${record.invalid?badge('Anulado por error'):writable?link('Editar registro',path+'/editar','button primary'):badge('Solo lectura')}</div></div>
    <dl class="clinical-facts">${specialtyRecordFacts(record)}${encounter?`<div><dt>Atención vinculada</dt><dd>${link('Ver atención',clinicalPath(record.patientId,'atenciones/'+encounter.id))}</dd></div>`:''}</dl>
    <div class="detail-actions">${link('Volver a registros',base,'button quiet')}${link('Ver versiones',path+'/historia','button quiet')}${writable?link('Anular por error',path+'/anular','button quiet'):''}</div>`;
}
function specialtyRecordEditor(patientId,record,template,invalidating=false){
  const back=specialtyRecordPath(patientId,record?.id||'nuevo');
  const proposal=clinicalState.conflicts.find(c=>c.id===clinicalState.revising&&c.originalId===record?.id&&c.patientId===patientId);
  const value=proposal?.draft||record;
  const fields=invalidating?'<p>El registro saldrá de la lista habitual. Sus versiones seguirán disponibles.</p>'+clinicalText('Motivo de anulación','invalidationReason','','required'):
    `<p class="muted">${esc(template.name)} · Versión ${template.version}</p>`+clinicalInput('Fecha y hora del registro · opcional','recordedAt',value?.recordedAt||state.exampleNow,'datetime-local')+'<p class="field-help">Hora de Caracas.</p>'+
    (!record&&clinicalCanRead('encounters')?clinicalEncounterField(patientId):'')+specialtyCaptureFields(template.fields,value?.values);
  const attributes=`data-patient="${patientId}" data-record="${record?.id||''}" data-version="${record?.version||0}" data-template="${template?.id||''}" data-template-version="${template?.version||0}" data-specialty-action="${invalidating?'invalidate':'save'}"`;
  return specialtyForm({id:'specialty-record-form',attributes,title:invalidating?'Anular registro por error':record?'Editar registro de especialidad':'Registrar datos de especialidad',fields,submit:invalidating?'Anular por error':'Guardar registro',back});
}
function specialtyValidateValues(template,form){
  const values=[];
  for(const [index,field] of template.fields.entries()){
    const raw=form['value'+index]?.trim();
    if(!raw){
      if(field.required)return {error:`Completa «${field.label}».`};
      continue;
    }
    const value=specialtyTyped(field.fieldKind,raw);
    if(value===null)return {error:`Revisa el tipo de dato en «${field.label}».`};
    if(field.options&&!field.options.split('|').some(option=>specialtyTyped(field.fieldKind,option.trim())===value))return {error:`Selecciona una opción válida en «${field.label}».`};
    values.push({fieldKey:field.fieldKey,[specialtyValueKeys[field.fieldKind]]:value});
  }
  return {values};
}
function specialtyRecordSave(patientId,id,action,form,expected,templateId,templateVersion){
  if(!clinicalCanWrite(specialtySection))return {error:'No tienes permiso para cambiar este registro.'};
  if(!['ready','unknown','conflict'].includes(clinicalState.mode))return {error:clinicalSaveError};
  if(clinicalState.pending?.patientId===patientId&&clinicalState.pending.section===specialtySection)return {error:'Ya hay un resultado por comprobar.'};
  const current=id?clinicalRecordById(patientId,specialtySection,id):null;
  if(!state.patients.some(p=>p.id===patientId)||(id&&!current?.templateId)||current?.invalid)return {error:'El registro no está disponible para este paciente.'};
  let fields;
  if(action==='invalidate'){
    const invalidationReason=form.invalidationReason?.trim();
    if(!current||!invalidationReason)return {error:'Escribe el motivo de la anulación.'};
    fields={invalid:true,invalidationReason};
  }else {
    const template=current?specialtyTemplateVersion(current.templateId,current.templateVersion):specialtyTemplateById(templateId);
    if(!template||(!current&&(template.templateStatus!=='active'||template.version!==templateVersion)))return {error:'La plantilla cambió. Vuelve a elegir una versión disponible.'};
    const validated=specialtyValidateValues(template,form);
    if(validated.error)return validated;
    const recordedAt=form.recordedAt?.trim()||current?.recordedAt||state.exampleNow;
    if(!clinicalValidMoment(recordedAt))return {error:'Revisa la fecha y hora del registro. Hora de Caracas.'};
    const encounterId=current?current.encounterId:(form.encounterId||null);
    if(!current&&encounterId&&!clinicalRows(patientId,'encounters').some(entry=>entry.id===encounterId))return {error:'Selecciona una atención disponible de este paciente.'};
    fields={name:template.name,templateId:template.id,templateVersion:template.version,recordedAt,encounterId,values:validated.values,invalid:false};
  }
  const draft={...current,...fields,id:current?.id||'specialty-'+crypto.randomUUID(),section:specialtySection,patientId,date:fields.recordedAt||current?.recordedAt,changedAt:state.exampleNow,version:(current?.version||0)+1,local:true,history:current?structuredClone(current.history):[]};
  return {draft,error:clinicalStageDraft(draft,current,expected,action==='invalidate'?'invalidate':'edit')};
}

document.addEventListener('click',event=>{
  const control=event.target.closest('[data-specialty-template]');
  if(!control)return;
  const action=control.dataset.specialtyTemplate;
  if(action==='check'){
    if(!specialtyTemplateIntent||specialtyTemplateIntent.operationId!==control.dataset.operation||!clinicalCanWrite(specialtySection))return;
    if(['offline','unavailable'].includes(state.scenario))return toast('Comprueba el resultado cuando vuelva la conexión.');
    specialtyCommitTemplate(specialtyTemplateIntent.draft);specialtyTemplateIntent=null;clinicalState.mode='ready';render();focusClinicalHeading();toast('Resultado comprobado en el ejemplo.');return;
  }
  if(action==='revise'||action==='compare'){
    const form=document.getElementById('specialty-template-form');
    const current=form&&specialtyTemplateById(form.dataset.record);
    if(!current||!clinicalCanWrite(specialtySection))return;
    if(action==='compare'||Number(control.dataset.version)!==current.version)return specialtyCompareTemplate(form,current);
    form.dataset.version=String(current.version);clinicalState.mode='ready';
    closeDialog();form.querySelector('button[type=submit]').focus();return;
  }
  const form=control.closest('#specialty-template-form');
  if(!form)return;
  const container=form.querySelector('#specialty-field-rows');
  if(action==='remove'){
    control.closest('[data-specialty-field]').remove();
    form.querySelector('[data-specialty-template="add"]').focus();
  }else {
    const index=Number(container.dataset.nextIndex);
    const order=Math.max(0,...specialtyFieldsFromForm(form).map(f=>f.displayOrder||0))+1;
    container.dataset.nextIndex=String(index+1);
    container.insertAdjacentHTML('beforeend',specialtyFieldEditor({displayOrder:order,fieldKind:'text'},index));
    container.lastElementChild.querySelector('input').focus();
  }
  form.dataset.dirty='true';
  form.querySelector('#specialty-template-preview').innerHTML=specialtyPreview(specialtyFieldsFromForm(form));
});
document.addEventListener('input',event=>{
  const recordForm=event.target.closest('#specialty-record-form');
  if(recordForm){recordForm.dataset.dirty='true';return;}
  const form=event.target.closest('#specialty-template-form');
  if(!form)return;
  form.dataset.dirty='true';
  if(event.target.closest('[data-specialty-field]'))form.querySelector('#specialty-template-preview').innerHTML=specialtyPreview(specialtyFieldsFromForm(form));
});
document.addEventListener('submit',event=>{
  const form=event.target;
  if(form.id==='specialty-record-form'){
    event.preventDefault();event.stopImmediatePropagation();
    const {patient:patientId,record,version,specialtyAction,template,templateVersion}=form.dataset;
    const outcome=specialtyRecordSave(patientId,record,specialtyAction,formValues(form),Number(version),template,Number(templateVersion));
    if(outcome.error)return clinicalFormError(form,outcome.error);
    form.removeAttribute('data-dirty');
    const pending=clinicalState.pending?.draft.id===outcome.draft.id;
    go(specialtyRecordPath(patientId,!pending||record?outcome.draft.id:''));
    toast(pending?'Resultado por comprobar. Se conserva la misma intención.':'Registro guardado en el ejemplo.');return;
  }
  if(form.id!=='specialty-template-form')return;
  event.preventDefault();event.stopImmediatePropagation();
  const {record,version,specialtyAction}=form.dataset;
  const outcome=specialtyTemplateSave(record,specialtyAction,formValues(form),specialtyFieldsFromForm(form),Number(version));
  if(outcome.error===specialtyTemplateConflictError){
    errorMessage(outcome.error);
    form.querySelector('#form-error').insertAdjacentHTML('beforeend','<div class="clinical-error-action"><button type="button" data-specialty-template="compare">Comparar plantilla</button></div>');
    return;
  }
  if(outcome.error)return clinicalFormError(form,outcome.error);
  form.removeAttribute('data-dirty');
  go(specialtyTemplateIntent&&!record?specialtyTemplateRoot:specialtyTemplatePath(outcome.draft.id));
  toast(specialtyTemplateIntent?'Publicación por comprobar.':'Cambios guardados en el ejemplo.');
});
