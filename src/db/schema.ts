import { sql } from "drizzle-orm";
import { date, type AnyPgColumn, bigint, boolean, check, index, integer, jsonb, numeric, pgTable, primaryKey, serial, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

// Money is stored in rials as bigint (mode number: amounts stay far below 2^53).
const rial = (name: string) => bigint(name, { mode: "number" });

export const staff = pgTable("staff", {
  id: serial("id").primaryKey(), name: text("name").notNull(), email: text("email").unique(),
  status: text("status").notNull(), passwordHash: text("password_hash"), apiHash: text("api_hash").unique(),
  resetHash: text("reset_hash").unique(), resetUntil: timestamp("reset_until"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const companies = pgTable("companies", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  industry: text("industry").notNull().default(""),
  phone: text("phone").notNull().default(""),
  email: text("email").notNull().default(""),
  website: text("website").notNull().default(""),
  address: text("address").notNull().default(""),
  notes: text("notes").notNull().default(""),
  monthlyCapHours: integer("monthly_cap_hours"),
  approvalNotRequired: boolean("approval_not_required").notNull().default(false),
  // Buyer details printed on invoices.
  legalName: text("legal_name").notNull().default(""),
  nationalId: text("national_id").notNull().default(""),
  economicCode: text("economic_code").notNull().default(""),
  registrationNo: text("registration_no").notNull().default(""),
  postalCode: text("postal_code").notNull().default(""),
  invoicePrefix: text("invoice_prefix").notNull().default(""),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  deletedAt: timestamp("deleted_at"),
}, t => [uniqueIndex("companies_name_active").on(t.name).where(sql`deleted_at is null`)]);

export const projectsFields = () => ({
  id: serial("id").primaryKey(),
  companyId: integer("company_id").references(() => companies.id, { onDelete: "set null" }),
  name: text("name").notNull(),
  // Denormalized company name, kept in sync with companyId (older code and search read it).
  client: text("client").notNull(),
  description: text("description").notNull().default(""),
  status: text("status").notNull().default("در حال انجام"),
  progress: integer("progress").notNull().default(0),
  dueDate: text("due_date").notNull().default(""),
  color: text("color").notNull().default("#0B7A6B"),
  contractAmount: rial("contract_amount"),
  contractTitle: text("contract_title").notNull().default(""),
  deletedAt: timestamp("deleted_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});
export const projects = pgTable("projects", projectsFields(), t => [index("projects_company_idx").on(t.companyId).where(sql`deleted_at is null`)]);

export const contacts = pgTable("contacts", {
  id: serial("id").primaryKey(),
  projectId: integer("project_id").references(() => projects.id, { onDelete: "set null" }),
  companyId: integer("company_id").references(() => companies.id, { onDelete: "set null" }),
  name: text("name").notNull(),
  role: text("role").notNull().default(""),
  company: text("company").notNull().default(""),
  phone: text("phone").notNull().default(""),
  email: text("email").notNull().default(""),
  deletedAt: timestamp("deleted_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, t => [index("contacts_project_idx").on(t.projectId), index("contacts_company_idx").on(t.companyId)]);

export const activities = pgTable("activities", {
  ownerReview: boolean("owner_review").notNull().default(false),
  id: serial("id").primaryKey(),
  projectId: integer("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  kind: text("kind").notNull().default("یادداشت"),
  title: text("title").notNull(),
  content: text("content").notNull().default(""),
  deletedAt: timestamp("deleted_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, t => [index("activities_project_created_idx").on(t.projectId, t.createdAt.desc(), t.id.desc()).where(sql`deleted_at is null`)]);

export const followupsFields = () => ({
  createdBy: integer("created_by").references(() => staff.id),
  assigneeId: integer("assignee_id").references(() => staff.id),
  assignedBy: integer("assigned_by").references(() => staff.id),
  id: serial("id").primaryKey(),
  // A task may stand alone (no project/company), belong to a company, or to a project (which implies the company).
  projectId: integer("project_id").references(() => projects.id, { onDelete: "cascade" }),
  companyId: integer("company_id").references(() => companies.id, { onDelete: "set null" }),
  // Sub-task of another task (any depth).
  parentId: integer("parent_id").references((): AnyPgColumn => followups.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  dueDate: text("due_date").notNull().default(""),
  // باز / در جریان / انجام‌شده; isDone is kept in sync with it.
  status: text("status").notNull().default("باز"),
  // Hidden from the task sheet until this moment.
  snoozedUntil: timestamp("snoozed_until"),
  isDone: boolean("is_done").notNull().default(false),
  priority: text("priority").notNull().default("معمولی"),
  // "team" = our task, "client" = waiting on the client. Clients only ever see rows with sharedWithClient = true.
  ownerSide: text("owner_side").notNull().default("team"),
  assignee: text("assignee").notNull().default(""),
  sharedWithClient: boolean("shared_with_client").notNull().default(false),
  // BUSINESS (default) = CRM/client work; PERSONAL = owner-private (no company/project links).
  workspaceType: text("workspace_type").notNull().default("BUSINESS"),
  personalCategory: text("personal_category").notNull().default(""),
  // Tehran calendar day YYYY-MM-DD when pinned for «روز من»; empty = not pinned.
  myDayOn: text("my_day_on").notNull().default(""),
  // PERSONAL-only; never in accounting or client reports.
  personalAmountRial: rial("personal_amount_rial"),
  personalFinanceNote: text("personal_finance_note").notNull().default(""),
  // Set when this row was materialized from followup_recurrence.
  recurrenceRuleId: integer("recurrence_rule_id"),
  doneByClientUserId: integer("done_by_client_user_id"),
  deletedAt: timestamp("deleted_at"),
  completedAt: timestamp("completed_at"), // when it was ticked done (null for tasks finished before this was tracked)
  createdAt: timestamp("created_at").notNull().defaultNow(),
});
export const followups = pgTable("followups", followupsFields(), t => [
  check("followups_workspace_type_check", sql`${t.workspaceType} in ('BUSINESS', 'PERSONAL')`),
  check("followups_personal_invariants", sql`${t.workspaceType} <> 'PERSONAL' or (${t.projectId} is null and ${t.companyId} is null and ${t.sharedWithClient} = false)`),
  check("followups_personal_finance_only", sql`${t.workspaceType} = 'PERSONAL' or (${t.personalAmountRial} is null and ${t.personalFinanceNote} = '')`),
  index("followups_assignee").on(t.assigneeId).where(sql`deleted_at is null`),
  index("followups_creator_idx").on(t.createdBy),
  index("followups_assigner_idx").on(t.assignedBy),
  index("followups_project_idx").on(t.projectId).where(sql`deleted_at is null`),
  index("followups_company_idx").on(t.companyId).where(sql`deleted_at is null`),
  index("followups_parent_idx").on(t.parentId),
  index("followups_workspace_open_idx").on(t.workspaceType, t.isDone, t.dueDate).where(sql`deleted_at is null`),
  index("followups_recurrence_rule_due_idx").on(t.recurrenceRuleId, t.dueDate).where(sql`deleted_at is null`),
]);

// Internal, timestamped log on a follow-up ("called them, they'll answer Sunday"). Never shown to the client.
export const followupRecurrence = pgTable("followup_recurrence", {
  id: serial("id").primaryKey(),
  templateFollowupId: integer("template_followup_id").notNull().references(() => followups.id, { onDelete: "cascade" }),
  freq: text("freq").notNull(),
  interval: integer("interval").notNull().default(1),
  byWeekday: integer("by_weekday").array().notNull().default(sql`'{}'::integer[]`),
  byJalaliDay: integer("by_jalali_day").notNull().default(0),
  until: text("until").notNull().default(""),
  lastExpandedOn: text("last_expanded_on").notNull().default(""),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, t => [uniqueIndex("followup_recurrence_template").on(t.templateFollowupId)]);

/** Owner-defined labels for PERSONAL tasks (presets seeded in migration). */
export const personalCategories = pgTable("personal_categories", {
  ownerId: integer("owner_id").notNull().default(1).references(() => staff.id),
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, t => [uniqueIndex("personal_categories_name").on(t.ownerId, t.name)]);

/** Owner workspace notes (internal; never client-facing). Categories seeded in migration. */
export const noteCategories = pgTable("note_categories", {
  ownerId: integer("owner_id").notNull().default(1).references(() => staff.id),
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, t => [uniqueIndex("note_categories_name").on(t.ownerId, t.name)]);

export const workspaceNotes = pgTable("workspace_notes", {
  ownerId: integer("owner_id").notNull().default(1).references(() => staff.id),
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  body: text("body").notNull().default(""),
  category: text("category").notNull().default(""),
  workspaceType: text("workspace_type").notNull().default("BUSINESS"),
  projectId: integer("project_id").references(() => projects.id, { onDelete: "set null" }),
  companyId: integer("company_id").references(() => companies.id, { onDelete: "set null" }),
  pinned: boolean("pinned").notNull().default(false),
  /** owner = web UI; mcp = created/updated via MCP agent */
  authorSource: text("author_source").notNull().default("owner"),
  deletedAt: timestamp("deleted_at"),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
},t=>[index("notes_owner_idx").on(t.ownerId,t.updatedAt.desc())]);

export const followupComments = pgTable("followup_comments", {
  authorId: integer("author_id").references(() => staff.id),
  id: serial("id").primaryKey(),
  followupId: integer("followup_id").notNull().references(() => followups.id, { onDelete: "cascade" }),
  body: text("body").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, t => [index("comment_author_idx").on(t.authorId),index("followup_comments_followup_idx").on(t.followupId, t.createdAt.desc(), t.id.desc())]);

export const files = pgTable("files", {
  id: serial("id").primaryKey(),
  projectId: integer("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  mime: text("mime").notNull().default("application/octet-stream"),
  dataUrl: text("data_url").notNull(),
  deletedAt: timestamp("deleted_at"),
  category: text("category").notNull().default("فایل"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, t => [index("files_project_idx").on(t.projectId).where(sql`deleted_at is null`)]);

export const timeEntries = pgTable("time_entries", {
  userId: integer("user_id").references(() => staff.id),
  createdBy: integer("created_by").references(() => staff.id),
  internalNote: text("internal_note").notNull().default(""),
  id: serial("id").primaryKey(),
  projectId: integer("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  person: text("person").notNull(),
  workDate: text("work_date").notNull(),
  minutes: integer("minutes").notNull(),
  description: text("description").notNull().default(""),
  // Free labels (e.g. "جریان") to split hours in reports; empty for entries logged before tags existed.
  tags: text("tags").array().notNull().default(sql`'{}'::text[]`),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  deletedAt: timestamp("deleted_at"),
}, t => [
  index("time_entries_user_idx").on(t.userId),
  index("time_entries_creator_idx").on(t.createdBy),
  index("time_entries_project_date_idx").on(t.projectId, t.workDate).where(sql`deleted_at is null`),
  index("time_entries_work_date_idx").on(t.workDate).where(sql`deleted_at is null`),
]);

export const clientUsers = pgTable("client_users", {
  id: serial("id").primaryKey(),
  companyId: integer("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
  email: text("email").notNull(),
  name: text("name").notNull().default(""),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  lastLoginAt: timestamp("last_login_at"),
  // The main recipient of weekly reports (To:); the others are CC. One per company.
  isPrimary: boolean("is_primary").notNull().default(false),
}, t => [uniqueIndex("client_users_email_company").on(t.email, t.companyId)]);

export const loginTokens = pgTable("login_tokens", {
  id: serial("id").primaryKey(),
  tokenHash: text("token_hash").notNull().unique(),
  clientUserId: integer("client_user_id").notNull().references(() => clientUsers.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at").notNull(),
  usedAt: timestamp("used_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const reportApprovals = pgTable("report_approvals", {
  id: serial("id").primaryKey(),
  companyId: integer("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
  month: text("month").notNull(), // Jalali "1405-08"
  clientUserId: integer("client_user_id").references(() => clientUsers.id, { onDelete: "set null" }),
  approverName: text("approver_name").notNull().default(""),
  approverEmail: text("approver_email").notNull().default(""),
  approvedMinutes: integer("approved_minutes").notNull(),
  approvedAt: timestamp("approved_at").notNull().defaultNow(),
}, t => [index("report_approvals_company_month_idx").on(t.companyId, t.month)]);

export const reportComments = pgTable("report_comments", {
  id: serial("id").primaryKey(),
  companyId: integer("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
  month: text("month").notNull().default(""),
  entryId: integer("entry_id").references(() => timeEntries.id, { onDelete: "cascade" }),
  taskId: integer("task_id").references(() => followups.id, { onDelete: "cascade" }),
  authorKind: text("author_kind").notNull(), // "client" | "owner"
  authorName: text("author_name").notNull(),
  clientUserId: integer("client_user_id").references(() => clientUsers.id, { onDelete: "set null" }),
  body: text("body").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, t => [index("report_comments_company_idx").on(t.companyId, t.createdAt), index("report_comments_entry_idx").on(t.entryId), index("report_comments_task_idx").on(t.taskId)]);

export const reportEmails = pgTable("report_emails", {
  id: serial("id").primaryKey(),
  companyId: integer("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
  weekStart: text("week_start").notNull(),
  weekEnd: text("week_end").notNull(),
  recipients: text("recipients").notNull(),
  totalMinutes: integer("total_minutes").notNull(),
  note: text("note").notNull().default(""),
  sentAt: timestamp("sent_at").notNull().defaultNow(),
}, t => [index("report_emails_company_sent_idx").on(t.companyId, t.sentAt.desc())]);

// Owner password set through «فراموشی رمز عبور»; when present it replaces ADMIN_PASSWORD from the env.
export const adminSettings = pgTable("admin_settings", {
  id: integer("id").primaryKey().default(1),
  passwordHash: text("password_hash").notNull(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const adminResetTokens = pgTable("admin_reset_tokens", {
  id: serial("id").primaryKey(),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: timestamp("expires_at").notNull(),
  usedAt: timestamp("used_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/* ---------- accounting ---------- */

// The issuer printed on invoices (single row, id = 1).
export const sellerProfile = pgTable("seller_profile", {
  id: integer("id").primaryKey().default(1),
  name: text("name").notNull().default(""),
  personKind: text("person_kind").notNull().default("حقیقی"),
  nationalId: text("national_id").notNull().default(""),
  economicCode: text("economic_code").notNull().default(""),
  registrationNo: text("registration_no").notNull().default(""),
  address: text("address").notNull().default(""),
  postalCode: text("postal_code").notNull().default(""),
  phone: text("phone").notNull().default(""),
  email: text("email").notNull().default(""),
  bankName: text("bank_name").notNull().default(""),
  accountNo: text("account_no").notNull().default(""),
  iban: text("iban").notNull().default(""),
  vatRegistered: boolean("vat_registered").notNull().default(false),
  footerNote: text("footer_note").notNull().default(""),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// Contract installments of a project (e.g. 20% / 45% / 35%).
export const paymentMilestones = pgTable("payment_milestones", {
  id: serial("id").primaryKey(),
  projectId: integer("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  percent: numeric("percent", { mode: "number" }).notNull().default(0),
  amount: rial("amount").notNull(),
  // Share of the amount that is services (the rest is license); base of the social-security deduction.
  servicePercent: numeric("service_percent", { mode: "number" }).notNull().default(0),
  dueNote: text("due_note").notNull().default(""),
  dueDate: text("due_date").notNull().default(""),
  sort: integer("sort").notNull().default(0),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, t => [index("payment_milestones_project_idx").on(t.projectId)]);

export type InvoiceParty = Record<string, string>;

export const invoices = pgTable("invoices", {
  id: serial("id").primaryKey(),
  number: text("number").notNull().unique(),
  kind: text("kind").notNull().default("پیش‌فاکتور"),
  status: text("status").notNull().default("پیش‌نویس"),
  companyId: integer("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
  projectId: integer("project_id").references(() => projects.id, { onDelete: "set null" }),
  milestoneId: integer("milestone_id").references(() => paymentMilestones.id, { onDelete: "set null" }),
  deletedAt: timestamp("deleted_at"),
  issueDate: text("issue_date").notNull(),
  validDays: integer("valid_days").notNull().default(15),
  title: text("title").notNull().default(""),
  notes: text("notes").notNull().default(""),
  // Frozen when the invoice is issued so later profile edits don't change it; live data is used while a draft.
  sellerSnapshot: jsonb("seller_snapshot").$type<InvoiceParty>(),
  buyerSnapshot: jsonb("buyer_snapshot").$type<InvoiceParty>(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, t => [
  index("invoices_company_idx").on(t.companyId).where(sql`deleted_at is null`),
  index("invoices_project_idx").on(t.projectId).where(sql`deleted_at is null`),
  index("invoices_issue_date_idx").on(t.issueDate.desc(), t.id.desc()).where(sql`deleted_at is null`),
]);

export const invoiceLines = pgTable("invoice_lines", {
  id: serial("id").primaryKey(),
  invoiceId: integer("invoice_id").notNull().references(() => invoices.id, { onDelete: "cascade" }),
  description: text("description").notNull(),
  quantity: numeric("quantity", { mode: "number" }).notNull().default(1),
  unitPrice: rial("unit_price").notNull(),
  discount: rial("discount").notNull().default(0),
  vat: rial("vat").notNull().default(0),
  sort: integer("sort").notNull().default(0),
}, t => [index("invoice_lines_invoice_idx").on(t.invoiceId)]);

// Amounts the buyer keeps back from the payable total (e.g. 5% social-security on the services share).
export const invoiceDeductions = pgTable("invoice_deductions", {
  id: serial("id").primaryKey(),
  invoiceId: integer("invoice_id").notNull().references(() => invoices.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  amount: rial("amount").notNull(),
  // Held by the buyer and paid back later (e.g. after the social-security clearance).
  refundable: boolean("refundable").notNull().default(true),
  sort: integer("sort").notNull().default(0),
}, t => [index("invoice_deductions_invoice_idx").on(t.invoiceId)]);

// Barter: goods or services we RECEIVE from a company (e.g. gamepads from Tribune), in rials. Inactive rows retain their original price.
export const receivedItems = pgTable("received_items", {
  id: serial("id").primaryKey(),
  companyId: integer("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
  projectId: integer("project_id").references(() => projects.id, { onDelete: "set null" }),
  receivedOn: text("received_on").notNull(),
  statusHistory: jsonb("status_history").$type<{ status: "received" | "returned" | "void"; changedOn: string; reason: string; actorId: number | null; recordedAt: string; originalTotal: number }[]>().notNull().default([]),
  kind: text("kind").notNull().default("کالا"),
  title: text("title").notNull(),
  quantity: integer("quantity").notNull().default(1),
  unitPrice: rial("unit_price").notNull(),
  url: text("url").notNull().default(""),
  deletedAt: timestamp("deleted_at"),
  note: text("note").notNull().default(""),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, t => [index("received_items_company_idx").on(t.companyId).where(sql`deleted_at is null`)]);

export const payments = pgTable("payments", {
  id: serial("id").primaryKey(),
  companyId: integer("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
  projectId: integer("project_id").references(() => projects.id, { onDelete: "set null" }),
  invoiceId: integer("invoice_id").references(() => invoices.id, { onDelete: "set null" }),
  paidOn: text("paid_on").notNull(),
  amount: rial("amount").notNull(),
  method: text("method").notNull().default("واریز"),
  reference: text("reference").notNull().default(""),
  deletedAt: timestamp("deleted_at"),
  note: text("note").notNull().default(""),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, t => [
  index("payments_company_idx").on(t.companyId).where(sql`deleted_at is null`),
  index("payments_invoice_idx").on(t.invoiceId).where(sql`deleted_at is null`),
  index("payments_project_idx").on(t.projectId).where(sql`deleted_at is null`),
]);

/* ---------- deletion safety ---------- */

// Who deleted what and when (MCP delete tools). `snapshot` holds the record as it was before deletion.
export const auditLog = pgTable("audit_log", {
  staffActor: integer("staff_actor").default(sql`crm_scope.uid()`),
  id: serial("id").primaryKey(),
  at: timestamp("at").notNull().defaultNow(),
  actor: text("actor").notNull(),
  action: text("action").notNull(),
  entity: text("entity").notNull(),
  entityId: integer("entity_id").notNull(),
  snapshot: jsonb("snapshot").$type<Record<string, unknown>>(),
}, t => [index("audit_log_entity_idx").on(t.entity, t.entityId)]);

// Single-use nonces of confirm_token (the MCP handler is stateless, so use is recorded here).
export const mcpConfirmUsed = pgTable("mcp_confirm_used", {
  nonce: text("nonce").primaryKey(),
  expiresAt: timestamp("expires_at").notNull(),
});

// Security state is shared across processes. Only random session IDs and hashed keys are stored.
export const authSessions = pgTable("auth_sessions", {
  id: text("id").primaryKey(),
  kind: text("kind").notNull(),
  subject: text("subject").notNull().default(""),
  expiresAt: timestamp("expires_at").notNull(),
}, t => [index("auth_sessions_expiry").on(t.expiresAt), index("auth_sessions_subject").on(t.kind, t.subject)]);

export const securityNonces = pgTable("security_nonces", {
  hash: text("hash").primaryKey(),
  expiresAt: timestamp("expires_at").notNull(),
}, t => [index("security_nonces_expiry").on(t.expiresAt)]);

export const securityRateLimits = pgTable("security_rate_limits", {
  key: text("key").primaryKey(),
  hits: integer("hits").notNull().default(1),
  resetAt: timestamp("reset_at").notNull(),
}, t => [index("security_rate_limits_expiry").on(t.resetAt)]);


// Internal owner-only operational history. IDs deliberately have no foreign keys:
// history survives source deletion, and is never part of a client report.
export const ownerActivityLog = pgTable("owner_activity_log", {
  actorId: integer("actor_id").default(sql`crm_scope.uid()`),
  id: serial("id").primaryKey(),
  at: timestamp("at").notNull().default(sql`clock_timestamp() AT TIME ZONE 'UTC'`),
  entity: text("entity").notNull(),
  entityId: integer("entity_id").notNull(),
  action: text("action").notNull(),
  workspaceType: text("workspace_type").notNull(),
  projectId: integer("project_id"),
  companyId: integer("company_id"),
  details: jsonb("details").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
  changedFields: text("changed_fields").array().notNull().default(sql`'{}'::text[]`),
}, t => [
  check("owner_activity_log_workspace_type_check", sql`${t.workspaceType} in ('BUSINESS', 'PERSONAL')`),
  index("owner_activity_log_at_idx").on(t.at.desc(), t.id.desc()),
  index("owner_activity_log_workspace_at_idx").on(t.workspaceType, t.at.desc(), t.id.desc()),
  index("owner_activity_log_project_idx").on(t.projectId),
  index("owner_activity_log_company_idx").on(t.companyId),
]);

export const roles = pgTable("team_roles", {
  id: serial("id").primaryKey(), name: text("name").notNull().unique(),
  permissions: text("permissions").array().notNull(), builtin: boolean("builtin").notNull().default(false),
});
export const grants = pgTable("team_grants", {
  id: serial("id").primaryKey(), userId: integer("user_id").notNull().references(() => staff.id),
  roleId: integer("role_id").notNull().references(() => roles.id),
  projectId: integer("project_id").references(() => projects.id, { onDelete: "cascade" }),
  companyId: integer("company_id").references(() => companies.id, { onDelete: "cascade" }),
},t=>[
  uniqueIndex("team_grant_target").on(t.userId,sql`coalesce(${t.projectId},0)`,sql`coalesce(${t.companyId},0)`),
  index("team_grants_role_idx").on(t.roleId),index("team_grants_project_idx").on(t.projectId),index("team_grants_company_idx").on(t.companyId),
  check("team_grant_scope",sql`num_nonnulls(${t.projectId}, ${t.companyId}) <= 1`),
]);
export const noteShares = pgTable("note_shares", {
  noteId: integer("note_id").notNull().references(() => workspaceNotes.id, { onDelete:"cascade" }),
  userId: integer("user_id").notNull().references(() => staff.id),
}, t => [index("note_recipient").on(t.userId),uniqueIndex("note_share_pair").on(t.noteId,t.userId)]);
export const taskPrefs = pgTable("task_preferences", {
  taskId: integer("task_id").notNull().references(() => followups.id, { onDelete:"cascade" }),
  userId: integer("user_id").notNull().references(() => staff.id),
  myDayOn: text("my_day_on").notNull().default(""), snoozedUntil: timestamp("snoozed_until"),
}, t => [index("prefs_user_idx").on(t.userId),uniqueIndex("task_preferences_pair").on(t.taskId,t.userId)]);
export const notifications = pgTable("notifications", {
  id: serial("id").primaryKey(), taskId: integer("task_id").notNull().references(() => followups.id,{onDelete:"cascade"}),
  actorId: integer("actor_id").notNull().references(() => staff.id),
  recipientId: integer("recipient_id").notNull().references(() => staff.id),
  eventId: integer("event_id").notNull(), kind: text("kind").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(), readAt: timestamp("read_at"),
},t=>[index("notify_task_idx").on(t.taskId),index("notify_actor_idx").on(t.actorId),uniqueIndex("notify_event_recipient").on(t.eventId,t.recipientId),index("notify_inbox").on(t.recipientId,t.id.desc())]);
export const teamAudit = pgTable("team_audit",{
  id: serial("id").primaryKey(), actorId: integer("actor_id").notNull(), action:text("action").notNull(),
  targetId:integer("target_id").notNull(), source:text("source").notNull(), at:timestamp("at").notNull().defaultNow(),
});

export const financeEvents = pgTable("finance_events",{
 id:serial("id").primaryKey(),book:text("book").notNull(),actorId:integer("actor_id").notNull().references(()=>staff.id),
 requestKey:text("request_key").notNull(),digest:text("digest").notNull(),kind:text("kind").notNull(),day:date("day").notNull(),
 sourceKey:text("source_key"),reversalOf:integer("reversal_of").references(():AnyPgColumn=>financeEvents.id),
 payload:jsonb("payload").notNull(),legs:jsonb("legs").notNull(),createdAt:timestamp("created_at",{withTimezone:true}).notNull().defaultNow()
},t=>[uniqueIndex("finance_request").on(t.book,t.requestKey),uniqueIndex("finance_reverse").on(t.reversalOf),index("finance_day").on(t.book,t.day,t.id),index("finance_actor").on(t.actorId)]);

export const ownerVault = pgTable("owner_vault", {
  id: integer("id").primaryKey(),
  revision: integer("revision").notNull(),
  envelope: text("envelope").notNull(),
}, t => [check("owner_vault_singleton", sql`${t.id} = 1 AND ${t.revision} > 0`)]);

// Internal employee benefit credits, separate from customer barter and cash accounting.
export const benefitEntries = pgTable("benefit_entries", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => staff.id),
  actorId: integer("actor_id").notNull().references(() => staff.id),
  source: text("source").notNull(),
  kind: text("kind").notNull(),
  amount: bigint("amount", { mode: "bigint" }).notNull(),
  day: date("day").notNull(),
  description: text("description").notNull(),
  requestKey: text("request_key").notNull(),
  reversalOf: integer("reversal_of").references((): AnyPgColumn => benefitEntries.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [
  uniqueIndex("benefit_request_key").on(t.requestKey),
  uniqueIndex("benefit_reversal").on(t.reversalOf),
  index("benefit_user_history").on(t.userId, t.id.desc()),
  index("benefit_user_source").on(t.userId, t.source),
  index("benefit_actor").on(t.actorId),
  check("benefit_amount_positive", sql`${t.amount} > 0 AND ${t.amount} <= 999999999999999999`),
  check("benefit_kind", sql`${t.kind} IN ('grant','spend')`),
]);

// Results of MCP create calls that carried a requestKey, so a retry never creates a second record.
export const mcpRequests = pgTable("mcp_requests", {
  userId: integer("user_id").notNull(),
  tool: text("tool").notNull(),
  key: text("key").notNull(),
  digest: text("digest").notNull(),
  result: jsonb("result").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, t => [primaryKey({ columns: [t.userId, t.tool, t.key] }), index("mcp_requests_created_idx").on(t.createdAt)]);
