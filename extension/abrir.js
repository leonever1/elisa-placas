'use strict';

const ficha = 'http://localhost:8787/';
let abriendo;

async function abrirFicha(desde) {
  const candidatas = await chrome.tabs.query({url: ficha + '*', windowType: 'normal'});
  const fichas = candidatas.filter(tab => {
    if (!tab.url) return false;
    const ruta = new URL(tab.url).pathname;
    return tab.incognito === desde.incognito && (ruta === '/' || ruta === '/index.html');
  });
  const locales = fichas.filter(tab => tab.windowId === desde.windowId);
  const elegibles = locales.length ? locales : fichas;
  const actual = elegibles.find(tab => tab.id === desde.id) ||
    elegibles.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0];
  if (actual) {
    try {
      await chrome.tabs.update(actual.id, {active: true});
      await chrome.windows.update(actual.windowId, {focused: true});
      return;
    } catch {
      // La pestaña o su ventana puede haberse cerrado durante la búsqueda.
    }
  }
  await chrome.tabs.create({url: ficha, windowId: desde.windowId});
}

chrome.action.onClicked.addListener(desde => {
  if (!abriendo) abriendo = abrirFicha(desde).finally(() => { abriendo = undefined; });
  return abriendo;
});
