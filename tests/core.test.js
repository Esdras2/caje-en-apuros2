'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { CONFIG, Core, testLevel, newGame, addBeans, brewToReady } = require('./helpers');

const types = ev => ev.map(e => e.type);

// ---------- configuración ----------
test('CONFIG: 5 niveles, valores coherentes y creciente dificultad', () => {
  const L = CONFIG.levels;
  assert.equal(L.length, 5);
  L.forEach((l, k) => {
    assert.equal(l.id, k + 1);
    assert.equal(l.time, 120000);
    assert.equal(l.tFill, 4000);
    assert.equal(l.visible, l.stations + 1);
    assert.ok(l.maxUnits >= Math.max(...Object.values(CONFIG.drinks).map(d => Core.total(d.recipe))));
    if (k) {
      assert.ok(l.required >= L[k - 1].required, 'required no decrece');
      assert.ok(l.stations >= L[k - 1].stations, 'stations no decrece');
      assert.ok(l.tWindow < L[k - 1].tWindow, 'tWindow decrece');
    }
  });
});

test('CONFIG: recetas esperadas', () => {
  const d = CONFIG.drinks;
  assert.deepEqual(d.espresso.recipe, { bean: 2 });
  assert.deepEqual(d.latte.recipe, { bean: 1, milk: 2 });
  assert.deepEqual(d.mocha.recipe, { bean: 1, milk: 1, choc: 1 });
});

test('CONFIG: puntuación', () => {
  assert.deepEqual(CONFIG.scoring, { perCup: 1000, bonusPerSec: 20, streakMs: 350, goodMs: 700, streakStep: 25, streakCap: 8 });
});

// ---------- utilidades ----------
test('Core.same / isSubset / total', () => {
  assert.ok(Core.same({ bean: 2 }, { bean: 2 }));
  assert.ok(!Core.same({ bean: 1 }, { bean: 2 }));
  assert.ok(!Core.same({ bean: 2, milk: 1 }, { bean: 2 }));
  assert.ok(Core.isSubset({ bean: 1 }, { bean: 2, milk: 1 }));
  assert.equal(Core.total({ bean: 1, milk: 2 }), 3);
});

test('mulberry32: determinista y en [0,1)', () => {
  const a = Core.mulberry32(42), b = Core.mulberry32(42);
  for (let i = 0; i < 100; i++) { const x = a(); assert.equal(x, b()); assert.ok(x >= 0 && x < 1); }
  assert.notEqual(Core.mulberry32(1)(), Core.mulberry32(2)());
});

// ---------- creación y pedidos ----------
test('create: estado inicial', () => {
  const g = Core.create(CONFIG.levels[0], 1);
  const s = g.state;
  assert.equal(s.phase, 'ready');
  assert.equal(s.cups.length, 3);
  assert.equal(s.queue.length, 4);              // stations + 1
  assert.equal(s.t_left, 120000);
  assert.equal(s.served, 0);
  assert.ok(s.cups.every(c => c.status === 'empty'));
});

test('create: sin argumentos usa el nivel 1', () => {
  assert.equal(Core.create().state.level.id, 1);
});

test('misma semilla => mismos pedidos; semilla distinta => distintos', () => {
  const seq = seed => Core.create(CONFIG.levels[4], seed).state.queue.map(t => t.drink).join();
  assert.equal(seq(7), seq(7));
  const many = new Set(Array.from({ length: 20 }, (_, i) => seq(i + 1)));
  assert.ok(many.size > 1);
});

test('mezcla de bebidas respeta los pesos del nivel (nivel 1 ≈ 50/30/20)', () => {
  const cnt = { espresso: 0, latte: 0, mocha: 0 };
  for (let seed = 1; seed <= 400; seed++) Core.create(CONFIG.levels[0], seed).state.queue.forEach(t => cnt[t.drink]++);
  const tot = cnt.espresso + cnt.latte + cnt.mocha;
  assert.ok(Math.abs(cnt.espresso / tot - 0.5) < 0.06);
  assert.ok(Math.abs(cnt.latte / tot - 0.3) < 0.06);
  assert.ok(Math.abs(cnt.mocha / tot - 0.2) < 0.06);
});

