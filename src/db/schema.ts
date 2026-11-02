import { sql } from "drizzle-orm";
import { boolean, integer, pgTable, serial, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

export const companies = pgTable("companies", {
  id: serial("id").primaryKey(),
  name: text("name").notNull().unique(),
  industry: text("industry").notNull().default(""),
  phone: text("phone").notNull().default(""),
  email: text("email").notNull().default(""),
  website: text("website").notNull().default(""),
  address: text("address").notNull().default(""),
  notes: text("notes").notNull().default(""),
  monthlyCapHours: integer("monthly_cap_hours"),
  approvalNotRequired: boolean("approval_not_required").notNull().default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const projects = pgTable("projects", {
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
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const contacts = pgTable("contacts", {
  id: serial("id").primaryKey(),
  projectId: integer("project_id").references(() => projects.id, { onDelete: "set null" }),
  companyId: integer("company_id").references(() => companies.id, { onDelete: "set null" }),
  name: text("name").notNull(),
  role: text("role").notNull().default(""),
  company: text("company").notNull().default(""),
  phone: text("phone").notNull().default(""),
  email: text("email").notNull().default(""),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const activities = pgTable("activities", {
  id: serial("id").primaryKey(),
  projectId: integer("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  kind: text("kind").notNull().default("یادداشت"),
  title: text("title").notNull(),
  content: text("content").notNull().default(""),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const followups = pgTable("followups", {
  id: serial("id").primaryKey(),
  projectId: integer("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  dueDate: text("due_date").notNull().default(""),
  isDone: boolean("is_done").notNull().default(false),
  priority: text("priority").notNull().default("معمولی"),
  // "team" = our task, "client" = waiting on the client. Clients only ever see rows with sharedWithClient = true.
  ownerSide: text("owner_side").notNull().default("team"),
  assignee: text("assignee").notNull().default(""),
  sharedWithClient: boolean("shared_with_client").notNull().default(false),
  doneByClientUserId: integer("done_by_client_user_id"),
  completedAt: timestamp("completed_at"), // when it was ticked done (null for tasks finished before this was tracked)
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const files = pgTable("files", {
  id: serial("id").primaryKey(),
  projectId: integer("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  mime: text("mime").notNull().default("application/octet-stream"),
  dataUrl: text("data_url").notNull(),
  category: text("category").notNull().default("فایل"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const timeEntries = pgTable("time_entries", {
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
});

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
});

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
});

export const reportEmails = pgTable("report_emails", {
  id: serial("id").primaryKey(),
  companyId: integer("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
  weekStart: text("week_start").notNull(),
  weekEnd: text("week_end").notNull(),
  recipients: text("recipients").notNull(),
  totalMinutes: integer("total_minutes").notNull(),
  note: text("note").notNull().default(""),
  sentAt: timestamp("sent_at").notNull().defaultNow(),
});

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
