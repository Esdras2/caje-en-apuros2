'use strict';
// Carga el Core de index.html (bloque entre //#CORE-START y //#CORE-END) sin navegador.
const fs = require('node:fs');
const path = require('node:path');

function loadCore() {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const a = html.indexOf('//#CORE-START');
  const b = html.indexOf('//#CORE-END');
  if (a < 0 || b < 0 || b < a) throw new Error('No se encontraron los marcadores CORE-START/CORE-END en index.html');
  const src = html.slice(a, b);
  return new Function(src + '\nreturn { CONFIG, Core, Progress };')();
}

const { CONFIG, Core, Progress } = loadCore();

// Nivel de pruebas: solo espresso (receta {bean:2}) salvo que se indique otra cosa.
function testLevel(over) {
  return Object.assign({}, CONFIG.levels[0], { drinks: ['espresso'], mix: null }, over || {});
}

function newGame(over, seed) {
  const g = Core.create(testLevel(over), seed == null ? 1 : seed);
  g.start();
  return g;
}

const addBeans = (g, i, n = 2) => { for (let k = 0; k < n; k++) g.addIngredient(i, 'bean'); };

// Prepara una taza hasta 'ready' con `err` ms de error sobre la línea ideal.
function brewToReady(g, i, err = 0) {
  addBeans(g, i);
  g.startBrew(i);
  return g.tick(g.state.level.tFill + err);
}

module.exports = { CONFIG, Core, Progress, testLevel, newGame, addBeans, brewToReady };
