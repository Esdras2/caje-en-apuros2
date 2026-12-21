// Utilidades para probar el servidor sin red, con Postgres en memoria.
import { createRequire } from 'node:module';
import { memoryDb } from '../scripts/memory-db.js';
import { run } from '../api/_lib/http.js';
import * as routes from '../api/_lib/routes.js';

export const { CONFIG, Core, Progress } = createRequire(import.meta.url)('./helpers.js');
export const ENV = { TOKEN_SECRET: 'secreto-de-pruebas-123456', INVITE_CODE: 'invita-pruebas' };
// Miércoles 16 de diciembre de 2026, 12:00 en Mazatlán.
export const NOW = Date.parse('2026-12-16T19:00:00Z');
export const DAY = 86400000;

export async function server() {
  const db = await memoryDb();
  const app = {
    db, now: NOW, env: { ...ENV },
    async call(route, path, { body, raw, token } = {}) {
      const headers = {};
      if (token) headers.authorization = `Bearer ${token}`;
      const payload = raw ?? (body === undefined ? undefined : JSON.stringify(body));
      const request = new Request(`http://prueba${path}`, { method: payload === undefined ? 'GET' : 'POST', headers, body: payload });
      const res = await run(routes[route], request, { db: app.db, env: app.env, now: app.now });
      return { status: res.status, data: await res.json(), headers: res.headers };
    },
    register: (nick, extra = {}) => app.call('register', '/api/register', { body: { nick, color: 1, pin: '1234', invite: ENV.INVITE_CODE, ...extra } }),
    async user(nick) { return (await app.register(nick)).data.token; },
    login: (nick, pin = '1234') => app.call('login', '/api/login', { body: { nick, pin } }),
    week: () => app.call('week', '/api/week'),
    score: (token, body) => app.call('score', '/api/score', { token, body: { ruleset: 'r1', level: 1, score: 1000, mode: 'free', ...body } }),
    async weekly(token, points, extra = {}) {
      const w = (await app.week()).data;
      return app.score(token, { mode: 'weekly', level: w.level, seed: w.seed, score: points, ...extra });
    },
    top: (mode, more = '') => app.call('top', `/api/top?mode=${mode}${more}`)
  };
  return app;
}
