ALTER TABLE "followups" ADD COLUMN IF NOT EXISTS "workspace_type" text DEFAULT 'BUSINESS' NOT NULL;
ALTER TABLE "followups" ADD COLUMN IF NOT EXISTS "personal_category" text DEFAULT '' NOT NULL;
ALTER TABLE "followups" ADD COLUMN IF NOT EXISTS "my_day_on" text DEFAULT '' NOT NULL;
ALTER TABLE "followups" ADD CONSTRAINT "followups_workspace_type_check" CHECK ("workspace_type" IN ('BUSINESS', 'PERSONAL'));
ALTER TABLE "followups" ADD CONSTRAINT "followups_personal_invariants" CHECK (
  "workspace_type" <> 'PERSONAL'
  OR (
    "project_id" IS NULL AND "company_id" IS NULL
    AND "shared_with_client" = false
  )
);
CREATE INDEX IF NOT EXISTS "followups_workspace_open_idx" ON "followups" ("workspace_type", "is_done", "due_date") WHERE "deleted_at" IS NULL;