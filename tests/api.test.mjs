import test, { after, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG, Core, DAY, ENV, NOW, server } from './online-helpers.mjs';
import { RULESETS, CURRENT_RULESET, scoreCap, theoreticalMax } from '../api/_lib/rules.js';
import { seedFor, weekInfo } from '../api/_lib/week.js';
import { makeToken, readToken } from '../api/_lib/auth.js';
import { run } from '../api/_lib/http.js';
import * as routes from '../api/_lib/routes.js';

// Una sola base en memoria; se vacía antes de cada prueba.
const app = await server();
beforeEach(async () => {
  app.now = NOW; app.env = { ...ENV };
  await app.db.query('truncate users, level_best, weekly_best, weekly_champ restart identity');
});
after(() => app.db.close());

const rows = (sql, p) => app.db.query(sql, p);

describe('reglas', () => {
  test('el servidor usa las mismas reglas que el juego', () => {
    assert.equal(CURRENT_RULESET, CONFIG.ruleset);
    const r = RULESETS[CONFIG.ruleset];
    assert.deepEqual(r.levels, CONFIG.levels.map(l => ({ required: l.required, stations: l.stations })));
    for (const l of CONFIG.levels) assert.deepEqual([l.tFill, l.time], [r.tFill, r.time]);
    for (const k of ['perCup', 'bonusPerSec', 'streakStep', 'streakCap']) assert.equal(r[k], CONFIG.scoring[k]);
  });

  test('el tope teórico coincide con una partida perfecta en el Core', () => {
    CONFIG.levels.forEach((L, i) => {
      const g = Core.create(L, 7); g.start();
      while (g.state.phase === 'playing') {
        const started = [];
        g.state.cups.forEach((c, k) => {
          const t = g.state.queue.find(x => x.by == null);
          if (!t) return;
          for (const [ing, n] of Object.entries(t.recipe)) for (let q = 0; q < n; q++) g.addIngredient(k, ing);
          g.startBrew(k);
          started.push(k);
        });
        g.tick(L.tFill);
        for (const k of started) g.serve(k);
      }
      assert.equal(g.state.score, theoreticalMax('r1', i + 1));
    });
    assert.deepEqual([1, 2, 3, 4, 5].map(l => scoreCap('r1', l)), [44040, 55560, 59784, 65736, 74184]);
  });
});

describe('semana', () => {
  const at = iso => weekInfo('r1', Date.parse(iso));

  test('cambia el lunes 00:00 de Mazatlán (UTC-7), no el de UTC', () => {
    const before = at('2026-12-21T06:59:59Z'), after_ = at('2026-12-21T07:00:00Z');
    assert.equal(before.week_id, '2026-12-14');
    assert.equal(before.closes_in, 1);
    assert.equal(after_.week_id, '2026-12-21');
    assert.equal(after_.closes_in, 7 * 86400);
  });

  test('respeta un horario de verano pasado (Intl, sin desfase fijo)', () => {
    // En julio de 2021 Mazatlán estaba en UTC-6.
    assert.equal(at('2021-07-05T06:00:00Z').week_id, '2021-07-05');
    assert.equal(at('2021-07-05T05:59:59Z').week_id, '2021-06-28');
  });

  test('el nivel rota 3, 4, 5 y la semilla es estable', () => {
    const levels = [0, 1, 2, 3].map(i => weekInfo('r1', NOW + i * 7 * DAY).level);
    assert.equal(new Set(levels.slice(0, 3)).size, 3);
    assert.equal(levels[3], levels[0]);
    assert.ok(levels.every(l => l >= 3 && l <= 5));
    assert.equal(seedFor('r1', '2026-12-14'), seedFor('r1', '2026-12-14'));
    assert.notEqual(seedFor('r1', '2026-12-14'), seedFor('r1', '2026-12-21'));
    assert.ok(Number.isInteger(seedFor('r1', '2026-12-14')) && seedFor('r1', '2026-12-14') < 2 ** 32);
  });

  test('GET /api/week: happy path', async () => {
    const r = await app.week();
    assert.equal(r.status, 200);
    assert.deepEqual(r.data, weekInfo('r1', NOW));
  });

  test('GET /api/week: ruleset desconocido', async () => {
    const r = await app.call('week', '/api/week?ruleset=r9');
    assert.equal(r.status, 400);
    assert.equal(r.data.error, 'ruleset_desconocido');
  });
});