test('la cola nunca supera "visible" ni se generan más de "required" pedidos', () => {
  const g = newGame({ required: 3, stations: 2, visible: 3 });
  assert.equal(g.state.queue.length, 3);
  brewToReady(g, 0); g.serve(0);
  assert.equal(g.state.generated, 3);              // no se generan más de "required"
  assert.equal(g.state.queue.length, 2);           // el entregado sale y no hay nuevos pedidos
});

// ---------- fases y pausa ----------
test('acciones no hacen nada antes de start()', () => {
  const g = Core.create(testLevel(), 1);
  assert.deepEqual(g.addIngredient(0, 'bean'), []);
  assert.deepEqual(g.tick(1000), []);
  assert.equal(g.state.t_left, 120000);
  g.start();
  assert.equal(g.state.phase, 'playing');
});

test('pausa: tick y acciones quedan congelados; resume los reactiva', () => {
  const g = newGame();
  g.pause();
  assert.equal(g.state.paused, true);
  assert.deepEqual(g.tick(5000), []);
  assert.equal(g.state.t_left, 120000);
  assert.deepEqual(g.addIngredient(0, 'bean'), []);
  g.resume();
  g.tick(1000);
  assert.equal(g.state.t_left, 119000);
});

test('pause fuera de "playing" no tiene efecto', () => {
  const g = Core.create(testLevel(), 1);
  g.pause();
  assert.equal(g.state.paused, false);
});

// ---------- ingredientes ----------
test('addIngredient: acumula, pasa a building y rechaza ingrediente desconocido', () => {
  const g = newGame();
  assert.deepEqual(types(g.addIngredient(0, 'bean')), ['added']);
  assert.equal(g.state.cups[0].status, 'building');
  assert.deepEqual(g.addIngredient(0, 'oro'), []);
  assert.deepEqual(g.addIngredient(99, 'bean'), []);
  g.addIngredient(0, 'milk');
  assert.deepEqual(g.state.cups[0].contents, { bean: 1, milk: 1 });
});

test('addIngredient: tope maxUnits => cup_full', () => {
  const g = newGame();
  for (let i = 0; i < 4; i++) g.addIngredient(0, 'bean');
  assert.deepEqual(types(g.addIngredient(0, 'bean')), ['cup_full']);
  assert.equal(Core.total(g.state.cups[0].contents), 4);
});

// ---------- preparar ----------
test('startBrew: receta sin pedido coincidente => bad_match y taza intacta', () => {
  const g = newGame();                              // solo hay pedidos de espresso
  g.addIngredient(0, 'milk');
  assert.deepEqual(types(g.startBrew(0)), ['bad_match']);
  assert.equal(g.state.cups[0].status, 'building');
});

test('startBrew: sobre taza vacía no hace nada', () => {
  const g = newGame();
  assert.deepEqual(g.startBrew(0), []);
});

test('startBrew: reserva el pedido (by) y la taza pasa a brewing', () => {
  const g = newGame();
  addBeans(g, 1);
  const ev = g.startBrew(1);
  assert.deepEqual(types(ev), ['brew_started']);
  const c = g.state.cups[1], t = g.state.queue.find(x => x.id === c.order);
  assert.equal(t.by, 1);
  assert.equal(c.status, 'brewing');
  assert.equal(c.drink, 'espresso');
});

test('un pedido no puede reservarse dos veces', () => {
  const g = newGame({ required: 1, stations: 2, visible: 1 });   // 1 solo pedido visible
  addBeans(g, 0); addBeans(g, 1);
  assert.deepEqual(types(g.startBrew(0)), ['brew_started']);
  assert.deepEqual(types(g.startBrew(1)), ['bad_match']);
});

test('no se puede añadir ingredientes a una taza en brewing', () => {
  const g = newGame();
  addBeans(g, 0); g.startBrew(0);
  assert.deepEqual(g.addIngredient(0, 'bean'), []);
});

