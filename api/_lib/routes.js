// Lógica de cada ruta. Recibe { db, env, now } para poder probarse sin red.
import { ApiError, json, readBody } from './http.js';
import { checkPin, hashPin, makeToken, newSalt, readToken, sameText } from './auth.js';
import { COLORS, CURRENT_RULESET, RULESETS, knownRuleset, scoreCap } from './rules.js';
import { weekInfo } from './week.js';

const NICK = /^[A-Za-z0-9_]{3,12}$/;
const PIN = /^\d{4}$/;
const MAX_FAILS = 5, LOCK_MS = 15 * 60000;
const RATE_MAX = 30, RATE_MS = 60000;
const TOP_MAX = 50;

const bad = (code, message) => new ApiError(400, code, message);
const iso = ms => new Date(ms).toISOString();
const intIn = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;

function secret(env) {
  if (!env.TOKEN_SECRET || env.TOKEN_SECRET.length < 16) {
    throw new ApiError(500, 'sin_configurar', 'El servidor no está configurado.');
  }
  return env.TOKEN_SECRET;
}
const session = (user, env, now) => ({
  token: makeToken(user.id, user.tokver, secret(env), now), nick: user.nick, color: user.color
});

async function requireUser(request, { db, env, now }) {
  const token = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const p = readToken(token, secret(env), now);
  const [user] = p ? await db.query('select id, tokver from users where id = $1', [p.user]) : [];
  if (!user || user.tokver !== p.tokver) {
    throw new ApiError(401, 'sesion_invalida', 'Tu sesión ya no es válida. Entra de nuevo.');
  }
  return user;
}

export async function register(request, { db, env, now }) {
  const { nick, color, pin, invite } = await readBody(request);
  secret(env);
  if (!env.INVITE_CODE) throw new ApiError(500, 'sin_configurar', 'El servidor no está configurado.');
  if (typeof invite !== 'string' || !sameText(invite.trim(), env.INVITE_CODE)) {
    throw new ApiError(403, 'invitacion', 'El código de invitación no es correcto.');
  }
  if (typeof nick !== 'string' || !NICK.test(nick)) throw bad('apodo_invalido', 'El apodo lleva de 3 a 12 letras, números o guion bajo.');
  if (!intIn(color, 0, COLORS - 1)) throw bad('color_invalido', 'Elige un color de la lista.');
  if (typeof pin !== 'string' || !PIN.test(pin)) throw bad('pin_invalido', 'El PIN son 4 dígitos.');
  const salt = newSalt();
  const [user] = await db.query(
    `insert into users (nick, nick_lc, color, pin_hash, salt, created_at)
     values ($1, $2, $3, $4, $5, $6) on conflict (nick_lc) do nothing
     returning id, nick, color, tokver`,
    [nick, nick.toLowerCase(), color, await hashPin(pin, salt), salt, iso(now)]);
  if (!user) throw new ApiError(409, 'apodo_en_uso', 'Ese apodo ya está en uso.');
  return json(201, session(user, env, now));
}

export async function login(request, { db, env, now }) {
  const { nick, pin } = await readBody(request);
  secret(env);
  const wrong = () => new ApiError(401, 'credenciales', 'Apodo o PIN incorrectos.');
  if (typeof nick !== 'string' || !NICK.test(nick) || typeof pin !== 'string' || !PIN.test(pin)) throw wrong();
  const lc = nick.toLowerCase();
  // El intento se cuenta ANTES de comprobar el PIN: así las peticiones en paralelo no se saltan el límite.
  const [user] = await db.query(
    `update users set
       fails = case when locked_until <= $2::timestamptz then 1 else fails + 1 end,
       locked_until = case when (case when locked_until <= $2::timestamptz then 1 else fails + 1 end) >= $3::int
                           then $4::timestamptz end
     where nick_lc = $1 and (locked_until is null or locked_until <= $2::timestamptz)
     returning id, nick, color, tokver, pin_hash, salt`,
    [lc, iso(now), MAX_FAILS, iso(now + LOCK_MS)]);
  if (!user) {
    const [locked] = await db.query('select 1 as x from users where nick_lc = $1', [lc]);
    if (locked) throw new ApiError(429, 'bloqueado', 'Demasiados intentos. Espera 15 minutos.');
    await hashPin(pin, newSalt());   // mismo trabajo aunque el apodo no exista
    throw wrong();
  }
  if (!await checkPin(pin, user.salt, user.pin_hash)) throw wrong();
  await db.query('update users set fails = 0, locked_until = null where id = $1', [user.id]);
  return json(200, session(user, env, now));
}

