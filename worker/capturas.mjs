// A capture belongs to the signed-in account. Conditional writes let two devices
// refresh the same reading without submitting it twice or undoing a review.
const captureApi='https://api.openai.com/v1/responses';
const captureSummary=({id,kit,number,created,status,hidden,discarded,result,message,automatic=false,method='',revision=0})=>({
  id,kit,number,created,automatic,method,status:hidden?'hidden':discarded?'discarded':status,revision,report:result?.report||'unknown',
  ...(status==='failed'&&message?{message}: {})
});
const capturePending=s=>['received','starting','processing'].includes(s);
// Keep the same column representation as desktop. An empty column needs no
// output, whether the reader displays one measured strip or the full plate.
function captureInput(bytes,type){
  const input=reportInput(bytes,type);
  input.background=true;input.store=true;
  input.instructions+=' This mobile capture is for original plate-reader data only. Never transcribe specimen codes. Return codes=[] and omit entirely blank columns even when their headings are visible. For unrelated images return unreadable.';
  input.input[0].content[0].text='Copy the measured wells of this reader matrix, preserving coordinates, inequality signs and decimal digits.';
  return input;
}
function captureResult(response){
  const text=response.output.flatMap(i=>i.content||[]).filter(c=>c.type==='output_text').map(c=>c.text).join('');
  const raw=JSON.parse(text);
  // Current captures use the same column arrays as desktop. In-flight jobs
  // created with the former compact format can still finish.
  if(Array.isArray(raw.columns))return readCompletedReport(response);
  const columns=[];
  for(const [n,col] of Object.entries(raw.columns)){
    if(col===null)continue;
    const slots=s=>s.split('|').map(x=>['','~','?'].includes(x.trim())?null:x.trim());
    columns.push({number:Number(n),upper:slots(col.upper),lower:col.lower?slots(col.lower):[],uncertain:Array.from(col.uncertain)});
  }
  const result=parseReport({...raw,columns,codes:[]});
  if(result.format==='unreadable'||!result.wells.length)kitFail('La imagen no muestra una tabla legible del lector. Toma otra foto de la tabla completa.');
  return result;
}
async function captureRead(bucket,key){
  const obj=await bucket.get(key);
  if(!obj)kitFail('Esa captura no está en tu bandeja.',404);
  return {job:await obj.json(),etag:obj.etag};
}
async function captureWrite(bucket,key,job,etag){
  return bucket.put(key,JSON.stringify(job),{
    onlyIf:etag?{etagMatches:etag}:{etagDoesNotMatch:'*'},
    httpMetadata:{contentType:'application/json'},
    customMetadata:{summary:encodeURIComponent(JSON.stringify(captureSummary(job)))}
  });
}
function captureView(job){
  const view=captureSummary(job);
  if(job.message)view.message=job.message;
  if(job.result)view.result=job.result;
  return view;
}
async function captureDestination(bucket,who,kit){
  if(['igm','ns1'].includes(kit))return kit;
  if(typeof kit!=='string'||!kit.startsWith('kit-')||!kitIdPattern.test(kit.slice(4)))kitFail('Selecciona un ensayo de la lista.');
  const record=await bucket.get('kit-library/'+encodeURIComponent(who)+'/records/'+kit.slice(4));
  if(!record)kitFail('El kit seleccionado no está en tu catálogo.',404);
  return (await record.json()).profile.mode;
}
async function captureEdit(bucket,key,action,input){
  for(let attempt=0;attempt<5;attempt++){
    const {job,etag}=await captureRead(bucket,key),rev=job.revision||0;
    if(job.hidden){
      if(action==='ocultar')return job;
      kitFail('Esta captura ya se quitó de la bandeja.',409);
    }
    if(input.revision!==rev)kitFail('La captura cambió en otro dispositivo. Cierra esta ventana y vuelve a abrirla.',409);
    if(action==='ocultar'){
      if(!job.discarded&&job.status!=='applied')kitFail('Puedes quitar una captura después de aplicarla o descartarla.',409);
      job.hidden=true;
    }else if(action==='destino'){
      if(job.discarded||job.status==='applied')kitFail('Solo puedes cambiar una captura activa pendiente de aplicar.',409);
      if(job.kit===input.kit)return job;
      job.kit=input.kit;job.method='';
    }else{
      const discard=action==='descartar';
      if(Boolean(job.discarded)===discard)return job;
      job.discarded=discard;
    }
    job.revision=rev+1;
    if(await captureWrite(bucket,key,job,etag))return job;
  }
  kitFail('La captura se está actualizando. Vuelve a intentarlo.',409);
}
function captureProviderError(code){
  if(code===429||code===402)return 'El servicio alcanzó un límite de uso. Puedes reintentar la lectura.';
  if(code===401||code===403)return 'El servicio de lectura requiere revisar su configuración.';
  return 'El servicio no completó la lectura. Puedes reintentar con esta foto.';
}
async function captureAdvance(bucket,key,imageKey,env,retry=false){
  const current=await captureRead(bucket,key),j=current.job;
  if(!capturePending(j.status)&&!(retry&&j.status==='failed'))return j;
  if((j.status==='starting'||j.status==='processing')&&Date.now()<j.next)return j;
  const headers={authorization:'Bearer '+env.OPENAI_API_KEY,'content-type':'application/json'};
  let next={...j};
  let tag=current.etag,providerId=j.provider;
  try{
    if(!providerId||j.status==='failed'){
      const direct=j.directFallback===true||(retry&&j.status==='failed');
      const lease={...j,status:'starting',provider:null,message:'',startedAt:Date.now(),next:Date.now()+(direct?125000:60000)};
      const claimed=await captureWrite(bucket,key,lease,tag);
      if(!claimed)return (await captureRead(bucket,key)).job;
      tag=claimed.etag;next={...lease};
      const photo=await bucket.get(imageKey);
      if(!photo)kitFail('No se encontró la foto original. Vuelve a tomarla.');
      const bytes=new Uint8Array(await photo.arrayBuffer());
      const input=direct?reportInput(bytes,photo.httpMetadata.contentType):captureInput(bytes,photo.httpMetadata.contentType);
      // Keep the asynchronous result retrievable if both devices close. Release
      // the provider copy as soon as the parsed reading is durably archived.
      const res=await fetch(captureApi,{method:'POST',headers,signal:AbortSignal.timeout(direct?110000:45000),body:JSON.stringify(input)});
      if(!res.ok)kitFail(captureProviderError(res.status));
      const data=await res.json();if(!/^resp_[a-zA-Z0-9_-]+$/.test(data.id||''))kitFail('No se pudo iniciar la lectura. Puedes reintentar.');
      providerId=data.id;next.provider=providerId;
      captureStatus(next,data,direct);
      if(direct&&next.status==='ready')providerId=null;
    }else{
      const res=await fetch(captureApi+'/'+providerId,{headers:{...headers,'cache-control':'no-cache'},cache:'no-store',signal:AbortSignal.timeout(15000)});
      if(!res.ok){
        if([429,500,502,503,504].includes(res.status))return j;
        kitFail(res.status===404?'La lectura ha caducado. Puedes volver a procesar la foto guardada.':captureProviderError(res.status));
      }
      captureStatus(next,await res.json());
    }
  }catch(e){
    if(j.status==='processing'&&!e.status)return j;
    next.status='failed';next.message=e.status?e.message:'No se pudo iniciar la lectura. La foto está guardada.';next.next=0;
  }
  const releaseProvider=['ready','failed','received'].includes(next.status);
  if(releaseProvider)delete next.provider;
  let saved=await captureWrite(bucket,key,next,tag);
  for(let i=0;!saved&&i<5;i++){
    const {job,etag}=await captureRead(bucket,key);
    // Merge independent receiver edits made while the reader was working.
    if(job.status!==(j.provider?j.status:'starting')||(job.provider||null)!==(j.provider||null))return job;
    Object.assign(next,{kit:job.kit,revision:job.revision||0,discarded:Boolean(job.discarded),hidden:Boolean(job.hidden)});
    saved=await captureWrite(bucket,key,next,etag);
  }
  if(!saved)return (await captureRead(bucket,key)).job;
  if(releaseProvider&&providerId)await fetch(captureApi+'/'+providerId,{method:'DELETE',headers,signal:AbortSignal.timeout(4000)}).catch(()=>{});
  return next;
}
function captureStatus(job,response,direct=false){
  const pending=['queued','in_progress'].includes(response.status);
  const elapsed=Date.now()-(job.startedAt||Date.parse(job.created));
  if(!direct&&!job.directFallback&&(response.status==='incomplete'||(pending&&elapsed>75000))){
    job.directFallback=true;job.status='received';job.next=0;return;
  }
  if(response.status==='completed'){
    let result;
    try{result=captureResult(response);}catch(e){kitFail(e.status?e.message:'Hay posiciones ambiguas en la foto. Toma una foto más nítida.');}
    if(result.format==='codes')kitFail('Esta imagen contiene códigos. Fotografía la tabla de lecturas del equipo.');
    job.result=result;job.status='ready';job.next=0;return;
  }
  if(!pending)kitFail('La lectura quedó incompleta. Puedes reintentar con la foto guardada.');
  job.status='processing';job.next=Date.now()+3500;
}
async function captureSettle(bucket,key,img,env){
  for(let i=0;i<4;i++){
    await new Promise(r=>setTimeout(r,4200));
    const job=await captureAdvance(bucket,key,img,env);
    if(!capturePending(job.status))return;
  }
}
async function mobileRequest(req,env,ctx){
 try{
  const who=req.headers.get('oai-authenticated-user-id');
  if(!who)kitFail('Inicia sesión con la misma cuenta en el celular y la computadora.',401);
  const url=new URL(req.url);
  if(req.method!=='GET'&&req.headers.get('origin')!==url.origin)kitFail('Abre la captura desde la página del laboratorio.',403);
  const bucket=env.BUCKET;if(!bucket)kitFail('La bandeja no está disponible.',503);
  const root='capture-v1/'+encodeURIComponent(who)+'/', prefix=root+'jobs/';
  const [id,action,...extra]=url.pathname.replace(/^\/api\/capturas\/?/,'').split('/');
  if(!id&&req.method==='GET'){
    let cursor;const rows=[];
    do{const list=await bucket.list({prefix,cursor,include:['customMetadata']});
      for(const object of list.objects){
        if(!object.customMetadata?.summary)continue;
        const row=JSON.parse(decodeURIComponent(object.customMetadata.summary));
        if(row.status!=='hidden')rows.push(row);
      }
      cursor=list.truncated?list.cursor:undefined;
    }while(cursor);
    return reply(rows.sort((a,b)=>b.created.localeCompare(a.created)));
  }
  if(!kitIdPattern.test(id)||extra.length)kitFail('Captura no encontrada.',404);
  const key=prefix+id,img=root+'photos/'+id;
  if(req.method==='PUT'&&!action){
    const kit=url.searchParams.get('kit')||'',number=(url.searchParams.get('ficha')||'').trim();
    if(!['ns1','igm'].includes(kit)&&!(kit.startsWith('kit-')&&kitIdPattern.test(kit.slice(4))))kitFail('Selecciona el ensayo.');
    if(number.length>40||/[\u0000-\u001f]/.test(number))kitFail('Revisa el número de ficha.');
    const type=req.headers.get('content-type')?.split(';')[0];
    if(!['image/jpeg','image/png','image/webp'].includes(type))kitFail('Elige una foto JPG, PNG o WebP.',415);
    const bytes=await imageBytes(req);
    if(!bytes)kitFail('La foto preparada está vacía o supera 5 MB.',413);
    if(!isImageType(bytes,type))kitFail('No se pudo leer el formato de la foto.',415);
    if(!env.OPENAI_API_KEY)kitFail('El lector de imágenes no está disponible.',503);
    if(kit.startsWith('kit-')&&!await bucket.head('kit-library/'+encodeURIComponent(who)+'/records/'+kit.slice(4)))kitFail('El kit seleccionado no está en tu catálogo.',404);
    const digest=await crypto.subtle.digest('SHA-256',bytes);
    const hash=Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');
    const method=url.searchParams.get('method')||'';
    if(!['','450','620','difference'].includes(method))kitFail('Elige una DO de transferencia válida.');
    const fingerprint=[kit,number,hash];if(method)fingerprint.push(method);
    const stamp=encodeURIComponent(JSON.stringify(fingerprint));
    const stored=await bucket.put(img,bytes,{onlyIf:{etagDoesNotMatch:'*'},httpMetadata:{contentType:type},customMetadata:{stamp}});
    if(!stored&&(await bucket.head(img))?.customMetadata?.stamp!==stamp)kitFail('Ya hay otra foto con este identificador. Inicia otra captura.',409);
    const job={id,kit,number,method,automatic:url.searchParams.get('auto')==='1',created:new Date().toISOString(),status:'received'};
    await captureWrite(bucket,key,job);
    const active=await captureAdvance(bucket,key,img,env);
    if(capturePending(active.status)&&ctx?.waitUntil)ctx.waitUntil(captureSettle(bucket,key,img,env).catch(()=>{}));
    return reply(captureView(active),202);
  }
  if(req.method==='GET'&&action==='foto'){
    await captureRead(bucket,key);const photo=await bucket.get(img);if(!photo)kitFail('Foto no encontrada.',404);
    return new Response(photo.body,{headers:{'content-type':photo.httpMetadata.contentType,'cache-control':'private, no-store','x-content-type-options':'nosniff'}});
  }
  if(req.method==='GET'&&!action)return reply(captureView((await captureRead(bucket,key)).job));
  if(req.method==='POST'&&['actualizar','reintentar'].includes(action)){
    const active=await captureAdvance(bucket,key,img,env,action==='reintentar');
    return reply(captureView(active));
  }
  if(req.method==='POST'&&['cotejar','releer'].includes(action)){
    const {job}=await captureRead(bucket,key);
    if(job.hidden||job.discarded||!['ready','applied'].includes(job.status))kitFail('Abre una captura activa con lectura para cotejarla.',409);
    const verifiedKey=root+(action==='releer'?'reread-rows-v2/':'verified-rows-v2/')+id,stored=await bucket.get(verifiedKey);
    if(stored)return reply(await stored.json());
    if(!env.OPENAI_API_KEY)kitFail('El servicio de cotejo no está disponible.',503);
    const photo=await bucket.get(img);if(!photo)kitFail('Falta la foto original del lector.',404);
    let rotated;
    if(req.body&&req.headers.get('content-type')?.split(';')[0]==='image/jpeg'){
      const type='image/jpeg';
      const bytes=await imageBytes(req);if(!bytes||!isImageType(bytes,type))kitFail('No se pudo abrir la vista girada.',415);
      rotated={type,bytes};
    }
    const response=await readImageWithModel(new Uint8Array(await photo.arrayBuffer()),photo.httpMetadata.contentType,env,action==='releer'?'releer':true,rotated);
    if(!response.ok)return response;
    const check=await response.json();
    const inserted=await bucket.put(verifiedKey,JSON.stringify(check),{onlyIf:{etagDoesNotMatch:'*'},httpMetadata:{contentType:'application/json'}});
    return reply(inserted?check:await (await bucket.get(verifiedKey)).json());
  }
  if(req.method==='POST'&&['destino','descartar','recuperar','ocultar'].includes(action)){
    const input=await kitJson(req,1024);
    if(!input||!Number.isSafeInteger(input.revision)||input.revision<0)kitFail('Actualiza la bandeja y vuelve a intentarlo.');
    if(action==='destino')await captureDestination(bucket,who,input.kit);
    return reply(captureView(await captureEdit(bucket,key,action,input)));
  }
  if(req.method==='POST'&&action==='aplicada'){
    const expected=req.body?await kitJson(req,1024):{};
    const {job,etag}=await captureRead(bucket,key);
    if(job.hidden)kitFail('Esta captura ya se quitó de la bandeja.',409);
    if(job.discarded||(expected.kit&&expected.kit!==job.kit)||((expected.revision??0)!==(job.revision||0)))kitFail('La captura se descartó o cambió de ensayo. Vuelve a la bandeja.',409);
    if(job.status==='applied'&&expected.automatic)kitFail('Otra ficha ya recibió esta captura. Puedes consultarla en Capturas aplicadas.',409);
    if(job.status==='applied')return reply(captureView(job));
    if(job.status!=='ready')kitFail('La captura todavía no está lista para aplicar.',409);
    job.status='applied';
    if(!await captureWrite(bucket,key,job,etag))kitFail('La captura cambió. Vuelve a revisarla desde la bandeja.',409);
    return reply(captureView(job));
  }
  return problem('Operación no encontrada.',404);
 }catch(e){return problem(e.status?e.message:'No se pudo acceder a la captura. Inténtalo de nuevo.',e.status||503);}
}
