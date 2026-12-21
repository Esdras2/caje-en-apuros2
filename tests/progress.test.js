'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { CONFIG, Progress, newGame, brewToReady } = require('./helpers');

const R = CONFIG.ruleset;
const won = over => Object.assign({ phase: 'won', served: 10, score: 8000, bonus: 0, streakBonus: 0, spills: 0 }, over);
const result = over => Object.assign({ ruleset: R, level: 1, won: true, score: 20000, stars: 2, spills: 0, streak: 3 }, over);

// ---------- estrellas y derrames ----------
test('estrellas: umbrales 750 / 850 y sin derrames para la tercera', () => {
  assert.equal(Progress.stars(won({ phase: 'lost' })), 0);
  assert.equal(Progress.stars(won({ score: 7490 })), 1);
  assert.equal(Progress.stars(won({ score: 7500 })), 2);
  assert.equal(Progress.stars(won({ score: 8490 })), 2);
  assert.equal(Progress.stars(won({ score: 8500 })), 3);
  assert.equal(Progress.stars(won({ score: 8500, spills: 1 })), 2);
});

test('estrellas: el bono de tiempo y de racha no cuentan para el promedio', () => {
  assert.equal(Progress.stars(won({ score: 12000, bonus: 4000, streakBonus: 600 })), 1);
});

test('el Core cuenta los derrames', () => {
  const g = newGame({ tWindow: 3000 });
  brewToReady(g, 0, 3000);
  assert.equal(g.state.spills, 1);
});

// ---------- checkpoints y partida ----------
test('checkpoints: L1-L3 vuelven a L1; L4-L5 vuelven a L4', () => {
  assert.deepEqual([0, 1, 2, 3, 4].map(Progress.checkpointFor), [0, 0, 0, 3, 3]);
});

test('partida: guarda los puntos al llegar a L4 y los recupera al perder en L5', () => {
  let run = Progress.empty().run;
  for (const pts of [100, 200, 300]) run = Progress.nextRun(run, true, pts);
  assert.deepEqual(run, { levelIdx: 3, carry: 600, cpCarry: 600 });
  run = Progress.nextRun(run, true, 400);
  assert.deepEqual(run, { levelIdx: 4, carry: 1000, cpCarry: 600 });
  assert.deepEqual(Progress.nextRun(run, false, 50), { levelIdx: 3, carry: 600, cpCarry: 600 });
});

test('partida: perder antes de L4 reinicia en L1; ganar L5 reinicia', () => {
  assert.deepEqual(Progress.nextRun({ levelIdx: 2, carry: 500, cpCarry: 0 }, false, 9), { levelIdx: 0, carry: 0, cpCarry: 0 });
  assert.deepEqual(Progress.nextRun({ levelIdx: 4, carry: 500, cpCarry: 100 }, true, 9), { levelIdx: 0, carry: 0, cpCarry: 0 });
});

// ---------- récords ----------
test('record: conserva el mejor, desbloquea el siguiente e ignora derrotas', () => {
  const s = Progress.empty();
  assert.equal(Progress.record(s, result()).prevBest, 0);
  assert.equal(s.unlocked, 2);
  assert.equal(Progress.record(s, result({ score: 100, stars: 1 })).prevBest, 20000);
  Progress.record(s, result({ won: false, score: 99999, stars: 0 }));
  assert.deepEqual(s.rulesets[R].levels[1], { best: 20000, stars: 2, spills: 0, passed: true });
  Progress.record(s, result({ level: 5 }));
  assert.equal(s.unlocked, 5);
});

test('recordRun: avisa solo cuando supera un récord previo', () => {
  const s = Progress.empty();
  assert.equal(Progress.recordRun(s, R, 500, 1), false);
  assert.equal(Progress.recordRun(s, R, 900, 2), true);
  assert.equal(Progress.recordRun(s, R, 100, 0), false);
  assert.deepEqual(s.rulesets[R].bestRun, { score: 900, lvl: 2 });
});

