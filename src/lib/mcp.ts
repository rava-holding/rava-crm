import { createMcpHandler } from "mcp-handler";
import { z } from "zod";
import * as crm from "@/lib/crm";
import { toJalaliISO } from "@/lib/dates";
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

type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean };
async function run(fn: () => Promise<unknown>): Promise<ToolResult> {
  try {
    return { content: [{ type: "text", text: JSON.stringify(withJalali(await fn()), null, 1) }] };
  } catch (error) {
    if (error instanceof crm.CrmError) return { isError: true, content: [{ type: "text", text: error.message }] };
    console.error("MCP tool error", error);
    return { isError: true, content: [{ type: "text", text: "خطای داخلی سرور" }] };
  }
}

const id = z.number().int().positive();
const dateArg = z.string().describe("Date as YYYY-MM-DD. Jalali (e.g. 1405-08-10) or Gregorian (2026-10-31) both accepted. Empty string clears it.");
const status = z.enum(crm.PROJECT_STATUSES).describe("Project status");
const readOnly = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };
const write = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };

const instructions = `${BRAND.name} is the user's personal Persian (Farsi) CRM for freelance/agency client work.
Data model: projects (one per client engagement) → contacts, activities (meeting/chat/note history) and followups (to-dos with due dates).
- Write all user-facing text (titles, notes) in Persian unless the user writes in another language.
- Dates: tools accept Jalali or Gregorian "YYYY-MM-DD"; results include both (fields ending in "Jalali" are Shamsi). Speak to the user in Shamsi dates. Timezone is Asia/Tehran.
- Project statuses: ${crm.PROJECT_STATUSES.join(" / ")}. Activity kinds: ${crm.ACTIVITY_KINDS.join(" / ")}. Priorities: ${crm.PRIORITIES.join(" / ")}.
- Start with crm_overview for "what's on my plate" questions. Look projects up by name with list_projects before creating new ones to avoid duplicates.
- After a meeting or conversation the user describes, log it with log_activity and create followups for next steps.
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
      name: z.string().min(1), client: z.string().optional(), description: z.string().optional(),
      status: status.optional(), progress: z.number().min(0).max(100).optional(), dueDate: dateArg.optional(),
    }), annotations: write,
  }, args => run(() => crm.createProject(args)));

  server.registerTool("update_project", {
    title: "Update project",
    description: "Update some fields of a project (only the fields you pass are changed), e.g. status, progress percent or due date.",
    inputSchema: z.object({
      projectId: id, name: z.string().optional(), client: z.string().optional(), description: z.string().optional(),
      status: status.optional(), progress: z.number().min(0).max(100).optional(), dueDate: dateArg.optional(),
    }), annotations: write,
  }, ({ projectId, ...args }) => run(() => crm.updateProject(projectId, args)));

  server.registerTool("search_contacts", {
    title: "Search contacts",
    description: "Find contacts by name, company, role, phone or email. Empty search lists all contacts.",
    inputSchema: z.object({ search: z.string().optional() }), annotations: readOnly,
  }, ({ search }) => run(() => crm.searchContacts(search)));

  const contactFields = {
    name: z.string().optional(), role: z.string().optional(), company: z.string().optional(),
    phone: z.string().optional(), email: z.string().optional(), projectId: id.nullable().optional().describe("Related project, or null for none"),
  };
  server.registerTool("create_contact", {
    title: "Create contact", description: "Add a person (client-side contact), optionally linked to a project.",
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
}, { serverInfo: { name: "peyvand-crm", version: "1.0.0" }, instructions });
