// Latency / payload / query-count benchmark for the admin API.
// Usage: BASE_URL=http://127.0.0.1:3200 ADMIN_PASSWORD=... DATABASE_URL=... node scripts/perf/bench.mjs [label]
// Run it against a *seeded benchmark database* (scripts/perf/seed.sql), never production.
import { gzipSync } from "node:zlib";
import pg from "pg";

const BASE = process.env.BASE_URL ?? "http://127.0.0.1:3200";
const PASSWORD = process.env.ADMIN_PASSWORD ?? "bench-pass";
const N = Number(process.env.BENCH_RUNS ?? 15);
const label = process.argv[2] ?? "run";

const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
const xacts = async () => Number((await db.query("select xact_commit + xact_rollback as n from pg_stat_database where datname = current_database()")).rows[0].n);

const login = await fetch(`${BASE}/api/auth/login`, { method: "POST", body: new URLSearchParams({ password: PASSWORD }), redirect: "manual" });
const cookie = (login.headers.getSetCookie?.() ?? []).map(c => c.split(";")[0]).join("; ");
if (!cookie) throw new Error("login failed");
const headers = { cookie };

const pct = (xs, p) => xs.slice().sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * p))];
const kb = b => `${(b / 1024).toFixed(1)} KB`;

async function measure(name, path, runs = N) {
  await fetch(BASE + path, { headers }).then(r => r.arrayBuffer()); // warm-up
  const times = []; let bytes = 0, gz = 0, status = 0; const x0 = await xacts();
  for (let i = 0; i < runs; i++) {
    const t = performance.now();
    const res = await fetch(BASE + path, { headers });
    const body = Buffer.from(await res.arrayBuffer());
    times.push(performance.now() - t); bytes = body.length; gz = gzipSync(body).length; status = res.status;
  }
  const q = ((await xacts()) - x0) / runs;
  return { name, status, p50: pct(times, 0.5), p95: pct(times, 0.95), bytes, gz, queries: q };
}

async function concurrent(name, path, parallel = 10) {
  const t = performance.now();
  await Promise.all(Array.from({ length: parallel }, () => fetch(BASE + path, { headers }).then(r => r.arrayBuffer())));
  return { name: `${name} x${parallel} parallel (wall)`, wall: performance.now() - t };
}

const endpoints = (process.env.BENCH_ENDPOINTS ?? "/api/crm").split(",");
const rows = [];
for (const e of endpoints) rows.push(await measure(e, e));
const conc = await concurrent("GET /api/crm", endpoints[0]);

console.log(`\n=== ${label} ===`);
console.log("endpoint".padEnd(52), "status", "p50ms".padStart(8), "p95ms".padStart(8), "raw".padStart(11), "gzip".padStart(11), "queries/req".padStart(12));
for (const r of rows) console.log(r.name.padEnd(52), String(r.status).padEnd(6), r.p50.toFixed(0).padStart(8), r.p95.toFixed(0).padStart(8), kb(r.bytes).padStart(11), kb(r.gz).padStart(11), r.queries.toFixed(1).padStart(12));
console.log(`${conc.name}: ${conc.wall.toFixed(0)} ms`);
await db.end();