test('brewing -> ready tras tFill, y emite coffee_ready con el error sobrante', () => {
  const g = newGame();
  addBeans(g, 0); g.startBrew(0);
  assert.deepEqual(g.tick(3999), []);
  assert.equal(g.state.cups[0].status, 'brewing');
  const ev = g.tick(101);
  assert.deepEqual(types(ev), ['coffee_ready']);
  assert.equal(g.state.cups[0].status, 'ready');
  assert.equal(g.state.cups[0].t, 100);
});

// ---------- entregar y puntuar ----------
test('serve solo funciona en ready', () => {
  const g = newGame();
  addBeans(g, 0);
  assert.deepEqual(g.serve(0), []);
  g.startBrew(0);
  assert.deepEqual(g.serve(0), []);
});

test('serve: error 0 => 1000 puntos', () => {
  const g = newGame();
  brewToReady(g, 0, 0);
  const ev = g.serve(0)[0];
  assert.equal(ev.type, 'served');
  assert.equal(ev.points, 1000);
  assert.equal(g.state.served, 1);
  assert.equal(g.state.score, 1000);
  assert.equal(g.state.cups[0].status, 'empty');
});

test('serve: puntos decrecen linealmente con el error', () => {
  const g = newGame({ tWindow: 3000 });
  brewToReady(g, 0, 1500);
  assert.equal(g.serve(0)[0].points, 500);
});

test('serve: ticket entregado sale de la cola y se repone', () => {
  const g = newGame({ required: 10 });
  const before = g.state.queue.map(t => t.id);
  const used = (() => { addBeans(g, 0); g.startBrew(0); return g.state.cups[0].order; })();
  g.tick(4000); g.serve(0);
  const after = g.state.queue.map(t => t.id);
  assert.ok(!after.includes(used));
  assert.equal(after.length, before.length);
});

// ---------- racha ----------
test('racha: bonos 0, 25, 50 con entregas perfectas seguidas', () => {
  const g = newGame({ required: 20, tWindow: 3000 });
  const bonus = [];
  for (let k = 0; k < 3; k++) { brewToReady(g, 0, 0); bonus.push(g.serve(0)[0].streak_bonus); }
  assert.deepEqual(bonus, [0, 25, 50]);
  assert.equal(g.state.bestStreak, 3);
});

test('racha: una entrega floja (> streakMs) la corta, pero conserva bestStreak', () => {
  const g = newGame({ required: 20 });
  brewToReady(g, 0, 0); g.serve(0);
  brewToReady(g, 0, 0); g.serve(0);
  brewToReady(g, 0, 400); const e = g.serve(0)[0];
  assert.equal(e.streak, 0);
  assert.equal(e.streak_bonus, 0);
  assert.equal(g.state.bestStreak, 2);
});

test('racha: límite exacto streakMs (350) cuenta como perfecta', () => {
  const g = newGame({ required: 20 });
  brewToReady(g, 0, 350);
  assert.equal(g.serve(0)[0].streak, 1);
});

test('racha: el bono tiene tope streakCap * streakStep', () => {
  const g = newGame({ required: 30, tWindow: 3000 });
  let last;
  for (let k = 0; k < 14; k++) { brewToReady(g, 0, 0); last = g.serve(0)[0]; }
  assert.equal(last.streak_bonus, 8 * 25);
});

// ---------- rebose ----------
test('rebose: pasar tWindow => spilled, racha a 0 y pedido liberado', () => {
  const g = newGame({ required: 20, tWindow: 3000 });
  brewToReady(g, 0, 0); g.serve(0);                 // racha 1
  addBeans(g, 0); g.startBrew(0);
  const orderId = g.state.cups[0].order;
  g.tick(4000);
  const ev = g.tick(3000);
  assert.deepEqual(types(ev), ['spilled']);
  assert.equal(g.state.cups[0].status, 'spilled');
  assert.equal(g.state.streak, 0);
  assert.equal(g.state.queue.find(t => t.id === orderId).by, null);
});

