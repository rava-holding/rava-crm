import { AsyncLocalStorage } from "node:async_hooks";
import { sql } from "drizzle-orm";
import { pgTable } from "drizzle-orm/pg-core";
import { projectsFields, followupsFields } from "./schema";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error("DATABASE_URL is required");
}

const globalForDb = globalThis as typeof globalThis & {
  __arenaNextJsPostgresqlPool?: Pool;
};

export const pool =
  globalForDb.__arenaNextJsPostgresqlPool ??
  new Pool({
    connectionString: databaseUrl,
    // `timestamp` columns have no zone and Drizzle reads them as UTC, so store them in UTC too.
    options: "-c timezone=UTC",
    // 5 connections starved the dashboard load (it fans out ~12 parallel queries) as soon as two requests overlapped.
    max: Number(process.env.DB_POOL_MAX) || 10,
    idleTimeoutMillis: 30_000,
  });

if (process.env.NODE_ENV !== "production") {
  globalForDb.__arenaNextJsPostgresqlPool = pool;
}

const root = drizzle(pool);

type Transaction = Parameters<Parameters<typeof root.transaction>[0]>[0];
export type Actor = { id: number; source: "web" | "mcp" | "upload" };
const scoped = new AsyncLocalStorage<{ actor: Actor; tx: Transaction }>();
export const actor = () => scoped.getStore()?.actor;
export class Forbidden extends Error {
  constructor() {
    super("دسترسی لازم را ندارید.");
  }
}
export function denied(error: unknown) {
  const err = error as { code?: string; cause?: { code?: string } };
  return error instanceof Forbidden || err?.code === "42501" || err?.cause?.code === "42501";
}

// One checkout per authenticated staff operation. Nested Drizzle transactions
// become savepoints, and SET LOCAL cannot leak across pooled connections.
export async function asStaff<T>(identity: Actor, operation: () => Promise<T>) {
  return root.transaction(async (tx) => {
    const active = await tx.execute(
      sql`select id from public.staff where id=${identity.id} and status='active' for key share`,
    );
    if (!active.rows.length) throw new Forbidden();
    await tx.execute(sql`select set_config('rava.actor', ${String(identity.id)}, true),
      set_config('search_path','crm_scope,public',true)`);
    const scope = await tx.execute(sql`select current_schema() as name`);
    if (scope.rows[0].name !== "crm_scope") throw new Forbidden();
    return scoped.run({ actor: identity, tx }, operation);
  });
}
export const db = new Proxy(root, {
  get(target, prop) {
    const client = scoped.getStore()?.tx ?? target;
    const value = Reflect.get(client, prop);
    return typeof value === "function" ? value.bind(client) : value;
  },
});
export async function can(permission: string, projectId?: number | null, companyId?: number | null) {
  if (!actor()) return true; // trusted non-staff jobs and existing client-specific paths
  const result = await db.execute(
    sql`select crm_scope.allowed(${permission},${projectId ?? null},${companyId ?? null}) ok`,
  );
  return result.rows[0].ok === true;
}
export async function demand(permission: string, projectId?: number | null, companyId?: number | null) {
  if (!(await can(permission, projectId, companyId))) throw new Forbidden();
}
export const taskInput = pgTable("task_input", followupsFields());
export const projectInput = pgTable("project_input", projectsFields());
