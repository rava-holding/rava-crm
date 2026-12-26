import { actor, db, Forbidden } from "@/db";
import { ownerVault } from "@/db/schema";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { configSchema, requestSchema, type Bridge } from "./vault-bridge";
function parse(envelope: string) {
  const stored = JSON.parse(envelope);
  return stored.v === 1
    ? { box: stored, bridge: undefined as Bridge | undefined }
    : { box: stored.box, bridge: stored.bridge as Bridge | undefined };
}
async function locked() {
  const [row] = await db
    .select()
    .from(ownerVault)
    .where(eq(ownerVault.id, 1))
    .for("update");
  return row;
}
function requireOwner(webOnly = true) {
  const user = actor();
  if (
    user?.id !== 1 ||
    (user.source !== "web" && (webOnly || user.source !== "mcp"))
  )
    throw new Forbidden();
}

export async function vaultStatus() {
  requireOwner(false);
  const rows = await db
    .select({ id: ownerVault.id })
    .from(ownerVault)
    .where(eq(ownerVault.id, 1));
  return {
    initialized: rows.length === 1,
    path: "/vault",
    instructions: "اتصال آوا را در مخزن فعال کنید. رمز را در چت وارد نکنید.",
  };
}
export async function vaultDirectory() {
  requireOwner(false);
  const [row] = await db.select().from(ownerVault).where(eq(ownerVault.id, 1));
  const bridge = row && parse(row.envelope).bridge;
  if (!bridge) return { enabled: false, path: "/vault" };
  const { publicKey, labels, token, pending } = bridge;
  return {
    enabled: true,
    publicKey,
    labels,
    token,
    queued: pending.length,
    additions: pending
      .filter((r) => r.action === "add")
      .map((r) => ({
        requestId: r.token,
        label: r.label,
        sealed: !!r.sealed,
        approved: !!r.approved,
      })),
    path: "/vault",
  };
}
export async function requestVault(raw: unknown) {
  requireOwner(false);
  const req = requestSchema.parse(raw);
  const row = await locked();
  const stored = row && parse(row.envelope);
  const bridge = stored?.bridge;
  if (
    !bridge ||
    bridge.token !== req.token ||
    bridge.pending.length >= 12 ||
    (req.action === "add"
      ? bridge.labels.includes(req.label)
      : !bridge.labels.includes(req.label)) ||
    (req.sealed && !["add", "update"].includes(req.action))
  )
    return { queued: false, path: "/vault" };
  bridge.pending.push(req);
  bridge.token = crypto.randomUUID();
  await db
    .update(ownerVault)
    .set({ envelope: JSON.stringify(stored) })
    .where(eq(ownerVault.id, 1));
  return { queued: true, path: "/vault" };
}
// The directory token binds a decision to the current queue version.
export async function decideVaultAddition(raw: unknown) {
  requireOwner(false);
  if (actor()?.source !== "mcp") throw new Forbidden();
  const { token, requestId, label, decision } = z
    .strictObject({
      token: z.uuid(),
      requestId: z.uuid(),
      label: z.string().max(100),
      decision: z.enum(["approve", "reject"]),
    })
    .parse(raw);
  const row = await locked();
  const stored = row && parse(row.envelope);
  const bridge = stored?.bridge;
  const req = bridge?.pending.find(
    (r) => r.token === requestId && r.action === "add" && r.label === label,
  );
  if (!req || !bridge || bridge.token !== token) return { status: "stale" };
  if (decision === "approve") {
    if (!req.sealed || req.approved) return { status: "not_eligible" };
    req.approved = true;
  } else bridge.pending = bridge.pending.filter((r) => r.token !== requestId);
  bridge.token = crypto.randomUUID();
  await db
    .update(ownerVault)
    .set({ envelope: JSON.stringify(stored) })
    .where(eq(ownerVault.id, 1));
  return {
    status: decision === "approve" ? "approved_pending_unlock" : "rejected",
    path: "/vault",
  };
}
export async function readVault() {
  requireOwner();
  const [row] = await db.select().from(ownerVault).where(eq(ownerVault.id, 1));
  return row
    ? { revision: row.revision, ...parse(row.envelope) }
    : { revision: 0, box: null };
}
const input = z.strictObject({
  bridge: configSchema.optional(),
  token: z.uuid().optional(),
  imported: z.array(z.uuid()).max(12).optional(),
  resolve: z.uuid().optional(),
  revision: z.number().int().min(0).max(2147483646),
  box: z.strictObject({
    v: z.literal(1),
    salt: z.base64().length(24).regex(/==$/),
    iv: z
      .base64()
      .length(16)
      .regex(/^[A-Za-z0-9+/]+$/),
    data: z.base64().min(24).max(250000),
  }),
});
export async function writeVault(body: unknown) {
  requireOwner();
  const parsed = input.safeParse(body);
  if (!parsed.success) return 400;
  const { revision, box } = parsed.data;
  const row = await locked();
  const prev = row && parse(row.envelope).bridge;
  const { bridge, token, resolve } = parsed.data;
  if (prev?.token !== token || (row?.revision ?? 0) !== revision) return 409;
  if (resolve && !prev?.pending.some((r) => r.token === resolve)) return 400;
  const imported = new Set(parsed.data.imported);
  if (
    imported.size &&
    (!bridge ||
      resolve ||
      !prev ||
      [...imported].some(
        (id) =>
          !prev.pending.some(
            (r) =>
              r.token === id && r.action === "add" && r.approved && r.sealed,
          ),
      ))
  )
    return 400;
  const state = bridge
    ? {
        ...bridge,
        token: crypto.randomUUID(),
        pending:
          prev?.pending.filter(
            (r) => r.token !== resolve && !imported.has(r.token),
          ) ?? [],
      }
    : undefined;
  const next = {
    revision: revision + 1,
    envelope: JSON.stringify(state ? { box, bridge: state } : box),
  };
  const rows =
    revision === 0
      ? await db
          .insert(ownerVault)
          .values({ id: 1, ...next })
          .onConflictDoNothing()
          .returning({ id: ownerVault.id })
      : await db
          .update(ownerVault)
          .set(next)
          .where(eq(ownerVault.revision, revision))
          .returning({ id: ownerVault.id });
  return rows.length ? (state ? { token: state.token } : 200) : 409;
}
