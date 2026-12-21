// Postgres en memoria con el mismo esquema que producción (desarrollo y pruebas).
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

export async function memoryDb() {
  const pg = new PGlite();
  await pg.exec(await readFile(new URL('../db/schema.sql', import.meta.url), 'utf8'));
  return {
    query: async (text, params = []) => (await pg.query(text, params)).rows,
    close: () => pg.close()
  };
}
