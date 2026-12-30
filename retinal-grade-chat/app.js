'use strict';
(() => {
  const config=window.GRADE_DEMO_CONFIG;
  const $=id=>document.getElementById(id);
  const state={cases:[],caseId:'grade-2',connected:false,busy:false,controller:null,predictionId:null,uploading:false,previewURL:null,report:null,imported:false,provider:'local',previousQuestions:[],imageChat:false,visionOnly:false};
  const shortLabels=['No DR','Mild','Moderate','Severe','Proliferative'];
  const subLabels=['Grade 0','Grade 1','Grade 2','Grade 3','Grade 4'];
  const base=config.backendURL.replace(/\/$/,'');
  let lastDashboardReport;let currentAssets=[];let importSequence=0;
  function connection(message,mode='') {
    $('connection').className=`connection ${mode}`;
    $('connection').querySelector('span').textContent=message;
  }
  function controls() {
    const unavailable=state.imported||!state.connected||state.busy||state.uploading||(!state.predictionId);
    $('question').disabled=unavailable;
    $('upload-button').disabled=!state.connected||state.busy||state.uploading||!$('retinal-file').files.length;
    $('vision-upload').disabled=!state.imageChat||!state.connected||state.busy||state.uploading||!$('retinal-file').files.length;
    $('retinal-file').disabled=state.busy||state.uploading;
    $('send').disabled=unavailable||!$('question').value.trim();
    document.querySelectorAll('[data-question]').forEach(b=>b.disabled=unavailable);
    document.querySelectorAll('.grade-choice').forEach(b=>b.disabled=state.busy||state.uploading);
    $('thinking').hidden=!state.busy;
    $('assistant-provider').disabled=state.busy||state.uploading||state.imported;
    $('report-file').disabled=state.busy||state.uploading;
    if(state.imported){connection('Saved report · local viewer');$('retry').hidden=true;}
    $('screening-file').disabled=state.busy||state.uploading;
    $('upload-button').hidden=state.imported||!$('retinal-file').files.length;
    $('vision-upload').hidden=state.imported||!$('retinal-file').files.length;
    syncDashboard();
  }
  function message(role,text,reference=null,references=[],parts=null,documents=[]) {
    const article=document.createElement('article');article.className=`message ${role}`;
    const label=document.createElement('div');label.className='message-label';label.textContent=role==='user'?'You':role==='error'?'Connection update':state.imported?'Saved report / assistant':'Grade assistant';
    const body=document.createElement('div');body.className='message-text';body.textContent=text;
    if(Array.isArray(parts)&&parts.length<=12){body.replaceChildren();parts.forEach((part,index)=>{if(index)body.append(document.createTextNode('\n\n'));const text=String(part.text||'');let cursor=0;const cites=Array.isArray(part.citations)?part.citations.slice().sort((a,b)=>a.start-b.start):[];cites.forEach(c=>{try{const url=new URL(c.url);if(url.protocol!=='https:'||!Number.isInteger(c.start)||!Number.isInteger(c.end)||c.start<cursor||c.end<=c.start||c.end>text.length)return;body.append(document.createTextNode(text.slice(cursor,c.start)));const a=document.createElement('a');a.className='inline-citation';a.href=url.href;a.target='_blank';a.rel='noopener noreferrer';a.textContent=text.slice(c.start,c.end)||c.title;a.title=c.title||'';body.append(a);cursor=c.end;}catch(_){}});body.append(document.createTextNode(text.slice(cursor)));});}
    article.append(label,body);
    if(reference?.url) {
      try {
        const url=new URL(reference.url);
        if(url.protocol==='https:') {
          const a=document.createElement('a');a.href=url.href;a.target='_blank';a.rel='noopener noreferrer';a.textContent='Read the grading reference ↗';a.title=reference.title||'';article.append(a);
        }
      } catch (_) { /* Ignore malformed reference URLs. */ }
    }
    references.forEach(ref=>{try{const url=new URL(ref.url);if(url.protocol==='https:'){const a=document.createElement('a');a.href=url.href;a.target='_blank';a.rel='noopener noreferrer';a.textContent=ref.title;article.append(document.createElement('br'),a);}}catch(_){}});
    if(Array.isArray(documents)&&documents.length){const sources=document.createElement('p');sources.className='document-sources';sources.textContent='Document sources: '+documents.slice(0,10).map(String).join('; ');article.append(sources);}
    $('chat-log').append(article);$('chat-log').scrollTop=$('chat-log').scrollHeight;
    return article;
  }
  function choose(caseId) {
    if(state.busy||state.uploading)return;
    state.imported=false;state.predictionId=null;state.caseId=caseId;state.previousQuestions=[];
    $('question').placeholder='Ask about this grading result…';connection(state.connected?'Live model connected':'Backend unavailable',state.connected?'online':'offline');
    $('image-result').hidden=true;$('evidence-panel').hidden=true;state.report=null;
    document.querySelectorAll('.grade-choice').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.case===caseId)));
    const sample=state.cases.find(c=>c.id===caseId);
    $('probability').textContent=`${Math.round(100*sample.probabilities[sample.grade])}%`;
    document.querySelector('.profile').style.setProperty('--score',`${100*sample.probabilities[sample.grade]}%`);
    $('chat-log').replaceChildren();
    const welcome=message('assistant',`You’ve selected an illustrative grade ${sample.grade} context: ${sample.label.toLowerCase()}. Ask what the category means, how to interpret the model probability, or which inputs the grader used.\n\nThe example supplies the grading facts. The live language model helps plan the explanation.`);
    welcome.classList.add('welcome');$('question').value='';controls();
  }
  async function checkConnection() {
    state.connected=false;connection('Connecting…');$('retry').hidden=true;controls();
    const control=new AbortController();const timer=setTimeout(()=>control.abort(),20000);
    try {
      const endpoint=config.transport==='gradio'?'/gradio_api/info':'/health';
      const response=await fetch(base+endpoint,{signal:control.signal,cache:'no-store'});
      if(!response.ok)throw new Error('The model backend is starting or unavailable.');
      const data=await response.json();
      if(config.transport==='gradio'&&!data.named_endpoints?.['/explain'])throw new Error('The live explanation endpoint is not ready.');
      if(config.transport!=='gradio'&&!data.ready)throw new Error('The model is still loading.');
      const enabled=Boolean(data.providers?.openai?.available);$('openai-option').disabled=!enabled;$('openai-option').textContent=enabled?'OpenAI + cited search':'OpenAI + cited search (unavailable)';if(!enabled){state.provider='local';$('assistant-provider').value='local';}providerNote();
      state.imageChat=data.image_chat===true;state.connected=true;connection('Live model connected','online');
    } catch (_) {
      connection('Backend unavailable','offline');$('retry').hidden=false;
    } finally {clearTimeout(timer);controls();}
  }
  async function gradio(question,caseId,signal) {
    const response=await fetch(base+'/gradio_api/call/explain',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({data:[question,caseId]}),signal});
    if(!response.ok)throw new Error('The backend could not accept this request. It may be waking up or have reached its visitor quota.');
    const {event_id:eventId}=await response.json();
    if(typeof eventId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(eventId))throw new Error('The backend returned an invalid request identifier.');
    const events=await fetch(`${base}/gradio_api/call/explain/${eventId}`,{signal});
    if(!events.ok||!events.body)throw new Error('Unable to receive the model response.');
    const reader=events.body.getReader();const decoder=new TextDecoder();let buffer='';
    while(true) {
      const {value,done}=await reader.read();
      buffer+=decoder.decode(value||new Uint8Array(),{stream:!done}).replace(/\r\n/g,'\n');
      let boundary;
      while((boundary=buffer.indexOf('\n\n'))!==-1) {
        const block=buffer.slice(0,boundary);buffer=buffer.slice(boundary+2);
        const lines=block.split('\n');const event=lines.find(l=>l.startsWith('event:'))?.slice(6).trim();
        const payload=lines.filter(l=>l.startsWith('data:')).map(l=>l.slice(5).trimStart()).join('\n');
        if(event==='complete') {
          const result=JSON.parse(payload);return Array.isArray(result)?result[0]:result;
        }
        if(event==='error')throw new Error('The live model could not complete this request. The demo server may be busy or unavailable. Please retry later.');
      }
      if(done)throw new Error('The connection ended before the model returned an answer.');
    }
  }
  async function ask(question) {
    question=question.trim();if(!question||state.imported||state.busy||state.uploading||!state.connected||(!state.predictionId))return;
    state.busy=true;state.controller=new AbortController();controls();message('user',question);$('question').value='';
    const timer=setTimeout(()=>state.controller.abort(),600000);
    try {
      let result;
      if(config.transport==='gradio')result=await gradio(question,state.caseId,state.controller.signal);
      else {
        const response=await fetch(base+'/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...(state.predictionId?{question,prediction_id:state.predictionId}:{question,case_id:state.caseId}),provider:state.provider,previous_questions:state.previousQuestions.slice(-2)}),signal:state.controller.signal});
        if(!response.ok){const detail=await response.json().catch(()=>({}));throw new Error(detail.detail||'The live backend could not answer. Please retry shortly.');}
        result=await response.json();
      }
      if(result.live_llm!==true||typeof result.answer!=='string'||(state.predictionId?result.prediction_id!==state.predictionId||result.example_context!==false:result.case_id!==state.caseId))throw new Error('The backend response did not match the selected live example.');
      message('assistant',(result.image_provided_to_chat===true?'Unverified research interpretation of the uploaded image\n\n':'')+result.answer,result.reference,result.references||[],result.answer_parts,result.document_sources);state.previousQuestions.push(question);state.previousQuestions=state.previousQuestions.slice(-2);
    } catch(error) {
      message('error',error.name==='AbortError'?'This request timed out while waiting for the hosted model. You can retry; no saved answer has been substituted.':error.message);
    } finally {clearTimeout(timer);state.busy=false;state.controller=null;controls();$('question').focus();}
  }
  function providerNote(){ $('provider-note').textContent=state.provider==='openai'?'OpenAI mode sends your question and numeric grading context to OpenAI. Retinal photographs and patient records are not sent. Searches and answers use the server’s paid allowance.':'The local VLM receives your uploaded photograph and available report measurements. Images stay in server memory for up to 30 minutes. No paid model API is used.'; }
  $('assistant-provider').addEventListener('change',()=>{state.provider=$('assistant-provider').value;providerNote();});
  function mapLegend(asset) {
    const legend=document.createElement('div');legend.className='map-legend';
    const id=String(asset.id||'');
    if(id.startsWith('proxy_')&&asset.legend?.kind==='proxy'&&/^#[0-9a-f]{6}$/i.test(asset.legend.color)) {
      const title=document.createElement('span');title.className='legend-title';title.textContent=(asset.legend.color_name||'Channel colour')+' · weak proxy strength';
      const bar=document.createElement('span');bar.className='legend-bar';bar.style.background=`linear-gradient(to right,#fff,${asset.legend.color})`;
      const limits=document.createElement('span');limits.className='legend-limits';limits.textContent='0 · no tint                         1 · stronger proxy';legend.append(title,bar,limits);return legend;
    }
    if(id.startsWith('proxy_')) {legend.classList.add('legacy-map');legend.textContent='Legacy shared colour scale. New analyses use distinct channel colours; this saved image is preserved.';return legend;}
    if(id==='gradcam') {const title=document.createElement('span');title.className='legend-title';title.textContent='Relative model attention';const bar=document.createElement('span');bar.className='legend-bar gradcam-bar';const limits=document.createElement('span');limits.className='legend-limits';limits.textContent='Lower                                     Higher';legend.append(title,bar,limits);return legend;}
    return null;
  }
  function renderEvidence(evidence) {
    if(!evidence)return;
    $('evidence-panel').hidden=false;$('stream-summaries').replaceChildren();$('evidence-images').replaceChildren();$('evidence-tables').replaceChildren();$('evidence-references').replaceChildren();
    const descriptions={X1:'The vessel road map: centerlines, connections, endpoints and supplementary length in processed pixels.',X2:'Weak visual clues. A separate Grad-CAM shows model attention. These pictures do not confirm a lesion.',X3:'A learned numerical description from a lesion-trained encoder. It does not locate or count lesions.',X4:'72 vessel measurements, including width, density, bending and network complexity. No clinical normal/abnormal cutoffs are supplied.'};
    ['X1','X2','X3','X4'].forEach(stream=>{
      const card=document.createElement('article');card.className='stream-card';const title=document.createElement('h3');title.textContent=stream+' · '+evidence[stream].role;const text=document.createElement('p');text.textContent=descriptions[stream];card.append(title,text);$('stream-summaries').append(card);
      const details=document.createElement('details');details.className='evidence-details';const summary=document.createElement('summary');summary.textContent=stream+' · Full measured values and definitions';details.append(summary);
      const wrap=document.createElement('div');wrap.className='feature-table-wrap';const table=document.createElement('table');table.className='feature-table';const head=document.createElement('thead');const tr=document.createElement('tr');['Feature','Value','Meaning / units'].forEach(label=>{const th=document.createElement('th');th.textContent=label;tr.append(th);});head.append(tr);table.append(head);const body=document.createElement('tbody');
      const values=stream==='X3'?Object.fromEntries(evidence.X3.top_components.map(v=>['embedding component '+v.index,v.value])):{...evidence[stream].features,...(evidence[stream].supplemental_measurements||{})};
      Object.entries(values).forEach(([key,value])=>{const row=document.createElement('tr');const definition=(evidence[stream].definitions||[]).find(d=>d.feature===key);const meaning=definition?definition.meaning+' '+definition.unit:stream==='X2'?'Weak proxy feature, not a lesion diagnosis':stream==='X3'?'Embedding activation, not a named lesion':key.includes('length')?'Supplemental length in processed pixels':key.includes('density')?'Skeleton occupancy fraction':key.includes('branchpoints')?'Junction pixels; not verified bifurcation count':'Computed skeleton descriptor';[key,Number(value).toPrecision(7),meaning].forEach(text=>{const td=document.createElement('td');td.textContent=text;row.append(td);});body.append(row);});
      table.append(body);wrap.append(table);details.append(wrap);$('evidence-tables').append(details);
    });
    evidence.images.forEach(asset=>{if(!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(asset.data_url))return;const figure=document.createElement('figure');const img=document.createElement('img');img.src=asset.data_url;img.alt=asset.title;img.loading='lazy';const caption=document.createElement('figcaption');const title=document.createElement('strong');title.textContent=asset.title;caption.append(title,document.createTextNode(asset.caption));const legend=mapLegend(asset);if(legend)caption.append(legend);const opener=document.createElement('button');opener.type='button';opener.className='image-open';opener.setAttribute('aria-label','Enlarge '+asset.title);opener.append(img);opener.addEventListener('click',()=>openEvidenceImage(asset));figure.dataset.group=evidenceGroup(asset);figure.append(opener,caption);$('evidence-images').append(figure);});
    const note=document.createElement('p');note.textContent=evidence.interpretation_policy;$('evidence-references').append(note);
    evidence.references.forEach(ref=>{const p=document.createElement('p');const a=document.createElement('a');a.href=ref.url;a.textContent=ref.title;a.target='_blank';a.rel='noopener noreferrer';p.append(a,document.createTextNode(' — '+ref.summary+' '+ref.limits));$('evidence-references').append(p);});
  }
  function validateSavedReport(container) {
    const result=container?.prediction||container;
    if(!result||typeof result!=='object'||Array.isArray(result))throw new Error('Choose a JSON evidence report downloaded from Colab.');
    const text=(value,max=30000)=>typeof value==='string'&&value.length<=max;
    const numericObject=(value,max)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length<=max&&Object.entries(value).every(([k,v])=>text(k,500)&&Number.isFinite(v));
    const validReference=ref=>{try{return text(ref.title,1000)&&text(ref.url,3000)&&new URL(ref.url).protocol==='https:';}catch(_){return false;}};
    if(['quality_rejected','feature_incomplete'].includes(result.status)) {
      if(result.predicted_grade!==null||result.class_probabilities!==null||!text(result.reason,5000))throw new Error('Invalid no-grade report.');
      const available=result.available_features||{};
      if(Object.keys(available).length>4||!Object.values(available).every(v=>numericObject(v,1000)))throw new Error('Invalid partial feature values.');
      return result;
    }
    const p=result.class_probabilities;const grade=result.predicted_grade;
    if(!Array.isArray(p)||p.length!==5||!p.every(v=>Number.isFinite(v)&&v>=0&&v<=1)||Math.abs(p.reduce((a,b)=>a+b,0)-1)>.0001||!Number.isInteger(grade)||grade<0||grade>4||p[grade]!==Math.max(...p))throw new Error('Report must contain a valid grade and five normalized probabilities.');
    if(!text(result.model_stage,500)||!Array.isArray(result.streams_used)||!result.streams_used.every(s=>['raw_image','X1','X2','X3','X4'].includes(s)))throw new Error('Invalid model information.');
    const e=result.evidence;
    if(!e||!Array.isArray(e.images)||e.images.length>16||!Array.isArray(e.references)||e.references.length>40||!e.references.every(validReference))throw new Error('The report is missing valid evidence images or citations.');
    for(const stream of ['X1','X2','X3','X4']) {
      if(!e[stream]||!text(e[stream].role,1000))throw new Error('The report is missing '+stream+' evidence.');
      if(stream==='X3') {
        if(!Array.isArray(e.X3.top_components)||e.X3.top_components.length>100||!e.X3.top_components.every(v=>Number.isInteger(v.index)&&v.index>=0&&Number.isFinite(v.value)))throw new Error('Invalid X3 representation.');
      } else if(!numericObject(e[stream].features,1000))throw new Error('Invalid '+stream+' measurements.');
      if(e[stream].supplemental_measurements&&!numericObject(e[stream].supplemental_measurements,100))throw new Error('Invalid supplementary measurements.');
      if(e[stream].definitions&&(!Array.isArray(e[stream].definitions)||e[stream].definitions.length>1000||!e[stream].definitions.every(d=>text(d.feature,500)&&text(d.meaning,5000)&&text(d.unit,1000))))throw new Error('Invalid feature descriptions.');
    }
    for(const asset of [...e.images,...(e.original_image?[e.original_image]:[])]) {
      if(asset.legend&&(asset.legend.kind!=='proxy'||!/^#[0-9a-f]{6}$/i.test(asset.legend.color)||asset.legend.minimum!==0||asset.legend.maximum!==1))throw new Error('Invalid evidence colour legend.');
      if(!text(asset.title,1000)||!text(asset.caption,5000)||typeof asset.data_url!=='string'||asset.data_url.length>2*1024*1024||!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(asset.data_url))throw new Error('Only embedded PNG evidence images are supported.');
      const head=atob(asset.data_url.split(',')[1].slice(0,48));
      if(head.slice(0,8)!=='\x89PNG\r\n\x1a\n')throw new Error('Invalid PNG evidence image.');
      const bytes=Uint8Array.from(head,c=>c.charCodeAt(0));const view=new DataView(bytes.buffer);const w=view.getUint32(16),h=view.getUint32(20);
      if(!w||!h||w>2048||h>2048)throw new Error('Evidence images must be at most 2048 pixels per side.');
    }
    const turns=result.conversation||[];
    if(!Array.isArray(turns)||turns.length>100||!turns.every(t=>text(t.question,1200)&&text(t.answer,30000)&&(!t.references||(Array.isArray(t.references)&&t.references.length<=40&&t.references.every(validReference)))&&(!t.reference||validReference(t.reference))))throw new Error('Invalid saved conversation.');
    return result;
  }
  async function importSavedReport() {
    const file=$('report-file').files[0];if(!file||state.busy||state.uploading)return;
    try {
      if(file.size>20*1024*1024)throw new Error('Choose a report no larger than 20 MB.');
      const sequence=++importSequence;const raw=JSON.parse(await file.text());if(sequence!==importSequence)return;const result=validateSavedReport(raw);
      state.imported=true;state.predictionId=null;state.caseId=null;state.report=raw;
      $('image-result').hidden=false;$('evidence-panel').hidden=true;$('class-probabilities').replaceChildren();$('chat-log').replaceChildren();
      $('image-preview').hidden=true;document.querySelectorAll('.grade-choice').forEach(b=>b.setAttribute('aria-pressed','false'));
      $('question').value='';$('question').placeholder='Saved report viewer. Continue live questions in Colab.';
      $('report-status').textContent='Saved report loaded locally. These results come from your file and were not recomputed or independently verified here.';
      if(['quality_rejected','feature_incomplete'].includes(result.status)) {
        $('predicted-grade').textContent='No grade produced';$('prediction-model').textContent=result.reason;
        $('probability').textContent='—';document.querySelector('.profile').style.setProperty('--score','0%');
        $('evidence-panel').hidden=false;$('stream-summaries').replaceChildren();$('evidence-images').replaceChildren();$('evidence-tables').replaceChildren();$('evidence-references').replaceChildren();
        Object.entries(result.available_features||{}).forEach(([stream,values])=>{const block=document.createElement('article');block.className='stream-card';const title=document.createElement('h3');title.textContent=stream+' · available measurements';const body=document.createElement('pre');body.textContent=JSON.stringify(values,null,2);body.style.whiteSpace='pre-wrap';block.append(title,body);$('evidence-tables').append(block);});
        message('assistant',result.reason+' '+(result.next_step||''));
      } else {
        const probs=result.class_probabilities;renderEvidence(result.evidence);
        $('predicted-grade').textContent=`Saved grade ${result.predicted_grade} · ${shortLabels[result.predicted_grade]}`;
        probs.forEach((probability,grade)=>{const row=document.createElement('div');row.className='probability-row';const label=document.createElement('span');label.textContent=`${grade} · ${shortLabels[grade]}`;const bar=document.createElement('div');bar.className='probability-bar';const fill=document.createElement('span');fill.style.width=`${probability*100}%`;bar.append(fill);const value=document.createElement('span');value.textContent=`${(100*probability).toFixed(1)}%`;row.append(label,bar,value);$('class-probabilities').append(row);});
        $('prediction-model').textContent=result.model_stage+' · saved report · '+result.streams_used.join(', ');
        $('probability').textContent=`${(100*probs[result.predicted_grade]).toFixed(1)}%`;document.querySelector('.profile').style.setProperty('--score',`${100*probs[result.predicted_grade]}%`);
        message('assistant','Viewing your saved Colab results. The figures, probabilities and measurements are read from the report. No model has run on this page for this file. Live questions can continue in Colab.');
        (result.conversation||[]).forEach(turn=>{message('user',turn.question);message('assistant',turn.answer,turn.reference,turn.references||[]);});
      }
      controls();
    } catch(error){$('report-status').textContent='Report could not be loaded: '+error.message;}
  }
  async function uploadVisualImage() {
    const file=$('retinal-file').files[0];
    if(!file||!state.connected||!state.imageChat||state.busy||state.uploading)return;
    if(file.size>10*1024*1024){$('upload-status').textContent='Choose a file no larger than 10 MB.';return;}
    state.uploading=true;state.predictionId=null;state.caseId=null;state.report=null;state.imported=false;state.visionOnly=false;state.previousQuestions=[];
    $('image-result').hidden=true;$('evidence-panel').hidden=true;$('chat-log').replaceChildren();controls();
    try {
      const response=await fetch(base+'/api/vision/upload',{method:'POST',headers:{'Content-Type':file.type||'application/octet-stream'},body:file,signal:AbortSignal.timeout(60000)});
      const data=await response.json();
      if(!response.ok)throw new Error(data.detail||'Image upload failed.');
      if(data.vision_only!==true||typeof data.prediction_id!=='string'||!/^[A-Za-z0-9_-]{40,64}$/.test(data.prediction_id))throw new Error('Invalid visual upload response.');
      state.predictionId=data.prediction_id;state.visionOnly=true;
      $('upload-status').textContent='Photograph uploaded. You can now ask visual questions. This action does not generate a DR grade.';
      message('assistant','Your photograph is ready. Ask about visible retinal features, the research workflow, or general eye and systemic-health concepts. Visual answers are research output requiring clinical review.');
      $('question').placeholder='Ask about the uploaded retinal image…';
    } catch(error){$('upload-status').textContent=error.message;}
    finally{state.uploading=false;controls();$('question').focus();}
  }
  $('vision-upload').addEventListener('click',uploadVisualImage);
  $('report-file').addEventListener('change',importSavedReport);
  $('download-report').addEventListener('click',()=>{if(!state.report)return;const url=URL.createObjectURL(new Blob([JSON.stringify(state.report,null,2)],{type:'application/json'}));const link=document.createElement('a');link.href=url;link.download='retinal-evidence-report.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),5000);});
  async function uploadImage(event) {
    event.preventDefault();const file=$('retinal-file').files[0];
    if(!file||state.busy||state.uploading||!state.connected)return;
    state.imported=false;state.previousQuestions=[];$('question').placeholder='Ask about this grading result…';
    if(file.size>10*1024*1024){$('upload-status').textContent='Choose a file no larger than 10 MB.';return;}
    state.uploading=true;state.caseId=null;state.predictionId=null;state.visionOnly=false;state.visionOnly=false;$('image-result').hidden=true;$('evidence-panel').hidden=true;state.report=null;
    document.querySelectorAll('.grade-choice').forEach(b=>b.setAttribute('aria-pressed','false'));
    $('chat-log').replaceChildren();$('probability').textContent='—';
    document.querySelector('.profile').style.setProperty('--score','0%');controls();
    const start=Date.now();let timer;
    try {
      $('upload-status').textContent='Uploading photograph…';
      const controller=new AbortController();timer=setTimeout(()=>controller.abort(),60000);
      const response=await fetch(base+'/api/predict',{method:'POST',headers:{'Content-Type':file.type||'application/octet-stream'},body:file,signal:controller.signal});
      clearTimeout(timer);
      const data=await response.json();if(!response.ok)throw new Error(data.detail||'Upload failed.');
      if(typeof data.prediction_id!=='string'||!/^[A-Za-z0-9_-]{40,64}$/.test(data.prediction_id))throw new Error('Invalid upload response.');
      $('upload-status').textContent='Image accepted. Waiting for an available image worker…';
      let ready=null;
      while(Date.now()-start<5*60*60*1000) {
        await new Promise(resolve=>setTimeout(resolve,3000));
        const poll=await fetch(base+'/api/predictions/'+data.prediction_id,{cache:'no-store',signal:AbortSignal.timeout(20000)});
        const job=await poll.json();if(!poll.ok)throw new Error(job.detail||'Unable to retrieve prediction.');
        if(job.status==='queued')$('upload-status').textContent=`Waiting for an image worker · queue position ${Number.isInteger(job.queue_position)?job.queue_position:'pending'}. Keep this page open; your image will start automatically.`;
        if(job.status==='processing')$('upload-status').textContent=(job.progress?.phase==='grading'?'Features extracted. Calculating the grade and evidence…':'Your image is being analysed. Extracting X1–X4…')+(job.progress?.device==='cpu'?' Using CPU because GPU capacity is unavailable; this may take longer.':'');
        if(job.status==='failed')throw new Error(job.detail||'Processing failed. No grade was produced.');
        if(job.status==='ready'){ready=job;break;}
      }
      if(!ready)throw new Error('Image processing timed out. No result is shown.');
      const result=ready.prediction;const probs=result.class_probabilities;
      if(!Array.isArray(probs)||probs.length!==5||!probs.every(v=>Number.isFinite(v)&&v>=0&&v<=1)||!Number.isInteger(result.predicted_grade)||result.predicted_grade<0||result.predicted_grade>4)throw new Error('Invalid grading response.');
      state.predictionId=data.prediction_id;state.report=ready;renderEvidence(result.evidence);
      $('predicted-grade').textContent=`Grade ${result.predicted_grade} · ${shortLabels[result.predicted_grade]}`;
      $('class-probabilities').replaceChildren();
      probs.forEach((probability,grade)=>{
        const row=document.createElement('div');row.className='probability-row';
        const label=document.createElement('span');label.textContent=`${grade} · ${shortLabels[grade]}`;
        const bar=document.createElement('div');bar.className='probability-bar';const fill=document.createElement('span');fill.style.width=`${probability*100}%`;bar.append(fill);
        const value=document.createElement('span');value.textContent=`${(100*probability).toFixed(1)}%`;row.append(label,bar,value);$('class-probabilities').append(row);
      });
      $('prediction-model').textContent=`${result.model_stage} · Inputs: ${result.streams_used.join(', ')}`;
      $('image-result').hidden=false;$('probability').textContent=`${(100*probs[result.predicted_grade]).toFixed(1)}%`;
      document.querySelector('.profile').style.setProperty('--score',`${100*probs[result.predicted_grade]}%`);
      $('upload-status').textContent='Image graded. Ask about this actual prediction below. This session expires in 30 minutes.';
      message('assistant',`Your uploaded photograph was graded by the trained retinal model as grade ${result.predicted_grade} (${shortLabels[result.predicted_grade]}), with ${(100*probs[result.predicted_grade]).toFixed(1)}% model probability. All X1–X4 streams were extracted from this image. This is an uncalibrated research prediction requiring clinical review. Ask me to explain the grade, probability, or inputs.`);
    } catch(error) {
      $('upload-status').textContent=error.name==='AbortError'?'The upload connection timed out. Please retry.':error.message;
      message('error','No grading result is available. '+$('upload-status').textContent);
    } finally {clearTimeout(timer);state.uploading=false;controls();}
    if(state.predictionId)await ask('What does this grade mean?');
  }
  $('upload-form').addEventListener('submit',uploadImage);
  $('retinal-file').addEventListener('change',()=>{
    ++importSequence;
    if(state.previewURL)URL.revokeObjectURL(state.previewURL);
    const file=$('retinal-file').files[0];$('image-preview').hidden=!file;
    if(file){
      state.imported=false;state.previousQuestions=[];$('question').placeholder='Ask about this grading result…';connection(state.connected?'Live model connected':'Backend unavailable',state.connected?'online':'offline');state.previewURL=URL.createObjectURL(file);$('image-preview').src=state.previewURL;
      state.caseId=null;state.predictionId=null;state.visionOnly=false;$('image-result').hidden=true;$('evidence-panel').hidden=true;state.report=null;
      document.querySelectorAll('.grade-choice').forEach(b=>b.setAttribute('aria-pressed','false'));
      $('chat-log').replaceChildren();message('assistant','New photograph selected. Choose Analyze retinal image to extract X1–X4 and obtain its grading result.');
      $('probability').textContent='—';document.querySelector('.profile').style.setProperty('--score','0%');
    }
    controls();
  });
  function evidenceGroup(asset) {
    const id=String(asset.id||'');return id.startsWith('vessel')?'vessel':id.startsWith('proxy')?'proxy':id==='gradcam'?'gradcam':id==='embedding'?'embedding':'other';
  }
  function openEvidenceImage(asset) {
    $('dialog-title').textContent=asset.title;$('dialog-image').src=asset.data_url;$('dialog-image').alt=asset.title;$('dialog-caption').textContent=asset.caption;
    $('image-dialog').showModal();
  }
  function updateAttention() {
    const index=Number($('attention-select').value);const asset=currentAssets[index];
    $('attention-preview').hidden=!asset;$('attention-empty').hidden=Boolean(asset);
    if(asset){$('attention-preview').src=asset.data_url;$('attention-preview').alt=asset.title;$('attention-caption').textContent=asset.caption;const legend=mapLegend(asset);$('attention-legend').replaceChildren();if(legend)$('attention-legend').append(legend);}
    else {$('attention-caption').textContent='Evidence views appear when a graded image report is available.';$('attention-legend').replaceChildren();}
  }
  function syncDashboard() {
    const result=state.report?.prediction||state.report;
    const file=state.imported?$('report-file').files[0]:$('retinal-file').files[0];
    const example=state.caseId?state.cases.find(c=>c.id===state.caseId):null;
    $('case-name').textContent=example?`Illustrative grade ${example.grade} context`:file?.name||'No file selected';
    $('source-mode').textContent=state.uploading?'Processing image…':state.imported?'Saved Colab report':result?'Live model result':example?'Illustrative example':file?'Image selected':'Ready to begin';
    $('result-origin').textContent=result?(state.imported?'Saved result':'Live result'):example?'Example context':'Awaiting analysis';
    $('result-source').textContent=state.imported?'Saved report':'Connected model';
    const graded=result&&Number.isInteger(result.predicted_grade)&&Array.isArray(result.class_probabilities);
    $('result-empty').hidden=Boolean(result);
    if(result){
      $('quality-result').textContent=result.status==='quality_rejected'?'Rejected by quality model':result.quality_assessment?.Prediction===0?'Accepted by quality model':'Not recorded in report';
      if(graded){
        const probability=result.class_probabilities[result.predicted_grade];
        $('interpretation-text').textContent=`${state.imported?'The saved report records':'The image model predicts'} grade ${result.predicted_grade} (${shortLabels[result.predicted_grade]}), with ${(100*probability).toFixed(1)}% model probability. This score is uncalibrated and does not confirm a diagnosis. Explore the vessel maps, evidence views and measurements below, then use the assistant to understand them.`;
      }else $('interpretation-text').textContent=result.reason||'No grade was produced because the required measurements were incomplete.';
    }else if(state.visionOnly)$('interpretation-text').textContent='Your uploaded photograph is ready for visual questions. The local VLM receives the image with each question. No DR grade or expert lesion segmentation has been produced by this action.';
    else if(state.uploading)$('interpretation-text').textContent='The pipeline is checking image quality and extracting the required evidence. A result will only be shown when processing completes.';
    else if(example)$('interpretation-text').textContent=`An illustrative grade ${example.grade} chat context is selected. There is no associated retinal photograph and no image analysis has been performed for this example.`;
    else $('interpretation-text').textContent=file?'Image selected. Analyze it with the connected backend, or process it in the free Colab notebook and open its downloaded report here.':'Choose one file above: a retinal JPG/PNG for analysis, or a Colab JSON report for immediate local viewing.';
    document.querySelectorAll('.grade-scale [data-grade]').forEach(item=>item.classList.toggle('selected',Boolean(graded)&&Number(item.dataset.grade)===result.predicted_grade));
    if(state.report!==lastDashboardReport){
      currentAssets=(result?.evidence?.images||[]).filter(asset=>typeof asset.data_url==='string'&&/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(asset.data_url));
      $('attention-select').replaceChildren();
      if(currentAssets.length){currentAssets.forEach((asset,index)=>{const option=document.createElement('option');option.value=String(index);option.textContent=asset.title;$('attention-select').append(option);});const cam=currentAssets.findIndex(asset=>asset.id==='gradcam');$('attention-select').value=String(cam>=0?cam:0);}
      else{const option=document.createElement('option');option.textContent='No evidence loaded';$('attention-select').append(option);}
      $('attention-select').disabled=!currentAssets.length;updateAttention();lastDashboardReport=state.report;
      document.querySelectorAll('.filter-button').forEach(button=>button.classList.toggle('active',button.dataset.filter==='all'));
      document.querySelectorAll('#evidence-images figure').forEach(figure=>figure.hidden=false);
    }
    const original=!state.imported&&!state.caseId&&state.previewURL;
    const sourceAsset=result?.evidence?.original_image||currentAssets.find(asset=>asset.id==='fundus_original')||currentAssets.find(asset=>asset.id==='vessel_overlay')||currentAssets[0];
    if(original){$('image-preview').src=state.previewURL;$('image-preview').alt='Selected retinal photograph';$('image-preview').hidden=false;$('source-empty').hidden=true;$('source-image-title').textContent='Retinal photograph';$('source-image-label').textContent='Selected image';$('source-image-caption').textContent='The photograph selected on this device. Model attention and other derived views are shown separately.';}
    else if(sourceAsset){$('image-preview').src=sourceAsset.data_url;$('image-preview').alt=sourceAsset.title;$('image-preview').hidden=false;$('source-empty').hidden=true;$('source-image-title').textContent=sourceAsset.id==='fundus_original'?'Retinal photograph':sourceAsset.id==='vessel_overlay'?'Retina with vessel overlay':'Saved image view';$('source-image-label').textContent='From report';$('source-image-caption').textContent=sourceAsset.id==='fundus_original'?sourceAsset.caption:'This saved report contains derived views. The original photograph is not included; the actual saved '+sourceAsset.title.toLowerCase()+' is shown here.';}
    else{$('image-preview').hidden=true;$('source-empty').hidden=false;$('source-image-title').textContent='Retinal image';$('source-image-label').textContent='No image loaded';$('source-image-caption').textContent='No photograph or evidence image is available for this context.';}
    if(state.imported)$('upload-status').textContent='Viewing saved outputs in your browser. No model is rerun and the report is not sent to the backend.';
  }
  $('screening-file').addEventListener('change',()=>{
    const file=$('screening-file').files[0];if(!file)return;
    const isReport=file.name.toLowerCase().endsWith('.json')||file.type==='application/json';
    if(!isReport&&!/\.(png|jpe?g)$/i.test(file.name)){ $('report-status').textContent='Choose a retinal JPG/PNG image or a Colab JSON report.';return; }
    const transfer=new DataTransfer();transfer.items.add(file);
    if(isReport){$('retinal-file').value='';$('report-file').files=transfer.files;$('report-file').dispatchEvent(new Event('change'));}
    else{$('report-file').value='';$('retinal-file').files=transfer.files;$('retinal-file').dispatchEvent(new Event('change'));$('report-status').textContent='Image selected. Choose Analyze image to use the connected model, or open Colab to process it there.';$('upload-status').textContent='New image analysis requires an available model backend. Saved Colab reports open without it.';}
  });
  $('attention-select').addEventListener('change',updateAttention);
  $('close-image-dialog').addEventListener('click',()=>$('image-dialog').close());
  $('image-dialog').addEventListener('click',event=>{if(event.target===$('image-dialog'))$('image-dialog').close();});
  document.querySelectorAll('.filter-button').forEach(button=>button.addEventListener('click',()=>{
    document.querySelectorAll('.filter-button').forEach(other=>other.classList.toggle('active',other===button));
    document.querySelectorAll('#evidence-images figure').forEach(figure=>figure.hidden=button.dataset.filter!=='all'&&figure.dataset.group!==button.dataset.filter);
  }));
  document.querySelectorAll('.nav-link').forEach(link=>link.addEventListener('click',event=>{const target=document.querySelector(link.getAttribute('href'));if(target?.hidden){event.preventDefault();$('screening').scrollIntoView();$('report-status').textContent='Open an image or Colab report above to view its images and measurements.';}document.querySelectorAll('.nav-link').forEach(other=>other.classList.toggle('active',other===link));}));
  async function init() {
    $('backend-link').href=config.spaceURL;
    try {
      const response=await fetch('./cases.json');if(!response.ok)throw new Error('Examples could not be loaded.');
      state.cases=await response.json();
      state.cases.forEach(c=>{
        const button=document.createElement('button');button.type='button';button.className='grade-choice';button.dataset.case=c.id;button.setAttribute('aria-pressed','false');
        const number=document.createElement('span');number.className='grade-number';number.textContent=c.grade;
        const text=document.createElement('span');const strong=document.createElement('strong');strong.textContent=shortLabels[c.grade];const small=document.createElement('small');small.textContent=subLabels[c.grade];text.append(strong,small);button.append(number,text);button.addEventListener('click',()=>choose(c.id));$('grade-options').append(button);
      });state.caseId=null;document.querySelector('.profile').style.setProperty('--score','0%');message('assistant','Upload a retinal photograph, then select Ask about image for visual questions, or Analyze image for the existing DR grading pipeline. Questions are enabled only after an image upload.');await checkConnection();
    } catch(error) {connection('Examples unavailable','offline');message('error',error.message);}
  }
  $('chat-form').addEventListener('submit',event=>{event.preventDefault();ask($('question').value);});
  $('question').addEventListener('input',controls);
  $('question').addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();ask($('question').value);}});
  $('retry').addEventListener('click',checkConnection);
  document.querySelectorAll('[data-question]').forEach(button=>button.addEventListener('click',()=>ask(button.dataset.question)));
  controls();init();
})();
