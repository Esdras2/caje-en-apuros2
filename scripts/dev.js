// Servidor local de pruebas: sirve el juego y la API con una base Postgres en memoria (PGlite).
// Los datos se pierden al cerrar. No usa ni necesita secretos reales.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { memoryDb } from './memory-db.js';
import { run } from '../api/_lib/http.js';
import * as routes from '../api/_lib/routes.js';

const ROUTES = {
  'POST /api/register': routes.register,
  'POST /api/login': routes.login,
  'POST /api/logout-all': routes.logoutAll,
  'GET /api/week': routes.week,
  'POST /api/score': routes.score,
  'GET /api/top': routes.top
};
const env = { TOKEN_SECRET: 'solo-para-desarrollo-local', INVITE_CODE: 'cafe-local' };
const port = Number(process.env.PORT) || 3000;
const db = await memoryDb();

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`);
  if (url.pathname === '/' || url.pathname === '/index.html') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    return res.end(await readFile(new URL('../index.html', import.meta.url)));
  }
  const route = ROUTES[`${req.method} ${url.pathname}`];
  if (!route) { res.writeHead(404); return res.end(); }
  const chunks = [];
  let size = 0;
  for await (const c of req) if ((size += c.length) <= 4096) chunks.push(c);
  const request = new Request(url, {
    method: req.method, headers: req.headers,
    body: req.method === 'POST' ? Buffer.concat(chunks) : undefined
  });
  const out = await run(route, request, { db, env, now: Date.now() });
  res.writeHead(out.status, Object.fromEntries(out.headers));
  res.end(await out.text());
}).listen(port, '127.0.0.1', () => {
  console.log(`Juego en http://localhost:${port}  (código de invitación: ${env.INVITE_CODE})`);
});