describe('registro', () => {
  test('happy path: crea la cuenta y devuelve sesión; el PIN no se guarda', async () => {
    const r = await app.register('Ana_1');
    assert.equal(r.status, 201);
    assert.equal(r.data.nick, 'Ana_1');
    assert.ok(r.data.token);
    const [u] = await rows('select * from users');
    assert.equal(u.nick_lc, 'ana_1');
    assert.ok(u.salt && u.pin_hash && u.pin_hash !== '1234');
  });

  test('dos cuentas con el mismo PIN tienen sal y hash distintos', async () => {
    await app.register('ana'); await app.register('beto');
    const [a, b] = await rows('select salt, pin_hash from users order by id');
    assert.notEqual(a.salt, b.salt);
    assert.notEqual(a.pin_hash, b.pin_hash);
  });

  test('no happy: apodo repetido sin distinguir mayúsculas', async () => {
    await app.register('Ana');
    const r = await app.register('ANA');
    assert.equal(r.status, 409);
    assert.equal(r.data.error, 'apodo_en_uso');
  });

  test('no happy: datos inválidos e invitación incorrecta', async () => {
    const cases = [
      [{ invite: 'otra' }, 403, 'invitacion'],
      [{ invite: undefined }, 403, 'invitacion'],
      [{ nick: 'ab' }, 400, 'apodo_invalido'],
      [{ nick: 'demasiado_largo' }, 400, 'apodo_invalido'],
      [{ nick: 'con espacio' }, 400, 'apodo_invalido'],
      [{ nick: '<b>x</b>' }, 400, 'apodo_invalido'],
      [{ color: 8 }, 400, 'color_invalido'],
      [{ color: '1' }, 400, 'color_invalido'],
      [{ pin: '123' }, 400, 'pin_invalido'],
      [{ pin: 1234 }, 400, 'pin_invalido']
    ];
    for (const [extra, status, error] of cases) {
      const r = await app.register('ana', extra);
      assert.deepEqual([r.status, r.data.error], [status, error], JSON.stringify(extra));
    }
    assert.equal((await rows('select * from users')).length, 0);
  });

  test('no happy: cuerpo que no es JSON o demasiado grande', async () => {
    const a = await app.call('register', '/api/register', { raw: 'hola' });
    assert.equal(a.status, 400);
    const b = await app.call('register', '/api/register', { raw: JSON.stringify({ nick: 'x'.repeat(2000) }) });
    assert.equal(b.status, 413);
  });

  test('no happy: servidor sin variables o sin base', async () => {
    app.env = {};
    assert.equal((await app.register('ana')).data.error, 'sin_configurar');
    const res = await run(routes.week, new Request('http://prueba/api/week'), { db: null, env: {}, now: NOW });
    assert.equal(res.status, 503);
  });

  test('un error interno no filtra el cuerpo ni el PIN en los logs', async t => {
    const lines = [];
    t.mock.method(console, 'error', (...a) => lines.push(a.join(' ')));
    const broken = { query: () => Promise.reject(new Error('falló con pin 9876')) };
    const body = JSON.stringify({ nick: 'ana', pin: '9876', color: 0, invite: ENV.INVITE_CODE });
    const res = await run(routes.register, new Request('http://prueba/api/register', { method: 'POST', body }), { db: broken, env: ENV, now: NOW });
    assert.equal(res.status, 500);
    assert.ok(lines.length && !lines.join().includes('9876'));
  });
});

