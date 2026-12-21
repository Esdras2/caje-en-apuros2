// Semana del reto: lunes 00:00 a domingo 23:59:59 en Mazatlán, siempre con la hora del servidor.
export const ZONE = 'America/Mazatlan';
const DAY = 86400000;
const FIRST_MONDAY = Date.UTC(2024, 0, 1);   // origen del índice de semana

const format = new Intl.DateTimeFormat('en-US', {
  timeZone: ZONE, hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit'
});

// Hora de pared de la zona, expresada como si fuera UTC.
function wallTime(ms) {
  const p = Object.fromEntries(format.formatToParts(new Date(ms)).map(x => [x.type, +x.value]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}
// Instante real que corresponde a una hora de pared (dos pasadas cubren cambios de horario).
function fromWall(wall) {
  let ms = wall;
  for (let i = 0; i < 2; i++) ms = wall - (wallTime(ms) - Math.floor(ms / 1000) * 1000);
  return ms;
}
// Hash FNV-1a de 32 bits: estable en cualquier entorno.
export function seedFor(ruleset, weekId) {
  let h = 0x811c9dc5;
  for (const ch of `${ruleset}:${weekId}`) h = Math.imul(h ^ ch.codePointAt(0), 0x01000193);
  return h >>> 0;
}
export function weekInfo(ruleset, now) {
  const wall = wallTime(now);
  const midnight = wall - (((wall % DAY) + DAY) % DAY);
  const monday = midnight - ((new Date(midnight).getUTCDay() + 6) % 7) * DAY;
  const weekId = new Date(monday).toISOString().slice(0, 10);
  const index = Math.round((monday - FIRST_MONDAY) / (7 * DAY));
  return {
    ruleset,
    week_id: weekId,
    level: 3 + (((index % 3) + 3) % 3),
    seed: seedFor(ruleset, weekId),
    closes_in: Math.max(0, Math.ceil((fromWall(monday + 7 * DAY) - now) / 1000))
  };
}
