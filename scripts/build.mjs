import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
const root = new URL('../', import.meta.url);
const file = path => new URL(path,root);
const origin = new URL(process.env.APP_ORIGIN || 'http://localhost:8787');
if ((origin.protocol !== 'https:' && !(origin.protocol === 'http:' && origin.hostname === 'localhost')) ||
    origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) {
  throw new Error('APP_ORIGIN debe ser un origen HTTPS o http://localhost con puerto opcional.');
}
const qr = execFileSync(process.env.PYTHON || 'python3', [
  new URL('scripts/build-assets.py', root).pathname, origin.origin
], {encoding:'utf8'}).trim();
const [worker,kitApi,captureApiSource,verificationApi,template,workspace,pdfTools,pdfLib,inbox,phone,actions,actionCss,phoneServiceWorker,icon,icon192]=await Promise.all([
  ...['worker/index.mjs','worker/kits.mjs','worker/capturas.mjs','worker/cotejo.mjs','web/index.html','web/kits.js','web/kit-pdf.js','web/vendor/pdf-lib.min.js','web/bandeja.js','web/celular.html','web/capture-actions.js','web/capture-actions.css','web/celular-sw.js'].map(path=>readFile(file(path),'utf8')),
  ...['web/captura-icon.png','web/captura-icon-192.png'].map(path=>readFile(file(path),'base64'))
]);
const extensionDir=file('extension/');
const manifest=JSON.parse(await readFile(new URL('manifest.json',extensionDir),'utf8'));
const extensionZip = await readFile(file('dist/extension-elisa.zip'), 'base64');
const [offlineIcon,plateIcon]=await Promise.all([
  readFile(new URL(manifest.icons['32'],extensionDir),'base64'),
  readFile(file('web/placa-elisa-v1.ico'),'base64')
]);
const page=template.replaceAll('http://localhost:8787',origin.origin).replaceAll('__OFFLINE_PLATE_ICON__',offlineIcon)
  .replace('</style>',()=>actionCss+'\n</style>').replace('src="/captura-qr.png"','src="data:image/png;base64,'+qr+'"')
  .replace('<!-- kit-module -->',()=>'<script id="kitCode">\n'+pdfTools+'\n'+workspace+'\n</script>')
  .replace('<!-- capture-module -->',()=>'<script id="captureCode">\n'+actions+'\n'+inbox+'\n</script>');
const strings={worksheetHtml:page,plateIcon,extensionZip,pdfLibrary:pdfLib,phoneHtml:phone.replace('</style>',()=>actionCss+'\n</style>').replace('<!-- capture-actions -->',()=>'<script>'+actions+'</script>'),phoneQR:qr,phoneIcon:icon,phoneIcon192:icon192,phoneServiceWorker};
const declarations=Object.entries(strings).map(([name,value])=>'const '+name+'='+JSON.stringify(value)+';');
await mkdir(file('dist/server'),{recursive:true});
await writeFile(file('dist/server/index.js'),[...declarations,kitApi,captureApiSource,verificationApi,worker].join('\n'));
await writeFile(file('dist/Hoja-ELISA.html'),page);