export async function logoutAll(request, deps) {
  const user = await requireUser(request, deps);
  await deps.db.query('update users set tokver = tokver + 1 where id = $1', [user.id]);
  return json(200, { ok: true });
}

// Campeones de semanas ya cerradas: se anotan en la primera petición posterior, sin cron.
export async function closeWeeks(db, ruleset, weekId) {
  await db.query(
    `insert into weekly_champ (ruleset, week_id, user_id, score)
     select distinct on (w.week_id) w.ruleset, w.week_id, w.user_id, w.best_score
     from weekly_best w
     where w.ruleset = $1 and w.week_id < $2
       and not exists (select 1 from weekly_champ c where c.ruleset = w.ruleset and c.week_id = w.week_id)
     order by w.week_id, w.best_score desc, w.achieved_at, w.user_id
     on conflict do nothing`,
    [ruleset, weekId]);
}

function rulesetParam(url) {
  const id = url.searchParams.get('ruleset') || CURRENT_RULESET;
  if (!knownRuleset(id)) throw bad('ruleset_desconocido', 'Versión de reglas desconocida.');
  return id;
}

export async function week(request, { db, now }) {
  const info = weekInfo(rulesetParam(new URL(request.url)), now);
  await closeWeeks(db, info.ruleset, info.week_id);
  return json(200, info);
}

// Las posiciones se calculan igual para la tabla y para el jugador.
const GLOBAL = `
  select u.id, u.nick, u.color, t.score, t.stars,
         (row_number() over (order by t.score desc, t.stars desc, u.id))::int as pos
  from (select user_id, sum(best_score)::int as score, sum(coalesce(stars, 0))::int as stars
        from level_best where ruleset = $1 group by user_id) t
  join users u on u.id = t.user_id`;
const WEEKLY = `
  select u.id, u.nick, u.color, w.best_score as score,
         (row_number() over (order by w.best_score desc, w.achieved_at, u.id))::int as pos
  from weekly_best w join users u on u.id = w.user_id
  where w.ruleset = $1 and w.week_id = $2`;

export async function top(request, { db, now }) {
  const url = new URL(request.url);
  const mode = url.searchParams.get('mode') || 'global';
  if (mode !== 'global' && mode !== 'weekly') throw bad('modo_invalido', 'El modo es global o weekly.');
  const ruleset = rulesetParam(url);
  const asked = Number(url.searchParams.get('limit') || TOP_MAX);
  const limit = Number.isInteger(asked) && asked > 0 ? Math.min(asked, TOP_MAX) : TOP_MAX;
  const info = weekInfo(ruleset, now);
  await closeWeeks(db, ruleset, info.week_id);
  const global = mode === 'global';
  const rows = await db.query(
    `select * from (${global ? GLOBAL : WEEKLY}) r order by pos limit ${limit}`,
    global ? [ruleset] : [ruleset, info.week_id]);
  const entries = rows.map(({ pos, nick, color, score, stars }) =>
    global ? { pos, nick, color, score, stars } : { pos, nick, color, score });
  return json(200, { mode, ruleset, week_id: global ? undefined : info.week_id, entries },
    'public, max-age=30, s-maxage=30');
}

