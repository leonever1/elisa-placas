'use strict';
// Only handle navigation to the camera. The browser sends photos and API requests directly.
self.addEventListener('fetch',event=>{
  const {request}=event;
  if(request.mode!=='navigate'||request.method!=='GET')return;
  const url=new URL(request.url);
  if(url.origin!==self.location.origin||!['/celular','/celular/'].includes(url.pathname))return;
  event.respondWith(fetch(request).catch(()=>new Response(
    '<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Captura ELISA</title><main style="font:1rem/1.5 system-ui;max-width:28rem;margin:3rem auto;padding:1rem"><h1>Captura ELISA</h1><p>Conéctate a internet para tomar y enviar la foto del lector.</p><a href="/celular">Reintentar</a></main></html>',
    {status:503,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}}
  )));
});
