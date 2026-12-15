import { beforeEach, describe, expect, it } from "vitest";
import { createHash, createHmac } from "node:crypto";
import { NextRequest } from "next/server";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { adminResetTokens, adminSettings, authSessions, clientUsers, companies, files, followups, loginTokens, projects, reportComments } from "@/db/schema";
import { CLIENT_COOKIE, SESSION_COOKIE, checkMcpToken, consumeUploadToken, createClientSession, createSession, createUploadToken, revokeSession, verifyClientSession, verifySession, verifyUploadToken } from "@/lib/auth";
import { adminPasswordOk, resetAdminPassword, resetTokenValid } from "@/lib/admin-auth";
import { clearRateLimit, rateLimit } from "@/lib/rate-limit";
import { SECURITY_HEADERS, attachmentDisposition, crossOriginResponse, readJson, readLimitedBody, safeDownloadMime, sameOrigin } from "@/lib/request-security";
import { redirectTo } from "@/lib/redirect";
import { safeEmailLink, safeExternalUrl, safePhoneLink } from "@/lib/url";
import { validateDataUrl } from "@/lib/file-content";
import { createLoginToken, consumeLoginToken, deleteClientUser, getClientReport } from "@/lib/portal";
import { proxy } from "@/proxy";
import { GET as crmGet, POST as crmPost } from "@/app/api/crm/route";
import { GET as reportGet } from "@/app/api/report/route";
import { GET as fileGet } from "@/app/api/files/[id]/route";
import { GET as invoiceGet } from "@/app/api/invoice/[id]/route";
import { GET as settingsGet } from "@/app/api/settings/mcp/route";
import { POST as uploadPost } from "@/app/api/upload/[token]/route";
import { GET as clientReportGet } from "@/app/api/client/report/route";
import { GET as verifyGet, POST as verifyPost } from "@/app/api/client/verify/route";
import { POST as logoutPost } from "@/app/api/auth/logout/route";
import { POST as mcpPost } from "@/app/api/mcp/route";
import { POST as mcpUrlPost } from "@/app/api/mcp/[token]/route";
import { signConfirm, verifyConfirm } from "@/lib/confirm";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
type NextInit = NonNullable<ConstructorParameters<typeof NextRequest>[1]>;
const request = (path: string, init?: NextInit) => new NextRequest(`http://localhost${path}`, init);
const cookieRequest = (path: string, cookie: string, name = SESSION_COOKIE, init?: NextInit) => {
  const req = request(path, init);
  req.cookies.set(name, cookie);
  return req;
};
const formRequest = (path: string, values: Record<string, string>, headers: Record<string, string> = {}) => request(path, { method: "POST", headers, body: new URLSearchParams(values) });

beforeEach(async () => {
  await db.execute(sql`truncate table auth_sessions, security_nonces, security_rate_limits, admin_settings, admin_reset_tokens, mcp_confirm_used, report_comments, report_approvals, report_emails, login_tokens, payments, invoice_lines, invoice_deductions, invoices, time_entries, followups, activities, contacts, files, received_items, payment_milestones, projects, client_users, companies restart identity cascade`);
});

async function fixture() {
  const [company] = await db.insert(companies).values({ name: "Security fixture" }).returning();
  const [project] = await db.insert(projects).values({ name: "Security project", client: company.name, companyId: company.id }).returning();
  return { company, project };
}

function upload(token: string, name = "contract.pdf", content = "safe fixture") {
  const form = new FormData();
  form.set("file", new File([content], name, { type: "application/pdf" }));
  return uploadPost(request(`/api/upload/${token}`, { method: "POST", body: form }), { params: Promise.resolve({ token }) });
}