describe('login y sesión', () => {
  test('happy path: entra sin importar mayúsculas', async () => {
    await app.register('Ana');
    const r = await app.login('aNa');
    assert.equal(r.status, 200);
    assert.equal(r.data.nick, 'Ana');
  });

  test('no happy: mismo mensaje para PIN erróneo y apodo inexistente', async () => {
    await app.register('ana');
    const a = await app.login('ana', '0000'), b = await app.login('nadie', '0000');
    assert.equal(a.status, 401);
    assert.deepEqual(a.data, b.data);
  });

  test('no happy: 5 fallos bloquean 15 minutos, incluso con el PIN correcto', async () => {
    await app.register('ana');
    for (let i = 0; i < 5; i++) assert.equal((await app.login('ana', '0000')).status, 401);
    const locked = await app.login('ana');
    assert.equal(locked.status, 429);
    app.now = NOW + 15 * 60000 - 1000;
    assert.equal((await app.login('ana')).status, 429);
    app.now = NOW + 15 * 60000 + 1000;
    assert.equal((await app.login('ana')).status, 200);
  });

  test('un acierto reinicia el contador de fallos', async () => {
    await app.register('ana');
    for (let i = 0; i < 4; i++) await app.login('ana', '0000');
    assert.equal((await app.login('ana')).status, 200);
    for (let i = 0; i < 4; i++) await app.login('ana', '0000');
    assert.equal((await app.login('ana')).status, 200);
  });

  test('no happy: intentos en paralelo no superan el límite', async () => {
    await app.register('ana');
    const all = await Promise.all(Array.from({ length: 12 }, () => app.login('ana', '0000')));
    assert.equal(all.filter(r => r.status === 401).length, 5);
    assert.equal(all.filter(r => r.status === 429).length, 7);
  });

  test('logout-all invalida los tokens anteriores', async () => {
    const token = await app.user('ana');
    assert.equal((await app.call('logoutAll', '/api/logout-all', { token, body: {} })).status, 200);
    assert.equal((await app.score(token)).status, 401);
    assert.equal((await app.call('logoutAll', '/api/logout-all', { token, body: {} })).status, 401);
    assert.equal((await app.score((await app.login('ana')).data.token)).status, 200);
  });

  test('no happy: token ausente, alterado, de otro secreto o caducado', async () => {
    const token = await app.user('ana');
    const [body, mac] = token.split('.');
    const forged = Buffer.from(JSON.stringify({ user: 2, tokver: 0, exp: 9e9 })).toString('base64url');
    for (const t of [undefined, 'basura', `${forged}.${mac}`, `${body}.x${mac}`, makeToken(1, 0, 'otro-secreto-distinto', NOW)]) {
      assert.equal((await app.score(t)).status, 401, String(t));
    }
    app.now = NOW + 91 * DAY;
    assert.equal((await app.score(token)).status, 401);
    assert.equal(readToken(token, ENV.TOKEN_SECRET, NOW + 89 * DAY).user, 1);
  });
});

