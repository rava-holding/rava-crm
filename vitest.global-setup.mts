import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";

async function exists(client: pg.Client, table: string) {
  const { rows } = await client.query(`select to_regclass($1) as reg`, [`public.${table}`]);
  return rows[0]?.reg != null;
}

/** Applies new drizzle/*.sql files to the throwaway test database. */
export default async function globalSetup() {
  const url = process.env.TEST_DATABASE_URL || "postgresql:///rava_crm_test?host=/tmp";
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query(`create table if not exists _migrations (name text primary key, applied_at timestamp not null default now())`);
    const dir = path.join(import.meta.dirname, "drizzle");
    const files = readdirSync(dir).filter(f => f.endsWith(".sql")).sort();

    // Legacy test DBs were created before _migrations tracking; don't replay 0000_init on them.
    if (await exists(client, "companies")) {
      for (const name of files.filter(n => !/^001[89]_|^002\d_/.test(n))) {
        await client.query(`insert into _migrations (name) values ($1) on conflict do nothing`, [name]);
      }
    }

    for (const name of files) {
      const { rows } = await client.query(`select 1 from _migrations where name = $1`, [name]);
      if (rows.length) continue;
      const sql = readFileSync(path.join(dir, name), "utf8").replaceAll("--> statement-breakpoint", "");
      await client.query(sql);
      await client.query(`insert into _migrations (name) values ($1) on conflict do nothing`, [name]);
    }
  } finally {
    await client.end();
  }
}