'use strict';

const clinicalSeriesKinds=Object.fromEntries(Object.entries(clinicalMeasures).map(([kind,[label]])=>[kind,label]));
const clinicalGrowthIndicators={weight_for_age:'Peso para la edad',length_height_for_age:'Longitud o talla para la edad',weight_for_length:'Peso para la longitud o talla',bmi_for_age:'IMC para la edad'};
const clinicalAnalysisViews={series:{label:'Series',title:'Series de mediciones',selector:'Tipo de medición',initial:'weight',options:clinicalSeriesKinds},crecimiento:{label:'Crecimiento',title:'Crecimiento individual',selector:'Indicador',initial:'weight_for_age',options:clinicalGrowthIndicators}};
const growthExampleReference={version:'who2006-lms-fixture-20261118',rows:{0:[0.3487,3.3464,0.14602],5:[0.1395,7.5105,0.11080]}};
const clinicalChartNumber=new Intl.NumberFormat('es-VE',{maximumFractionDigits:4});
const clinicalChartDate=new Intl.DateTimeFormat('es-VE',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
let clinicalAnalyticsMode='ready';

function clinicalMeasurementPath(patientId,view='',key=''){
  return clinicalPath(patientId,'mediciones'+(view?'/'+view+'/'+key:''));
}
function clinicalMeasurementTabs(patientId,view='',key=''){
  const views=Object.entries(clinicalAnalysisViews).map(([slug,definition])=>[definition.label,clinicalMeasurementPath(patientId,slug,slug===view?key:definition.initial)]);
  return tabs([['Tomas locales',clinicalMeasurementPath(patientId)],...views],clinicalMeasurementPath(patientId,view,key));
}
function clinicalAnalysisOrigin(patientId){
  const origin=new URLSearchParams(location.hash.split('?')[1]||'').get('consulta');
  const [view,key,extra]=(origin||'').split('/');
  if(!Object.hasOwn(clinicalAnalysisViews,view)||!Object.hasOwn(clinicalAnalysisViews[view].options,key)||extra!==undefined)return null;
  return {path:clinicalMeasurementPath(patientId,view,key),query:'?consulta='+origin};
}
function clinicalAnalysisSource(patientId,point,view,key){
  const detail=clinicalPath(patientId,'mediciones/'+point.sourceMeasurementId)+'?consulta='+view+'/'+key;
  return `${link('Ver toma',detail)}<span class="block small subtle">Versión ${point.sourceVersion}</span>`;
}
function clinicalSeriesPoints(patientId,kind){
  const unit=clinicalMeasures[kind][1];
  const present=value=>value==null||value===''?null:String(value);
  return clinicalRows(patientId,'measurements').filter(record=>record.kind===kind).map(record=>({
    measuredAt:record.date.slice(0,10),measurementKind:kind,unit,value:present(record.value),
    systolicValue:present(record.systolic),diastolicValue:present(record.diastolic),
    sourceMeasurementId:record.id,sourceVersion:record.version
  })).sort((a,b)=>a.measuredAt.localeCompare(b.measuredAt)||a.sourceMeasurementId.localeCompare(b.sourceMeasurementId));
}
function clinicalGrowthExampleResponse(patientId,indicator){
  const response={patientId,indicator,referenceVersion:null,points:[]};
  if(indicator!=='weight_for_age')return response;
  const birthDate=getPatient(patientId).birthDate;
  // The mock service reads the reference inputs privately, as the API does under the measurements permission.
  const sex=clinicalRecords.find(record=>record.patientId===patientId&&record.section==='clinicalProfile'&&!record.invalid)?.sexAtBirth;
  for(const measurement of clinicalSeriesPoints(patientId,'weight')){
    const {measuredAt,value,sourceMeasurementId,sourceVersion}=measurement;
    if(value==null)continue;
    const ageKnown=birthDate&&measuredAt>=birthDate;
    const months=ageKnown?(Number(measuredAt.slice(0,4))-Number(birthDate.slice(0,4)))*12+
      Number(measuredAt.slice(5,7))-Number(birthDate.slice(5,7))-(measuredAt.slice(8,10)<birthDate.slice(8,10)?1:0):0;
    const point={measuredAt,value,ageMonths:months,sourceMeasurementId,sourceVersion,zScore:null,limitExplanation:null};
    const row=sex==='male'?growthExampleReference.rows[months]:null;
    if(!ageKnown||!['male','female'].includes(sex))point.limitExplanation='Falta un dato válido de nacimiento o sexo al nacer para aplicar la referencia.';
    else if(months>60)point.limitExplanation='Edad fuera del rango publicado de 0 a 60 meses para esta referencia.';
    else if(!row)point.limitExplanation='La referencia de ejemplo no cubre esta edad. La tabla completa de la OMS queda pendiente.';
    else {
      const [lambda,median,sigma]=row;
      point.zScore=String(((Number(value)/median)**lambda-1)/lambda/sigma);
      response.referenceVersion=growthExampleReference.version;
    }
    response.points.push(point);
  }
  return response;
}
function clinicalAnalysisTable(caption,columns,rows){
  return `<div class="table-wrap clinical-analysis-table" tabindex="0" role="region" aria-label="${esc(caption)}">
    <table class="data-table"><caption class="sr-only">${esc(caption)}</caption><thead><tr>${columns.map(label=>`<th scope="col">${esc(label)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(row=>`<tr>${row.map(cell=>`<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
function clinicalAnalysisChart(unit,points,tracks){
  const values=points.flatMap(point=>tracks.map(([key])=>point[key])).filter(value=>value!=null).map(Number);
  if(!values.length)return '';
  const min=Math.min(...values),max=Math.max(...values);
  const interval=Math.max((max-min||Math.max(Math.abs(min)/5,1))/4,0.0001);
  const scale=10**Math.floor(Math.log10(interval));
  const step=[1,2,2.5,5,10].map(factor=>factor*scale).find(candidate=>candidate>=interval)||10*scale;
  const low=Math.max(0,Math.floor((min===max?min-step:min)/step)),high=Math.ceil((min===max?max+step:max)/step);
  const plot={left:70,right:495,top:18,bottom:173};
  const days=points.map(point=>Date.parse(point.measuredAt+'T00:00:00Z'));
  const first=days[0],last=days.at(-1);
  const x=day=>first===last?(plot.left+plot.right)/2:plot.left+(plot.right-plot.left)*(day-first)/(last-first);
  const y=value=>plot.bottom-(plot.bottom-plot.top)*(value/step-low)/(high-low);
  const ticks=Array.from({length:high-low+1},(_,index)=>(low+index)*step);
  const grid=ticks.map(tick=>`<line class="analysis-grid-line" x1="${plot.left}" x2="${plot.right}" y1="${y(tick)}" y2="${y(tick)}"/><text x="${plot.left-10}" y="${y(tick)}" dy=".35em" text-anchor="end">${clinicalChartNumber.format(tick)}</text>`).join('');
  const paths=tracks.map(([key],index)=>{
    let previous=null;
    const marks=points.map((point,position)=>{
      const value=point[key];
      if(value==null){previous=null;return '';}
      const cx=x(days[position]),cy=y(Number(value));
      const line=previous?`<line class="analysis-trace" x1="${previous.x}" y1="${previous.y}" x2="${cx}" y2="${cy}"/>`:'';
      previous={x:cx,y:cy};
      const mark=index===0?`<circle class="analysis-point" cx="${cx}" cy="${cy}" r="4"/>`:`<rect class="analysis-point" x="${cx-4}" y="${cy-4}" width="8" height="8"/>`;
      return line+mark;
    }).join('');
    return `<g class="analysis-track analysis-track-${index+1}" data-track="${key}">${marks}</g>`;
  }).join('');
  const dates=first===last?`<text x="${x(first)}" y="199" text-anchor="middle">${esc(clinicalChartDate.format(first))}</text>`:
    `<text x="${plot.left}" y="199">${esc(clinicalChartDate.format(first))}</text><text x="${plot.right}" y="199" text-anchor="end">${esc(clinicalChartDate.format(last))}</text>`;
  const legend=tracks.map(([,label],index)=>`<li class="analysis-track-${index+1}"><span></span>${esc(label)}</li>`).join('');
  return `<figure class="clinical-analysis-chart">
    <figcaption><span>${esc(unit)}</span><ul>${legend}</ul></figcaption>
    <div class="analysis-plot" tabindex="0" role="region" aria-label="Gráfico de las tomas. Los valores también están en la tabla."><svg viewBox="0 0 520 214" aria-hidden="true" focusable="false">${grid}${paths}${dates}</svg></div></figure>`;
}
function clinicalAnalysisPage(patientId,view,key){
  const {title,selector:label,options,initial}=clinicalAnalysisViews[view];
  const active=Object.hasOwn(options,key)?key:initial;
  const selector=clinicalSelect(label,'analysisFilter',options,active,`id="clinical-analysis-filter" data-patient="${patientId}" data-view="${view}"`);
  const shape=`<div class="clinical-section-head"><div><h2>${title}</h2><p>Consulta en línea · datos de ejemplo</p></div></div>
    ${clinicalMeasurementTabs(patientId,view,active)}<div class="clinical-analysis-filter">${selector}</div>`;
  const local=link('Volver a las tomas locales',clinicalMeasurementPath(patientId),'button');
  const subject=view==='series'?'la serie':'el crecimiento';
  if(state.scenario==='offline')return shape+empty('Conéctate para consultar '+subject,'Las tomas disponibles en el equipo se pueden abrir desde Mediciones.',local,'wifi');
  if(state.scenario==='unavailable')return shape+empty('Servicio de consulta no disponible','Las tomas disponibles en el equipo siguen en Mediciones.',local,'info');
  if(clinicalAnalyticsMode==='loading')return shape+`<div class="clinical-loading" role="status"><div></div><div></div><div></div><p>Cargando ${subject}…</p></div>`;
  if(clinicalAnalyticsMode==='error')return shape+empty('No pudimos consultar '+subject,'Puedes volver a consultar o revisar las tomas de este equipo.',clinicalButton('Volver a consultar','retry-analysis','button primary')+local,'info');
  return shape+(view==='series'?clinicalSeriesContent(patientId,active):clinicalGrowthContent(patientId,active));
}
function clinicalSeriesContent(patientId,active){
  const points=clinicalSeriesPoints(patientId,active);
  if(!points.length)return empty('Sin tomas para este tipo','Prueba con otro tipo de medición.','','chart');
  const [name,unit]=clinicalMeasures[active];
  const tracks=active==='blood_pressure'?[['systolicValue','Sistólica'],['diastolicValue','Diastólica']]:[['value',name]];
  const columns=['Fecha de la toma',...tracks.map(([,label])=>label+' · '+unit),'Procedencia'];
  const rows=points.map(point=>[esc(clinicalDate(point.measuredAt)),...tracks.map(([field])=>esc(point[field]??'Sin dato')),clinicalAnalysisSource(patientId,point,'series',active)]);
  return clinicalAnalysisChart(unit,points,tracks)+clinicalAnalysisTable(name+' por fecha de toma',columns,rows);
}
function clinicalGrowthContent(patientId,indicator){
  const {points,referenceVersion}=clinicalGrowthExampleResponse(patientId,indicator);
  if(!points.length)return empty('Sin datos para este indicador',indicator==='weight_for_age'?'La consulta no devolvió tomas de peso.':'El ejemplo de la API solo devuelve tomas para Peso para la edad.','','chart');
  const title=clinicalGrowthIndicators[indicator],unit=clinicalMeasures.weight[1];
  const birthDate=getPatient(patientId).birthDate;
  const reference=referenceVersion
    ?`<p class="clinical-growth-reference"><strong>Versión de referencia</strong> <span>${esc(referenceVersion)}</span></p>`
    :notice('Referencia no disponible','La tabla conserva los valores de las tomas y explica el límite.');
  const columns=['Fecha de la toma','Edad en meses','Valor · '+unit,'Puntuación z','Límite de la referencia','Procedencia'];
  const rows=points.map(point=>[
    esc(clinicalDate(point.measuredAt)),birthDate&&point.measuredAt>=birthDate?String(point.ageMonths):'Sin dato',
    esc(point.value),point.zScore==null?'Sin referencia':esc(clinicalChartNumber.format(Number(point.zScore))),
    esc(point.limitExplanation||'—'),clinicalAnalysisSource(patientId,point,'crecimiento',indicator)
  ]);
  return reference+clinicalAnalysisChart(unit,points,[['value',title]])+clinicalAnalysisTable(title+' por fecha de toma',columns,rows);
}

document.addEventListener('change',event=>{
  const select=event.target;
  if(select.id==='clinical-analysis-filter')go(clinicalMeasurementPath(select.dataset.patient,select.dataset.view,select.value));
});
document.addEventListener('click',event=>{
  if(!event.target.closest('[data-clinical="retry-analysis"]'))return;
  clinicalAnalyticsMode='ready';
  render();
  focusClinicalHeading();
});
