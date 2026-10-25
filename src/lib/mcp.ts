import { createMcpHandler } from "mcp-handler";
import { z } from "zod";
import * as crm from "@/lib/crm";
import { toJalaliISO } from "@/lib/dates";
import { guessMime, readContent, toDataUrl } from "@/lib/file-content";
import { BRAND } from "@/lib/brand";

// MCP server: lets Claude / ChatGPT read and update the CRM. No delete tools on purpose.

/** Adds `<key>Jalali` next to every dueDate/createdAt so the AI can talk in Shamsi dates. */
function withJalali(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withJalali);
  if (value instanceof Date) return value.toISOString();
  if (!value || typeof value !== "object") return value;
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value)) {
    out[key] = withJalali(v);
    if ((key === "dueDate" || key === "createdAt") && v) out[`${key}Jalali`] = toJalaliISO(v instanceof Date ? v : String(v));
  }
  return out;
}

type Content = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string };
type ToolResult = { content: Content[]; isError?: boolean };
async function run(fn: () => Promise<unknown>, raw = false): Promise<ToolResult> {
  try {
    const value = await fn();
    if (raw) return value as ToolResult;
    return { content: [{ type: "text", text: JSON.stringify(withJalali(value), null, 1) }] };
  } catch (error) {
    if (error instanceof crm.CrmError) return { isError: true, content: [{ type: "text", text: error.message }] };
    console.error("MCP tool error", error);
    return { isError: true, content: [{ type: "text", text: "خطای داخلی سرور" }] };
  }
}

const id = z.number().int().positive();
const dateArg = z.string().describe("Date as YYYY-MM-DD. Jalali (e.g. 1405-08-10) or Gregorian (2026-10-31) both accepted. Empty string clears it.");
const status = z.enum(crm.PROJECT_STATUSES).describe("Project status");
const colorArg = z.string().regex(/^#[0-9a-fA-F]{6}$/).describe(`Project color as hex. App palette: ${crm.PROJECT_COLORS.join(", ")} (teal, amber, blue, purple, pink); any #RRGGBB works.`);
const companyRef = {
  companyId: id.nullable().optional().describe("Existing company id (from list_companies); null removes the company"),
  companyName: z.string().optional().describe("Company name; reuses the company with this exact name or creates it"),
};
const legacyClient = { client: z.string().optional().describe("Deprecated alias of companyName") };
const readOnly = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };
const write = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };

const instructions = `${BRAND.name} is the user's personal Persian (Farsi) CRM for freelance/agency client work.
Data model: companies (clients) → projects (one per engagement; a company can have several) → activities (meeting/chat/note history) and followups (to-dos with due dates). Contacts belong to a company and optionally a project.
- Write all user-facing text (titles, notes) in Persian unless the user writes in another language.
- Dates: tools accept Jalali or Gregorian "YYYY-MM-DD"; results include both (fields ending in "Jalali" are Shamsi). Speak to the user in Shamsi dates. Timezone is Asia/Tehran.
- Project statuses: ${crm.PROJECT_STATUSES.join(" / ")}. Activity kinds: ${crm.ACTIVITY_KINDS.join(" / ")}. Priorities: ${crm.PRIORITIES.join(" / ")}.
- Start with crm_overview for "what's on my plate" questions. Before creating a project or contact, check list_companies and list_projects so you reuse the existing company (pass companyId) instead of creating a duplicate. get_company shows everything for one client.
- After a meeting or conversation the user describes, log it with log_activity and create followups for next steps.
- Files (contracts, attachments): list_files to find, read_file to read PDF/Word/text/images, attach_file to save text you write (e.g. meeting minutes) to a project.
- There are no delete tools; tell the user to delete from the web app if needed.`;

