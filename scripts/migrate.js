// Crea las tablas de db/schema.sql en la base de DATABASE_URL (o POSTGRES_URL).
import { readFile } from 'node:fs/promises';
import { neonDb } from '../api/_lib/db.js';

const db = neonDb(process.env);
if (!db) {
  console.error('Falta DATABASE_URL (o POSTGRES_URL).');
  process.exit(1);
}
const sql = await readFile(new URL('../db/schema.sql', import.meta.url), 'utf8');
const statements = sql.replace(/--.*$/gm, '').split(';').map(s => s.trim()).filter(Boolean);
for (const s of statements) await db.query(s);
console.log(`Listo: ${statements.length} sentencias aplicadas.`);