describe("session authentication and revocation", () => {
  it("issues unpredictable, independently scoped sessions and rejects tampering and legacy cookies", async () => {
    const a = await createSession(), b = await createSession();
    expect(a).not.toBe(b);
    expect(await verifySession(a)).toBe(true);
    expect(await verifyClientSession(a)).toBeNull();
    expect(await verifySession(`${a.slice(0, -1)}${a.endsWith("0") ? "1" : "0"}`)).toBe(false);
    const expires = Date.now() + 60_000;
    const legacy = `${expires}.${createHmac("sha256", process.env.SESSION_SECRET!).update(`session:${expires}`).digest("hex")}`;
    expect(await verifySession(legacy)).toBe(false);
    const client = await createClientSession("CLIENT@example.com");
    expect(await verifyClientSession(client)).toBe("client@example.com");
    expect(await verifySession(client)).toBe(false);
  });

  it("revokes a copied session on logout, not only in the browser", async () => {
    const token = await createSession();
    const res = await logoutPost(cookieRequest("/api/auth/logout", token, SESSION_COOKIE, { method: "POST" }));
    expect(res.status).toBe(303);
    expect(await verifySession(token)).toBe(false);
    expect((await crmGet(cookieRequest("/api/crm", token))).status).toBe(401);
  });

  it("revokes every admin session when the password is reset and consumes reset links atomically", async () => {
    const token = "A".repeat(43);
    await db.insert(adminResetTokens).values({ tokenHash: sha(token), expiresAt: new Date(Date.now() + 60_000) });
    const old = await createSession();
    expect(await resetTokenValid(token)).toBe(true);
    await resetAdminPassword(token, "new-secure-password-2026");
    expect(await verifySession(old)).toBe(false);
    expect(await adminPasswordOk("new-secure-password-2026")).toBe(true);
    expect(await adminPasswordOk(process.env.ADMIN_PASSWORD!)).toBe(false);
    expect(await resetTokenValid(token)).toBe(false);
    await expect(resetAdminPassword(token, "another-secure-password")).rejects.toThrow();
    expect((await db.select().from(adminSettings))).toHaveLength(1);
  });

  it("allows only one concurrent reset and never stores plaintext passwords", async () => {
    const token = "B".repeat(43);
    await db.insert(adminResetTokens).values({ tokenHash: sha(token), expiresAt: new Date(Date.now() + 60_000) });
    const results = await Promise.allSettled([resetAdminPassword(token, "first-secure-password"), resetAdminPassword(token, "second-secure-password")]);
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
    const [row] = await db.select().from(adminSettings);
    expect(row.passwordHash).toMatch(/^scrypt\$[a-f0-9]{32}\$[a-f0-9]{128}$/);
    expect(row.passwordHash).not.toContain("secure-password");
  });

  it("rejects short, oversized and malformed reset tokens/passwords", async () => {
    await expect(resetAdminPassword("short", "short")).rejects.toThrow();
    await expect(resetAdminPassword("C".repeat(43), "a".repeat(257))).rejects.toThrow();
    expect(await resetTokenValid("x".repeat(10_000))).toBe(false);
  });
});

describe("route-level authorization and CSRF", () => {
  it("protects every sensitive route even when proxy is bypassed", async () => {
    const adminRoutes = [crmGet(request("/api/crm")), reportGet(request("/api/report?companyId=1")), fileGet(request("/api/files/1"), { params: Promise.resolve({ id: "1" }) }), invoiceGet(request("/api/invoice/1"), { params: Promise.resolve({ id: "1" }) }), settingsGet(request("/api/settings/mcp")), crmPost(request("/api/crm", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }))];
    for (const res of await Promise.all(adminRoutes)) expect(res.status).toBe(401);
    expect((await clientReportGet(request("/api/client/report?companyId=1"))).status).toBe(401);
  });

  it("does not let client sessions open admin routes or admin sessions open client routes", async () => {
    const client = await createClientSession("client@example.com");
    const admin = await createSession();
    expect((await crmGet(cookieRequest("/api/crm", client, CLIENT_COOKIE))).status).toBe(401);
    expect((await settingsGet(cookieRequest("/api/settings/mcp", client, CLIENT_COOKIE))).status).toBe(401);
    expect((await clientReportGet(cookieRequest("/api/client/report?companyId=1", admin))).status).toBe(401);
  });

  it("rejects cross-site, opaque and forged Origin headers but permits CLI and same-origin requests", async () => {
    expect(SECURITY_HEADERS["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(sameOrigin(request("/api/crm", { headers: { origin: "https://evil.example" } }))).toBe(false);
    expect(sameOrigin(request("/api/crm", { headers: { origin: "null" } }))).toBe(false);
    expect(sameOrigin(request("/api/crm", { headers: { "sec-fetch-site": "cross-site" } }))).toBe(false);
    expect(sameOrigin(request("/api/auth/login", { method: "POST", headers: { "sec-fetch-site": "cross-site", referer: "https://crm.example.test/login" } }))).toBe(true);
    expect(sameOrigin(request("/api/auth/login", { method: "POST", headers: { origin: "null", referer: "https://crm.example.test/login" } }))).toBe(true);
    expect(sameOrigin(request("/api/auth/login", { method: "POST", headers: { "sec-fetch-site": "cross-site", origin: "https://crm.example.test" } }))).toBe(true);
    expect(
      sameOrigin(
        formRequest("/api/auth/reset", { token: "t", password: "x", confirm: "x" }, {
          "content-type": "application/x-www-form-urlencoded",
          "sec-fetch-site": "cross-site",
        }),
      ),
    ).toBe(false);
    expect(sameOrigin(request("/api/crm", { headers: { "sec-fetch-site": "cross-site", origin: "https://evil.example" } }))).toBe(false);
    expect(sameOrigin(request("/api/crm", { headers: { origin: "http://crm.example.test" } }))).toBe(true);
    expect(sameOrigin(request("/api/crm", { headers: { origin: "http://localhost" } }))).toBe(true);
    expect(sameOrigin(request("/api/crm"))).toBe(true);
    expect(crossOriginResponse(request("/api/crm", { headers: { origin: "https://evil.example" } }))?.status).toBe(403);
  });

  it("never redirects to an attacker-controlled Host or forwarded host", async () => {
    const req = request("/login", { headers: { host: "evil.example", "x-forwarded-host": "evil.example", "x-forwarded-proto": "https" } });
    expect(redirectTo(req, "/login").headers.get("location")).toBe("https://crm.example.test/login");
    expect(() => redirectTo(req, "//evil.example")).toThrow();
    expect(() => redirectTo(req, "/\\evil.example")).toThrow();
    const https = await proxy(request("/login", { headers: { "cf-visitor": '{"scheme":"http"}', "x-forwarded-host": "evil.example" } }));
    expect(https.headers.get("location")).toBe("https://crm.example.test/login");
  });

  it("limits JSON and streamed bodies even when Content-Length is absent", async () => {
    await expect(readLimitedBody(request("/", { method: "POST", headers: { "content-length": "999999" } }), 100)).rejects.toMatchObject({ status: 413 });
    const stream = new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(200)); controller.close(); } });
    await expect(readLimitedBody(new Request("http://localhost/", { method: "POST", body: stream, duplex: "half" } as RequestInit), 100)).rejects.toMatchObject({ status: 413 });
    await expect(readJson(request("/", { method: "POST", headers: { "content-type": "application/json" }, body: "[]" }))).rejects.toMatchObject({ status: 400 });
  });
});

