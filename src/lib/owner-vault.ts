import { actor, db, Forbidden } from "@/db";
import { ownerVault } from "@/db/schema";
import { eq } from "drizzle-orm";
import { z } from "zod";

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
    instructions: "رمزها را فقط در صفحه مخزن وارد کنید.",
  };
}
export async function readVault() {
  requireOwner();
  const [row] = await db.select().from(ownerVault).where(eq(ownerVault.id, 1));
  return row
    ? { revision: row.revision, box: JSON.parse(row.envelope) }
    : { revision: 0, box: null };
}
const input = z.strictObject({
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
  const next = { revision: revision + 1, envelope: JSON.stringify(box) };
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
  return rows.length ? 200 : 409;
}
