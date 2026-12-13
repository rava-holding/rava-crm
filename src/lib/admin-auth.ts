import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { and, eq, gte, isNull, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { adminResetTokens, adminSettings, authSessions } from "@/db/schema";
import { checkPassword } from "@/lib/auth";
import { CrmError } from "@/lib/crm";
import { appUrl, button, esc, layout, mailConfigured, ownerEmail, sendMail } from "@/lib/email";
import { BRAND } from "@/lib/brand";

const scrypt = promisify(scryptCb) as (password: string, salt: Buffer, keylen: number) => Promise<Buffer>;
const sha = (value: string) => createHash("sha256").update(value).digest("hex");
const TOKEN_TTL_MS = 30 * 60_000;
const MAX_LINKS_PER_HOUR = 3;
export const MIN_PASSWORD = 12;
const validToken = (token: string) => /^[A-Za-z0-9_-]{43}$/.test(token);

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString("hex")}$${(await scrypt(password, salt, 64)).toString("hex")}`;
}
export async function verifyHash(password: string, stored: string) {
  if (password.length > 256) return false;
  const parts = stored.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt" || !/^[a-f0-9]{32}$/.test(parts[1]) || !/^[a-f0-9]{128}$/.test(parts[2])) return false;
  const expected = Buffer.from(parts[2], "hex");
  const actual = await scrypt(password, Buffer.from(parts[1], "hex"), 64);
  return timingSafeEqual(actual, expected);
}

export async function adminPasswordOk(password: string) {
  if (password.length > 256) return false;
  const [row] = await db.select({ hash: adminSettings.passwordHash }).from(adminSettings).where(eq(adminSettings.id, 1));
  return row ? verifyHash(password, row.hash) : checkPassword(password);
}

/** The global quota is enforced inside a transaction lock, including concurrent requests. */
export async function sendAdminResetLink() {
  const to = ownerEmail();
  if (!mailConfigured() || !to) return false;
  const token = randomBytes(32).toString("base64url");
  const issued = await db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('rava-admin-reset'))`);
    const recent = await tx.select({ id: adminResetTokens.id }).from(adminResetTokens).where(gte(adminResetTokens.createdAt, new Date(Date.now() - 3_600_000)));
    if (recent.length >= MAX_LINKS_PER_HOUR) return false;
    await tx.insert(adminResetTokens).values({ tokenHash: sha(token), expiresAt: new Date(Date.now() + TOKEN_TTL_MS) });
    return true;
  });
  if (!issued) return false;
  const link = `${appUrl()}/login/reset?token=${encodeURIComponent(token)}`;
  await sendMail({ to, subject: `بازیابی رمز عبور ${BRAND.name}`, html: layout("بازیابی رمز عبور", `<p>برای انتخاب رمز عبور جدید روی دکمه‌ی زیر بزنید. این لینک ۳۰ دقیقه معتبر است و فقط یک بار کار می‌کند.</p>
${button(link, "انتخاب رمز جدید")}
<p style="font-size:12px">اگر شما درخواست بازیابی نکرده‌اید، این ایمیل را نادیده بگیرید؛ رمز فعلی تغییری نمی‌کند.</p><p style="font-size:12px;direction:ltr;text-align:left;word-break:break-all">${esc(link)}</p>`) });
  return true;
}

export async function resetTokenValid(token: string) {
  if (!validToken(token)) return false;
  const [row] = await db.select({ id: adminResetTokens.id }).from(adminResetTokens)
    .where(and(eq(adminResetTokens.tokenHash, sha(token)), isNull(adminResetTokens.usedAt), gte(adminResetTokens.expiresAt, new Date())));
  return !!row;
}

/** Token consumption, password update and revocation commit together, or all roll back. */
export async function resetAdminPassword(token: string, password: string) {
  if (password.length < MIN_PASSWORD || password.length > 256 || !password.trim()) throw new CrmError(`رمز عبور باید بین ${MIN_PASSWORD} تا ۲۵۶ نویسه باشد.`);
  if (!validToken(token)) throw new CrmError("لینک نامعتبر است یا منقضی شده. دوباره درخواست بازیابی بدهید.");
  const passwordHash = await hashPassword(password);
  await db.transaction(async tx => {
    const [row] = await tx.update(adminResetTokens).set({ usedAt: new Date() })
      .where(and(eq(adminResetTokens.tokenHash, sha(token)), isNull(adminResetTokens.usedAt), gte(adminResetTokens.expiresAt, new Date())))
      .returning({ id: adminResetTokens.id });
    if (!row) throw new CrmError("لینک نامعتبر است یا منقضی شده. دوباره درخواست بازیابی بدهید.");
    await tx.insert(adminSettings).values({ id: 1, passwordHash }).onConflictDoUpdate({ target: adminSettings.id, set: { passwordHash, updatedAt: new Date() } });
    await tx.update(adminResetTokens).set({ usedAt: new Date() }).where(and(isNull(adminResetTokens.usedAt), ne(adminResetTokens.id, row.id)));
    await tx.delete(authSessions).where(and(eq(authSessions.kind, "admin"),eq(authSessions.subject,"1")));
  });
}
