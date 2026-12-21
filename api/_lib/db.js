// Acceso a Postgres. Todo el servidor usa db.query(texto, parámetros) -> filas.
import { neon } from '@neondatabase/serverless';

export function neonDb(env) {
  const url = env.DATABASE_URL || env.POSTGRES_URL;
  if (!url) return null;
  const sql = neon(url);
  return { query: (text, params = []) => sql.query(text, params) };
}
