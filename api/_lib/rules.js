// Reglas que el servidor necesita para validar. Una prueba exige que coincidan con CONFIG del juego.
export const RULESETS = {
  r1: {
    tFill: 4000, time: 120000,
    perCup: 1000, bonusPerSec: 20, streakStep: 25, streakCap: 8,
    levels: [
      { required: 30, stations: 3 },
      { required: 38, stations: 4 },
      { required: 41, stations: 4 },
      { required: 45, stations: 5 },
      { required: 51, stations: 5 }
    ]
  }
};
export const CURRENT_RULESET = 'r1';
export const COLORS = 8;
export const MARGIN = 1.2;

export const knownRuleset = id => typeof id === 'string' && Object.hasOwn(RULESETS, id);

// Puntaje máximo teórico de un nivel: todas las tazas perfectas y lo más rápido posible.
export function theoreticalMax(ruleset, level) {
  const r = RULESETS[ruleset], l = r.levels[level - 1];
  let streak = 0;
  for (let cup = 1; cup <= l.required; cup++) streak += Math.min(cup - 1, r.streakCap) * r.streakStep;
  const seconds = Math.floor((r.time - Math.ceil(l.required / l.stations) * r.tFill) / 1000);
  return l.required * r.perCup + streak + seconds * r.bonusPerSec;
}
export const scoreCap = (ruleset, level) => Math.floor(theoreticalMax(ruleset, level) * MARGIN);
