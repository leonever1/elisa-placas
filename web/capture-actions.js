// Both devices edit the same capture and use its revision to detect stale dialogs.
function createCaptureActions({request,choices,updated,notice}){
  const dialog=document.createElement('dialog');
  dialog.className='captureEdit';
  dialog.setAttribute('aria-labelledby','captureEditTitle');
  dialog.innerHTML='<form><h2 id="captureEditTitle">Cambiar ensayo</h2><p data-current></p><details><summary>Ver foto original</summary><img alt="Foto del informe del lector"></details><p data-report></p><label>Ensayo de destino<select required></select></label><p role="alert"></p><div class="actions"><button type="button" data-cancel>Cancelar</button><button class="primary" type="submit">Guardar cambio</button></div></form>';
  document.body.append(dialog);
  const select=dialog.querySelector('select'),submit=dialog.querySelector('[type=submit]'),feedback=dialog.querySelector('[role=alert]');
  let active=null,working=false;
  dialog.querySelector('[data-cancel]').onclick=()=>{if(!working)dialog.close();};
  dialog.addEventListener('cancel',e=>{if(working)e.preventDefault();});
  dialog.addEventListener('close',()=>{active=null;dialog.querySelector('img').removeAttribute('src');});
  select.onchange=()=>{submit.disabled=working||!active||select.value===active.kit;};
  function family(key){return key==='igm'?'IgM':'NS1';}
  async function edit(id,existing){
    if(dialog.open||working)return;
    const job=existing||await request('/api/capturas/'+id);
    if(['applied','discarded'].includes(job.status))throw Error('Esta captura ya no está pendiente. Actualiza la bandeja.');
    if(dialog.open)return;
    const list=choices(),report=job.result?.report||job.report;
    active=job;select.replaceChildren();
    for(const [key,title] of list)select.add(new Option(title,key));
    dialog.querySelector('[data-current]').textContent='Ensayo actual · '+(list.get(job.kit)||'Kit registrado')+(job.number?' · Ficha '+job.number:'');
    const known=['ns1','igm'].includes(report);
    dialog.querySelector('[data-report]').textContent=known?'En la foto se lee dengue '+family(report)+'. Confirma el kit que usaste.':'Selecciona el kit que usaste para esta placa.';
    dialog.querySelector('details').open=false;dialog.querySelector('img').src='/api/capturas/'+id+'/foto';
    select.value=known&&['igm','ns1'].includes(job.kit)&&report!==job.kit?report:job.kit;
    if(!select.value)select.selectedIndex=0;
    feedback.textContent='';select.onchange();dialog.showModal();
  }
  const post=(job,action,data={})=>request('/api/capturas/'+job.id+'/'+action,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({revision:job.revision||0,...data})});
  dialog.querySelector('form').onsubmit=async e=>{
    e.preventDefault();if(!active||working||!select.value||select.value===active.kit)return;
    working=true;submit.disabled=true;select.disabled=true;
    try{const updatedJob=await post(active,'destino',{kit:select.value});updated(updatedJob);dialog.close();notice('Captura enviada a '+(choices().get(updatedJob.kit)||'su nuevo kit')+'.');}
    catch(err){feedback.textContent=err.message;}finally{working=false;select.disabled=false;select.onchange();}
  };
  async function archive(job){
    const restore=job.status==='discarded';
    const updatedJob=await post(job,restore?'recuperar':'descartar');
    updated(updatedJob);notice(restore?'Captura recuperada.':'Captura descartada. Puedes recuperarla en «Descartadas».');
  }
  async function hide(job){
    const updatedJob=await post(job,'ocultar');
    updated(updatedJob);notice('Captura retirada de la bandeja.');
  }
  return {edit,archive,hide};
}
