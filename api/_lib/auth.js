// PIN con scrypt y token de sesión firmado. Nada de esto se escribe en logs.
import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);
export const TOKEN_DAYS = 90;

export const newSalt = () => randomBytes(16).toString('hex');
export const hashPin = async (pin, salt) => (await scryptAsync(pin, salt, 32)).toString('hex');

export async function checkPin(pin, salt, expected) {
  const a = Buffer.from(await hashPin(pin, salt), 'hex'), b = Buffer.from(expected, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}
// Comparación en tiempo constante de textos de cualquier longitud.
export function sameText(a, b) {
  const h = t => createHash('sha256').update(String(t)).digest();
  return timingSafeEqual(h(a), h(b));
}
const sign = (body, secret) => createHmac('sha256', secret).update(body).digest('base64url');

export function makeToken(user, tokver, secret, now) {
  const exp = Math.floor(now / 1000) + TOKEN_DAYS * 86400;
  const body = Buffer.from(JSON.stringify({ user, tokver, exp })).toString('base64url');
  return `${body}.${sign(body, secret)}`;
}
export function readToken(token, secret, now) {
  const [body, mac, extra] = String(token || '').split('.');
  if (!body || !mac || extra !== undefined || !sameText(mac, sign(body, secret))) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    return Number.isInteger(p.user) && Number.isInteger(p.tokver) && p.exp * 1000 > now ? p : null;
  } catch {
    return null;
  }
}
