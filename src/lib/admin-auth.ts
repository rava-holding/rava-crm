import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { and, eq, gte, isNull, ne } from "drizzle-orm";
import { db } from "@/db";
import { adminResetTokens, adminSettings } from "@/db/schema";
import { checkPassword } from "@/lib/auth";
import { CrmError } from "@/lib/crm";
import { appUrl, button, esc, layout, mailConfigured, ownerEmail, sendMail } from "@/lib/email";
import { BRAND } from "@/lib/brand";

// Owner password reset by email. A password set here (stored as a scrypt hash) replaces ADMIN_PASSWORD from the env.

const scrypt = promisify(scryptCb) as (password: string, salt: Buffer, keylen: number) => Promise<Buffer>;
const sha = (value: string) => createHash("sha256").update(value).digest("hex");
const TOKEN_TTL_MS = 30 * 60_000;
const MAX_LINKS_PER_HOUR = 3;
export const MIN_PASSWORD = 8;

async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString("hex")}$${(await scrypt(password, salt, 64)).toString("hex")}`;
}
async function verifyHash(password: string, stored: string) {
  const [kind, salt, hash] = stored.split("$");
  if (kind !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "hex");
  const actual = await scrypt(password, Buffer.from(salt, "hex"), expected.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** Login check: the reset password when one was set, otherwise ADMIN_PASSWORD from the env. */
export async function adminPasswordOk(password: string) {
  const [row] = await db.select({ hash: adminSettings.passwordHash }).from(adminSettings).where(eq(adminSettings.id, 1));
  return row ? verifyHash(password, row.hash) : checkPassword(password);
}

/** Emails a one-time reset link to the owner. Silent (returns false) when mail is not set up or the hourly limit is reached. */
export async function sendAdminResetLink() {
  const to = ownerEmail();
  if (!mailConfigured() || !to) return false;
  const recent = await db.select({ id: adminResetTokens.id }).from(adminResetTokens).where(gte(adminResetTokens.createdAt, new Date(Date.now() - 3_600_000)));
  if (recent.length >= MAX_LINKS_PER_HOUR) return false;
  const token = randomBytes(32).toString("base64url");
  await db.insert(adminResetTokens).values({ tokenHash: sha(token), expiresAt: new Date(Date.now() + TOKEN_TTL_MS) });
  const link = `${appUrl()}/login/reset?token=${encodeURIComponent(token)}`;
  await sendMail({
    to, subject: `بازیابی رمز عبور ${BRAND.name}`,
    html: layout("بازیابی رمز عبور", `<p>برای انتخاب رمز عبور جدید روی دکمه‌ی زیر بزنید. این لینک ۳۰ دقیقه معتبر است و فقط یک بار کار می‌کند.</p>
${button(link, "انتخاب رمز جدید")}
<p style="font-size:12px">اگر شما درخواست بازیابی نکرده‌اید، این ایمیل را نادیده بگیرید؛ رمز فعلی تغییری نمی‌کند.</p><p style="font-size:12px;direction:ltr;text-align:left;word-break:break-all">${esc(link)}</p>`),
  });
  return true;
}

export async function resetTokenValid(token: string) {
  if (token.length < 20) return false;
  const [row] = await db.select({ id: adminResetTokens.id }).from(adminResetTokens)
    .where(and(eq(adminResetTokens.tokenHash, sha(token)), isNull(adminResetTokens.usedAt), gte(adminResetTokens.expiresAt, new Date())));
  return !!row;
}

/** Consumes the token (atomically) and stores the new password; every other open link is voided. */
export async function resetAdminPassword(token: string, password: string) {
  if (password.length < MIN_PASSWORD) throw new CrmError(`رمز عبور حداقل ${MIN_PASSWORD} نویسه باشد.`);
  const [row] = token.length < 20 ? [] : await db.update(adminResetTokens).set({ usedAt: new Date() })
    .where(and(eq(adminResetTokens.tokenHash, sha(token)), isNull(adminResetTokens.usedAt), gte(adminResetTokens.expiresAt, new Date())))
    .returning({ id: adminResetTokens.id });
  if (!row) throw new CrmError("لینک نامعتبر است یا منقضی شده. دوباره درخواست بازیابی بدهید.");
  const passwordHash = await hashPassword(password);
  await db.insert(adminSettings).values({ id: 1, passwordHash }).onConflictDoUpdate({ target: adminSettings.id, set: { passwordHash, updatedAt: new Date() } });
  await db.update(adminResetTokens).set({ usedAt: new Date() }).where(and(isNull(adminResetTokens.usedAt), ne(adminResetTokens.id, row.id)));
}
