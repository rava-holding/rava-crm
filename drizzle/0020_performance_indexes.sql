-- Performance: the schema had no secondary indexes at all (only unique ones), so every FK lookup,
-- soft-delete filter and "latest first" sort was a sequential scan. All statements are idempotent
-- (deploy/migrate.sh applies each file once, but IF NOT EXISTS keeps manual re-runs safe).
CREATE INDEX IF NOT EXISTS "projects_company_idx" ON "projects" ("company_id") WHERE deleted_at is null;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "contacts_project_idx" ON "contacts" ("project_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "contacts_company_idx" ON "contacts" ("company_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "activities_project_created_idx" ON "activities" ("project_id","created_at" DESC,"id" DESC) WHERE deleted_at is null;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "followups_project_idx" ON "followups" ("project_id") WHERE deleted_at is null;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "followups_company_idx" ON "followups" ("company_id") WHERE deleted_at is null;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "followups_parent_idx" ON "followups" ("parent_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "followups_workspace_idx" ON "followups" ("workspace_type","is_done","due_date") WHERE deleted_at is null;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "followups_recurrence_rule_due_idx" ON "followups" ("recurrence_rule_id","due_date") WHERE deleted_at is null;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "followup_comments_followup_idx" ON "followup_comments" ("followup_id","created_at" DESC,"id" DESC);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "files_project_idx" ON "files" ("project_id") WHERE deleted_at is null;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "time_entries_project_date_idx" ON "time_entries" ("project_id","work_date") WHERE deleted_at is null;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "time_entries_work_date_idx" ON "time_entries" ("work_date") WHERE deleted_at is null;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "report_comments_company_idx" ON "report_comments" ("company_id","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "report_comments_entry_idx" ON "report_comments" ("entry_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "report_comments_task_idx" ON "report_comments" ("task_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "report_emails_company_sent_idx" ON "report_emails" ("company_id","sent_at" DESC);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "report_approvals_company_month_idx" ON "report_approvals" ("company_id","month");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "payment_milestones_project_idx" ON "payment_milestones" ("project_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "invoices_company_idx" ON "invoices" ("company_id") WHERE deleted_at is null;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "invoices_project_idx" ON "invoices" ("project_id") WHERE deleted_at is null;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "invoices_issue_date_idx" ON "invoices" ("issue_date" DESC,"id" DESC) WHERE deleted_at is null;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "invoice_lines_invoice_idx" ON "invoice_lines" ("invoice_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "invoice_deductions_invoice_idx" ON "invoice_deductions" ("invoice_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "received_items_company_idx" ON "received_items" ("company_id") WHERE deleted_at is null;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "payments_company_idx" ON "payments" ("company_id") WHERE deleted_at is null;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "payments_invoice_idx" ON "payments" ("invoice_id") WHERE deleted_at is null;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "payments_project_idx" ON "payments" ("project_id") WHERE deleted_at is null;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "audit_log_entity_idx" ON "audit_log" ("entity","entity_id");