describe('puntajes y tablas', () => {
  test('happy path: guarda el máximo por nivel y devuelve posiciones', async () => {
    const t = await app.user('ana');
    const r = await app.score(t, { score: 20000, stars: 2, spills: 3 });
    assert.equal(r.status, 200);
    assert.deepEqual(r.data.positions, { global: 1, weekly: null });
    await app.score(t, { score: 15000, stars: 3, spills: 0 });
    const [l] = await rows('select best_score, stars, spills from level_best');
    assert.deepEqual(l, { best_score: 20000, stars: 3, spills: 3 });
  });

  test('global: suma por jugador y desempata por estrellas', async () => {
    const a = await app.user('ana'), b = await app.user('beto'), c = await app.user('caro');
    await app.score(a, { level: 1, score: 10000, stars: 1 });
    await app.score(a, { level: 2, score: 10000, stars: 1 });
    await app.score(b, { level: 1, score: 20000, stars: 3 });
    await app.score(c, { level: 1, score: 30000 });
    const r = await app.top('global');
    assert.deepEqual(r.data.entries.map(e => [e.pos, e.nick, e.score, e.stars]),
      [[1, 'caro', 30000, 0], [2, 'beto', 20000, 3], [3, 'ana', 20000, 2]]);
    assert.match(r.headers.get('cache-control'), /max-age=30/);
    assert.equal((await app.top('global', '&limit=2')).data.entries.length, 2);
    assert.equal((await app.top('global', '&limit=999')).data.entries.length, 3);
  });

  test('no happy: valida ruleset, modo, nivel, puntaje y extras', async () => {
    const t = await app.user('ana');
    const cases = [
      { ruleset: 'r9' }, { ruleset: '__proto__' }, { mode: 'otro' }, { level: 0 }, { level: 6 }, { level: 1.5 },
      { score: -1 }, { score: 44041 }, { score: '100' }, { score: 1.5 }, { stars: 4 }, { spills: -1 },
      { won: 'si' }, { won: false }
    ];
    for (const c of cases) assert.equal((await app.score(t, c)).status, 400, JSON.stringify(c));
    assert.equal((await rows('select * from level_best')).length, 0);
    assert.equal((await app.score(t, { score: 44040 })).status, 200);
    assert.equal((await app.call('score', '/api/score', { token: t, raw: ' '.repeat(2000) })).status, 413);
    assert.equal((await app.top('otro')).status, 400);
  });

  test('no happy: más de 30 envíos por minuto', async () => {
    const t = await app.user('ana');
    for (let i = 0; i < 30; i++) assert.equal((await app.score(t)).status, 200);
    assert.equal((await app.score(t)).status, 429);
    app.now = NOW + 61000;
    assert.equal((await app.score(t)).status, 200);
  });
});

describe('reto semanal', () => {
  test('happy path: cuenta el mejor intento, también si fue derrota', async () => {
    const t = await app.user('ana');
    assert.equal((await app.weekly(t, 9000, { won: false })).status, 200);
    const [first] = await rows('select best_score, baseline from weekly_best');
    assert.deepEqual(first, { best_score: 9000, baseline: null });
    assert.equal((await rows('select * from level_best')).length, 0);   // la derrota no suma al global
    await app.weekly(t, 7000);
    const r = await app.weekly(t, 12000);
    assert.equal(r.data.positions.weekly, 1);
    assert.equal((await app.top('weekly')).data.entries[0].score, 12000);
    assert.equal((await app.top('global')).data.entries[0].score, 12000);
  });

  test('baseline: lo que tenía antes de la semana, aunque mejore en libre durante ella', async () => {
    const t = await app.user('ana');
    const level = weekInfo('r1', NOW).level;
    app.now = NOW - 7 * DAY;
    await app.score(t, { level, score: 5000 });
    app.now = NOW;
    await app.score(t, { level, score: 8000 });
    await app.weekly(t, 9000);
    await app.weekly(t, 11000);
    const [w] = await rows('select baseline, best_score from weekly_best');
    assert.deepEqual(w, { baseline: 5000, best_score: 11000 });
  });

  test('no happy: semilla o nivel que no son los del reto, o semana ya cerrada', async () => {
    const t = await app.user('ana');
    const w = (await app.week()).data;
    const send = extra => app.score(t, { mode: 'weekly', level: w.level, seed: w.seed, ...extra });
    assert.equal((await send({ seed: w.seed + 1 })).status, 409);
    assert.equal((await send({ level: w.level === 3 ? 4 : 3 })).status, 409);
    app.now = NOW + 7 * DAY;
    assert.equal((await send({})).data.error, 'reto_cambiado');
    assert.equal((await rows('select * from weekly_best')).length, 0);
  });

  test('campeón: se anota una sola vez al empezar otra semana; el empate lo gana quien llegó antes', async () => {
    const a = await app.user('ana'), b = await app.user('beto');
    await app.weekly(b, 9000);
    app.now = NOW + 1000;
    await app.weekly(a, 9000);
    assert.equal((await rows('select * from weekly_champ')).length, 0);
    app.now = NOW + 7 * DAY;
    await app.top('weekly');
    await app.week();
    assert.deepEqual(await rows('select week_id, user_id, score from weekly_champ'), [{ week_id: '2026-12-14', user_id: 2, score: 9000 }]);
    assert.deepEqual((await app.top('weekly')).data.entries, []);
  });
});
