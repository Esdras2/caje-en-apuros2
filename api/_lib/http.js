// Respuestas JSON y envoltorio común de las funciones.
import { neonDb } from './db.js';

export const MAX_BODY = 1024;

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
export function json(status, data, cache = 'no-store') {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': cache }
  });
}
export async function readBody(request) {
  const tooBig = () => new ApiError(413, 'cuerpo_grande', 'La petición es demasiado grande.');
  if (Number(request.headers.get('content-length')) > MAX_BODY) throw tooBig();
  const text = await request.text();
  if (Buffer.byteLength(text) > MAX_BODY) throw tooBig();
  try {
    const data = JSON.parse(text);
    if (data && typeof data === 'object' && !Array.isArray(data)) return data;
  } catch { /* cae al error de abajo */ }
  throw new ApiError(400, 'json_invalido', 'La petición no es un JSON válido.');
}
export async function run(route, request, deps) {
  try {
    if (!deps.db) throw new ApiError(503, 'sin_base', 'El servidor no tiene base de datos configurada.');
    return await route(request, deps);
  } catch (e) {
    if (e instanceof ApiError) return json(e.status, { error: e.code, mensaje: e.message });
    // Solo el tipo de error: nunca el cuerpo, el PIN ni los parámetros de la consulta.
    console.error('Error interno:', e?.name, e?.code || '');
    return json(500, { error: 'interno', mensaje: 'Algo falló en el servidor.' });
  }
}
let db;
export const vercel = route => request => {
  db ??= neonDb(process.env);
  return run(route, request, { db, env: process.env, now: Date.now() });
};