export const mcpHandler = createMcpHandler(server => {
  server.registerTool("crm_overview", {
    title: "CRM overview",
    description: "Dashboard summary: project counts by status, and open follow-ups that are overdue, due today, or due in the next 7 days.",
    inputSchema: z.object({}), annotations: readOnly,
  }, () => run(() => crm.overview()));

  server.registerTool("list_projects", {
    title: "List projects",
    description: "List projects (client engagements), optionally filtered by status and/or a search term matched against project name, client and description.",
    inputSchema: z.object({ status: status.optional(), search: z.string().optional() }), annotations: readOnly,
  }, ({ status, search }) => run(() => crm.listProjects({ status, search })));

  server.registerTool("get_project", {
    title: "Get project details",
    description: "Full details of one project: its contacts, activity history (meetings, chats, notes), follow-ups and file list.",
    inputSchema: z.object({ projectId: id }), annotations: readOnly,
  }, ({ projectId }) => run(() => crm.getProject(projectId)));

  server.registerTool("create_project", {
    title: "Create project",
    description: "Create a new project for a client.",
    inputSchema: z.object({
      name: z.string().min(1), ...companyRef, ...legacyClient, description: z.string().optional(),
      status: status.optional(), progress: z.number().min(0).max(100).optional(), dueDate: dateArg.optional(), color: colorArg.optional(),
    }), annotations: write,
  }, args => run(() => crm.createProject(args)));

  server.registerTool("update_project", {
    title: "Update project",
    description: "Update some fields of a project (only the fields you pass are changed), e.g. status, progress percent, due date or color.",
    inputSchema: z.object({
      projectId: id, name: z.string().optional(), ...companyRef, ...legacyClient, description: z.string().optional(),
      status: status.optional(), progress: z.number().min(0).max(100).optional(), dueDate: dateArg.optional(), color: colorArg.optional(),
    }), annotations: write,
  }, ({ projectId, ...args }) => run(() => crm.updateProject(projectId, args)));

  const companyFields = {
    industry: z.string().optional(), phone: z.string().optional(), email: z.string().optional(),
    website: z.string().optional(), address: z.string().optional(), notes: z.string().optional(),
  };
  server.registerTool("list_companies", {
    title: "List companies",
    description: "List client companies with how many projects, contacts and open follow-ups each has. Optional search over name, industry and notes.",
    inputSchema: z.object({ search: z.string().optional() }), annotations: readOnly,
  }, ({ search }) => run(() => crm.listCompanies(search)));

  server.registerTool("get_company", {
    title: "Get company",
    description: "Everything about one client company: its projects, contacts, open follow-ups across all its projects and recent activity.",
    inputSchema: z.object({ companyId: id }), annotations: readOnly,
  }, ({ companyId }) => run(() => crm.getCompany(companyId)));

  server.registerTool("create_company", {
    title: "Create company", description: "Add a client company. Check list_companies first; names are unique.",
    inputSchema: z.object({ name: z.string().min(1), ...companyFields }), annotations: write,
  }, args => run(() => crm.createCompany(args)));

  server.registerTool("update_company", {
    title: "Update company", description: "Update some fields of a company (only the fields you pass are changed). Renaming also updates its projects and contacts.",
    inputSchema: z.object({ companyId: id, name: z.string().optional(), ...companyFields }), annotations: write,
  }, ({ companyId, ...args }) => run(() => crm.updateCompany(companyId, args)));

  server.registerTool("search_contacts", {
    title: "Search contacts",
    description: "Find contacts by name, company, role, phone or email. Empty search lists all contacts.",
    inputSchema: z.object({ search: z.string().optional() }), annotations: readOnly,
  }, ({ search }) => run(() => crm.searchContacts(search)));

  const contactFields = {
    name: z.string().optional(), role: z.string().optional(), ...companyRef, company: z.string().optional().describe("Deprecated alias of companyName"),
    phone: z.string().optional(), email: z.string().optional(), projectId: id.nullable().optional().describe("Related project, or null for none"),
  };
  server.registerTool("create_contact", {
    title: "Create contact", description: "Add a person (client-side contact) at a company, optionally linked to a project.",
    inputSchema: z.object({ ...contactFields, name: z.string().min(1) }), annotations: write,
  }, args => run(() => crm.createContact(args)));

  server.registerTool("update_contact", {
    title: "Update contact", description: "Update some fields of a contact (only the fields you pass are changed).",
    inputSchema: z.object({ contactId: id, ...contactFields }), annotations: write,
  }, ({ contactId, ...args }) => run(() => crm.updateContact(contactId, args)));

  server.registerTool("log_activity", {
    title: "Log activity",
    description: "Add an entry to a project's history: a meeting (جلسه), conversation (گفتگو) or note (یادداشت), with what was discussed or decided.",
    inputSchema: z.object({ projectId: id, kind: z.enum(crm.ACTIVITY_KINDS).optional(), title: z.string().min(1), content: z.string().optional() }), annotations: write,
  }, args => run(() => crm.addActivity(args)));

  server.registerTool("list_followups", {
    title: "List follow-ups",
    description: "List follow-ups (to-dos). scope: open (default), overdue, today, upcoming (next 7 days), done, all. Optionally only for one project.",
    inputSchema: z.object({ scope: z.enum(["open", "overdue", "today", "upcoming", "done", "all"]).optional(), projectId: id.optional() }), annotations: readOnly,
  }, ({ scope, projectId }) => run(() => crm.listFollowups(scope, projectId)));

  server.registerTool("create_followup", {
    title: "Create follow-up", description: "Create a follow-up (next step / to-do) for a project.",
    inputSchema: z.object({ projectId: id, title: z.string().min(1), dueDate: dateArg.optional(), priority: z.enum(crm.PRIORITIES).optional() }), annotations: write,
  }, args => run(() => crm.createFollowup(args)));

  server.registerTool("update_followup", {
    title: "Update follow-up", description: "Change a follow-up's title, due date, priority, or mark it done/undone (isDone).",
    inputSchema: z.object({ followupId: id, title: z.string().optional(), dueDate: dateArg.optional(), priority: z.enum(crm.PRIORITIES).optional(), isDone: z.boolean().optional() }), annotations: write,
  }, ({ followupId, ...args }) => run(() => crm.updateFollowup(followupId, args)));
  server.registerTool("list_files", {
    title: "List files",
    description: "List stored files (contracts, meeting attachments, etc.) with their project, optionally for one project and/or matching a search over file name, category, project or client. Use read_file to open one.",
    inputSchema: z.object({ projectId: id.optional(), search: z.string().optional() }), annotations: readOnly,
  }, ({ projectId, search }) => run(() => crm.listFiles({ projectId, search })));

  server.registerTool("read_file", {
    title: "Read file",
    description: "Open a stored file and return its content: text extracted from PDF and Word (.docx), plain text/CSV/Markdown as-is, and images as images. Long text is truncated.",
    inputSchema: z.object({ fileId: id }), annotations: readOnly,
  }, ({ fileId }) => run(async () => {
    const file = await crm.getFile(fileId);
    const content = await readContent(file);
    const header = `فایل «${file.name}» (${file.category}، ${file.mime}) از پروژه‌ی ${file.projectId}`;
    if (content.kind === "image") return { content: [{ type: "text", text: header }, { type: "image", data: content.base64, mimeType: content.mime }] };
    if (content.kind === "unsupported") return { content: [{ type: "text", text: `${header}\n${content.reason}` }] };
    const meta = [content.pages ? `${content.pages} صفحه` : "", content.truncated ? "متن طولانی بود و کوتاه شد" : ""].filter(Boolean).join(" · ");
    return { content: [{ type: "text", text: `${header}${meta ? ` — ${meta}` : ""}\n\n${content.text}` }] };
  }, true));

  server.registerTool("attach_file", {
    title: "Attach file",
    description: "Save a file to a project, e.g. meeting minutes, a proposal draft or a CSV you wrote. Send text files with encoding \"text\" (default); binary files as base64 with encoding \"base64\". Max ~5MB.",
    inputSchema: z.object({
      projectId: id,
      name: z.string().min(1).describe("File name with extension, e.g. صورتجلسه-۱۴۰۵-۰۸-۰۴.md"),
      content: z.string().min(1),
      encoding: z.enum(["text", "base64"]).optional(),
      mime: z.string().optional().describe("MIME type; guessed from the extension when omitted"),
      category: z.enum(crm.FILE_CATEGORIES).optional(),
    }), annotations: write,
  }, ({ projectId, name, content, encoding = "text", mime, category }) => run(() => {
    const type = mime || guessMime(name);
    const dataUrl = toDataUrl(content, encoding, type);
    if (!dataUrl) throw new crm.CrmError("محتوای base64 نامعتبر است.");
    return crm.createFile({ projectId, name, mime: type, dataUrl, category });
  }));
}, { serverInfo: { name: "peygir-crm", version: "1.2.0" }, instructions });
