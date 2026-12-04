import 'dotenv/config'
import { readFile, readdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createPool } from './db.js'

const migrationsDirectory = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations')
const pool = createPool()

try {
  await pool.query('CREATE TABLE IF NOT EXISTS schema_migration (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())')
  const applied = new Set((await pool.query<{ name: string }>('SELECT name FROM schema_migration')).rows.map((row) => row.name))
  for (const name of (await readdir(migrationsDirectory)).filter((file) => file.endsWith('.sql')).sort()) {
    if (applied.has(name)) continue
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      await client.query(await readFile(join(migrationsDirectory, name), 'utf8'))
      await client.query('INSERT INTO schema_migration (name) VALUES ($1)', [name])
      await client.query('COMMIT')
      console.info(`Applied ${name}`)
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally { client.release() }
  }
} finally { await pool.end() }