async function positions(db, userId, ruleset, weekId) {
  const [g] = await db.query(`select pos from (${GLOBAL}) r where id = $2`, [ruleset, userId]);
  const [w] = await db.query(`select pos from (${WEEKLY}) r where id = $3`, [ruleset, weekId, userId]);
  return { global: g ? g.pos : null, weekly: w ? w.pos : null };
}

export async function score(request, deps) {
  const { db, now } = deps;
  const user = await requireUser(request, deps);
  const [rate] = await db.query(
    `update users set
       rate_start = case when rate_start > $2::timestamptz then rate_start else $3::timestamptz end,
       rate_count = case when rate_start > $2::timestamptz then rate_count + 1 else 1 end
     where id = $1 returning rate_count`,
    [user.id, iso(now - RATE_MS), iso(now)]);
  if (rate.rate_count > RATE_MAX) throw new ApiError(429, 'demasiados_envios', 'Demasiados envíos. Espera un minuto.');

  const body = await readBody(request);
  const { ruleset, level, score: points, mode } = body;
  const stars = body.stars ?? 0, spills = body.spills ?? 0, won = body.won ?? true;
  if (!knownRuleset(ruleset)) throw bad('ruleset_desconocido', 'Versión de reglas desconocida.');
  if (mode !== 'free' && mode !== 'weekly') throw bad('modo_invalido', 'El modo es free o weekly.');
  if (!intIn(level, 1, RULESETS[ruleset].levels.length)) throw bad('nivel_invalido', 'Nivel fuera de rango.');
  if (!intIn(points, 0, scoreCap(ruleset, level))) throw bad('puntaje_invalido', 'Puntaje fuera de rango.');
  if (!intIn(stars, 0, 3) || !intIn(spills, 0, 999) || typeof won !== 'boolean') throw bad('datos_invalidos', 'Datos del nivel fuera de rango.');
  if (mode === 'free' && !won) throw bad('sin_victoria', 'El ranking global solo cuenta niveles ganados.');

  const info = weekInfo(ruleset, now);
  if (mode === 'weekly' && (level !== info.level || body.seed !== info.seed)) {
    throw new ApiError(409, 'reto_cambiado', 'Ese reto semanal ya cerró.');
  }
  await closeWeeks(db, ruleset, info.week_id);

  // Baseline: lo mejor que tenía en ese nivel antes de esta semana (se lee antes de actualizar).
  let baseline = null;
  if (mode === 'weekly') {
    const [prev] = await db.query(
      `select case when week_id = $4 then best_before_week else best_score end as b
       from level_best where user_id = $1 and ruleset = $2 and level = $3`,
      [user.id, ruleset, level, info.week_id]);
    baseline = prev ? prev.b : null;
  }
  // El global solo suma niveles ganados.
  if (won) {
    await db.query(
      `insert into level_best as l (user_id, ruleset, level, best_score, stars, spills, updated_at, week_id)
       values ($1, $2, $3, $4, $5, $6, $7, $8)
       on conflict (user_id, ruleset, level) do update set
         best_before_week = case when l.week_id = excluded.week_id then l.best_before_week else l.best_score end,
         week_id = excluded.week_id,
         spills = case when excluded.best_score > l.best_score then excluded.spills else l.spills end,
         best_score = greatest(l.best_score, excluded.best_score),
         stars = greatest(l.stars, excluded.stars),
         updated_at = excluded.updated_at`,
      [user.id, ruleset, level, points, stars, spills, iso(now), info.week_id]);
  }
  if (mode === 'weekly') {
    await db.query(
      `insert into weekly_best as w (user_id, ruleset, week_id, level, seed, best_score, baseline, achieved_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8)
       on conflict (user_id, ruleset, week_id) do update set
         best_score = excluded.best_score, achieved_at = excluded.achieved_at
       where excluded.best_score > w.best_score`,
      [user.id, ruleset, info.week_id, level, info.seed, points, baseline, iso(now)]);
  }
  return json(200, { ok: true, positions: await positions(db, user.id, ruleset, info.week_id) });
}