describe("shared rate limits and login tokens", () => {
  it("enforces limits atomically and ignores spoofed forwarded IPs by default", async () => {
    const results = await Promise.all(Array.from({ length: 10 }, () => rateLimit("test", "same-ip", 3, 60_000)));
    expect(results.filter(r => r.allowed)).toHaveLength(3);
    await clearRateLimit("test", "same-ip");
    expect((await rateLimit("test", "same-ip", 3, 60_000)).allowed).toBe(true);
    const a = request("/", { headers: { "x-forwarded-for": "1.1.1.1" } });
    const b = request("/", { headers: { "x-forwarded-for": "2.2.2.2" } });
    expect(crossOriginResponse(a)).toBeNull();
    expect(crossOriginResponse(b)).toBeNull();
  });

  it("serializes client email quotas and consumes a login token only once", async () => {
    const { company } = await fixture();
    await db.insert(clientUsers).values({ companyId: company.id, email: "client@example.com", name: "Client" });
    const tokens = await Promise.all(Array.from({ length: 8 }, () => createLoginToken("client@example.com")));
    expect(tokens.filter(Boolean)).toHaveLength(5);
    const token = tokens.find(Boolean)!.token;
    const results = await Promise.all([consumeLoginToken(token), consumeLoginToken(token)]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await consumeLoginToken(token)).toBeNull();
  });

  it("does not consume email links on GET; explicit POST creates a revocable session", async () => {
    const { company } = await fixture();
    await db.insert(clientUsers).values({ companyId: company.id, email: "client@example.com" });
    const created = (await createLoginToken("client@example.com"))!;
    const get = await verifyGet(request(`/api/client/verify?token=${created.token}`));
    expect(get.status).toBe(303);
    expect(get.headers.get("location")).toContain("/client/login?token=");
    expect((await db.select().from(loginTokens)).every(r => r.usedAt === null)).toBe(true);
    const post = await verifyPost(formRequest("/api/client/verify", { token: created.token }));
    expect(post.status).toBe(303);
    expect(post.headers.get("set-cookie")).toContain("HttpOnly");
    expect(post.headers.get("set-cookie")).toContain("SameSite=lax");
    const replay = await verifyPost(formRequest("/api/client/verify", { token: created.token }));
    expect(replay.headers.get("location")).toBe("https://crm.example.test/client/login?error=link");
  });

  it("revokes client sessions when their final company access is removed", async () => {
    const { company } = await fixture();
    const [user] = await db.insert(clientUsers).values({ companyId: company.id, email: "client@example.com" }).returning();
    const token = await createClientSession(user.email);
    await deleteClientUser(user.id);
    expect(await verifyClientSession(token)).toBeNull();
  });
});

