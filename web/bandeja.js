(()=>{
  const api='/api/capturas',online=location.protocol!=='file:', rows=$('captureRows');
  const stateText={received:'Foto recibida',starting:'Iniciando lectura',processing:'Procesando la foto',ready:'Lista para revisar',failed:'Lectura pendiente de reintento',applied:'Aplicada a una ficha'};
  let edits=0,captures=[],loading=false,revision='',reading=false,autoOpened=false;
  const offered=new Set();
  const pending=j=>['received','starting','processing'].includes(j.status);
  function name(key){return profiles[key]?.kit||Array.from($('kitCatalog').options||[]).find(o=>'kit-'+o.value===key)?.textContent||'Kit registrado';}
  async function req(path,options={}){
    const res=await fetch(path,{credentials:'same-origin',cache:'no-store',...options}),body=await res.json().catch(()=>null);
    if(!res.ok||!body)throw Error(body?.error||'No se pudo conectar con la bandeja. Revisa tu conexión y tu sesión.');
    return body;
  }
  function updateRecord(job){
    edits++;const i=captures.findIndex(j=>j.id===job.id);
    if(job.status==='hidden'){if(i>=0)captures.splice(i,1);}
    else if(i>=0)captures[i]=job;else captures.unshift(job);
    $('capError').textContent='';paint();
  }
  const actions=createCaptureActions({request:req,updated:updateRecord,notice:m=>{$('capNote').textContent=m;},
    choices:()=>new Map([['igm','Dengue IgM · Vircell'],['ns1','Dengue NS1 · Meril'],...Array.from($('kitCatalog').options).filter(o=>o.value).map(o=>['kit-'+o.value,o.textContent])])});
  function expand(flag){rows.hidden=!flag;$('capInbox').setAttribute('aria-expanded',String(flag));$('capInbox').textContent=flag?'Ocultar bandeja':'Ver bandeja';}
  function paint(){
    const ready=captures.filter(r=>r.status==='ready').length, processing=captures.filter(pending).length;
    const failed=captures.filter(r=>r.status==='failed').length;
    const count=[ready&&(ready===1?'1 captura lista para revisar':ready+' capturas listas para revisar'),processing&&(processing+' en proceso'),failed&&(failed+' por reintentar')].filter(Boolean).join(' · ');
    $('capState').textContent=count||'Las fotos del lector que envíes desde el celular aparecerán aquí.';
    if(ready&&!autoOpened){expand(true);autoOpened=true;}if(!ready)autoOpened=false;
    const sig=JSON.stringify(captures.map(j=>[j.id,j.status,name(j.kit),j.kit,j.revision,j.message]));
    if(sig===revision)return;revision=sig;
    function entry(j){
      const stamp=new Date(j.created).toLocaleString('es-PE',{timeZone:'America/Lima',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
      const button=['ready','applied'].includes(j.status)?'<button data-review="'+esc(j.id)+'" type="button">'+(j.status==='ready'?'Revisar lectura':'Volver a ver')+'</button>':j.status==='failed'?'<button data-retry="'+esc(j.id)+'" type="button">Reintentar lectura</button>':'';
      const move=['applied','discarded'].includes(j.status)?'':'<button type="button" data-edit="'+esc(j.id)+'">Cambiar ensayo</button>';
      const remove=j.status==='applied'?'':'<button type="button" class="capRemove" data-archive="'+esc(j.id)+'">'+(j.status==='discarded'?'Recuperar':'× Descartar')+'</button>';
      const hide=['applied','discarded'].includes(j.status)?'<button type="button" class="capHide" data-hide="'+esc(j.id)+'" title="Quitar de la bandeja" aria-label="Quitar de la bandeja: '+esc(name(j.kit)+' · '+stamp)+'">×</button>':'';
      return '<div class="capRow"><div><strong>'+esc(name(j.kit))+'</strong>'+esc(j.number?' · Ficha '+j.number:'')+'<small>'+esc(stamp)+' · <span class="'+(j.status==='ready'?'ready':'')+'">'+esc(stateText[j.status]||'Descartada')+'</span></small>'+(j.status==='failed'&&j.message?'<small>'+esc(j.message)+'</small>':'')+'</div><div class="capButtons">'+button+move+remove+hide+'</div></div>';
    }
    function group(status,title){
      const items=captures.filter(j=>j.status===status);
      return items.length?'<details id="group-'+status+'"'+(rows.querySelector('#group-'+status)?.open?' open':'')+'><summary>'+title+' ('+items.length+')</summary>'+items.map(entry).join('')+'</details>':'';
    }
    rows.innerHTML=captures.filter(j=>!['applied','discarded'].includes(j.status)).map(entry).join('')+group('applied','Capturas aplicadas')+group('discarded','Descartadas')||'<p class="help">Todavía no hay capturas.</p>';
  }
  function todayInLima(value){
    return new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Lima'}).format(new Date(value));
  }
  function canReceive(job){
    if(!job.automatic||job.status!=='ready'||job.revision||document.hidden||quick||S.selected||document.querySelector('dialog[open]'))return false;
    if(document.activeElement?.matches('input,textarea,select,[contenteditable=true]'))return false;
    if(S.key!==job.kit&&JSON.stringify(run())!==JSON.stringify(fresh(S.key)))return false;
    const target=S.drafts[job.kit];
    if(target){
      const number=target.meta.number.trim();
      if(number)return Boolean(job.number&&number===job.number);
      if(JSON.stringify(target)!==JSON.stringify(fresh(job.kit)))return false;
    }
    return todayInLima(job.created)===todayInLima(Date.now());
  }
  function prepareIncoming(){
    if(reading)return;
    const queued=captures.filter(j=>j.status==='ready'||pending(j));
    const candidates=queued.filter(j=>canReceive(j)&&!offered.has(j.id)&&!queued.some(other=>
      other.id!==j.id&&other.kit===j.kit&&(!S.drafts[j.kit]?.meta.number.trim()||!other.number||other.number===j.number)));
    if(candidates.length!==1)return;
    const job=candidates[0];offered.add(job.id);void review(job.id,true);
  }
  function canTransfer(job){
    const data=scanState.aiResult,rows=scanState.suggestions;
    if(scanState.mobileCapture?.id!==job.id||!data||!['single','dual'].includes(data.format)||data.layout||data.flags.length||data.differences.length)return false;
    if(data.format==='dual'&&(!Object.hasOwn(dualMethods,job.method)||!scanState.dualOrder||data.agreedOrder!==scanState.dualOrder||job.method!==scanState.dualMethod))return false;
    if(data.agreedReport!==assayFamily()||$('scanReview').hidden||$('scanApply').disabled)return false;
    if(Object.values(run().wells).some(v=>v.od)||Object.keys(run().bandsByWell).length)return false;
    const chosen=new Set(rows.filter(r=>r.take).map(r=>r.w));
    if(!chosen.size||!controlsInPhoto(data.wells).every(w=>chosen.has(w))||!entries().every(w=>chosen.has(w)))return false;
    return rows.every(r=>r.take||(!controlAt(r.w)&&!item(r.w).id&&(data.format==='dual'?units(r.topBand.od)===0&&units(r.bottomBand.od)===0:units(r.od)===0)));
  }
  async function sync(){
    if(!online||loading||document.hidden)return;loading=true;
    try{
      const start=edits,list=await req(api);if(start!==edits)return;captures=list;paint();
      const active=captures.filter(pending).slice(0,8),changes=await Promise.allSettled(active.map(j=>req(api+'/'+j.id+'/actualizar',{method:'POST'})));
      if(start!==edits)return;
      for(const change of changes)if(change.status==='fulfilled'){const i=captures.findIndex(j=>j.id===change.value.id);if(i>=0)captures[i]=change.value;}
      if(changes.length){captures=captures.filter(j=>j.status!=='hidden');paint();}prepareIncoming();
    }catch(e){$('capState').textContent=e.message;}finally{loading=false;}
  }
  $('capPair').onclick=()=>{$('capCopyState').textContent='';$('capLink').showModal();};
  $('capCopy').onclick=async()=>{const url=$('capPhoneUrl').href;try{await navigator.clipboard.writeText(url);$('capCopyState').textContent='Enlace copiado.';}catch{$('capCopyState').textContent=url;}};
  $('capInbox').onclick=()=>{if(!online){location.assign(kitOnline);return;}expand(rows.hidden);sync();};
  async function review(id,automatic=false){
    if(reading)return;reading=true;$('capError').textContent='';
    try{
      const job=await req(api+'/'+id);
      if(!['applied','ready'].includes(job.status))throw Error('La lectura aún no está lista.');
      if(job.kit.startsWith('kit-')&&!profiles[job.kit]){
        const record=await req('/api/kits/'+job.kit.slice(4));attachKit(record.id,record.profile);
      }
      if(!profiles[job.kit])throw Error('No se pudo identificar el kit de esta foto.');
      const target=S.drafts[job.kit],num=target.meta.number.trim();
      if(job.number&&num&&num!==job.number)throw Error('La foto es de la ficha '+job.number+' y la ficha abierta de ese ensayo es '+num+'. Guarda tu trabajo y abre o inicia la ficha correspondiente.');
      const response=await fetch(api+'/'+id+'/foto',{credentials:'same-origin',cache:'no-store'});
      if(!response.ok||!(response.headers.get('content-type')||'').startsWith('image/'))throw Error('No se pudo abrir la foto de esta lectura.');
      const blob=await response.blob();
      if(document.querySelector('dialog[open]'))throw Error('Cierra la ventana abierta para revisar esta captura.');
      if(automatic&&!canReceive(job)){offered.delete(id);return;}
      S.key=job.kit;renderAll();showScan('image');
      const ticket=scanState.epoch,img=$('scanImg');scanState.url=URL.createObjectURL(blob);img.src=scanState.url;
      await img.decode();
      if(ticket!==scanState.epoch)return;
      const c=document.createElement('canvas');c.width=img.naturalWidth;c.height=img.naturalHeight;
      const g=c.getContext('2d',{willReadFrequently:true});g.drawImage(img,0,0);scanState.rawCanvas=c;
      if(job.result.format==='dual'){
        const grid=detectDualGeometry(g.getImageData(0,0,c.width,c.height));
        if(grid)scanState.aiRects=new Map(grid.rects.map(r=>[r.w+r.band,r]));
      }
      scanState.mobileCapture=job;scanState.firstRead=job.result;scanState.aiBlob=blob;
      $('scanKit').textContent='Captura del celular · '+name(job.kit)+(job.number?' · Ficha '+job.number:'');
      $('scanPreview').hidden=false;await submitImage();
      if(!automatic||ticket!==scanState.epoch||!scanState.aiResult)return;
      if(scanState.dual&&scanState.dualOrder&&Object.hasOwn(dualMethods,job.method))selectDualMethod(job.method);
      if(canTransfer(job)){
        scanState.autoTransfer=true;
        try{await $('scanForm').onsubmit({preventDefault(){}});}finally{scanState.autoTransfer=false;}
        if(!$('scanDialog').open)$('capNote').textContent='La foto del celular llenó los pocillos de '+name(job.kit)+(job.number?' · Ficha '+job.number:'')+'.';
      }else if(!$('scanReview').hidden){
        $('scanStatus').textContent=scanState.dual?'Bandas de la foto cargadas. Revisa las lecturas y elige qué DO transferir a la ficha.':'Foto cargada. Revisa los pocillos seleccionados antes de aplicar a la ficha.';
      }
    }catch(e){$('capError').textContent=e.message;if($('scanDialog').open)$('scanErr').textContent=e.message;}finally{reading=false;}
  }
  rows.onclick=async e=>{
    const {edit,archive,hide}=e.target.dataset;
    if(edit||archive||hide){
      const btn=e.target;btn.disabled=true;
      try{
        if(edit)await actions.edit(edit);
        else{const job=captures.find(j=>j.id===(hide||archive));if(job)await (hide?actions.hide(job):actions.archive(job));}
      }
      catch(err){$('capError').textContent=err.message;}finally{btn.disabled=false;}return;
    }
    if(e.target.dataset.review){await review(e.target.dataset.review);return;}
    if(e.target.dataset.retry){const btn=e.target;btn.disabled=true;$('capError').textContent='';
      try{const j=await req(api+'/'+btn.dataset.retry+'/reintentar',{method:'POST'});if(j.message)$('capError').textContent=j.message;await sync();}
      catch(err){$('capError').textContent=err.message;}finally{btn.disabled=false;}}
  };
  window.addEventListener('captura-cambiar',e=>{actions.edit(e.detail.id,e.detail).catch(err=>{$('capError').textContent=err.message;});});
  window.addEventListener('captura-aplicada',e=>{updateRecord(e.detail);});
  if(online){sync();setInterval(sync,9000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync();});window.addEventListener('online',sync);}
  else $('capState').textContent='Abre la ficha en línea para recibir las fotos de tu celular.';
})();
