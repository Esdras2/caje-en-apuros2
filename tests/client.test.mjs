// Capa en línea del juego (bloque ONLINE de index.html) conectada al servidor de pruebas.
import test, { after, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DAY, ENV, NOW, Progress, server } from './online-helpers.mjs';
import * as routes from '../api/_lib/routes.js';
import { run } from '../api/_lib/http.js';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const Online = new Function(html.slice(html.indexOf('//#ONLINE-START'), html.indexOf('//#ONLINE-END')) + '\nreturn Online;')();
const ROUTE = { register: routes.register, login: routes.login, 'logout-all': routes.logoutAll, week: routes.week, score: routes.score, top: routes.top };

const app = await server();
after(() => app.db.close());

let save, down, sent, client;
function device() {
  const store = { save: Progress.empty() };
  store.net = Online.create({
    save: () => store.save, persist: () => {}, now: () => app.now,
    fetch: async (path, init) => {
      sent.push(path);
      if (down === 'network') throw new TypeError('fetch failed');
      if (down) return new Response('<html>404</html>', { status: down });
      const url = new URL(path, 'http://prueba/');
      return run(ROUTE[url.pathname.slice(5)], new Request(url, init), { db: app.db, env: ENV, now: app.now });
    }
  });
  return store;
}
beforeEach(async () => {
  app.now = NOW; down = null; sent = [];
  await app.db.query('truncate users, level_best, weekly_best, weekly_champ restart identity');
  client = device();
  save = () => client.save;
});

const account = { nick: 'Ana', pin: '1234', color: 2, invite: ENV.INVITE_CODE };
const win = (extra = {}) => ({ mode: 'free', ruleset: 'r1', level: 1, score: 20000, stars: 2, spills: 0, won: true, ...extra });
const count = async () => (await app.db.query('select * from level_best')).length;

describe('happy path', () => {
  test('crear cuenta sube los récords que ya estaban en el teléfono', async () => {
    Progress.record(save(), { ruleset: 'r1', level: 1, won: true, score: 21000, stars: 2, spills: 1, streak: 3 });
    Progress.record(save(), { ruleset: 'r1', level: 2, won: true, score: 25000, stars: 1, spills: 4, streak: 2 });
    const r = await client.net.register(account, Online.localRecords(save(), 'r1'));
    assert.ok(r.ok);
    await client.net.flush();
    assert.equal(await count(), 2);
    assert.equal(save().queue.length, 0);
    assert.equal(client.net.session().nick, 'Ana');
  });

  test('el PIN nunca queda en el guardado y el respaldo no lleva la sesión', async () => {
    await client.net.register({ ...account, pin: '7391' });
    assert.ok(!JSON.stringify(save()).includes('"7391"'));
    assert.ok(!JSON.stringify(Progress.exportData(save())).includes(save().session.token));
  });

  test('enviar un puntaje devuelve la posición', async () => {
    await client.net.register(account);
    assert.deepEqual(await client.net.submit(win()), { state: 'sent', positions: { global: 1, weekly: null } });
  });

  test('reto semanal y tabla', async () => {
    await client.net.register(account);
    const w = await client.net.week('r1');
    const r = await client.net.submit(win({ mode: 'weekly', level: w.level, seed: w.seed, week: w.week_id, score: 9000, won: false }));
    assert.equal(r.positions.weekly, 1);
    assert.equal((await client.net.top('weekly', 'r1')).data.entries[0].nick, 'Ana');
  });
});

describe('no happy path', () => {
  test('sin cuenta no se llama al servidor al terminar un nivel', async () => {
    assert.deepEqual(await client.net.submit(win()), { state: 'none' });
    await client.net.flush();
    assert.equal(sent.length, 0);
  });

  for (const fail of ['network', 500, 404]) {
    test(`servidor caído (${fail}): queda pendiente y sale al volver`, async () => {
      await client.net.register(account);
      down = fail;
      assert.equal((await client.net.submit(win({ score: 100 }))).state, 'pending');
      assert.equal((await client.net.submit(win({ score: 300 }))).state, 'pending');
      await client.net.submit(win({ score: 200 }));
      assert.equal(save().queue.length, 1);          // solo el mejor del nivel
      assert.equal(save().queue[0].score, 300);
      down = null;
      await client.net.flush();
      assert.equal(save().queue.length, 0);
      assert.equal((await app.db.query('select best_score from level_best'))[0].best_score, 300);
    });
  }

  test('sin red, entrar falla con mensaje y sin lanzar excepciones', async () => {
    down = 'network';
    const r = await client.net.login({ nick: 'Ana', pin: '1234' });
    assert.equal(r.ok, false);
    assert.equal(r.message, 'Sin conexión.');
    assert.equal(client.net.session(), null);
    assert.equal(await client.net.week('r1'), null);
  });

  test('reto sin red: usa el último recibido solo mientras no haya cerrado', async () => {
    const w = await client.net.week('r1');
    down = 'network';
    assert.equal((await client.net.week('r1')).seed, w.seed);
    app.now = NOW + 7 * DAY;
    assert.equal(await client.net.week('r1'), null);
  });

  test('semana cerrada: el envío atrasado se descarta', async () => {
    await client.net.register(account);
    const w = await client.net.week('r1');
    app.now = NOW + 7 * DAY;
    const r = await client.net.submit(win({ mode: 'weekly', level: w.level, seed: w.seed, week: w.week_id }));
    assert.equal(r.state, 'rejected');
    assert.equal(save().queue.length, 0);
  });

  test('sesión revocada: cierra la sesión, conserva el pendiente y lo envía al volver a entrar', async () => {
    await client.net.register(account);
    const other = device();
    await other.net.login({ nick: 'ana', pin: '1234' });
    assert.ok((await other.net.logoutAll()).ok);
    assert.equal(other.net.session(), null);
    assert.equal((await client.net.submit(win())).state, 'session');
    assert.equal(client.net.session(), null);
    assert.equal(save().queue.length, 1);
    await client.net.login({ nick: 'ana', pin: '1234' });
    await client.net.flush();
    assert.equal(await count(), 1);
  });

  test('lo pendiente de un jugador no se sube a la cuenta de otro', async () => {
    await client.net.register(account);
    down = 'network';
    await client.net.submit(win());
    down = null;
    client.net.logout();
    await client.net.register({ ...account, nick: 'Beto' });
    await client.net.flush();
    assert.equal(await count(), 0);
    assert.equal(save().queue.length, 1);
  });

  test('logout-all sin red no cierra la sesión local', async () => {
    await client.net.register(account);
    down = 'network';
    assert.equal((await client.net.logoutAll()).ok, false);
    assert.ok(client.net.session());
  });
});
