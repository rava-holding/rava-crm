import { createHash, randomBytes } from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import { and, eq, gt, or, sql, isNull } from "drizzle-orm";
import { actor, asStaff, db, Forbidden } from "@/db";
import { authSessions, staff } from "@/db/schema";
import { checkMcpToken } from "./auth";
import { adminPasswordOk, hashPassword, MIN_PASSWORD, verifyHash } from "./admin-auth";
import { CrmError } from "./crm";
import { appUrl, button, layout, mailConfigured, ownerEmail, sendMail } from "./email";

const digest = (raw: string) => createHash("sha256").update(raw).digest("hex");
export const normalize = (email: string) => email.toLowerCase().trim();
export const isOwner = (email: string) => !normalize(email) || normalize(email) === normalize(ownerEmail());

export async function authenticate(email: string, password: string) {
  if (isOwner(email)) return (await adminPasswordOk(password)) ? 1 : null;
  const [user] = await db
    .select()
    .from(staff)
    .where(and(eq(staff.email, normalize(email)), eq(staff.status, "active")));
  return user?.passwordHash && (await verifyHash(password, user.passwordHash)) ? user.id : null;
}

export async function sendStaffPasswordReset(email: string) {
  const norm = normalize(email);
  const [row] = await db.select({ status: staff.status }).from(staff).where(eq(staff.email, norm)).limit(1);
  if (!row || row.status === "disabled") return;
  await sendStaffLink(email, row.status === "invited");
}

export async function sendStaffLink(email: string, invite = false) {
  const token = "staff-" + randomBytes(32).toString("base64url");
  if (!mailConfigured()) {
    if (invite) throw new CrmError("برای دعوت، ابتدا ارسال ایمیل را پیکربندی کنید.");
    return;
  }
  const address = normalize(email);
  const status = invite ? "invited" : "active";
  try {
    await db.transaction(async tx => {
      // Serialize issuance without locking the staff row during SMTP.
      const [lock] = await tx.select({ acquired: sql<boolean>`pg_try_advisory_xact_lock(hashtext(${"staff-link:" + address}))` }).from(staff).where(eq(staff.email, address));
      if (!lock) return;
      if (!lock.acquired) throw new CrmError("درخواست دیگری در حال ارسال است.");
      const [user] = await tx.select({ id: staff.id, email: staff.email, previous: staff.resetHash, password: staff.passwordHash })
        .from(staff).where(and(eq(staff.email, address), eq(staff.status, status)));
      if (!user?.email) return;
      const url = appUrl() + "/login/reset?token=" + encodeURIComponent(token);
      const title = invite ? "دعوت به تیم راوا" : "بازیابی رمز عبور راوا";
      const info = "این لینک یک‌بارمصرف است و تا " + (invite ? "۲۴ ساعت" : "۳۰ دقیقه") + " اعتبار دارد.";
      await sendMail({
        to: user.email,
        subject: title,
        text: [title, info, url].join("\n"),
        html: layout(
          title,
          '<p dir="rtl" style="direction:rtl;text-align:right">' + info + "</p>" + button(url, "انتخاب رمز عبور"),
        ),
      });
      const [saved] = await tx.update(staff)
        .set({ resetHash: digest(token), resetUntil: new Date(Date.now() + (invite ? 1440 : 30) * 60000) })
        .where(and(eq(staff.id, user.id), eq(staff.email, address), eq(staff.status, status),
          user.previous === null ? isNull(staff.resetHash) : eq(staff.resetHash, user.previous),
          user.password === null ? isNull(staff.passwordHash) : eq(staff.passwordHash, user.password)))
        .returning({ id: staff.id });
      if (!saved) throw new CrmError("وضعیت حساب تغییر کرد. فهرست را تازه کنید.");
      return saved.id;
    }).then(id => { if (id) console.info("auth.link.issued", { invite }); });
  } catch (error) {
    console.error("auth.link.failed", { invite, conflict: error instanceof CrmError });
    if (error instanceof CrmError) throw error;
    throw new CrmError("ارسال یا ثبت لینک انجام نشد. از فهرست اعضا دوباره ارسال کنید.");
  }
}

function validLink(token: string) {
  return and(
    eq(staff.resetHash, digest(token)),
    gt(staff.resetUntil, new Date()),
    or(eq(staff.status, "active"), eq(staff.status, "invited")),
  );
}
export async function staffLinkValid(token: string) {
  return (
    /^staff-[\w-]{43}$/.test(token) && !!(await db.select({ id: staff.id }).from(staff).where(validLink(token)))[0]
  );
}
export async function setStaffPassword(token: string, password: string) {
  if (password.length < MIN_PASSWORD || password.length > 256 || !password.trim())
    throw new CrmError("رمز عبور نامعتبر است.");
  const passwordHash = await hashPassword(password);
  return db.transaction(async (tx) => {
    const [u] = await tx
      .update(staff)
      .set({ passwordHash, status: "active", apiHash: null, resetHash: null, resetUntil: null })
      .where(validLink(token))
      .returning({ id: staff.id });
    if (!u) throw new CrmError("لینک نامعتبر است.");
    await tx.delete(authSessions).where(and(eq(authSessions.kind, "admin"), eq(authSessions.subject, String(u.id))));
  });
}

// The existing server secret is exclusively the owner's. Member keys are shown once.
export async function rotateKey(revoke = false) {
  const id = actor()?.id;
  if (!id || id === 1) throw new Forbidden();
  const token = revoke ? "" : "rava_" + randomBytes(32).toString("base64url");
  await db
    .update(staff)
    .set({ apiHash: token ? digest(token) : null })
    .where(eq(staff.id, id));
  return token;
}
export async function mcpUser(token: string) {
  if (checkMcpToken(token)) return 1;
  if (!/^rava_[\w-]{43}$/.test(token)) return null;
  const [row] = await db
    .select({ id: staff.id })
    .from(staff)
    .where(and(eq(staff.status, "active"), eq(staff.apiHash, digest(token))));
  return row?.id ?? null;
}
// MCP responses can be streamed after the route has returned. Bind an identity to
// the request but start/commit the transaction inside each tool/resource call.
export const mcpIdentity = new AsyncLocalStorage<number>();
export function inTool<T>(fn: () => Promise<T>) {
  const id = mcpIdentity.getStore();
  if (!id) throw new Forbidden();
  return asStaff({ id, source: "mcp" }, fn);
}