// ---------- migración ----------
test('migrate: desde las claves de v0.6', () => {
  const s = Progress.migrate(null, { best: { score: 5000, lvl: 3 }, log: [{ n: 1, cups: [] }], dev: '1' });
  assert.equal(s.unlocked, 4);
  assert.deepEqual(Object.keys(s.rulesets[R].levels), ['1', '2', '3']);
  assert.equal(s.rulesets[R].levels[3].stars, 1);
  assert.deepEqual(s.rulesets[R].bestRun, { score: 5000, lvl: 3 });
  assert.equal(s.settings.dev, true);
  assert.equal(s.log.length, 1);
});

test('migrate: sin datos o con datos raros devuelve un guardado válido', () => {
  assert.deepEqual(Progress.migrate(null, {}), Progress.empty());
  assert.deepEqual(Progress.migrate(null, { best: 'x', log: {} }), Progress.empty());
  const s = Progress.migrate({ schemaVersion: 1, unlocked: 99, run: { levelIdx: -3 }, rulesets: { malo: {} } });
  assert.equal(s.unlocked, 5);
  assert.equal(s.run.levelIdx, 0);
  assert.deepEqual(s.rulesets, {});
});

test('migrate: una versión más nueva no se toca', () => {
  assert.equal(Progress.migrate({ schemaVersion: 2 }), null);
});

// ---------- combinación y respaldo ----------
test('merge: no pierde progreso de ninguno de los dos', () => {
  const a = Progress.empty(), b = Progress.empty();
  Progress.record(a, result({ score: 30000, stars: 1 }));
  Progress.record(b, result({ score: 10000, stars: 3 }));
  Progress.record(b, result({ level: 2 }));
  b.run = { levelIdx: 2, carry: 700, cpCarry: 0 };
  a.log = [{ sid: 'a', n: 1, at: '2026-01-02', cups: [] }];
  b.log = [{ sid: 'a', n: 1, at: '2026-01-02', cups: [] }, { sid: 'b', n: 1, at: '2026-01-01', cups: [] }];
  const m = Progress.merge(a, b);
  assert.deepEqual(m.rulesets[R].levels[1], { best: 30000, stars: 3, spills: 0, passed: true });
  assert.equal(m.rulesets[R].levels[2].passed, true);
  assert.equal(m.unlocked, 3);
  assert.equal(m.run.levelIdx, 2);
  assert.deepEqual(m.log.map(r => r.sid), ['b', 'a']);
});

test('merge: en ajustes gana el cambio más reciente', () => {
  const a = Progress.empty(), b = Progress.empty();
  a.settings.updatedAt = 1; b.settings.updatedAt = 2; b.settings.sound = false;
  assert.equal(Progress.merge(a, b).settings.sound, false);
  assert.equal(Progress.merge(b, a).settings.sound, false);
});

test('exportar e importar: ida y vuelta, sin sesión', () => {
  const s = Progress.empty();
  Progress.record(s, result());
  s.session = 'token';
  const txt = JSON.stringify(Progress.exportData(s));
  assert.ok(!txt.includes('token'));
  assert.deepEqual(Progress.parseImport(txt).rulesets, s.rulesets);
});

test('parseImport: rechaza basura y versiones futuras', () => {
  assert.throws(() => Progress.parseImport('hola'), /JSON/);
  assert.throws(() => Progress.parseImport('{"a":1}'), /respaldo/);
  assert.throws(() => Progress.parseImport('{"schemaVersion":9}'), /nueva/);
});

// ---------- guardia del ruleset ----------
test('ruleset r1: si cambian niveles o puntuación hay que subir CONFIG.ruleset', () => {
  assert.equal(R, 'r1');
  const levels = CONFIG.levels.map(l => [l.required, l.stations, l.tWindow, l.tFill, l.time, l.maxUnits, l.mix.espresso, l.mix.latte, l.mix.mocha]);
  assert.deepEqual(levels, [
    [30, 3, 3000, 4000, 120000, 4, 5, 3, 2],
    [38, 4, 2600, 4000, 120000, 4, 4, 3, 3],
    [41, 4, 2200, 4000, 120000, 4, 3, 3.5, 3.5],
    [45, 5, 1900, 4000, 120000, 4, 2, 4, 4],
    [51, 5, 1600, 4000, 120000, 4, 1, 4.5, 4.5]
  ]);
  assert.deepEqual(CONFIG.scoring, { perCup: 1000, bonusPerSec: 20, streakMs: 350, goodMs: 700, streakStep: 25, streakCap: 8 });
});
