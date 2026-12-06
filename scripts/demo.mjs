import { createServer } from 'node:http';
import worker from '../dist/server/index.js';

const port = 8787;
const base = 'http://localhost:' + port;
const server = createServer(async (incoming, outgoing) => {
  try {
    const path = new URL(incoming.url, base).pathname;
    if (!['HEAD', 'GET'].includes(incoming.method) || path.startsWith('/api/')) {
      outgoing.writeHead(503, { 'content-type': 'application/json; charset=utf-8' });
      outgoing.end(JSON.stringify({error: 'La demostración local admite la hoja manual. Las funciones en línea requieren autenticación y servicios propios.'}));
      return;
    }
    const request = new Request(new URL(path, base), {method: incoming.method});
    const response = await worker.fetch(request, {}, {});
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    outgoing.end(Buffer.from(await response.arrayBuffer()));
  } catch {
    outgoing.writeHead(500);
    outgoing.end();
  }
});
server.listen(port, '127.0.0.1', () => console.log('Hoja ELISA disponible en ' + base));