test('taza spilled: no se puede servir ni añadir; solo tirar', () => {
  const g = newGame({ tWindow: 3000 });
  brewToReady(g, 0, 3000);
  assert.equal(g.state.cups[0].status, 'spilled');
  assert.deepEqual(g.serve(0), []);
  assert.deepEqual(g.addIngredient(0, 'bean'), []);
  const ev = g.trash(0);
  assert.deepEqual(types(ev), ['trashed']);
  assert.equal(ev[0].wasSpilled, true);
  assert.equal(g.state.cups[0].status, 'empty');
});

// ---------- tirar ----------
test('trash: taza vacía no hace nada', () => {
  assert.deepEqual(newGame().trash(0), []);
});

test('trash: taza en brewing libera el pedido reservado', () => {
  const g = newGame();
  addBeans(g, 0); g.startBrew(0);
  const id = g.state.cups[0].order;
  g.trash(0);
  assert.equal(g.state.queue.find(t => t.id === id).by, null);
  assert.equal(g.state.cups[0].status, 'empty');
  assert.equal(g.state.cups[0].order, null);
});

// ---------- fin de nivel ----------
test('victoria: al entregar "required" cafés => level_won y bono = 20 por segundo restante', () => {
  const g = newGame({ required: 2 });
  brewToReady(g, 0, 0); g.serve(0);
  brewToReady(g, 0, 0);
  const left = g.state.t_left;
  const ev = g.serve(0);
  assert.deepEqual(types(ev), ['served', 'level_won']);
  assert.equal(g.state.phase, 'won');
  assert.equal(g.state.bonus, 20 * Math.floor(left / 1000));
  assert.equal(ev[1].bonus, g.state.bonus);
});

test('victoria: score = base + racha + bono', () => {
  const g = newGame({ required: 2, tWindow: 3000 });
  brewToReady(g, 0, 0); g.serve(0);
  brewToReady(g, 0, 0); g.serve(0);
  const s = g.state;
  assert.equal(s.phase, 'won');
  assert.equal(s.streakBonus, 25);
  assert.equal(s.score, 2000 + 25 + s.bonus);
});

test('derrota: t_left llega a 0 => level_lost y no baja de 0', () => {
  const g = newGame({ time: 5000 });
  const ev = g.tick(6000);
  assert.deepEqual(types(ev), ['level_lost']);
  assert.equal(g.state.phase, 'lost');
  assert.equal(g.state.t_left, 0);
  assert.deepEqual(g.tick(1000), []);               // ya no avanza
});

test('tras ganar o perder no se aceptan más acciones', () => {
  const g = newGame({ time: 1000 });
  g.tick(2000);
  assert.deepEqual(g.addIngredient(0, 'bean'), []);
});

// ---------- bebidas del juego real ----------
test('las tres bebidas reales se pueden preparar y entregar (nivel 5 con semilla fija)', () => {
  const g = Core.create(CONFIG.levels[4], 3); g.start();
  const L = g.state.level, seen = new Set();
  let guard = 0;
  while (g.state.phase === 'playing' && seen.size < 3 && guard++ < 200) {
    const t = g.state.queue.find(x => x.by == null);
    for (const [ing, n] of Object.entries(t.recipe)) for (let k = 0; k < n; k++) g.addIngredient(0, ing);
    assert.deepEqual(types(g.startBrew(0)), ['brew_started']);
    g.tick(L.tFill);
    const ev = g.serve(0)[0];
    assert.equal(ev.type, 'served');
    seen.add(ev.drink);
  }
  assert.equal(seen.size, 3);
});

test('todos los niveles son ganables en teoría (tiempo mínimo < tiempo del nivel)', () => {
  CONFIG.levels.forEach(l => {
    // Con N tazas en paralelo y tFill por café, el mínimo teórico es required/stations * tFill.
    const min = Math.ceil(l.required / l.stations) * l.tFill;
    assert.ok(min < l.time, 'nivel ' + l.id + ': mínimo teórico ' + min + ' ms >= ' + l.time + ' ms');
  });
});
