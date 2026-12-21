// Acceso a Postgres. Todo el servidor usa db.query(texto, parámetros) -> filas.
import { neon } from '@neondatabase/serverless';

export function neonDb(env) {
  // CAFE_BASE_ es el prefijo que puso Vercel al conectar Neon.
  const url = env.DATABASE_URL || env.POSTGRES_URL || env.CAFE_BASE_DATABASE_URL;
  if (!url) return null;
  const sql = neon(url);
  return { query: (text, params = []) => sql.query(text, params) };
}