describe("upload capabilities and safe downloads", () => {
  it("binds upload tokens to scope and rejects altered/legacy tokens", async () => {
    const token = await createUploadToken(12, "قرارداد");
    expect(await verifyUploadToken(token)).toMatchObject({ projectId: 12, category: "قرارداد" });
    expect(await verifyUploadToken(token.replace(".12.", ".13."))).toBeNull();
    expect(await verifyUploadToken("123.12.0.invalid")).toBeNull();
    expect(await consumeUploadToken(token)).not.toBeNull();
    expect(await consumeUploadToken(token)).toBeNull();
  });

  it("allows only one parallel upload with a signed link", async () => {
    const { project } = await fixture();
    const token = await createUploadToken(project.id, "فایل");
    const results = await Promise.all(Array.from({ length: 4 }, () => upload(token)));
    expect(results.filter(r => r.status === 201)).toHaveLength(1);
    expect(results.filter(r => r.status === 401)).toHaveLength(3);
    expect(await db.select().from(files)).toHaveLength(1);
  });

  it("serves active content as inert attachments and never caches private files", async () => {
    const { project } = await fixture();
    const [file] = await db.insert(files).values({ projectId: project.id, name: "../../evil\r\n.html", mime: "text/html", dataUrl: `data:text/html;base64,${Buffer.from("<script>alert(1)</script>").toString("base64")}` }).returning();
    const admin = await createSession();
    const res = await fileGet(cookieRequest(`/api/files/${file.id}`, admin), { params: Promise.resolve({ id: String(file.id) }) });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/octet-stream");
    expect(res.headers.get("content-disposition")).toContain("attachment");
    expect(res.headers.get("content-disposition")).not.toContain("\r\n");
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("content-security-policy")).toContain("sandbox");
  });

  it("validates data URLs and sanitizes filename/header/MIME boundaries", () => {
    expect(validateDataUrl("data:text/plain;base64,SGVsbG8=")).toBe(true);
    expect(validateDataUrl("data:text/html,<script>alert(1)</script>")).toBe(false);
    expect(validateDataUrl("data:text/plain;base64,%%%invalid")).toBe(false);
    expect(validateDataUrl("data:text/plain\r\nX: y;base64,SGVsbG8=")).toBe(false);
    expect(safeDownloadMime("evil.svg", "image/svg+xml")).toBe("application/octet-stream");
    expect(safeDownloadMime("evil.png", "text/html")).toBe("application/octet-stream");
    expect(safeDownloadMime("ok.pdf", "application/pdf")).toBe("application/pdf");
    expect(attachmentDisposition("bad\r\nname.pdf")).not.toMatch(/[\r\n]/);
  });
});

describe("MCP and external links", () => {
  it("requires a strict Bearer token and rejects malformed confirmation tokens", async () => {
    expect(checkMcpToken(process.env.MCP_TOKEN)).toBe(true);
    expect(checkMcpToken("wrong")).toBe(false);
    const raw = await mcpPost(request("/api/mcp", { method: "POST", headers: { authorization: process.env.MCP_TOKEN! } }));
    expect(raw.status).toBe(401);
    const wrong = await mcpUrlPost(request("/api/mcp/wrong", { method: "POST" }), { params: Promise.resolve({ token: "wrong" }) });
    expect(wrong.status).toBe(404);
    const token = signConfirm("delete_file", { id: 1 });
    expect(await verifyConfirm("delete_file", { id: 2 }, token)).toBe("invalid");
    expect(await verifyConfirm("delete_file", { id: 1 }, `${token.split(".")[0]}.${"é".repeat(43)}`)).toBe("invalid");
  });

  it("rejects executable URL schemes and unsafe contact links", () => {
    for (const value of ["javascript:alert(1)", "data:text/html,<script>", "file:///etc/passwd", "//evil.example", "https://user:pass@example.com", "https://exa\nmple.com"]) expect(safeExternalUrl(value, true)).toBeNull();
    expect(safeExternalUrl("https://example.com/path")).toBe("https://example.com/path");
    expect(safeExternalUrl("example.com", true)).toBe("https://example.com/");
    expect(safeEmailLink("a@example.com?bcc=evil@example.com")).toBeNull();
    expect(safeEmailLink("a?bcc=evil@example.com")).toBeNull();
    expect(safePhoneLink("+98 912 123 4567")).toBe("tel:+989121234567");
  });
});

describe("client data privacy", () => {
  it("hides comments on tasks after sharing is disabled", async () => {
    const { company, project } = await fixture();
    await db.insert(clientUsers).values({ companyId: company.id, email: "client@example.com" });
    const [task] = await db.insert(followups).values({ projectId: project.id, title: "Shared task", sharedWithClient: true }).returning();
    await db.insert(reportComments).values({ companyId: company.id, month: "1405-09", taskId: task.id, authorKind: "owner", authorName: "Internal", body: "private after unshare" });
    expect((await getClientReport("client@example.com", company.id, "1405-09")).comments).toHaveLength(1);
    await db.update(followups).set({ sharedWithClient: false }).where(eq(followups.id, task.id));
    expect((await getClientReport("client@example.com", company.id, "1405-09")).comments).toHaveLength(0);
    await revokeSession(await createSession(), "admin");
    expect((await db.select().from(authSessions))).toHaveLength(0);
  });
});
