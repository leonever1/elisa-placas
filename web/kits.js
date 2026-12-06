(()=>{
  const api='/api/kits',online=location.protocol!=='file:',catalog=$('kitCatalog'),dialog=$('kitDialog');
  const labels={kit:'Nombre del kit',brand:'Fabricante',ref:'Referencia (REF)',lot:'Lote',exp:'Vencimiento (AAAA-MM o AAAA-MM-DD)',revision:'Revisión del inserto'};
  const docTitles={original:'Inserto original · facsímil',transcript:'Transcripción del inserto',spanish:'Traducción al español',flow:'Flujograma · A5'};
  const cache=new Map();
  let records=[],activeRecord=null,requestNumber=0,working=false,sequence=[],labelFile=null,labelData=null,draft=null,selectedPage=0,prepared=null;
  function message(id,text){$(id).textContent=text;}
  function progress(text){message('kitProgress',text);}
  function busy(flag){
    working=flag;$('kitSources').disabled=flag;
    $('kitReview').inert=flag;$('kitReview').setAttribute('aria-busy',String(flag));$('kitAnalyze').disabled=flag||!labelFile||!sequence.length;
  }
  function dirty(){prepared=null;}
  async function request(path,opts){
    const res=await fetch(api+path,{credentials:'same-origin',...opts});
    const data=await res.json().catch(()=>null);
    if(!res.ok||!data)throw Error(data?.error||'No se pudo conectar con el archivo de kits. Abre la ficha en línea con tu sesión.');
    return data;
  }
  function fillCatalog(){
    const current=profile().record?.id||'';
    const rows=records.slice();if(current&&!rows.some(x=>x.id===current))rows.unshift({id:current,...profile().record.profile});
    catalog.innerHTML='<option value="">Kits registrados</option>'+rows.map(r=>'<option value="'+esc(r.id)+'">'+esc([r.kit,r.ref,r.lot&&'Lote '+r.lot].filter(Boolean).join(' · '))+'</option>').join('');
    catalog.value=current;
  }
  async function reloadCatalog(){
    records=await request('');fillCatalog();message('kitCatalogStatus','');
  }
  async function getRecord(id){
    if(cache.has(id))return cache.get(id);
    const data=await request('/'+id);cache.set(id,data);return data;
  }
  function openKit(record){
    const key=attachKit(record.id,record.profile);
    S.key=key;activeRecord=record;fillCatalog();renderAll();message('kitCatalogStatus','');
  }
  catalog.onchange=async()=>{
    const id=catalog.value;if(!id)return;
    const ticket=++requestNumber,previous=S.key;message('kitCatalogStatus','Abriendo ficha…');
    try{const record=await getRecord(id);if(ticket===requestNumber&&previous===S.key&&catalog.value===id)openKit(record);}
    catch(e){if(ticket===requestNumber){fillCatalog();message('kitCatalogStatus',e.message);}}
  };
  const requireOnline=()=>{if(online)return true;location.assign(kitOnline);return false;};
  $('registerKit').onclick=()=>{if(requireOnline()){dialog.showModal();busy(working);}};
  function invalidate(){draft=null;$('kitAnalyze').textContent='Leer etiqueta e inserto';dirty();$('kitReview').hidden=true;message('kitError','');progress('');busy(false);}
  function accepted(file){return ['image/jpeg','image/png','image/webp'].includes(file.type)&&file.size>0&&file.size<=32*1024*1024;}
  function drawOrder(){
    $('kitPageOrder').innerHTML=sequence.map((p,i)=>'<li><span>'+esc(p.file.name)+'</span><button type="button" class="kitMini" data-action="up" data-i="'+i+'" aria-label="Subir página '+(i+1)+'" '+(!i?'disabled':'')+'>Subir</button><button type="button" class="kitMini" data-action="down" data-i="'+i+'" aria-label="Bajar página '+(i+1)+'" '+(i===sequence.length-1?'disabled':'')+'>Bajar</button><button type="button" class="kitMini" data-action="remove" data-i="'+i+'">Quitar</button></li>').join('');
  }
  $('kitLabelFile').onchange=e=>{
    if(!e.target.files.length)return;
    const file=e.target.files[0];if(!accepted(file)){message('kitError','La etiqueta debe ser JPG, PNG o WebP de hasta 32 MB.');e.target.value='';return;}
    if(labelFile)URL.revokeObjectURL($('kitLabelPreview').href);
    $('kitLabelPreview').href=URL.createObjectURL(file);$('kitLabelPreview').hidden=false;
    labelFile=file;labelData=null;message('kitLabelName',file.name);invalidate();
  };
  $('kitPageFiles').onchange=e=>{
    const files=Array.from(e.target.files);e.target.value='';
    if(!files.length)return;
    if(files.some(file=>!accepted(file))||files.length+sequence.length>32){message('kitError','Admite hasta 32 páginas JPG, PNG o WebP, de hasta 32 MB cada una.');return;}
    sequence.push(...files.map(file=>({file,url:URL.createObjectURL(file),data:null})));invalidate();drawOrder();
  };
  $('kitPageOrder').onclick=e=>{
    const b=e.target.closest('[data-action]');if(!b||working)return;
    const i=Number(b.dataset.i),a=b.dataset.action;
    if(a==='remove'){URL.revokeObjectURL(sequence[i].url);sequence.splice(i,1);}
    else{const j=i+(a==='up'?-1:1);[sequence[i],sequence[j]]=[sequence[j],sequence[i]];}
    invalidate();drawOrder();
  };
  async function readImage(task,file){
    let blob=file;
    if(file.size>5*1024*1024){
      const img=await KitPDF.imageFrom(file),canvas=document.createElement('canvas');
      const ratio=Math.min(1,3400/Math.max(img.naturalWidth,img.naturalHeight));canvas.width=Math.max(1,Math.round(img.naturalWidth*ratio));canvas.height=Math.max(1,Math.round(img.naturalHeight*ratio));
      const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
      blob=await KitPDF.canvasBlob(canvas,'image/jpeg',.93);
      if(blob.size>5*1024*1024)blob=await KitPDF.canvasBlob(canvas,'image/jpeg',.77);
      if(blob.size>5*1024*1024)throw Error('La imagen de «'+file.name+'» sigue siendo demasiado grande. Sube una copia más pequeña o dos recortes.');
    }
    return request('/leer/'+task,{method:'POST',headers:{'content-type':blob.type},body:blob});
  }
  async function synthesize(label){
    const data=await request('/leer/sintesis',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({label:[label.kit,label.brand,label.ref,label.lot].filter(Boolean).join(' · '),pages:sequence.map(p=>p.data.original)})});
    if(!data.applicable)throw Error(data.notes||'No se pudo vincular este inserto a un kit ELISA. Revisa las imágenes.');
    return data;
  }
  function controlPositions(controls){
    const reserved=new Set(controls.map(c=>String(c.well).toUpperCase()).filter(w=>addresses.includes(w)));
    const free=addresses.filter(w=>!reserved.has(w));
    return controls.map(c=>({...c,well:addresses.includes(String(c.well).toUpperCase())?String(c.well).toUpperCase():free.shift()||''}));
  }
  function showMeta(data){
    $('kitMeta').innerHTML=Object.entries(labels).map(([k,t])=>'<label>'+t+'<input data-kmeta="'+k+'" maxlength="160" value="'+esc(data[k]||'')+'"></label>').join('');
  }
  function readMeta(){return Object.fromEntries([...$('kitMeta').querySelectorAll('[data-kmeta]')].map(n=>[n.dataset.kmeta,n.value.trim()]));}
  function updateMode(){
    const mode=knownKitMode(readMeta()),box=$('kitMode'),previous=box.value;
    box.innerHTML='<option value="manual">Revisión con los criterios de este inserto</option>'+(mode==='manual'?'':'<option value="'+mode+'">'+(mode==='igm'?'Vircell M1018 · índice IgM':'Meril DNSELI-02 · corte NS1')+'</option>');
    box.value=previous===mode?mode:'manual';
  }
  function controlsUI(controls){
    $('kitControlRows').innerHTML=controls.map(c=>'<div class="kitControlRow"><label>Tipo<select data-kind>'+['CP','CN','CC','OT'].map(k=>'<option '+(c.kind===k?'selected':'')+'>'+k+'</option>').join('')+'</select></label><label>Rótulo<input data-labelc maxlength="16" value="'+esc(c.label)+'"></label><label>Pocillo<select data-wellc>'+addresses.map(w=>'<option '+(c.well===w?'selected':'')+'>'+w+'</option>').join('')+'</select></label><button class="kitMini" type="button" data-drop>Quitar</button></div>').join('');
  }
  function readControls(){return [...$('kitControlRows').children].map(r=>({kind:r.querySelector('[data-kind]').value,label:r.querySelector('[data-labelc]').value.trim(),well:r.querySelector('[data-wellc]').value}));}
  function stepsUI(steps){
    $('kitSteps').innerHTML=steps.map((s,i)=>'<div class="kitStep"><div class="kitStepHead"><label>Paso '+(i+1)+'<input data-steptitle maxlength="240" value="'+esc(s.title)+'"></label><label>Página fuente<input data-steppage type="number" min="1" max="'+sequence.length+'" value="'+esc(s.page)+'"></label><button type="button" class="kitMini" data-drop>Quitar</button></div><label>Detalle<textarea data-stepbody rows="2">'+esc(s.body)+'</textarea></label></div>').join('');
  }
  function readSteps(){return [...$('kitSteps').children].map(r=>({title:r.querySelector('[data-steptitle]').value.trim(),body:r.querySelector('[data-stepbody]').value.trim(),page:Number(r.querySelector('[data-steppage]').value)}));}
  $('kitAddControl').onclick=()=>{const old=readControls(),free=addresses.find(w=>!old.some(c=>c.well===w));if(free){controlsUI([...old,{kind:'OT',label:'',well:free}]);dirty();}};
  $('kitAddStep').onclick=()=>{stepsUI([...readSteps(),{title:'',body:'',page:1}]);dirty();};
  $('kitSteps').onclick=e=>{if(e.target.closest('[data-drop]')){e.target.closest('.kitStep').remove();stepsUI(readSteps());dirty();}};
  $('kitControlRows').onclick=e=>{if(e.target.closest('[data-drop]')){e.target.closest('.kitControlRow').remove();dirty();}};
  function showPage(i){
    selectedPage=i;const entry=sequence[i],pg=entry.data;
    $('kitReviewImage').src=$('kitPageOriginal').href=entry.url;$('kitOriginalText').value=pg.original;$('kitSpanishText').value=pg.spanish||'';$('kitLang').value=pg.language;
    $('kitTranslationRow').hidden=!['en','mixed'].includes(pg.language);message('kitPageNote',pg.notes||'');
  }
  $('kitReviewPage').onchange=e=>showPage(Number(e.target.value));
  $('kitOriginalText').oninput=e=>{sequence[selectedPage].data.original=e.target.value;draft.needsSynthesis=true;dirty();};
  $('kitSpanishText').oninput=e=>{sequence[selectedPage].data.spanish=e.target.value;dirty();};
  $('kitLang').onchange=e=>{sequence[selectedPage].data.language=e.target.value;showPage(selectedPage);dirty();};
  $('kitMeta').oninput=e=>{if(['brand','ref'].includes(e.target.dataset.kmeta))updateMode();};
  $('kitReview').addEventListener('input',dirty);
  function showSynthesis(sum){
    $('kitQC').value=sum.qc;$('kitInterpret').value=sum.interpretation;controlsUI(controlPositions(sum.controls));stepsUI(sum.steps);
    message('kitWarnings',[labelData.notes,sum.notes,...sequence.map((pg,i)=>pg.data.notes?'Pág. '+(i+1)+' · '+pg.data.notes:'')].filter(Boolean).join('\n'));
    draft.needsSynthesis=false;
  }
  $('kitAnalyze').onclick=async()=>{
    if(working||!labelFile||!sequence.length)return;busy(true);message('kitError','');
    try{
      if(draft){
        progress('Actualizando el flujo a partir de la transcripción revisada…');showSynthesis(await synthesize(readMeta()));dirty();progress('Flujograma y criterios actualizados.');return;
      }
      progress('Leyendo la etiqueta…');if(!labelData)labelData=await readImage('etiqueta',labelFile);
      for(const [i,p] of sequence.entries()){progress('Transcribiendo el inserto · página '+(i+1)+' de '+sequence.length+'…');if(!p.data)p.data=await readImage('pagina',p.file);}
      progress('Preparando la ficha y el flujograma…');const summary=await synthesize(labelData);
      draft={id:crypto.randomUUID(),needsSynthesis:false};
      showMeta({...labelData,revision:summary.revision});showSynthesis(summary);updateMode();
      $('kitReviewPage').innerHTML=sequence.map((_,i)=>'<option value="'+i+'">Página '+(i+1)+'</option>').join('');showPage(0);
      $('kitReview').hidden=false;progress('Revisa los datos y las páginas antes de guardar.');$('kitAnalyze').textContent='Actualizar flujograma y criterios';
    }catch(e){message('kitError',e.message);progress('');}finally{busy(false);}
  };
  function collect(){
    const meta=readMeta(), controls=readControls(),mode=$('kitMode').value,flow=readSteps();
    if(!meta.kit)throw Error('Completa el nombre del kit.');
    if(meta.exp&&!/^\d{4}-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?$/.test(meta.exp))throw Error('Usa AAAA-MM o AAAA-MM-DD para el vencimiento.');
    if(controls.some(c=>!c.label)||new Set(controls.map(c=>c.well)).size!==controls.length)throw Error('Cada control necesita un rótulo y un pocillo distinto.');
    if(mode!=='manual'){
      const roles=profiles[mode].controls.map(c=>c.replace(/\d+$/,'')).sort().join();
      if(knownKitMode(meta)!==mode||roles!==controls.map(c=>c.kind).sort().join())throw Error('Los controles o la referencia difieren del método de cálculo elegido.');
    }
    for(const {data} of sequence)if(!data.original.trim()||(['en','mixed'].includes(data.language)&&!data.spanish.trim()))throw Error('Completa la transcripción y la traducción de las páginas en inglés.');
    if(!flow.length||flow.some(s=>!s.title||!s.body||!Number.isInteger(s.page)||s.page<1||s.page>sequence.length))throw Error('Revisa los pasos y sus páginas fuente.');
    if(draft.needsSynthesis)throw Error('Cambió la transcripción. Pulsa «Actualizar flujograma y criterios» y revisa los cambios.');
    return {id:draft.id,profile:{...meta,mode,controls,qc:$('kitQC').value.trim(),interpretation:$('kitInterpret').value.trim()},flow,pages:sequence.map(({data})=>({original:data.original,language:data.language,spanish:['en','mixed'].includes(data.language)?data.spanish:''})),docs:{}};
  }
  async function upload(file){
    if(file.size>40*1024*1024)throw Error('Uno de los PDF excede 40 MB. Reduce el tamaño de las imágenes y vuelve a intentarlo.');
    const digest=await crypto.subtle.digest('SHA-256',await file.arrayBuffer()),hash=[...new Uint8Array(digest)].map(n=>n.toString(16).padStart(2,'0')).join('');
    await request('/archivos/'+hash,{method:'PUT',headers:{'content-type':file.type},body:file});return hash;
  }
  function clearWizard(){
    URL.revokeObjectURL($('kitLabelPreview').href);$('kitLabelPreview').hidden=true;sequence.forEach(p=>URL.revokeObjectURL(p.url));sequence=[];labelFile=null;labelData=null;draft=null;prepared=null;
    $('kitLabelFile').value='';message('kitLabelName','');$('kitPageFiles').value='';drawOrder();$('kitReview').hidden=true;progress('');$('kitAnalyze').textContent='Leer etiqueta e inserto';
  }
  $('kitSave').onclick=async()=>{
    if(working)return;busy(true);message('kitError','');
    try{
      if(!prepared){
        const record=collect();progress('Preparando el PDF con las páginas originales…');
        const pdfs={original:await KitPDF.original(sequence.map(p=>p.file))};
        for(const kind of ['transcript',...(record.pages.some(p=>['en','mixed'].includes(p.language))?['spanish']:[]),'flow']){
          progress('Preparando '+docTitles[kind]+'…');pdfs[kind]=await KitPDF.textDocument(record,kind);
        }
        prepared={record,pdfs};
      }
      const {record,pdfs}=prepared;progress('Guardando la etiqueta y los documentos del kit…');
      if(!record.docs.label)record.docs.label=await upload(labelFile);
      for(const [i,p] of sequence.entries()){progress('Archivando imagen original '+(i+1)+' de '+sequence.length+'…');if(!record.pages[i].source)record.pages[i].source=await upload(p.file);}
      for(const [k,blob] of Object.entries(pdfs)){progress('Guardando '+docTitles[k]+'…');if(!record.docs[k])record.docs[k]=await upload(blob);}
      await request('/'+record.id,{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify(record)});
      cache.set(record.id,record);records=[{id:record.id,...record.profile},...records.filter(r=>r.id!==record.id)];openKit(record);dialog.close();clearWizard();message('kitCatalogStatus','Kit guardado. «Ver documentos» abre su inserto y su flujograma.');
    }catch(e){message('kitError',e.message);progress('');}finally{busy(false);}
  };
  function fileUrl(hash){return api+'/archivos/'+hash;}
  function showDocument(){
    const k=$('kitDocSelect').value,r=activeRecord,url=fileUrl(r.docs[k]);
    $('kitDocFrame').src=$('kitDocDownload').href=$('kitDocTab').href=url;
    $('kitDocDownload').download=(r.profile.kit+'_'+k).replace(/[^\p{L}\p{N}._-]+/gu,'_')+'.pdf';
    message('kitDocHint',k==='flow'?'Imprime en A5 vertical, a tamaño real (100 %). Los márgenes de 1 cm ya están en el PDF.':k==='original'?'Cada página conserva la imagen que subiste.':'Puedes comparar el texto con el facsímil original.');
  }
  $('kitDocs').onclick=async()=>{
    const entry=profile().record;
    if(!online&&entry){window.open(kitOnline+'/?kit='+encodeURIComponent(entry.id)+'&docs=1','_blank','noopener');return;}if(!entry)return;
    try{
      const record=await getRecord(entry.id);if(profile().record?.id!==entry.id)return;activeRecord=record;
      message('kitDocIdentity',[record.profile.kit,record.profile.ref,record.profile.lot&&'Lote '+record.profile.lot].filter(Boolean).join(' · '));
      $('kitDocSelect').innerHTML=Object.keys(docTitles).filter(k=>record.docs[k]).map(k=>'<option value="'+k+'">'+docTitles[k]+'</option>').join('');
      $('kitRawFiles').innerHTML=[['Etiqueta',record.docs.label],...record.pages.map((p,i)=>['Página '+(i+1),p.source])].map(([t,h])=>'<a class="kitLink" href="'+fileUrl(h)+'" target="_blank" rel="noopener">'+t+'</a>').join('');
      showDocument();$('kitDocDialog').showModal();
    }catch(e){message('kitCatalogStatus',e.message);}
  };
  $('kitDocSelect').onchange=showDocument;
  $('kitDocDialog').onclose=()=>$('kitDocFrame').removeAttribute('src');
  if(online)reloadCatalog().then(async()=>{
    const params=new URLSearchParams(location.search),id=params.get('kit');
    if(id&&records.some(r=>r.id===id)){openKit(await getRecord(id));if(params.get('docs')==='1')$('kitDocs').click();}
  }).catch(e=>message('kitCatalogStatus',e.message));
  else{fillCatalog();catalog.disabled=true;message('kitCatalogStatus','El registro de kits y la consulta de documentos se realizan en el aplicativo en línea.');}
})();
